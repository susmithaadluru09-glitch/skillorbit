"""Run the browser tests at the same time, each against its own throwaway database.

Your real backend/skillorbit.db is never opened, and nothing needs to be running first.
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = [["test_e2e.py", "--part=desktop"], ["test_e2e.py", "--part=widths"], ["test_keyboard.py"]]


def free_ports(count: int) -> list[int]:
    """Hold every port open until all are chosen, so none is handed out twice."""
    held = [socket.socket() for _ in range(count)]
    try:
        for s in held:
            s.bind(("127.0.0.1", 0))
        return [s.getsockname()[1] for s in held]
    finally:
        for s in held:
            s.close()


def wait_for(url: str, servers: list[subprocess.Popen], log: Path, seconds: int = 40) -> None:
    deadline = time.time() + seconds
    while True:
        try:
            urllib.request.urlopen(url, timeout=3).read()
            return
        except OSError:
            stopped = next((s for s in servers if s.poll() is not None), None)
            if stopped:
                raise RuntimeError(f"A server stopped early:\n{log.read_text(errors='replace')[-2000:]}")
            if time.time() > deadline:
                raise RuntimeError(f"{url} did not start")
            time.sleep(0.3)


def main() -> int:
    node = shutil.which("node")
    vite = ROOT / "frontend" / "node_modules" / "vite" / "bin" / "vite.js"
    if not node or not vite.exists():
        raise SystemExit("Run `npm install` in frontend/ first.")
    if not (ROOT / "frontend" / "dist" / "index.html").exists():
        raise SystemExit("Run `npm run build` in frontend/ first.")

    servers: list[subprocess.Popen] = []
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        log = Path(tmp) / "servers.log"
        output = log.open("a")
        try:
            runs = []
            ports = free_ports(2 * len(TESTS))
            for test in TESTS:
                api, web = ports.pop(), ports.pop()
                env = {
                    **os.environ,
                    "SKILLORBIT_GEMINI_KEY": "",
                    "SKILLORBIT_ENV_FILE": os.devnull,  # Never spend a real Gemini key on tests.
                    "SKILLORBIT_DB_PATH": str(Path(tmp) / f"{api}.db"),
                    "SKILLORBIT_API_URL": f"http://127.0.0.1:{api}",
                    "SKILLORBIT_APP_URL": f"http://127.0.0.1:{web}",
                }
                # Vite stops when stdin closes, so it gets a pipe that lives as long as this script.
                quiet = {"stdin": subprocess.PIPE, "stdout": output, "stderr": subprocess.STDOUT, "env": env}
                servers.append(subprocess.Popen(
                    [sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(api)], cwd=ROOT / "backend", **quiet))
                servers.append(subprocess.Popen(
                    [node, str(vite), "preview", "--bypass-lock", "--port", str(web), "--strictPort", "--host", "127.0.0.1"], cwd=ROOT / "frontend", **quiet))
                runs.append((test, env, web))
            for _, _, web in runs:
                wait_for(f"http://127.0.0.1:{web}/api/public/cohort", servers, log)
            tests = [(" ".join(t), subprocess.Popen([sys.executable, str(ROOT / "tests" / t[0]), *t[1:]], env=env)) for t, env, _ in runs]
            failed = [n for n, p in tests if p.wait() != 0]
        finally:
            for s in servers:
                s.terminate()
            for s in servers:
                s.wait()
            output.close()
    print("FAILED: " + ", ".join(failed) if failed else "All browser tests passed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
