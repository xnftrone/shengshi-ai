"""Exercise workshop training and prediction using temporary classroom data."""
import io
import json
import os
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np
import onnx
from onnx import TensorProto, helper
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def picture(color):
    output = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(output, format="PNG")
    return output.getvalue()


def sound(frequency):
    samples = np.sin(np.arange(4800) * (2 * np.pi * frequency / 16000))
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes((samples * 10000).astype("<i2").tobytes())
    return output.getvalue()


def save_graph(path, node, size, shape):
    # Tiny local graphs exercise real CPU sessions without pretrained weights.
    graph = helper.make_graph(
        [node], "fixture", [helper.make_tensor_value_info("X", TensorProto.FLOAT, [1, 3, size, size])],
        [helper.make_tensor_value_info("Y", TensorProto.FLOAT, shape)])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)])
    model.ir_version = 9
    onnx.save(model, str(path))


class TrainingFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        with patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=folder.name)), \
                patch.object(sys, "path", [str(ROOT), *sys.path]):
            from app import detection_data, detection_training, tabular, workshop, workshop_learning
        cls.work, cls.learn, cls.tables = workshop, workshop_learning, tabular
        cls.detector, cls.boxes = detection_training, detection_data

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.enterContext(patch.object(self.work, "DATA_ROOT", self.root))
        self.enterContext(patch.object(self.work, "WORK_ROOT", self.root / "workshops"))
        self.enterContext(patch.object(self.detector, "CHECKPOINTS", self.root))

    def project(self, kind):
        return self.work.create_dataset("课堂练习", kind)["id"]

    def test_text_resume_and_retry(self):
        w = self.work
        project = self.project("sentiment")
        for label, phrase in [("甲", "清晨阳光"), ("乙", "晚上星星")]:
            for i in range(4):
                w.add_sample(project, label, text=phrase + str(i))
        events = []
        first = w.train_dataset(project, {"epochs": 4}, progress=events.append)
        self.assertEqual([e["point"]["epoch"] for e in events if e["type"] == "epoch"], list(range(5)))
        self.assertEqual(first["validation_count"], 2)
        self.assertEqual(w.evaluate(first["id"], "清晨阳光")["label"], "甲")
        w.add_sample(project, "甲", text="阳光早晨")
        self.assertFalse(w.project_detail(project)["model_current"])

        def interrupt(event):
            if event["type"] == "epoch":
                raise InterruptedError()

        with self.assertRaises(InterruptedError):
            w.train_dataset(project, {"epochs": 2}, True, interrupt)
        self.assertEqual([h["id"] for h in w.project_detail(project)["history"]], [first["id"]])
        again = w.train_dataset(project, {"epochs": 2}, True)
        self.assertEqual(again["resumed_from"], first["id"])
        for key, split in first["split_assignments"].items():
            self.assertEqual(again["split_assignments"][key], split)
        self.assertTrue(w.project_detail(project)["model_current"])
        changed = w.train_dataset(project, {"epochs": 2, "validation_split": 0}, True)
        self.assertIsNone(changed["resumed_from"])
        self.assertIsNone(changed["validation_accuracy"])

    def test_resume_keeps_small_classes_in_training(self):
        rows = [{"label": key, "sample_id": key, "text": key} for key in "xy"]
        settings = self.learn.parameters({"epochs": 2})
        first = self.learn.learn("sentiment", rows, ["x", "y"], settings)
        first.update(id="first", labels=["x", "y"])
        # This id would normally be assigned to validation by the stable hash.
        rows.append({"label": "x", "sample_id": "8", "text": "xx"})
        again = self.learn.learn("sentiment", rows, ["x", "y"], settings, first, True)
        self.assertEqual(again["training_count"], 3)
        self.assertEqual(again["validation_count"], 0)

    def test_sound_training_and_truncated_upload(self):
        project = self.project("voice")
        for freq, label in [(440, "低音"), (1760, "高音")]:
            for offset in (-5, 0, 5):
                self.work.add_sample(project, label, content=sound(freq + offset))
        trained = self.work.train_dataset(project, {"epochs": 4})
        for freq, label in [(441, "低音"), (1758, "高音")]:
            result = self.work.evaluate(trained["id"], content=sound(freq))
            self.assertEqual(result["label"], label)
            self.assertAlmostEqual(sum(row["score"] for row in result["predictions"]), 1., places=3)
        with self.assertRaisesRegex(ValueError, "有效录音"):
            self.work.evaluate(trained["id"], content=sound(440)[:444])

    def test_image_cache_recovery_and_missing_backbone(self):
        project = self.project("image")
        for color in ["red", "blue"]:
            self.work.add_sample(project, color, content=picture(color))
        graph = self.root / "features.onnx"
        save_graph(graph, helper.make_node("ReduceMean", ["X"], ["Y"], axes=[2, 3], keepdims=0),
                   224, [1, 3])
        with patch.dict(self.learn.FEATURE_MODELS, {"mobilenet": graph}):
            self.learn.image_session.cache_clear()
            self.addCleanup(self.learn.image_session.cache_clear)
            model = self.work.train_dataset(project, {"epochs": 3})
            self.assertEqual(self.work.evaluate(model["id"], content=picture("blue"))["label"], "blue")
            with self.assertRaisesRegex(ValueError, "有效的测试图片"):
                self.work.evaluate(model["id"], content=b"not an image")
            cache = self.work.WORK_ROOT / project / "feature-cache"
            next(cache.glob("*.npy")).write_bytes(b"truncated")
            again = self.work.train_dataset(project, {"epochs": 3}, True)
            self.assertEqual(again["resumed_from"], model["id"])
            self.learn.image_session.cache_clear()
            graph.unlink()
            with self.assertRaisesRegex(ValueError, "缺少.*图像特征模型"):
                self.work.evaluate(model["id"], content=picture("blue"))
            graph.write_bytes(b"partial")
            with self.assertRaisesRegex(ValueError, "无法加载图像特征模型"):
                self.work.evaluate(model["id"], content=picture("blue"))

    def test_detection_prepare_and_failure_cleanup(self):
        project = self.project("detection")
        self.work.update_class(project, "box")
        for red in (25, 50, 100, 150):
            sample = self.work.add_sample(project, "", content=picture((red, 0, 0)))
            box = {"class_id": 0, "x": .2, "y": .1, "width": .4, "height": .2}
            self.boxes.save_annotation(project, sample["sample_id"], [box], "labeled", 0)
        root = self.work.WORK_ROOT / project
        settings = {"epochs": 1}
        with self.assertRaisesRegex(ValueError, "缺少 YOLO"):
            self.work.train_dataset(project, settings)
        self.assertEqual(list(root.glob("detector-*")), [])

        weights = self.root / "workshop_yolo11n" / "yolo11n.pt"
        weights.parent.mkdir()
        weights.touch()  # Stop in the progress callback, before spawning a worker.
        with patch.object(self.detector.shutil, "copy2", side_effect=OSError("copy failed")):
            with self.assertRaises(OSError):
                self.work.train_dataset(project, settings)
        self.assertEqual(list(root.glob("detector-*")), [])

        def stop(event):
            self.assertEqual(event["type"], "detection_prepare")
            dataset = next(root.glob("detector-*/work/dataset"))
            self.assertEqual(len(list((dataset / "images/train").glob("*.jpg"))), 3)
            label = next((dataset / "labels/val").glob("*.txt"))
            self.assertEqual(label.read_text(), "0 0.40000000 0.20000000 0.40000000 0.20000000")
            raise InterruptedError()

        with self.assertRaises(InterruptedError):
            self.work.train_dataset(project, settings, progress=stop)
        self.assertEqual(list(root.glob("detector-*")), [])
        with patch.object(self.detector.subprocess, "Popen") as spawn:
            spawn.return_value.stdout = ["worker failed"]
            spawn.return_value.wait.return_value = 1
            with self.assertRaisesRegex(ValueError, "检测训练未完成"):
                self.work.train_dataset(project, settings)
        self.assertEqual([p.name for p in next(root.glob("detector-*")).iterdir()], ["training-error.log"])
        self.assertEqual(self.work.project_detail(project)["history"], [])

    def test_detector_resume_never_validates_on_old_training_images(self):
        w = self.work
        project = self.project("detection")
        w.update_class(project, "box")
        for red in (25, 50, 100, 150, 200):
            sample = w.add_sample(project, "", content=picture((red, 0, 0)))
            box = {"class_id": 0, "x": .2, "y": .1, "width": .4, "height": .2}
            self.boxes.save_annotation(project, sample["sample_id"], [box], "labeled", 0)
        weights = self.root / "workshop_yolo11n" / "yolo11n.pt"
        weights.parent.mkdir()
        weights.touch()
        settings = self.detector.parameters({})
        initial = self.detector.prepare(project, settings)
        (initial["artifacts"] / "best.pt").touch()
        prior = {"id": initial["id"], "dataset_id": project, "class_ids": [0], "labels": ["box"],
                 "settings": settings, "algorithm": "yolo11n-detection-v2", "revision": initial["version"]["revision"]}
        path = initial["model_root"] / ("model-" + prior["id"] + ".json")
        path.write_text(json.dumps(prior), encoding="utf-8")
        w._save_project(dict(w._project(project)[0], latest_model_id=prior["id"]))
        self.assertEqual(self.detector.prepare(project, settings, True)["resumed"], prior["id"])
        # With the only held-out image gone, all remaining images have been used for fitting.
        w.remove_sample(project, initial["val"][0]["id"])
        self.assertIsNone(self.detector.prepare(project, settings, True)["resumed"])

    def test_detection_prediction(self):
        model = {"id": "fixture", "settings": {"image_size": 320}, "labels": ["box"], "colors": ["#112233"]}
        graph = self.root / "detector-fixture" / "model.onnx"
        graph.parent.mkdir()
        tensor = helper.make_tensor("box", TensorProto.FLOAT, [1, 5, 1], [160, 160, 80, 80, .9])
        save_graph(graph, helper.make_node("Constant", [], ["Y"], value=tensor), 320, [1, 5, 1])
        result = self.detector.predict(model, self.root, picture("white"))
        self.assertEqual(result["objects"][0]["box"], [24., 24., 40., 40.])
        graph.unlink()
        with self.assertRaisesRegex(ValueError, "检测模型"):
            self.detector.predict(model, self.root, picture("white"))
        graph.write_bytes(b"partial")
        with self.assertRaisesRegex(ValueError, "检测模型"):
            self.detector.predict(model, self.root, picture("white"))

    def test_table_infers_types_on_training_rows_only(self):
        t = self.tables
        table = t.example("regression")
        cfg = {"task": "regression", "target": table["columns"][-1], "features": table["columns"][:1]}
        split = t.prepare(table, cfg)[3]
        table["rows"][split["test"][0]][0] = "单位不明"
        key = t.create_dataset("表格")["id"]
        t.save_table(key, table)
        project = t.create_project(key, "实验")["dataset"]["id"]
        trained = t.train(project, cfg)
        self.assertEqual(trained["input_fields"][0]["type"], "number")
        t.evaluate(trained["id"], "validation")
        with self.assertRaisesRegex(ValueError, "需要数值"):
            t.evaluate(trained["id"], "test")

    def test_tabular_tasks_and_staged_evaluation(self):
        t = self.tables
        for task in ["classification", "regression"]:
            table = t.example(task)
            key = t.create_dataset(task)["id"]
            t.save_table(key, table)
            project = t.create_project(key, "实验")["dataset"]["id"]
            cfg = {"task": task, "target": table["columns"][-1], "features": table["columns"][:-1]}
            row = dict(zip(table["columns"], table["rows"][0]))
            for algorithm in ["linear", "tree", "forest"]:
                with self.subTest(task=task, algorithm=algorithm):
                    m = t.train(project, dict(cfg, algorithm=algorithm, trees=5))
                    with self.assertRaisesRegex(ValueError, "先检查验证"):
                        t.evaluate(m["id"], "test")
                    checked = t.evaluate(m["id"], "validation")
                    self.assertEqual(checked["validation_metrics"]["count"], m["split_counts"]["validation"])
                    if algorithm == "linear":
                        t.evaluate(m["id"], "test")
                    else:
                        with self.assertRaisesRegex(ValueError, "独立试卷"):
                            t.evaluate(m["id"], "test")
                    prediction = t.predict(m["id"], [row])["results"][0]
                    if task == "classification":
                        self.assertIn(prediction["value"], m["labels"])
                    else:
                        self.assertTrue(np.isfinite(prediction["value"]))
            (t.path("models", m["id"]) / "model.onnx").unlink()
            with self.assertRaisesRegex(ValueError, "模型文件"):
                t.predict(m["id"], [row])
            with self.assertRaisesRegex(ValueError, "模型文件"):
                t.export(m["id"])
            (t.path("models", m["id"]) / "model.onnx").write_bytes(b"partial")
            with self.assertRaisesRegex(ValueError, "模型文件"):
                t.predict(m["id"], [row])


if __name__ == "__main__":
    unittest.main()
