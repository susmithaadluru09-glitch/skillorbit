"""Lets several test processes share the suite: SKILLORBIT_TEST_SHARD=2/4 runs every fourth test."""

import os

# Tests never use a real Gemini key, even when backend/.env has one.
os.environ["SKILLORBIT_ENV_FILE"] = os.devnull
os.environ.pop("SKILLORBIT_GEMINI_KEY", None)


def pytest_collection_modifyitems(config, items):
    shard = os.getenv("SKILLORBIT_TEST_SHARD")
    if not shard:
        return
    index, total = (int(n) for n in shard.split("/"))
    config.hook.pytest_deselected(items=[t for i, t in enumerate(items) if i % total != index - 1])
    items[:] = [t for i, t in enumerate(items) if i % total == index - 1]
