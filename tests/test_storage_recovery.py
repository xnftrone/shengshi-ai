"""Exercise interrupted writes and damaged records in an isolated data directory."""
import io
import json
import os
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image


def fail_replace(filename):
    replace = Path.replace

    def interrupted(path, target):
        if target.name == filename:
            raise OSError("simulated disk failure")
        return replace(path, target)

    return patch.object(Path, "replace", interrupted)


class StorageRecoveryTest(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        directory = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(patch("os.environ", dict(os.environ, ZHIJUE_DATA_DIR=str(directory))))
        stack.enter_context(patch.object(sys, "path", [str(Path(__file__).resolve().parents[1]), *sys.path]))
        from app import dataset_library, detection_data, main, tabular, workshop
        self.root = directory / "workshops"
        self.root.mkdir(exist_ok=True)
        stack.enter_context(patch.object(workshop, "WORK_ROOT", self.root))
        stack.enter_context(patch.object(workshop, "DATA_ROOT", directory))
        self.work, self.tables = workshop, tabular
        self.library, self.detection = dataset_library, detection_data
        self.client = stack.enter_context(TestClient(main.app, raise_server_exceptions=False))

    def test_unpublished_table_is_not_a_version(self):
        key = self.tables.create_dataset("示例")["id"]
        url = f"/api/datasets/{key}/versions/"
        self.assertEqual(self.client.get(url + "1").status_code, 404)
        self.tables.save_table(key, {"columns": ["A", "B"], "rows": [["1", "2"]]})
        # A previous process stopped between writing the rows and publishing metadata.
        folder = self.tables.path("datasets", key)
        (folder / "v2.json").write_bytes((folder / "v1.json").read_bytes())
        self.assertEqual(self.client.get(url + "2").status_code, 404)
        self.assertEqual(self.client.get(f"/api/tabular/datasets/{key}/download?revision=2").status_code, 400)
        self.assertEqual(self.client.get(url + "1").status_code, 200)

    def test_historical_table_metadata_matches_its_rows(self):
        key = self.tables.create_dataset("示例")["id"]
        self.tables.save_table(key, {"columns": ["A", "B"], "rows": [["1", "2"]]})
        self.tables.save_table(key, {"columns": ["C", "D"], "rows": [["3", "4"], ["5", "6"]]})
        old = self.client.get(f"/api/datasets/{key}/versions/1").json()
        self.assertEqual(old["dataset"]["columns"], old["table"]["columns"])
        self.assertEqual(old["dataset"]["row_count"], old["table"]["total"])

    def test_two_writers_use_distinct_staging_files(self):
        key = self.tables.create_dataset("示例")["id"]
        meta = self.tables.read("datasets", key)
        writers = Barrier(2, timeout=5)

        def together(**kwargs):
            stage = tempfile.NamedTemporaryFile(**kwargs)
            writers.wait()
            return stage

        with patch("app.workshop_storage.NamedTemporaryFile", together), ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.tables.write, "datasets", {**meta, "name": n}) for n in ("甲", "乙")]
            for future in futures:
                future.result()
        self.assertIn(self.tables.read("datasets", key)["name"], ("甲", "乙"))
        self.assertFalse(list(self.tables.root().rglob("*.tmp")))

    def test_table_commit_failure_preserves_previous_version_and_allows_retry(self):
        key = self.tables.create_dataset("示例")["id"]
        first = {"columns": ["A", "B"], "rows": [["1", "2"]]}
        second = {"columns": ["A", "B"], "rows": [["3", "4"]]}
        self.tables.save_table(key, first)
        with fail_replace("meta.json"), self.assertRaises(OSError):
            self.tables.save_table(key, second)
        self.assertEqual(self.tables.table_data(key), first)
        folder = self.tables.path("datasets", key)
        self.assertEqual({p.name for p in folder.iterdir()}, {"meta.json", "v1.json"})
        self.tables.save_table(key, second)
        self.assertEqual(self.tables.table_data(key, 1), first)
        self.assertEqual(self.tables.table_data(key, 2), second)

    def test_broken_records_do_not_hide_unrelated_datasets_or_projects(self):
        key = self.tables.create_dataset("正常")["id"]
        project = self.tables.create_project(key, "正常")["dataset"]["id"]
        other = self.tables.create_dataset("异常")["id"]
        self.tables.create_project(other, "异常")
        (self.tables.path("datasets", other) / "meta.json").write_bytes(b"{")
        legacy = self.work.create_dataset("文本", "sentiment")["id"]
        (self.root / legacy / "model-123456789abc.json").write_bytes(b"{}")
        for url, expected in [("/api/datasets", {key, legacy}), ("/api/workshop/datasets", {project, legacy})]:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual({row["id"] for row in response.json()}, expected)
        self.assertEqual(self.client.get(f"/api/datasets/{other}").status_code, 404)

    def test_unreadable_references_block_deletion_but_not_browsing(self):
        key = self.tables.create_dataset("示例")["id"]
        project = self.tables.create_project(key, "实验")["dataset"]["id"]
        (self.tables.path("projects", project) / "meta.json").write_bytes(b"[]")
        self.assertEqual(self.client.get(f"/api/datasets/{key}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/datasets/{key}").status_code, 409)
        self.assertTrue(self.tables.exists("datasets", key))

    def test_unreadable_workshop_project_cannot_release_a_dataset(self):
        key = self.work.create_dataset("文本", "sentiment", library_only=True)["id"]
        project = self.library.create_project(key, "练习")["dataset"]["id"]
        (self.root / "projects" / project / "project.json").write_bytes(b"{")
        self.assertEqual(self.client.get(f"/api/datasets/{key}").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/datasets/{key}").status_code, 409)
        self.assertEqual(self.library.source(key)["name"], "文本")

    def test_damaged_snapshot_does_not_hide_live_data_or_valid_history(self):
        key = self.work.create_dataset("文本", "sentiment")["id"]
        self.work.add_sample(key, "正面", text="喜欢")
        self.library.save_version(key)
        self.work.add_sample(key, "正面", text="很好")
        self.library.save_version(key)
        (self.root / key / "versions" / "v1.json").write_bytes(b"{}")
        url = f"/api/datasets/{key}"
        current = self.client.get(url)
        self.assertEqual(current.status_code, 200)
        self.assertEqual([v["revision"] for v in current.json()["versions"]], [2])
        self.assertEqual(self.client.get(url + "/versions/1").status_code, 404)
        self.assertEqual(self.client.get(url + "/versions/2").status_code, 200)

    def test_missing_or_damaged_snapshot_blob_is_not_served(self):
        key = self.work.create_dataset("文本", "sentiment")["id"]
        sample = self.work.add_sample(key, "正面", text="喜欢")["sample_id"]
        self.library.save_version(key)
        blob = next((self.root / key / "blobs").iterdir())
        url = f"/api/datasets/{key}/versions/1"
        for data in (b"truncated", None):
            with self.subTest(data=data):
                if data is None:
                    blob.unlink()
                else:
                    blob.write_bytes(data)
                self.assertEqual(self.client.get(url).status_code, 404)
                self.assertEqual(self.client.get(url + "/samples/" + sample).status_code, 404)
        self.assertEqual(self.work.dataset_samples(key)["classes"][0]["samples"][0]["text"], "喜欢")

    def test_interrupted_detection_upload_and_edit_can_be_retried(self):
        key = self.work.create_dataset("检测", "detection")["id"]
        image = io.BytesIO()
        Image.new("RGB", (12, 12)).save(image, "PNG")
        with fail_replace("dataset.json"), self.assertRaises(OSError):
            self.detection.add_image(key, image.getvalue(), "1.png")
        self.assertFalse(list((self.root / key / "samples" / "images").iterdir()))
        sample = self.detection.add_image(key, image.getvalue(), "1.png")["sample_id"]
        with fail_replace("dataset.json"), self.assertRaises(OSError):
            self.detection.save_annotation(key, sample, [], "empty", 0)
        self.assertEqual(self.detection.annotation(key, sample)["annotation_revision"], 0)
        self.detection.save_annotation(key, sample, [], "empty", 0)
        self.assertEqual(self.library.source(key)["revision"], 2)
        self.assertFalse(list(self.root.rglob("*.tmp")))

    def test_interrupted_sample_add_keeps_the_original_revision_and_classes(self):
        key = self.work.create_dataset("文本", "sentiment")["id"]
        before = self.work.dataset_samples(key)
        with fail_replace("dataset.json"), self.assertRaises(OSError):
            self.work.add_sample(key, "正面", text="喜欢")
        self.assertEqual(self.work.dataset_samples(key), before)
        self.work.add_sample(key, "正面", text="喜欢")
        self.assertEqual(len(self.work.dataset_samples(key)["classes"][0]["samples"]), 1)

    def test_interrupted_sample_delete_restores_files_and_annotations(self):
        image = io.BytesIO()
        Image.new("RGB", (8, 12)).save(image, "PNG")
        for kind in ("image", "detection"):
            with self.subTest(kind=kind):
                key = self.work.create_dataset("图片", kind)["id"]
                sample = self.work.add_sample(key, "类别", content=image.getvalue())["sample_id"]
                before = self.work.dataset_samples(key)
                with fail_replace("dataset.json"), self.assertRaises(OSError):
                    self.work.remove_sample(key, sample)
                self.assertEqual(self.work.dataset_samples(key), before)
                self.work.remove_sample(key, sample)
                self.assertEqual(self.work._meta(key)["revision"], 2)
                self.assertFalse(any(p.is_file() for p in (self.root / key / "samples").rglob("*")))

    def test_interrupted_class_move_restores_original_sample(self):
        from app import course_data
        key = self.work.create_dataset("图片", "image", library_only=True)["id"]
        image = io.BytesIO()
        Image.new("RGB", (8, 12)).save(image, "PNG")
        sample = self.work.add_sample(key, "一", content=image.getvalue(), canonical=True)["sample_id"]
        self.work.update_class(key, "二", canonical=True)
        before = self.work.dataset_samples(key, canonical=True)
        with fail_replace("dataset.json"), self.assertRaises(OSError):
            course_data.move_sample(key, sample, "二")
        self.assertEqual(self.work.dataset_samples(key, canonical=True), before)
        course_data.move_sample(key, sample, "二")
        self.assertEqual(self.work.sample_path(key, sample, canonical=True).parent.name, "二")

    def test_detector_resume_recognizes_algorithm_without_rewriting_the_record(self):
        key = self.work.create_dataset("检测", "detection")["id"]
        model = {"id": "abcdef012345", "dataset_id": key, "algorithm": "yolo11n-detection-v2",
                 "labels": ["方块"], "class_ids": [0]}
        path = self.root / key / ("model-" + model["id"] + ".json")
        path.write_text(json.dumps(model), encoding="utf-8")
        self.assertEqual(self.work.get_model(model["id"])[0]["kind"], "detection")
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), model)

    def test_interrupted_detector_publication_rolls_back_only_the_new_artifacts(self):
        key = self.work.create_dataset("检测", "detection")["id"]
        project, root = self.work._project(key)
        model = {"id": "abcdef012345", "kind": "detection", "created_at": "now", "settings": {}}
        fresh = root / ("detector-" + model["id"])
        previous = root / "detector-012345678901"
        for folder in (previous, fresh):
            folder.mkdir()
            (folder / "best.pt").write_bytes(b"fixture")
        with fail_replace("project.json"), self.assertRaises(OSError):
            self.work._publish_model(project, model, root)
        self.assertFalse(fresh.exists())
        self.assertEqual((previous / "best.pt").read_bytes(), b"fixture")

    def test_interrupted_project_save_does_not_publish_a_model(self):
        key = self.work.create_dataset("文本", "sentiment")["id"]
        self.work.add_sample(key, "正面", text="喜欢")
        self.work.add_sample(key, "负面", text="讨厌")
        settings = {"epochs": 1, "validation_split": 0}
        with fail_replace("project.json"), self.assertRaises(OSError):
            self.work.train_dataset(key, settings)
        self.assertEqual(self.work.project_detail(key)["history"], [])
        self.assertFalse(list(self.root.rglob("*.tmp")))
        model = self.work.train_dataset(key, settings)
        self.assertEqual(self.work.project_detail(key)["latest_model"]["id"], model["id"])
