"""Restore verified immutable resources from a v1.86.43 full, no-models, or models-only package."""
import hashlib
import json
import os
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PIN = "2355b753dc43f8cb865e32878e1a30428f133b428e7504054039c9bb31f677ac"
PIN_NO_MODELS = "939e1550c975cede722c2586c4af053ba4c572146a715476a1a4e2bada11823c"
PIN_MODELS = "825cdf1d582c42c5e2e99aaa04824f7b174e799ba91395ae2cd64e0b15bda359"

BASE_GROUPS = ("assets/", "static/courses/", "static/samples/", "static/vendor/", "runtime/")
MODEL_GROUPS = ("checkpoints/",)
GROUPS = ("assets/", "checkpoints/", "static/courses/", "static/samples/",
          "static/vendor/", "runtime/")
PREFIX = "知觉AI便携版/"
CHUNK = 1024 * 1024


def digest(handle, destination=None):
    sha = hashlib.sha256()
    while chunk := handle.read(CHUNK):
        sha.update(chunk)
        if destination is not None:
            destination.write(chunk)
    return sha.hexdigest()


def restore(open_source, target, expected):
    # Do not overwrite modified local assets or partially copied files.
    if target.exists():
        with target.open("rb") as current:
            if digest(current) != expected:
                raise SystemExit(f"Local file differs, please move it aside: {target}")
        return False
    target.parent.mkdir(exist_ok=True, parents=True)
    with open_source() as stream:
        part = NamedTemporaryFile(dir=target.parent, delete=False, suffix=".tmp")
        try:
            with part:
                if digest(stream, part) != expected:
                    raise SystemExit(f"Invalid resource in portable app: {target.name}")
            # Windows rename will not replace an existing file.
            os.rename(part.name, target)
        finally:
            Path(part.name).unlink(missing_ok=True)
    return True


def _restore_groups(files, groups, open_resource):
    copied = checked = 0
    for prefix in groups:
        entries = [(k, v) for k, v in files.items() if k.startswith(prefix)]
        print(f"Verifying {prefix} ({len(entries)} files)", flush=True)
        for name, checksum in entries:
            dest = ROOT / name
            if not dest.resolve().is_relative_to(ROOT):
                raise SystemExit("Resource points outside the project: " + name)
            copied += int(restore(lambda n=name: open_resource(n), dest, checksum))
            checked += 1
    return checked, copied


def install(manifest, open_resource, models_manifest=None):
    actual = hashlib.sha256(manifest).hexdigest()
    if actual not in (PIN, PIN_NO_MODELS) and not (actual == PIN_MODELS and models_manifest is None):
        raise SystemExit("Expected a verified v1.86.43 manifest; no files copied.")
    if actual == PIN_NO_MODELS and models_manifest is not None:
        if hashlib.sha256(models_manifest).hexdigest() != PIN_MODELS:
            raise SystemExit("Expected the verified v1.86.43 models manifest; no files copied.")
    if actual == PIN_MODELS and models_manifest is None:
        install_models(manifest, open_resource)
        return

    local_dir = ROOT / ".local"
    local_dir.mkdir(exist_ok=True)
    base_stamp = local_dir / "resources.ok"
    models_stamp = local_dir / "models.ok"

    if actual == PIN:
        files = json.loads(manifest)["files"]
        base_stamp.unlink(missing_ok=True)
        models_stamp.unlink(missing_ok=True)
        checked, copied = _restore_groups(files, GROUPS, open_resource)
        base_stamp.write_text(PIN + "\n", encoding="ascii")
        models_stamp.write_text(PIN + "\n", encoding="ascii")
        print(f"OK: {checked} resources verified (with models); {copied} copied. Run dev.cmd.")
        return

    files = json.loads(manifest)["files"]
    base_stamp.unlink(missing_ok=True)
    checked, copied = _restore_groups(files, BASE_GROUPS, open_resource)
    base_stamp.write_text(PIN_NO_MODELS + "\n", encoding="ascii")
    if models_manifest is not None:
        m_checked, m_copied = install_models(models_manifest, open_resource, quiet=True)
        checked += m_checked
        copied += m_copied
        print(f"OK: {checked} resources verified (with models); {copied} copied. Run dev.cmd.")
    else:
        print(
            f"OK: {checked} resources verified (no-models); {copied} copied. "
            "Run dev.cmd, or import shengshi-ai-models-v1.86.43.zip to enable local models."
        )


def install_models(models_manifest, open_resource, *, quiet=False):
    actual = hashlib.sha256(models_manifest).hexdigest()
    if actual != PIN_MODELS:
        raise SystemExit("Expected the verified v1.86.43 models manifest; no files copied.")
    files = json.loads(models_manifest)["files"]
    local_dir = ROOT / ".local"
    local_dir.mkdir(exist_ok=True)
    models_stamp = local_dir / "models.ok"
    models_stamp.unlink(missing_ok=True)
    checked, copied = _restore_groups(files, MODEL_GROUPS, open_resource)
    models_stamp.write_text(PIN_MODELS + "\n", encoding="ascii")
    if not quiet:
        if (local_dir / "resources.ok").is_file():
            print(f"OK: {checked} model resources verified; {copied} copied. Run dev.cmd.")
        else:
            print(
                f"OK: {checked} model resources verified; {copied} copied. "
                "Import the no-models package before running dev.cmd."
            )
    return checked, copied


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Specify a v1.86.43 full, no-models, or models ZIP, or an extracted directory.")
    source = Path(sys.argv[1]).resolve()
    if source == ROOT or source in ROOT.parents or ROOT in source.parents:
        raise SystemExit("Use separate locations for the source and the checkout.")
    if source.is_dir():
        def open_resource(name):
            path = (source / name).resolve()
            if not path.is_relative_to(source):
                raise SystemExit("Resource points outside the portable app: " + name)
            return path.open("rb")

        manifest_file = source / "manifest.json"
        models_file = source / "models-manifest.json"
        if manifest_file.is_file():
            models_bytes = models_file.read_bytes() if models_file.is_file() else None
            install(manifest_file.read_bytes(), open_resource, models_manifest=models_bytes)
        elif models_file.is_file():
            install_models(models_file.read_bytes(), open_resource)
        else:
            raise SystemExit("Missing manifest.json or models-manifest.json in directory.")
    else:
        # Read only members listed in a pinned manifest. No extractall or app code.
        with ZipFile(source) as archive:
            names = set(archive.namelist())
            has_manifest = (PREFIX + "manifest.json") in names
            has_models = (PREFIX + "models-manifest.json") in names
            if has_manifest:
                models_bytes = archive.read(PREFIX + "models-manifest.json") if has_models else None
                install(
                    archive.read(PREFIX + "manifest.json"),
                    lambda name: archive.open(PREFIX + name),
                    models_manifest=models_bytes,
                )
            elif has_models:
                install_models(
                    archive.read(PREFIX + "models-manifest.json"),
                    lambda name: archive.open(PREFIX + name),
                )
            else:
                raise SystemExit("Expected a verified v1.86.43 manifest; no files copied.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, BadZipFile, KeyError) as exc:
        raise SystemExit(f"Cannot import the v1.86.43 package: {exc}")
