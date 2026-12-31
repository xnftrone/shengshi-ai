"""File publication shared by workshop records and immutable snapshots."""
import json
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from uuid import uuid4

_replace_lock = Lock()


def atomic_bytes(path, data):
    # Keep staging files beside the target, on the same volume. Windows needs
    # the handle closed before replace, including when cleaning up a failed write.
    stream = NamedTemporaryFile(dir=path.parent, suffix='.tmp', delete=False)
    temporary = Path(stream.name)
    try:
        with stream:
            stream.write(data)
        # Concurrent replacements of one Windows destination can fail with
        # ERROR_ACCESS_DENIED. Only serialize the rename, not the file writes.
        with _replace_lock:
            temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def atomic_json(path, value, indent=None):
    data = json.dumps(value, ensure_ascii=False, allow_nan=False, indent=indent)
    atomic_bytes(path, data.encode('utf-8'))


def read_record(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        raise ValueError('无法读取这份记录，请检查数据文件。') from exc
    if not isinstance(value, dict):
        raise ValueError('这份记录的格式无效，请检查数据文件。')
    return value


@contextmanager
def staged_removal(*paths):
    """Hide the sample until its revision is committed, retaining a rollback copy."""
    staged = []
    try:
        for path in paths:
            temporary = path.with_name(uuid4().hex + '.tmp')
            path.rename(temporary)
            staged.append((path, temporary))
        yield
    except Exception:
        for path, temporary in reversed(staged):
            temporary.rename(path)
        raise
    for _, temporary in staged:
        temporary.unlink()
