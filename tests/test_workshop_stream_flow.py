"""Two tabs share the training worker, even when the first stops reading."""
import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
from threading import Event
import unittest
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient


class TrainingStream(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=directory)))
        self.enterContext(patch.object(sys, "path", [str(Path(__file__).resolve().parents[1]), *sys.path]))
        from app import main
        self.main = main
        self.enterContext(patch.object(main, "inference_lock", asyncio.Lock()))
        self.enterContext(patch.object(main, "training_tasks", set()))
        self.client = await self.enterAsyncContext(AsyncClient(
            transport=ASGITransport(app=main.app), base_url="http://test"))
        self.release = Event()
        self.train = self.enterContext(patch.object(main, "train_dataset", side_effect=self.hold))

    def hold(self, project, settings, resume, report):
        report({"type": "features", "done": 1, "total": 2})
        if not self.release.wait(10):
            raise ValueError("Training test timed out")
        return {"id": "example"}

    async def post(self):
        return await self.client.post("/api/workshop/datasets/example/train", data={"stream": "true"})

    async def test_simultaneous_submissions_take_one_slot(self):
        requests = [asyncio.create_task(self.post()) for _ in range(3)]
        try:
            done, _ = await asyncio.wait(requests, timeout=3, return_when=asyncio.FIRST_COMPLETED)
            self.assertTrue(done, "Other tabs should get a busy reply without waiting for training")
        finally:
            self.release.set()
            responses = await asyncio.gather(*requests)
        self.assertEqual(sorted(r.status_code for r in responses), [200, 429, 429])
        self.assertEqual(self.train.call_count, 1)
        stream = next(r for r in responses if r.status_code == 200)
        self.assertEqual([json.loads(s)["type"] for s in stream.iter_lines()], ["features", "complete"])
        self.assertEqual((await self.post()).status_code, 200)

    async def test_disconnect_keeps_slot_until_worker_finishes(self):
        response = await self.main.workshop_train("example", stream=True)
        try:
            progress = await asyncio.wait_for(anext(response.body_iterator), 5)
            self.assertEqual(json.loads(progress)["type"], "features")
            await response.body_iterator.aclose()
            self.assertEqual((await self.post()).status_code, 429)
        finally:
            self.release.set()
            await asyncio.gather(*self.main.training_tasks)
        self.assertFalse(self.main.inference_lock.locked())
        self.train.side_effect = ValueError("请检查训练样本")
        failed = await self.post()
        self.assertEqual(json.loads(failed.text), {"type": "error", "message": "请检查训练样本"})
        self.assertFalse(self.main.inference_lock.locked())


if __name__ == "__main__":
    unittest.main()
