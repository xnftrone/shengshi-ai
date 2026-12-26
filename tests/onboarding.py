"""Check clean-clone preview and resource import with no external packages."""
import hashlib
import http.client
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import bootstrap
import preview


class Onboarding(unittest.TestCase):
    def test_preview_is_static_only(self):
        server = preview.ThreadingHTTPServer(("127.0.0.1", 0), preview.Preview)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        with patch.object(preview.Preview, "log_message"):
            for path, status in [("/", 200), ("/static/app.js?v=1", 200),
                                 ("/api/health", 503), ("/README.md", 404),
                                 ("/static/../scripts/preview.py", 404)]:
                with self.subTest(path=path):
                    conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                    try:
                        conn.request("GET", path, headers={"Connection": "close"})
                        res = conn.getresponse()
                        self.assertEqual(res.status, status)
                        body = res.read()
                        if path == "/":
                            self.assertIn("静态预览", body.decode())
                    finally:
                        conn.close()

    def test_import_only_pinned_resources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "checkout"
            source = Path(tmp) / "原版.zip"
            name = "assets/example.txt"
            sha = hashlib.sha256(b"example").hexdigest()
            manifest = json.dumps({"files": {name: sha, "app/main.py": sha}}).encode()
            with ZipFile(source, "w") as z:
                for key, data in [("manifest.json", manifest), (name, b"example"),
                                  ("app/main.py", b"example"), ("data/private", b"private")]:
                    z.writestr("知觉AI便携版/" + key, data)
            with patch.object(bootstrap, "ROOT", root), patch.object(sys, "argv", ["setup", str(source)]):
                with self.assertRaisesRegex(SystemExit, "manifest"):
                    bootstrap.main()
                self.assertFalse(root.exists())
                root.mkdir()
                with patch.object(bootstrap, "PIN", hashlib.sha256(manifest).hexdigest()):
                    bootstrap.main()
                    self.assertEqual((root / name).read_bytes(), b"example")
                    self.assertFalse((root / "app").exists())
                    self.assertFalse((root / "data").exists())
                    (root / name).write_bytes(b"local")
                    with self.assertRaisesRegex(SystemExit, "differs"):
                        bootstrap.main()
                    self.assertEqual((root / name).read_bytes(), b"local")
                    self.assertFalse((root / ".local/resources.ok").exists())

    def test_import_split_no_models_and_models_overlay(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "checkout"
            root.mkdir()
            no_models_zip = Path(tmp) / "no-models.zip"
            models_zip = Path(tmp) / "models.zip"
            asset_name = "assets/example.txt"
            model_name = "checkpoints/demo.onnx"
            sha_a = hashlib.sha256(b"asset").hexdigest()
            sha_m = hashlib.sha256(b"model").hexdigest()
            no_models_manifest = json.dumps({
                "variant": "no-models",
                "files": {asset_name: sha_a, "app/main.py": sha_a},
            }).encode()
            models_manifest = json.dumps({
                "variant": "models-only",
                "files": {model_name: sha_m},
            }).encode()
            with ZipFile(no_models_zip, "w") as z:
                z.writestr("知觉AI便携版/manifest.json", no_models_manifest)
                z.writestr("知觉AI便携版/" + asset_name, b"asset")
                z.writestr("知觉AI便携版/app/main.py", b"asset")
            with ZipFile(models_zip, "w") as z:
                z.writestr("知觉AI便携版/models-manifest.json", models_manifest)
                z.writestr("知觉AI便携版/" + model_name, b"model")

            pin_nm = hashlib.sha256(no_models_manifest).hexdigest()
            pin_m = hashlib.sha256(models_manifest).hexdigest()
            with patch.object(bootstrap, "ROOT", root), \
                 patch.object(bootstrap, "PIN_NO_MODELS", pin_nm), \
                 patch.object(bootstrap, "PIN_MODELS", pin_m):
                with patch.object(sys, "argv", ["setup", str(no_models_zip)]):
                    bootstrap.main()
                self.assertEqual((root / asset_name).read_bytes(), b"asset")
                self.assertFalse((root / "app").exists())
                self.assertFalse((root / model_name).exists())
                self.assertTrue((root / ".local/resources.ok").is_file())
                self.assertFalse((root / ".local/models.ok").is_file())

                with patch.object(sys, "argv", ["setup", str(models_zip)]):
                    bootstrap.main()
                self.assertEqual((root / model_name).read_bytes(), b"model")
                self.assertTrue((root / ".local/resources.ok").is_file())
                self.assertTrue((root / ".local/models.ok").is_file())

    def test_import_models_alone_does_not_mark_runtime_ready(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "checkout"
            root.mkdir()
            models_zip = Path(tmp) / "models.zip"
            model_name = "checkpoints/demo.onnx"
            sha_m = hashlib.sha256(b"model").hexdigest()
            models_manifest = json.dumps({"files": {model_name: sha_m}}).encode()
            with ZipFile(models_zip, "w") as z:
                z.writestr("知觉AI便携版/models-manifest.json", models_manifest)
                z.writestr("知觉AI便携版/" + model_name, b"model")
            pin_m = hashlib.sha256(models_manifest).hexdigest()
            with patch.object(bootstrap, "ROOT", root), \
                 patch.object(bootstrap, "PIN_MODELS", pin_m), \
                 patch.object(sys, "argv", ["setup", str(models_zip)]):
                bootstrap.main()
            self.assertEqual((root / model_name).read_bytes(), b"model")
            self.assertFalse((root / ".local/resources.ok").is_file())
            self.assertTrue((root / ".local/models.ok").is_file())

    def test_import_combined_extracted_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "checkout"
            root.mkdir()
            src = Path(tmp) / "知觉AI便携版"
            (src / "assets").mkdir(parents=True)
            (src / "checkpoints").mkdir(parents=True)
            (src / "assets/a.txt").write_bytes(b"a")
            (src / "checkpoints/m.onnx").write_bytes(b"m")
            no_models_manifest = json.dumps({
                "files": {"assets/a.txt": hashlib.sha256(b"a").hexdigest()}
            }).encode()
            models_manifest = json.dumps({
                "files": {"checkpoints/m.onnx": hashlib.sha256(b"m").hexdigest()}
            }).encode()
            (src / "manifest.json").write_bytes(no_models_manifest)
            (src / "models-manifest.json").write_bytes(models_manifest)
            with patch.object(bootstrap, "ROOT", root), \
                 patch.object(bootstrap, "PIN_NO_MODELS", hashlib.sha256(no_models_manifest).hexdigest()), \
                 patch.object(bootstrap, "PIN_MODELS", hashlib.sha256(models_manifest).hexdigest()), \
                 patch.object(sys, "argv", ["setup", str(src)]):
                bootstrap.main()
            self.assertEqual((root / "assets/a.txt").read_bytes(), b"a")
            self.assertEqual((root / "checkpoints/m.onnx").read_bytes(), b"m")
            self.assertTrue((root / ".local/resources.ok").is_file())
            self.assertTrue((root / ".local/models.ok").is_file())


if __name__ == "__main__":
    unittest.main()
