"""
Optimization Task Queue
Background thread that runs the heuristic parameter estimate.

The estimate comes from ``TopologyOptimizer``, a deterministic rule that moves
one numeric parameter toward a target inside inferred bounds. No stress solver
runs, so every job is marked ``method: "heuristic"`` and ``approximation: True``
and its score is a heuristic score, not a computed stress.

A job runs in a thread of the API process that accepted it, but the next status
poll may reach any of that server's processes. Each job record is therefore also
written to Redis, when one is configured, and a process that does not know the
job reads it there. Without Redis only the process that runs a job can report it.
"""
import json
import logging
import os
import threading
import time
import uuid

import redis

from services.simulation.optimizer import TopologyOptimizer

logger = logging.getLogger(__name__)

_OPT_JOB_STORE: dict[str, dict] = {}
_OPT_JOB_LOCK = threading.Lock()
_TOTAL_GENERATIONS = 15
METHOD = "heuristic"

_JOB_KEY_PREFIX = "yantra4d:parameter-estimate:"
_JOB_TTL_SECONDS = 3600
# After a Redis failure, leave it alone for this long: a job writes its record on
# every generation, and each write would otherwise wait for the timeout.
_REDIS_RETRY_SECONDS = 30.0
_redis_retry_at = 0.0

_REDIS_URL = os.getenv("REDIS_URL")
# from_url opens no connection; the first command does.
_redis_client = (
    redis.from_url(_REDIS_URL, socket_connect_timeout=2, socket_timeout=2) if _REDIS_URL else None
)


def _with_redis(action, command):
    """Run *command* on the Redis client; ``None`` when there is none or it failed."""
    global _redis_retry_at
    if _redis_client is None or time.time() < _redis_retry_at:
        return None
    try:
        return command(_redis_client)
    except redis.RedisError as e:
        _redis_retry_at = time.time() + _REDIS_RETRY_SECONDS
        logger.warning("Parameter estimate: Redis %s failed, using this process's memory: %s", action, e)
        return None


def _share_job(job_id: str) -> None:
    """Copy this process's record of a job to Redis for the other processes."""
    with _OPT_JOB_LOCK:
        record = _OPT_JOB_STORE.get(job_id)
        payload = json.dumps(record) if record is not None else None
    if payload is not None:
        _with_redis("write", lambda r: r.set(_JOB_KEY_PREFIX + job_id, payload, ex=_JOB_TTL_SECONDS))


def _new_job_record(slug: str, original_params: dict) -> dict:
    now = time.time()
    return {
        "status": "queued",
        "slug": slug,
        "method": METHOD,
        "approximation": True,
        "progress": 0.0,
        "best_params": None,
        "current_params": original_params.copy(),
        "logs": [],
        "error": None,
        "created_at": now,
        "started_at": None,
        "finished_at": None,
        "duration_ms": None,
        "current_score": None,
        "best_iteration": None,
        "cancel_requested": False,
    }


def queue_optimization(slug: str, original_params: dict) -> str:
    job_id = str(uuid.uuid4())
    with _OPT_JOB_LOCK:
        _OPT_JOB_STORE[job_id] = _new_job_record(slug, original_params)
    # Shared before the job id is answered, so the first poll finds it anywhere.
    _share_job(job_id)

    # Spawn background thread mimicking Celery
    thread = threading.Thread(target=_run_optimizer_loop, args=(job_id, slug, original_params))
    thread.daemon = True
    thread.start()

    return job_id


def get_opt_status(job_id: str) -> dict | None:
    with _OPT_JOB_LOCK:
        record = _OPT_JOB_STORE.get(job_id)
        if record is not None:
            return record.copy()

    shared = _with_redis("read", lambda r: r.get(_JOB_KEY_PREFIX + job_id))
    return json.loads(shared) if shared else None


def _run_optimizer_loop(job_id: str, slug: str, original_params: dict):
    start = time.time()
    with _OPT_JOB_LOCK:
        state = _OPT_JOB_STORE.setdefault(job_id, _new_job_record(slug, original_params))
        state["status"] = "running"
        state["started_at"] = start

    opt = TopologyOptimizer(slug, original_params)

    try:
        for gen in range(1, _TOTAL_GENERATIONS + 1):
            with _OPT_JOB_LOCK:
                state = _OPT_JOB_STORE.get(job_id)
                if state is None:
                    return
                if state.get("cancel_requested"):
                    state["status"] = "cancelled"
                    break

            result = opt.step(gen)

            with _OPT_JOB_LOCK:
                state = _OPT_JOB_STORE.get(job_id)
                if state is None:
                    return

                state["progress"] = (gen / float(_TOTAL_GENERATIONS)) * 100.0
                state["current_score"] = result["current_sigma"]
                state["best_iteration"] = opt.best_iteration
                log_msg = (
                    f"Gen {gen:02d} | "
                    f"{result['metadata']['parameter']}={result['testing_params'][result['metadata']['parameter']]} "
                    f"-> heuristic score {result['current_sigma']:.3f} (best {result['best_sigma']:.3f})"
                )
                state["logs"].append(log_msg)
                state["best_params"] = opt.best_params
                state["current_params"] = result["testing_params"]
                logger.info(f"[Task {job_id[:8]}] {log_msg}")
            _share_job(job_id)

            # Deterministic cadence for observability; no-op in terms of real work.
            time.sleep(0.05)

        with _OPT_JOB_LOCK:
            state = _OPT_JOB_STORE.get(job_id)
            if state is None:
                return

            if state.get("status") == "cancelled":
                state["error"] = "Optimization cancelled by operator"
            else:
                state["status"] = "success"
            state["best_params"] = opt.best_params
            state["finished_at"] = time.time()
            state["duration_ms"] = int((state["finished_at"] - state.get("started_at", start)) * 1000)
        _share_job(job_id)

    except Exception as e:
        logger.exception(f"Optimization task failed for {job_id}")
        with _OPT_JOB_LOCK:
            state = _OPT_JOB_STORE.get(job_id)
            if state is None:
                return
            state["status"] = "failed"
            state["error"] = str(e)
            state["finished_at"] = time.time()
            state["duration_ms"] = int((state["finished_at"] - state.get("started_at", start)) * 1000)
        _share_job(job_id)
