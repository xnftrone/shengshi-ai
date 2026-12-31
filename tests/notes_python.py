"""Run the lesson editors with locally installed Pyodide, Chrome and Playwright."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import threading

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.preview import Preview, PreviewServer


class QuietPreview(Preview):
    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("series", nargs="?", choices=["ml", "nn", "rl", "runtime"])
    args = parser.parse_args()
    if not (ROOT / "static/vendor/pyodide-0.27.7/pyodide.asm.wasm").is_file():
        parser.error("Run python tools/download_course_python.py --python-only first.")
    env = dict(os.environ, NODE_PATH=str(ROOT / ".local/node_modules"))
    with PreviewServer(("127.0.0.1", 0), QuietPreview) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            command = ["node", "tests/notes_python.cjs", str(server.server_port)]
            if args.series:
                command.append(args.series)
            subprocess.run(command, cwd=ROOT, env=env, check=True)
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
