"""Exercise concurrent ASGI requests without weights or classroom data."""
import asyncio
import io
import os
import sys
import tempfile
import threading
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
EVALUATE = "/api/workshop/models/test/evaluate"
SHARED = "/api/workshop/share/link/evaluate"
CHAT = {"lab_id": "chat", "text": "你好"}


class BackendRecovery(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        stack = ExitStack()
        cls.addClassCleanup(stack.close)
        data = stack.enter_context(tempfile.TemporaryDirectory())
        stack.enter_context(patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=data)))
        stack.enter_context(patch.object(sys, "path", [str(ROOT), *sys.path]))
        from app import main
        cls.main = main

    async def asyncSetUp(self):
        transport = httpx.ASGITransport(app=self.main.app, raise_app_exceptions=False)
        self.client = httpx.AsyncClient(transport=transport, base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    async def test_personal_and_shared_evaluations_use_the_same_cpu_slot(self):
        entered, release = asyncio.Event(), threading.Event()
        loop = asyncio.get_running_loop()

        def evaluate(*args):
            loop.call_soon_threadsafe(entered.set)
            if not release.wait(5):
                raise TimeoutError()
            return {"label": "蓝"}

        with patch.object(self.main, "shared_model", return_value={"model_id": "test"}), \
                patch.object(self.main, "evaluate", side_effect=evaluate) as worker, \
                patch.object(self.main, "chat", return_value={}):
            first = asyncio.create_task(self.client.post(SHARED, data={"text": "样本"}))
            try:
                await asyncio.wait_for(entered.wait(), 5)
                for url, data in [("/api/lab", CHAT), (SHARED, {}), (EVALUATE, {})]:
                    busy = await self.client.post(url, data=data)
                    self.assertEqual(busy.status_code, 429, busy.text)
                    self.assertEqual(busy.json()["detail"], self.main.INFERENCE_BUSY)
            finally:
                release.set()
                result = await first
            self.assertEqual(result.json(), {"label": "蓝"})
            worker.assert_called_once()
            retry = await self.client.post(EVALUATE, data={"text": "重试"})
            self.assertEqual(retry.status_code, 200)

    async def test_cancelled_request_holds_slot_until_the_thread_exits(self):
        entered, release = asyncio.Event(), threading.Event()
        loop = asyncio.get_running_loop()

        def hold(*args):
            loop.call_soon_threadsafe(entered.set)
            if not release.wait(5):
                raise TimeoutError()
            raise RuntimeError("late worker error")

        with patch.object(self.main, "chat", side_effect=hold), \
                patch.object(self.main, "evaluate", return_value={}) as evaluate:
            first = asyncio.create_task(self.client.post("/api/lab", data=CHAT))
            try:
                await asyncio.wait_for(entered.wait(), 5)
                for _ in range(2):
                    first.cancel()
                    await asyncio.sleep(0)  # deliver the cancellation
                    self.assertTrue(self.main.inference_lock.locked())
                self.assertEqual((await self.client.post(EVALUATE)).status_code, 429)
                evaluate.assert_not_called()
            finally:
                release.set()
                with self.assertRaises(asyncio.CancelledError):
                    await first
            self.assertEqual((await self.client.post(EVALUATE)).status_code, 200)
            evaluate.assert_called_once()

    async def test_disk_failure_is_json_and_write_can_be_retried_off_loop(self):
        loop_thread = threading.get_ident()
        threads = []

        def create(*args, **kwargs):
            threads.append(threading.get_ident())
            if len(threads) == 1:
                raise OSError("private-data/dataset.json")
            return {"id": "created"}

        with patch.object(self.main, "create_dataset", create):
            with self.assertLogs(level="ERROR"):
                error = await self.client.post("/api/datasets", data={"name": "样本"})
            self.assertEqual(error.status_code, 500)
            self.assertIn("磁盘", error.json()["detail"])
            self.assertNotIn("private-data", error.text)
            retry = await self.client.post("/api/datasets", data={"name": "样本"})
            self.assertEqual(retry.json(), {"id": "created"})
            self.assertNotIn(loop_thread, threads)

    async def test_export_blocks_training_until_the_model_is_ready(self):
        entered, release = asyncio.Event(), threading.Event()
        loop = asyncio.get_running_loop()

        def export(model):
            loop.call_soon_threadsafe(entered.set)
            if not release.wait(5):
                raise TimeoutError()
            return b"model", None

        with patch.object(self.main, "get_model", return_value=({"kind": "image"}, None)), \
                patch.object(self.main, "export_onnx", export), \
                patch.object(self.main, "train_dataset", return_value={"id": "m"}) as train:
            task = asyncio.create_task(self.client.get("/api/workshop/models/m/export?format=onnx"))
            try:
                await asyncio.wait_for(entered.wait(), 5)
                response = await self.client.post("/api/workshop/datasets/test/train")
                self.assertEqual(response.status_code, 429)
                train.assert_not_called()
            finally:
                release.set()
                download = await task
            self.assertEqual(download.content, b"model")
            retry = await self.client.post("/api/workshop/datasets/test/train")
            self.assertEqual(retry.json(), {"id": "m"})

    async def test_oversize_lesson_photos_are_rejected_before_processing(self):
        base = "/api/workshop/datasets/test/lesson-three/"
        photos = {"sample": ("large.jpg", b"x" * (8 * 1024 * 1024 + 1), "image/jpeg")}
        for path, fn, data in [("trials", "trial", {"guess": "不确定", "condition": "侧面"}),
                               ("supplements", "supplement", {"label": "蓝"})]:
            with self.subTest(path=path), patch.object(self.main.course_three, fn) as action:
                response = await self.client.post(base + path, data=data, files=photos)
                self.assertEqual(response.status_code, 413)
                action.assert_not_called()

    async def test_model_failure_returns_json_and_releases_slot(self):
        for url, payload, fn, error, expected in [
            (EVALUATE, {}, "evaluate", ImportError("private module"), 503),
            (EVALUATE, {}, "evaluate", RuntimeError("private model path"), 500),
            ("/api/lab", CHAT, "chat", RuntimeError("private model path"), 500),
        ]:
            with self.subTest(url=url, error=error), patch.object(
                    self.main, fn, side_effect=[error, {"ok": True}]):
                with self.assertLogs(level="ERROR"):
                    response = await self.client.post(url, data=payload)
                self.assertEqual(response.status_code, expected)
                self.assertTrue(response.json()["detail"])
                self.assertNotIn("private", response.text)
                retry = await self.client.post(url, data=payload)
                self.assertEqual(retry.json(), {"ok": True})

    async def test_image_decoding_uses_worker_and_keeps_doodle_background(self):
        picture = io.BytesIO()
        Image.new("RGBA", (12, 12), (0, 0, 0, 0)).save(picture, "PNG")
        files = {"image": ("sample.png", picture.getvalue(), "image/png")}
        loop_thread = threading.get_ident()
        threads = []
        original = self.main.ImageOps.exif_transpose

        def rotate(source):
            threads.append(threading.get_ident())
            return original(source)

        with patch.object(self.main.ImageOps, "exif_transpose", rotate), \
                patch.object(self.main.engine, "infer", return_value={}) as infer, \
                patch.object(self.main.engine, "track_player", return_value={}), \
                patch.object(self.main.engine, "track_face", return_value={}):
            for url, data in [("/api/infer", {"task": "doodle"}), ("/api/lab", {"lab_id": "palette"}),
                              ("/api/surf/track", {}), ("/api/meme/track", {})]:
                response = await self.client.post(url, data=data, files=files)
                self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(infer.call_args.args[1].getpixel((0, 0)), (255, 255, 255))
            self.assertEqual(len(threads), 4)
            self.assertNotIn(loop_thread, threads)

    def test_voice_disconnect_and_invalid_input_release_microphone(self):
        from app import voice_commands
        url = "/api/voice-dino/listen"
        headers = {"origin": "http://testserver"}
        with patch.object(voice_commands, "VoiceSession"), TestClient(self.main.app) as client:
            with client.websocket_connect(url, headers=headers) as first:
                self.assertEqual(first.receive_json()["type"], "ready")
                with client.websocket_connect(url, headers=headers) as second:
                    self.assertEqual(second.receive_json()["type"], "error")
                    self.assertEqual(second.receive()["code"], 1013)
            with client.websocket_connect(url, headers=headers) as retry:
                self.assertEqual(retry.receive_json()["type"], "ready")
                retry.send_text("invalid")
                self.assertEqual(retry.receive_json()["type"], "error")
                self.assertEqual(retry.receive()["code"], 1008)
            self.assertFalse(self.main.voice_lock.locked())
