"""Split the verified v1.86.43 Windows portable ZIP into no-models and models-only archives."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

PREFIX = "知觉AI便携版/"
SOURCE_MANIFEST_PIN = "2355b753dc43f8cb865e32878e1a30428f133b428e7504054039c9bb31f677ac"
NO_MODELS_NAME = "shengshi-ai-portable-v1.86.43-windows-x64-no-models.zip"
MODELS_NAME = "shengshi-ai-models-v1.86.43.zip"
CHUNK = 1024 * 1024


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(CHUNK):
            h.update(chunk)
    return h.hexdigest()


def copy_verified(src_zip: ZipFile, dst_zip: ZipFile, member: str, expected_sha: str) -> int:
    src_info = src_zip.getinfo(member)
    dst_info = ZipInfo(filename=src_info.filename, date_time=src_info.date_time)
    dst_info.compress_type = ZIP_DEFLATED
    dst_info.external_attr = src_info.external_attr
    h = hashlib.sha256()
    total = 0
    with src_zip.open(src_info, "r") as reader, dst_zip.open(dst_info, "w") as writer:
        while chunk := reader.read(CHUNK):
            h.update(chunk)
            writer.write(chunk)
            total += len(chunk)
    actual = h.hexdigest()
    if actual != expected_sha:
        raise SystemExit(f"Checksum mismatch for {member}: expected {expected_sha}, got {actual}")
    return total


def write_bytes(dst_zip: ZipFile, filename: str, data: bytes, date_time) -> None:
    info = ZipInfo(filename=filename, date_time=date_time)
    info.compress_type = ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    dst_zip.writestr(info, data)


def split_release(source_zip: Path, output_dir: Path) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    no_models_path = output_dir / NO_MODELS_NAME
    models_path = output_dir / MODELS_NAME
    no_models_tmp = no_models_path.with_suffix(".zip.tmp")
    models_tmp = models_path.with_suffix(".zip.tmp")

    with ZipFile(source_zip, "r") as src:
        manifest_info = src.getinfo(PREFIX + "manifest.json")
        manifest_raw = src.read(manifest_info)
        if hashlib.sha256(manifest_raw).hexdigest() != SOURCE_MANIFEST_PIN:
            raise SystemExit("Input ZIP does not match the pinned v1.86.43 manifest.")
        source_manifest = json.loads(manifest_raw.decode("utf-8"))
        all_files = source_manifest["files"]

        no_models_files = {k: v for k, v in all_files.items() if not k.startswith("checkpoints/")}
        models_files = {k: v for k, v in all_files.items() if k.startswith("checkpoints/")}

        no_models_manifest = {
            "python": source_manifest["python"],
            "runtime_source": source_manifest["runtime_source"],
            "business_data_included": source_manifest.get("business_data_included", False),
            "models_included": False,
            "variant": "no-models",
            "source_manifest_sha256": SOURCE_MANIFEST_PIN,
            "runtime_zip_sha256": source_manifest["runtime_zip_sha256"],
            "dependencies": source_manifest["dependencies"],
            "files": no_models_files,
        }
        models_manifest = {
            "variant": "models-only",
            "models_included": True,
            "source_manifest_sha256": SOURCE_MANIFEST_PIN,
            "files": models_files,
        }
        no_models_manifest_bytes = json.dumps(
            no_models_manifest, ensure_ascii=False, indent=2
        ).encode("utf-8")
        models_manifest_bytes = json.dumps(
            models_manifest, ensure_ascii=False, indent=2
        ).encode("utf-8")

        try:
            print(f"Building {NO_MODELS_NAME} ({len(no_models_files)} files)...", flush=True)
            with ZipFile(no_models_tmp, "w", compression=ZIP_DEFLATED, compresslevel=6) as dst:
                for rel, digest in no_models_files.items():
                    copy_verified(src, dst, PREFIX + rel, digest)
                write_bytes(dst, PREFIX + "manifest.json", no_models_manifest_bytes, manifest_info.date_time)

            print(f"Building {MODELS_NAME} ({len(models_files)} files)...", flush=True)
            with ZipFile(models_tmp, "w", compression=ZIP_DEFLATED, compresslevel=6) as dst:
                for rel, digest in models_files.items():
                    copy_verified(src, dst, PREFIX + rel, digest)
                write_bytes(dst, PREFIX + "models-manifest.json", models_manifest_bytes, manifest_info.date_time)

            no_models_tmp.replace(no_models_path)
            models_tmp.replace(models_path)
        finally:
            no_models_tmp.unlink(missing_ok=True)
            models_tmp.unlink(missing_ok=True)

    return {
        "no_models": {
            "path": str(no_models_path),
            "files": len(no_models_files),
            "bytes": no_models_path.stat().st_size,
            "mb": round(no_models_path.stat().st_size / 1024 ** 2, 2),
            "sha256": sha256_file(no_models_path),
            "manifest_sha256": hashlib.sha256(no_models_manifest_bytes).hexdigest(),
        },
        "models": {
            "path": str(models_path),
            "files": len(models_files),
            "bytes": models_path.stat().st_size,
            "mb": round(models_path.stat().st_size / 1024 ** 2, 2),
            "sha256": sha256_file(models_path),
            "manifest_sha256": hashlib.sha256(models_manifest_bytes).hexdigest(),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source_zip", type=Path, help="Original v1.86.43 portable ZIP")
    parser.add_argument("--output-dir", type=Path, default=Path("dist"), help="Output directory")
    args = parser.parse_args()
    summary = split_release(args.source_zip.resolve(), args.output_dir.resolve())
    print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
