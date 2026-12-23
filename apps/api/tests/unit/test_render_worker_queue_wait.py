"""
The render worker must be able to sit idle without raising.

It waits for work in BLPOP. redis-py 8 gave every client a default read timeout
of 5 seconds, the same length as that wait, so an idle worker raised
TimeoutError on every pass, logged it as an error and slept for a second before
listening again.

The worker lives outside the api package, so it is imported by path.
"""
import importlib.util
import pathlib
import sys

import pytest

WORKER_PATH = (
    pathlib.Path(__file__).resolve().parents[3] / "worker" / "render_worker.py"
)


def test_the_read_timeout_never_cuts_off_an_idle_wait():
    if not WORKER_PATH.is_file():
        pytest.skip(f"render worker not present at {WORKER_PATH}")
    spec = importlib.util.spec_from_file_location(
        f"_render_worker_under_test_{len(sys.modules)}", WORKER_PATH
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    try:
        # Read it from a built connection, not from the arguments: a default
        # the client library adds only shows up there.
        timeout = worker.r.connection_pool.make_connection().socket_timeout
        assert timeout is None or timeout > worker.RENDER_QUEUE_WAIT_SECONDS
    finally:
        worker._stop_beating.set()
