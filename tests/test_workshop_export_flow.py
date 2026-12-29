"""Round-trip workshop downloads and shares using disposable projects and tiny ONNX graphs."""
import io
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import numpy as np
import onnx
from onnx import TensorProto, helper
import onnxruntime as ort
from fastapi.testclient import TestClient

if __package__:
    from .test_training_flow import picture, sound, save_graph
else:
    from test_training_flow import picture, sound, save_graph

ROOT = Path(__file__).resolve().parents[1]


class WorkshopExportFlow(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        with patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=str(self.root))), \
                patch.object(sys, "path", [str(ROOT), *sys.path]):
            from app import main, tabular, workshop, workshop_export, workshop_learning
        self.work, self.export, self.tables = workshop, workshop_export, tabular
        self.learn = workshop_learning
        self.enterContext(patch.object(workshop, "DATA_ROOT", self.root))
        self.enterContext(patch.object(workshop, "WORK_ROOT", self.root / "workshops"))
        self.client = self.enterContext(TestClient(main.app))

    def download(self, model, fmt, error=None):
        url = f"/api/workshop/models/{model['id']}/export"
        response = self.client.get(url, params={"format": fmt})
        if error:
            self.assertIn(response.status_code, [400, 404])
            self.assertRegex(response.json()["detail"], error)
            return
        self.assertEqual(response.status_code, 200)
        suffix = "zip" if fmt == "bundle" else fmt
        self.assertIn(f'.{suffix}"', response.headers["content-disposition"])
        return response.content

    def run_bundle(self, model, sample):
        folder = self.root / model["id"]
        with zipfile.ZipFile(io.BytesIO(self.download(model, "bundle"))) as z:
            self.assertEqual(json.loads(z.read("labels.json")), model["labels"])
            self.assertEqual(json.loads(z.read("student-model.json")), model)
            self.assertIsNone(z.testzip())
            z.extractall(folder)
        if isinstance(sample, bytes):
            path = self.root / ("sample.wav" if model["kind"] == "voice" else "sample.png")
            path.write_bytes(sample)
            sample = str(path)
        # Run the actual standalone script from outside the extracted folder.
        output = subprocess.check_output([sys.executable, "-B", str(folder / "predict.py"), sample],
                                         cwd=self.root, env=dict(os.environ, PYTHONIOENCODING="ascii"),
                                         timeout=40)
        return json.loads(output)

    def roundtrip(self, kind, samples):
        w = self.work
        project = w.create_dataset("导出练习", kind)["id"]
        for label, sample in samples:
            options = {"text": sample} if kind == "sentiment" else {"content": sample}
            w.add_sample(project, label, **options)
        model = w.train_dataset(project, {"epochs": 4})
        self.assertEqual(json.loads(self.download(model, "json")), model)
        network = onnx.load_model_from_string(self.download(model, "onnx"))
        onnx.checker.check_model(network)
        metadata = {item.key: item.value for item in network.metadata_props}
        self.assertEqual(json.loads(metadata["labels"]), model["labels"])
        expected = w.evaluate(model["id"], **options)
        actual = self.run_bundle(model, sample)
        for row in expected["predictions"]:
            self.assertAlmostEqual(actual[row["label"]], row["score"], delta=0.00006)
        return model

    def test_text_share_is_bound_to_snapshot_until_deleted(self):
        model = self.roundtrip("sentiment", [("晴天", "太阳明亮"), ("雨天", "出门带伞")])
        project = model["project_id"]
        token = self.work.deploy(model["id"])["token"]
        url = "/api/workshop/share/" + token
        before = self.client.post(url + "/evaluate", data={"text": "阳光"}).json()
        self.assertEqual(before["model_id"], model["id"])
        self.work.add_sample(project, "晴天", text="阳光")
        self.assertFalse(self.work.project_detail(project)["model_current"])
        new = self.work.train_dataset(project, {"epochs": 3})
        self.assertNotEqual(new["id"], model["id"])
        self.assertEqual(self.client.post(url + "/evaluate", data={"text": "阳光"}).json(), before)
        self.assertNotIn("weights", self.client.get(url).json())
        self.work.delete_project(project)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.download(model, "json", "找不到")
        self.download(new, "bundle", "找不到")

    def test_voice_bundle_uses_same_features(self):
        self.roundtrip("voice", [("低音", sound(420)), ("高音", sound(1600))])

    def test_legacy_model_retains_json_export(self):
        project = self.work.create_dataset("旧版", "sentiment")["id"]
        model = {"id": "aa0011223344", "kind": "sentiment", "counts": {"甲": {}, "乙": {}}}
        path = self.work.WORK_ROOT / project / f"model-{model['id']}.json"
        path.write_text(json.dumps(model), encoding="utf-8")
        self.assertEqual(json.loads(self.download(model, "json"))["labels"], ["甲", "乙"])
        for fmt in ("onnx", "bundle"):
            self.download(model, fmt, "重新训练")

    def test_image_export_with_shared_feature_name_and_opset_18(self):
        # A backbone may itself use "features" as its output name.
        path = self.root / "image.onnx"
        graph = helper.make_graph([
            helper.make_node("GlobalAveragePool", ["input"], ["pool"]),
            helper.make_node("Flatten", ["pool"], ["features"])], "fixture",
            [helper.make_tensor_value_info("input", TensorProto.FLOAT, [1, 3, 224, 224])],
            [helper.make_tensor_value_info("features", TensorProto.FLOAT, [1, 3])])
        onnx.save(helper.make_model(graph, opset_imports=[helper.make_opsetid("", 18)], ir_version=9), path)
        self.learn.image_session.cache_clear()
        self.addCleanup(self.learn.image_session.cache_clear)
        with patch.dict(self.learn.FEATURE_MODELS, {"mobilenet": path}):
            model = self.roundtrip("image", [("红", picture("red")), ("蓝", picture("blue"))])
            path.unlink()
            self.download(model, "onnx", "特征模型")
            path.write_bytes(b"")
            self.download(model, "bundle", "特征模型")

    def test_bge_export_uses_named_cls_output_and_requires_tokenizer(self):
        # Place another output first to check parity with workshop_text.bge_feature.
        outputs = {"pooler_output": [[1, 0]], "last_hidden_state": [[[3, 4], [1, 0]]]}
        inputs = ("input_ids", "attention_mask", "token_type_ids")
        graph = helper.make_graph([
            helper.make_node("Constant", [], [name],
                             value=onnx.numpy_helper.from_array(np.array(values, dtype=np.float32)))
            for name, values in outputs.items()], "fixture",
            [helper.make_tensor_value_info(name, TensorProto.INT64, [1, 2]) for name in inputs],
            [helper.make_tensor_value_info(name, TensorProto.FLOAT, np.shape(values))
             for name, values in outputs.items()])
        onnx.save(helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=8),
                  self.root / "model.onnx")
        model = {"kind": "sentiment", "algorithm": "bge-small-zh-v1.5-linear-v2",
                 "text_backbone": "bge-small-zh-v1.5", "weights": [[1, 0], [0, 1]],
                 "bias": [0, 0], "labels": ["甲", "乙"]}
        with patch.object(self.export, "model_directory", return_value=self.root):
            content, _ = self.export.export_onnx(model)
            options = ort.SessionOptions()
            options.intra_op_num_threads = 1
            options.log_severity_level = 3  # pooler_output is intentionally unused by the head.
            session = ort.InferenceSession(content, sess_options=options, providers=["CPUExecutionProvider"])
            scores = session.run(None, {name: np.ones((1, 2), dtype=np.int64) for name in inputs})
            np.testing.assert_allclose(scores[0][0], self.learn.softmax([3, 4]), atol=1e-6)
            with self.assertRaisesRegex(ValueError, "tokenizer.json"):
                self.export.export_bundle(model)

    def test_detector_downloads_and_missing_artifacts(self):
        project = self.work.create_dataset("检测", "detection")["id"]
        folder = self.work.WORK_ROOT / project
        model = {"id": "abcdef012345", "kind": "detection", "labels": ["图书"], "settings": {"image_size": 320}}
        (folder / f"model-{model['id']}.json").write_text(json.dumps(model), encoding="utf-8")
        artifacts = folder / f"detector-{model['id']}"
        artifacts.mkdir()
        tensor = helper.make_tensor("box", TensorProto.FLOAT, [1, 5, 1], [160, 160, 80, 80, .9])
        save_graph(artifacts / "model.onnx", helper.make_node("Constant", [], ["Y"], value=tensor),
                   320, [1, 5, 1])
        (artifacts / "best.pt").write_bytes(b"fixture")
        self.assertEqual(self.download(model, "pt"), b"fixture")
        self.assertEqual(self.download(model, "onnx"), (artifacts / "model.onnx").read_bytes())
        result = self.run_bundle(model, picture("white"))
        self.assertEqual(result[0]["label"], "图书")
        self.assertEqual(result[0]["box"], [24, 24, 40, 40])
        (artifacts / "model.onnx").unlink()
        (artifacts / "best.pt").unlink()
        for fmt in ("onnx", "bundle", "pt"):
            self.download(model, fmt, "检测模型")

    def test_table_export_excludes_private_fields_and_preserves_prediction(self):
        t = self.tables
        table = t.example("classification")
        source = t.create_dataset("分类")["id"]
        t.save_table(source, table)
        project = t.create_project(source, "分享")["dataset"]["id"]
        model = t.train(project, {"task": "classification", "target": table["columns"][-1],
                                  "features": table["columns"][:-1], "algorithm": "linear"})
        key = model["id"]
        route = "/api/tabular/models/" + key
        token = self.client.post(route + "/deploy").json()["path"].split("#")[-1]
        share = "/api/tabular/share/" + token
        row = dict(zip(table["columns"], table["rows"][0]))
        expected = self.client.post(share, json={"rows": [row]}).json()["results"][0]["value"]
        with zipfile.ZipFile(io.BytesIO(self.client.get(route + "/export").content)) as z:
            info = json.loads(z.read("model-info.json"))
            self.assertNotIn("share_token", info)
            self.assertNotIn("examples", info["training_metrics"])
            z.extractall(self.root)
        module = runpy.run_path(str(self.root / "predict.py"))
        self.assertEqual(module["predict"]([row]), [expected])
        t.remove("projects", project)
        self.assertIn(self.client.get(share).status_code, [400, 404])


if __name__ == "__main__":
    unittest.main()
