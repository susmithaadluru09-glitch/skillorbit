"""Run the whole backend suite, shared between a few processes so it finishes sooner. Every test still runs."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
# Leaves room for the rest of the computer.
WORKERS = max(1, min(5, (os.cpu_count() or 2) - 2))


def main() -> int:
    runs = []
    for i in range(1, WORKERS + 1):
        env = {**os.environ, "SKILLORBIT_TEST_SHARD": f"{i}/{WORKERS}", "OMP_NUM_THREADS": "1"}
        command = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-W", "ignore"]
        runs.append(subprocess.Popen(command, cwd=BACKEND, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True))
    failed = False
    for run in runs:
        output, _ = run.communicate()
        failed |= run.returncode != 0
        print(output if run.returncode else output.strip().splitlines()[-1])
    print("FAILED" if failed else "All backend tests passed")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
