"""Exercise dataset mutations against an isolated, model-free FastAPI instance."""
import io
import os
import sys
import tempfile
import unittest
import wave
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


class DatasetFlowTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        directory = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=str(directory))))
        stack.enter_context(patch.object(sys, "path", [str(ROOT), *sys.path]))
        from app import dataset_library, main, workshop
        # Other suites may already have imported the application.
        root = directory / "workshops"
        root.mkdir(exist_ok=True)
        stack.enter_context(patch.object(workshop, "WORK_ROOT", root))
        stack.enter_context(patch.object(workshop, "DATA_ROOT", directory))
        self.library = dataset_library
        self.client = stack.enter_context(TestClient(main.app))

    def post(self, url, **fields):
        response = self.client.post(url, data=fields)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def dataset(self, kind):
        return "/api/datasets/" + self.post("/api/datasets", name="课堂素材", kind=kind)["id"]

    def test_rename_keeps_workshop_project_independent(self):
        project = self.post("/api/workshop/datasets", name="训练项目", kind="sentiment")
        source = "/api/datasets/" + project["id"]
        target = "/api/workshop/datasets/" + project["id"]
        self.assertEqual(self.client.patch(source, data={"name": "文本素材"}).status_code, 200)
        self.assertEqual(self.client.get(target).json()["dataset"]["name"], "训练项目")
        self.assertEqual(self.client.get(target).json()["source"]["name"], "文本素材")
        self.assertEqual(self.client.delete(source).status_code, 409)
        self.assertEqual(self.client.delete(target).status_code, 200)
        self.assertEqual(self.client.patch(source, data={"name": "保留素材"}).status_code, 200)
        self.assertEqual(self.client.get(source).json()["references"], [])
        self.assertEqual(self.client.delete(source).status_code, 200)
        self.assertEqual(self.client.get(source).status_code, 404)

    def test_rejected_samples_and_stale_class_edits_do_not_change_versions(self):
        for kind in ("image", "voice", "sentiment", "detection"):
            with self.subTest(kind=kind):
                url = self.dataset(kind)
                invalid = self.client.post(url + "/samples", data={"label": "错误", "text": " "},
                                           files={"sample": ("test", b"invalid")})
                self.assertEqual(invalid.status_code, 400)
                self.assertEqual(self.client.get(url).json()["classes"], [])
                classes = url + "/classes"
                self.post(classes, label="甲")
                self.post(classes, label="甲")
                self.post(classes, label="甲", previous="甲")
                self.post(classes, label="已删除", remove=True)
                stale = self.client.post(classes, data={"previous": "已删除", "label": "乙"})
                self.assertEqual(stale.status_code, 400)
                detail = self.client.get(url).json()
                self.assertEqual(detail["dataset"]["revision"], 1)
                self.assertEqual([c["label"] for c in detail["classes"]], ["甲"])
                self.post(classes, previous="甲", label="丙")
                self.post(classes, label="丙", remove=True)
                self.assertEqual(self.client.get(url).json()["dataset"]["revision"], 3)

    def test_snapshot_survives_sample_move_rename_and_delete(self):
        png, wav = io.BytesIO(), io.BytesIO()
        Image.new("RGB", (64, 64), "green").save(png, "PNG")
        with wave.open(wav, "wb") as sound:
            sound.setparams((1, 2, 16000, 0, "NONE", ""))
            sound.writeframes(b"\x00\x20\x00\xe0" * 2400)
        for kind, data in [("image", png.getvalue()), ("voice", wav.getvalue()), ("sentiment", None)]:
            with self.subTest(kind=kind):
                url = self.dataset(kind)
                files = {"sample": ("sample", data)} if data else None
                result = self.client.post(url + "/samples", data={"label": "甲", "text": "文本"}, files=files)
                self.assertEqual(result.status_code, 200, result.text)
                sample = result.json()["sample_id"]
                path = url + "/samples/" + sample
                original = self.client.get(path).content
                self.assertTrue(original)
                self.library.save_version(result.json()["dataset_id"])
                if kind == "image":
                    self.post(url + "/classes", label="乙")
                    self.assertEqual(self.client.patch(path, data={"label": "乙"}).status_code, 200)
                    groups = self.client.get(url).json()["classes"]
                    destination = next(c for c in groups if c["label"] == "乙")
                    self.assertEqual(destination["samples"][0]["id"], sample)
                self.post(url + "/classes", label="丙", previous="乙" if kind == "image" else "甲")
                refusal = self.client.post(url + "/classes", data={"label": "丙", "remove": True})
                self.assertEqual(refusal.status_code, 400)
                self.assertEqual(self.client.delete(path).status_code, 200)
                self.assertEqual(self.client.get(path).status_code, 404)
                version = url + "/versions/1"
                snapshot = self.client.get(version).json()
                self.assertTrue(snapshot["read_only"])
                self.assertEqual(snapshot["classes"][0]["label"], "甲")
                self.assertEqual(self.client.get(version + "/samples/" + sample).content, original)

    def test_detection_review_conflict_and_saved_boxes(self):
        url = self.dataset("detection")
        classes = url + "/classes"
        label_id = self.post(classes, label="目标")["classes"][0]["id"]
        png = io.BytesIO()
        Image.new("RGB", (64, 64), "blue").save(png, "PNG")
        response = self.client.post(url + "/samples", data={"label": "图片"},
                                    files={"sample": ("sample.png", png.getvalue())})
        sample = response.json()["sample_id"]
        annotation = url + "/annotations/" + sample
        box = {"class_id": label_id, "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.5}
        review = {"boxes": [box], "status": "labeled", "expected_revision": 0}
        self.assertEqual(self.client.put(annotation, json={**review, "status": []}).status_code, 400)
        self.assertEqual(self.client.put(annotation, json=review).status_code, 200)
        stale = {"boxes": [], "status": "empty", "expected_revision": 0}
        self.assertEqual(self.client.put(annotation, json=stale).status_code, 400)
        blocked = self.client.post(classes, data={"label": "目标", "remove": True})
        self.assertEqual(blocked.status_code, 400)
        saved = self.library.save_version(response.json()["dataset_id"])
        self.assertEqual(saved["revision"], 3)
        renamed = self.post(classes, previous="目标", label="新名称")
        self.assertEqual(renamed["classes"][0]["id"], label_id)
        self.assertEqual(self.client.delete(url + "/samples/" + sample).status_code, 200)
        self.post(classes, label="新名称", remove=True)
        snapshot = self.client.get(url + "/versions/3").json()
        self.assertEqual(snapshot["classes"][0]["label"], "目标")
        self.assertEqual(snapshot["images"][0]["boxes"], [box])
        self.assertEqual(self.client.get(snapshot["images"][0]["url"]).status_code, 200)

    def test_table_import_preserves_previous_version(self):
        url = self.dataset("tabular")
        upload = url.replace("/api/", "/api/tabular/") + "/upload"
        for value in (1, 2):
            data = f"姓名,数值\n甲,{value}\n".encode()
            response = self.client.post(upload, files={"file": ("data.csv", data)})
            self.assertEqual(response.status_code, 200, response.text)
        invalid = self.client.post(upload, files={"file": ("data.csv", b"x,x\n1,2\n")})
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(self.client.get(url + "/versions/1").json()["table"]["rows"], [["甲", "1"]])
        self.assertEqual(self.client.get(url).json()["table"]["rows"], [["甲", "2"]])
        self.assertEqual(self.client.delete(url).status_code, 200)


if __name__ == "__main__":
    unittest.main()
