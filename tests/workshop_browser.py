"""Run workshop browser tests against a loopback API with disposable storage."""
import asyncio
import os
from pathlib import Path
import socket
import sys
import tempfile

import uvicorn

ROOT = Path(__file__).resolve().parents[1]


async def run():
    sys.path.insert(0, str(ROOT))
    env = os.environ.copy()
    env["NODE_PATH"] = os.pathsep.join(filter(None, [
        str(ROOT / ".local" / "node_modules"), env.get("NODE_PATH")]))
    # app.workshop reads the data directory at import time.
    config = uvicorn.Config("app.main:app", access_log=False, log_level="warning")
    server = uvicorn.Server(config)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = "http://127.0.0.1:" + str(sock.getsockname()[1])
        serving = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            while not server.started:
                if serving.done():
                    await serving
                    raise RuntimeError("Workshop server did not start")
                await asyncio.sleep(0.02)
            tests = sys.argv[1:] or [
                "tests/dataset_flow.cjs", "tests/workshop_flow.cjs",
                "tests/tabular_flow.cjs", "tests/workshop_share_flow.cjs",
            ]
            process = await asyncio.create_subprocess_exec(
                "node", "tests/workshop_browser.cjs", url, *tests, cwd=ROOT, env=env)
            if await process.wait():
                raise SystemExit(1)
        finally:
            server.should_exit = True
            await serving


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        os.environ["ZHIJUE_DATA_DIR"] = work
        asyncio.run(run())
