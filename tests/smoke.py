"""Offline acceptance checks for a prepared checkout. No real projects are used."""
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class AppSmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not (ROOT / ".local/resources.ok").is_file():
            raise RuntimeError("Run setup.cmd first.")
        work = tempfile.TemporaryDirectory(prefix="smoke-", dir=ROOT / ".local")
        cls.addClassCleanup(work.cleanup)
        os.environ["ZHIJUE_DATA_DIR"] = work.name
        sys.path.insert(0, str(ROOT))
        from fastapi.testclient import TestClient
        from app.main import app
        from app.workshop import DATA_ROOT
        if Path(work.name).resolve() != DATA_ROOT or any(DATA_ROOT.joinpath("workshops").iterdir()):
            raise RuntimeError("Expected an empty isolated workshop directory.")
        cls.client = TestClient(app)
        cls.addClassCleanup(cls.client.close)

    def check_json(self, response):
        self.assertEqual(response.status_code, 200, response.text[:300])
        return response.json()

    @classmethod
    def has_models(cls):
        return (
            (ROOT / "checkpoints/digits.onnx").is_file()
            and (ROOT / "checkpoints/qwen2.5-1.5b-instruct-q4_k_m.gguf").is_file()
        )

    def test_catalog(self):
        health = self.check_json(self.client.get("/api/health"))
        self.assertEqual(health["status"], "ok")
        self.assertGreaterEqual(len(health["tasks"]), 48)
        if self.has_models():
            self.assertEqual(health["ready_count"], len(health["tasks"]))
            self.assertTrue(health["language_model"]["available"])
        else:
            self.assertGreaterEqual(health["ready_count"], 31)
            self.assertFalse(health["language_model"]["available"])

    def test_home(self):
        home = self.client.get("/")
        self.assertEqual(home.status_code, 200)
        refs = re.findall(r'''(?:href|src)=["'](/static/[^"'?]+)''', home.text)
        self.assertTrue(refs)
        self.assertEqual([p for p in refs if not (ROOT / p[1:]).is_file()], [])
        for path in ("/static/courses.js", "/static/nn-attention.js",
                     "/static/nn-diffusion.js", "/static/courses/lesson-01/notice-clean.png"):
            self.assertEqual(self.client.get(path).status_code, 200, path)

    def test_digit(self):
        data = (ROOT / "static/samples/digit.jpg").read_bytes()
        response = self.client.post(
            "/api/infer", data={"task": "digits"}, files={"image": ("digit.jpg", data, "image/jpeg")})
        if self.has_models():
            result = self.check_json(response)
            self.assertEqual(result["predictions"][0]["label"], "7")
        else:
            self.assertEqual(response.status_code, 503)

    def test_workshop(self):
        url = "/api/workshop/datasets"
        project = self.check_json(self.client.post(url, data={"name": "smoke", "kind": "sentiment"}))
        base = url + "/" + project["id"]
        for label, adjectives in [("喜欢", ["好看", "开心", "精彩", "满意", "有趣", "棒极了"]),
                                  ("失望", ["难看", "无聊", "糟糕", "无趣", "乏味", "太差了"])]:
            for adj in adjectives:
                self.check_json(self.client.post(
                    base + "/samples", data={"label": label, "text": label + "这部电影，" + adj}))
        model = self.check_json(self.client.post(base + "/train", data={
            "epochs": 30, "text_backbone": "tfidf", "batch_size": 4, "validation_split": .2}))
        for sentence in ("我很喜欢这部电影", "看了有点失望"):
            result = self.check_json(self.client.post(
                "/api/workshop/models/" + model["id"] + "/evaluate", data={"text": sentence}))
            self.assertIn(result["label"], ["喜欢", "失望"])
            self.assertEqual(len(result["predictions"]), 2)
            self.assertAlmostEqual(sum(p["score"] for p in result["predictions"]), 1, places=3)
            print("Test prediction:", sentence, "->", result["label"], flush=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
