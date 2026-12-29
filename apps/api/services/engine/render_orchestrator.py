"""
Render Orchestrator Service
Centralizes engine selection, format validation, render execution, caching,
and post-render conversions. Eliminates duplication between sync/stream paths.
"""
import json
import logging
import math
import os
import re
import time
import uuid
from dataclasses import dataclass

import redis

from config import Config
from manifest import ManifestNotFoundError, get_manifest, resolve_within_dir
from services.engine import generator_output
from services.engine.format_converter import convert_mesh, stl_to_glb
from services.engine.openscad import validate_params
from services.engine.render_cache import entry_key as cache_entry_key
from services.engine.render_cache import render_cache
from services.engine.render_contract import (
    RENDER_EVENT_CANCELLED,
    RENDER_EVENT_COMPLETE,
    RENDER_EVENT_ERROR,
    RENDER_EVENT_JOB,
    RENDER_EVENT_PART_DONE,
    RENDER_FIELD_CRASH_SIGNAL,
    RENDER_STREAM_SCHEMA_VERSION,
    build_render_event,
    is_terminal_render_event,
    render_channel_for_job,
    render_final_channel_for_job,
)
from services.engine.render_engine import CRASH_SIGNALS, RENDER_TIMEOUT_S
from services.engine.render_revision import cache_revision, render_revision
from services.engine.render_source import (
    RenderSourceError,
    render_engine_for_mode,
    render_source_for_mode,
    source_content_hash,
)
from services.engine.tessellation import PRINT as TESSELLATION_PRINT
from services.engine.tessellation import TessellationRequestError, requested_profile
from services.engine.tessellation import key_fields as tessellation_key_fields
from services.storage import publish_artifact_best_effort

r = redis.Redis.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"), decode_responses=True)

ALLOWED_EXPORT_FORMATS = {'stl', '3mf', 'off', 'step', 'gltf', 'glb', 'obj'}
TRIMESH_CONVERTIBLE = {'obj', 'ply', 'glb', 'gltf', '3mf', 'off'}
PROGRESS_TOTAL = 100
RENDER_QUEUE = "yantra_render_queue"
ACTIVE_RENDER_JOBS_KEY = "yantra_render_active_jobs"
ACTIVE_RENDER_META_PREFIX = "yantra_render_job_meta:"
CANCEL_ALL_KEY = "yantra_render_cancel_all"
CANCEL_JOB_PREFIX = "yantra_render_cancel_job:"
# Request-scoped cancel flag. A multi-part render enqueues one job per part
# *sequentially* — part i+1 is not queued until part i finishes — so marking the
# job_ids issued so far cannot stop the parts that have not been queued yet.
# This flag is what closes that gap: the render loop checks it before enqueuing
# each part and stops the whole request. It is also what `cancel_all_renders()`
# used CANCEL_ALL_KEY for, minus the blast radius.
CANCEL_REQUEST_PREFIX = "yantra_render_cancel_request:"
CANCEL_TTL_SECONDS = 120
# How long after a render's own ceiling an active-job lease may still stand.
# The subprocess is bounded by RENDER_TIMEOUT_S, but the job is still "active"
# through the post-render mesh conversion that follows it, so the lease has to
# outlast both — otherwise a legitimately slow job prunes itself mid-render.
ACTIVE_JOB_LEASE_GRACE_SECONDS = int(os.getenv("ACTIVE_JOB_LEASE_GRACE_SECONDS", "120"))
#: TTL on `yantra_render_job_meta:<job_id>`. This key is the job's LEASE, not
#: just its metadata: `ACTIVE_RENDER_JOBS_KEY` is a plain set with no expiry, so
#: the lease is the only thing that can make membership end on its own when a
#: worker dies mid-render. See `prune_active_jobs`.
ACTIVE_JOB_META_TTL = RENDER_TIMEOUT_S + ACTIVE_JOB_LEASE_GRACE_SECONDS
CANCEL_EVENT_TTL_SECONDS = 30
RENDER_WORKER_HEARTBEAT_KEY = os.environ.get(
    "RENDER_WORKER_HEARTBEAT_KEY",
    "yantra_render_worker_heartbeat",
)
RENDER_WORKER_HEARTBEAT_TTL_SECONDS = int(os.environ.get(
    "RENDER_WORKER_HEARTBEAT_TTL_SECONDS",
    "60",
))

logger = logging.getLogger(__name__)

STATIC_FOLDER = str(Config.STATIC_DIR)

# Per-part SSE deadline. Env-tunable, default raised 120 -> 180: cold
# made-to-measure body lofts legitimately run 30-90s per part, and shared-runner
# contention pushes multi-part cold renders uncomfortably close to the old 120s
# figure. The subprocess ceiling RENDER_TIMEOUT_S (services/engine/render_engine.py,
# default 300) still bounds the actual render, so this only widens the window in
# which the stream is willing to wait for a legitimately slow part.
RENDER_STREAM_PART_TIMEOUT_SECONDS = int(os.getenv('RENDER_STREAM_PART_TIMEOUT_SECONDS', '180'))
RENDER_PART_WAIT_TIMEOUT_SECONDS = 120

# When truthy, payload shapes that deviate from the documented contract
# ({mode, parameters, parts, export_format?, project?}) are rejected with a 400
# instead of being silently tolerated. Default off so legacy callers keep
# working; flip on after fleet observation of the deprecation warnings below.
def _strict_payload_enabled() -> bool:
    """Read RENDER_STRICT_PAYLOAD at call time so tests/env changes take effect."""
    return os.getenv('RENDER_STRICT_PAYLOAD', '').strip().lower() in ('1', 'true', 'yes', 'on')


# ──────────────────────────────────────────────
# Payload Resolution
# ──────────────────────────────────────────────

class RenderPayloadError:
    """Structured error from payload resolution.

    ``status_code`` and ``error_code`` let the routes answer with the right
    status and a stable machine code. The defaults (400, code derived from the
    message) are what every payload error answered with before they existed.
    """

    def __init__(self, message: str, bad_name: str | None = None,
                 status_code: int = 400, error_code: str | None = None):
        self.message = message
        self.bad_name = bad_name
        self.status_code = status_code
        self.error_code = error_code

    def details(self) -> dict | None:
        """Extra response fields: the offending parameter for ``invalid_parameter``."""
        if self.error_code == "invalid_parameter" and self.bad_name:
            return {"parameter": self.bad_name}
        return None


def unknown_project_error(slug: str | None, exc: Exception) -> RenderPayloadError:
    """The 404 for a render/estimate request naming a project that does not exist."""
    return RenderPayloadError(str(exc), bad_name=slug, status_code=404, error_code="project_not_found")


def missing_project_error(slug) -> RenderPayloadError | None:
    """The 404 when ``slug`` names a project that does not exist, else None.

    Resolved through the same ``get_manifest`` lookup ``resolve_render_context``
    uses, so the up-front check and the render path cannot disagree about
    whether a project exists. A non-string or empty slug is "no project named"
    (the default cartridge resolves) and is not checked. A manifest that exists
    but is broken raises as it always has; that is not the caller's error.
    """
    if not isinstance(slug, str) or not slug:
        return None
    try:
        get_manifest(slug)
    except ManifestNotFoundError as exc:
        return unknown_project_error(slug, exc)
    return None


def invalid_numeric_parameter(manifest, raw_params) -> RenderPayloadError | None:
    """A 400 for the first declared numeric (slider) parameter whose value is not a finite number.

    ``validate_params`` drops such a value and the engine renders the default,
    so the caller got HTTP 200 and a different object than it asked for. A
    request is refused here instead, naming the parameter. ``None`` (JSON
    null) is left alone: it means "not supplied", and the default applies.
    Booleans keep their historical numeric reading (``float(True) == 1.0``).
    """
    if not isinstance(raw_params, dict):
        return None
    defs = {p["id"]: p for p in (getattr(manifest, "parameters", None) or [])
            if isinstance(p, dict) and "id" in p}
    for key, value in raw_params.items():
        defn = defs.get(key)
        if defn is None or defn.get("type", "slider") != "slider" or value is None:
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            number = None
        if number is None or not math.isfinite(number):
            return RenderPayloadError(
                f"Parameter '{key}' must be a finite number",
                bad_name=key, status_code=400, error_code="invalid_parameter",
            )
    return None


def _request_origin() -> str:
    """Best-effort description of the caller (route + remote addr) for deprecation logs.

    Safe to call outside a Flask request context (unit tests, worker paths).
    """
    try:
        from flask import has_request_context, request
        if not has_request_context():
            return "no-request-context"
        from utils.client_ip import client_ip
        return f"{request.method} {request.path} from {client_ip()}"
    except Exception:
        return "unknown"


def resolve_render_context(data: dict):
    """Resolve the render source, parts, and mode_map from request payload.

    Returns (scad_filename, scad_path, parts, mode_map, static_stl_map, mode_id)
    or RenderPayloadError on failure. ``scad_filename``/``scad_path`` name the
    mode's RENDER SOURCE as `services.engine.render_source` resolves it: the
    mode's ``scad_file``, or — in a user cartridge — its declared ``graph_file``.
    """
    project_slug = data.get('project')
    try:
        manifest = get_manifest(project_slug)
    except ManifestNotFoundError as exc:
        return unknown_project_error(project_slug, exc)
    mode_id = data.get('mode')
    scad_filename = data.get('scad_file')

    if not mode_id and scad_filename:
        logger.warning("Deprecated: 'scad_file' parameter used instead of 'mode'. Update client to use 'mode'.")
        parts_map = manifest.get_parts_map()
        parts = parts_map.get(scad_filename, manifest.modes[0]["parts"])
        allowed = manifest.get_allowed_files()
        if scad_filename not in allowed:
            return RenderPayloadError(f"Invalid SCAD file: {scad_filename}", bad_name=scad_filename)
        return (scad_filename, str(allowed[scad_filename]), parts, manifest.get_mode_map(),
                manifest.get_static_stl_map(), "legacy")

    if not mode_id:
        # No 'mode' in the payload. The documented contract requires one; we
        # silently fall through to modes[0] and return HTTP 200, which has
        # masked client bugs (wrong geometry rendered, never surfaced).
        fallback_mode = manifest.modes[0]["id"]
        if _strict_payload_enabled():
            return RenderPayloadError(
                "Missing required 'mode' in render payload. The documented "
                "contract is {mode, parameters, parts, export_format?, project?}. "
                f"Refusing to silently render the first manifest mode "
                f"('{fallback_mode}') under RENDER_STRICT_PAYLOAD."
            )
        logger.warning(
            "Deprecated render payload: no 'mode' supplied; silently rendering "
            "first manifest mode '%s'. project=%s origin=%s. "
            "Send an explicit 'mode' — this will 400 once RENDER_STRICT_PAYLOAD is on.",
            fallback_mode,
            project_slug or "<default>",
            _request_origin(),
        )
        mode_id = fallback_mode

    try:
        source = render_source_for_mode(manifest, mode_id)
    except RenderSourceError as exc:
        return RenderPayloadError(str(exc), bad_name=mode_id)
    if source is None:
        return RenderPayloadError(f"Invalid mode id: {mode_id}", bad_name=mode_id)

    source_path = str(source.path)
    if not source.is_graph:
        # A script source is one of the manifest's declared mode files; the
        # allow-list is what keeps a manifest from naming anything else.
        allowed = manifest.get_allowed_files()
        if source.filename not in allowed:
            return RenderPayloadError(f"Invalid SCAD file: {source.filename}", bad_name=source.filename)
        source_path = str(allowed[source.filename])

    parts = next((m.get("parts", []) for m in manifest.modes if m.get("id") == mode_id), [])
    return (source.filename, source_path, parts, manifest.get_mode_map(),
            manifest.get_static_stl_map(), mode_id)


#: A caller-supplied request id is used only if it is this shape; anything else
#: (a number, an object, an over-long or odd string) gets a server-minted one.
#: A non-string id never matches the string ids the cancel sweep and the free
#: render lease compare against, so an abandoned render could not be stopped.
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


def _request_id_from(data: dict) -> str:
    raw = data.get("request_id")
    if isinstance(raw, str) and _REQUEST_ID_RE.match(raw):
        return raw
    return str(uuid.uuid4())


def extract_render_payload(data: dict) -> dict | RenderPayloadError:
    """Extract and validate all render payload fields from request data.

    Returns a dict of render parameters on success, or RenderPayloadError on failure.
    """
    import hashlib

    result = resolve_render_context(data)
    if isinstance(result, RenderPayloadError):
        return result

    scad_filename, scad_path, parts_to_render, mode_map, static_stl_map, mode_id = result

    project_slug = data.get('project', '')
    export_format = data.get('export_format', 'stl')
    if export_format not in ALLOWED_EXPORT_FORMATS:
        export_format = 'stl'

    # The tessellation profile (services/engine/tessellation.py, rulings M1-M3):
    # `print` unless the models pipeline's local API asks for `preview`.
    try:
        tessellation = requested_profile(data, export_format)
    except TessellationRequestError as exc:
        return RenderPayloadError(str(exc), bad_name="tessellation",
                                  status_code=exc.status_code, error_code=exc.error_code)

    # Documented contract nests render parameters under 'parameters'. A flattened
    # payload (params spread at the top level) silently "works" but produces a
    # different param_hash — and therefore a different cache key — than the same
    # parameters sent nested, and loses fields only read from the nested form
    # (e.g. target_material below). That divergence cost an 8-layer cross-service
    # debug chain on 2026-08-22.
    raw_params = data.get('parameters')
    if raw_params is None:
        if _strict_payload_enabled():
            return RenderPayloadError(
                "Missing required 'parameters' object in render payload. The "
                "documented contract is {mode, parameters, parts, export_format?, "
                "project?} with render parameters NESTED under 'parameters'. "
                "Refusing the flattened top-level form under RENDER_STRICT_PAYLOAD."
            )
        logger.warning(
            "Deprecated render payload: no 'parameters' key; treating the whole "
            "request body as the parameter map. project=%s mode=%s origin=%s. "
            "This yields a different param_hash (cache key) than the nested form "
            "and drops 'target_material'. Nest parameters under 'parameters' — "
            "this will 400 once RENDER_STRICT_PAYLOAD is on.",
            project_slug or "<default>",
            mode_id,
            _request_origin(),
        )
        raw_params = data

    invalid = invalid_numeric_parameter(get_manifest(project_slug or None), raw_params)
    if invalid is not None:
        return invalid

    # Validation, optional full-default injection, the legacy target_material
    # compensation injection (read from the resolved container, so a flattened
    # payload keeps it) and the GOC-1 variables: services/engine/generator_output.py.
    params, generator_inputs = generator_output.resolve_render_inputs(
        get_manifest(project_slug or None), mode_id, raw_params,
        validate=lambda raw: validate_params(raw, project_slug or None),
        material_injector=_inject_material_compensations,
    )

    scad_content_hash = source_content_hash(scad_path, get_manifest(project_slug or None))
    # URLs must change along with cache identity: retaining an old URL must not
    # silently replace its bytes after a deployment or a source edit.
    raw_hash = json.dumps({
        "s": scad_filename, "p": params, "mode": mode_id,
        "source": scad_content_hash, "revision": cache_revision(),
        "kernel": render_cache._engine_signature(),
        # Conversions can share intermediate extensions. Keep the original STL
        # stem and isolate other requests, including direct GLB vs the STL viewer.
        **({"format": export_format} if export_format != "stl" else {}),
        # Absent for print (its URLs are unchanged); a preview artifact gets its own.
        **tessellation_key_fields(tessellation),
    }, sort_keys=True)
    param_hash = hashlib.sha256(raw_hash.encode()).hexdigest()[:10]
    base_prefix = f"{project_slug}_{Config.STL_PREFIX}" if project_slug else Config.STL_PREFIX
    stl_prefix = f"{base_prefix}{param_hash}_"

    return {
        'scad_filename': scad_filename,
        'scad_path': scad_path,
        'parts': parts_to_render,
        'mode_map': mode_map,
        'stl_prefix': stl_prefix,
        'mode': mode_id,
        'request_id': _request_id_from(data),
        'export_format': export_format,
        'params': params,
        'static_stl_map': static_stl_map,
        'project_slug': project_slug,
        'ignore_cache': data.get('ignore_cache', False),
        'scad_content_hash': scad_content_hash,
        'tessellation': tessellation,
        'render_revision': render_revision(),
        'generator_inputs': generator_inputs,
    }


def _inject_material_compensations(params: dict, target_mat: str) -> None:
    """Inject material hyperobject compensations into render params."""
    from services.core.material_service import get_material
    try:
        mat_manifest = get_material(target_mat)
        comps = mat_manifest.get("am_compensations", {})
        shrink = comps.get("shrinkage", {})
        clear = comps.get("clearances", {})

        params["mat_shrinkage_x"] = float(shrink.get("x", 1.0))
        params["mat_shrinkage_y"] = float(shrink.get("y", 1.0))
        params["mat_shrinkage_z"] = float(shrink.get("z", 1.0))
        params["mat_clear_press"] = float(clear.get("press_fit", 0.0))
        params["mat_clear_slide"] = float(clear.get("sliding_fit", 0.0))
        params["mat_clear_loose"] = float(clear.get("loose_fit", 0.0))

        thermo = mat_manifest.get("thermodynamics", {})
        params["thermo_glass_transition_temp"] = float(thermo.get("glass_transition_temp", 999.0))
        params["thermo_melting_temp"] = float(thermo.get("melting_temp", 999.0))
        params["thermo_yield_strength"] = float(thermo.get("yield_strength", 999.0))

        logger.info(f"Injected Material Hyperobject parameters for: {target_mat}")
    except Exception as e:
        logger.warning(f"Failed to inject material compensations for {target_mat}: {e}")


# ──────────────────────────────────────────────
# Engine Configuration
# ──────────────────────────────────────────────

def resolve_engine_config(data: dict, payload: dict, tier: str, *, allow_commons_quota: bool = False):
    """Determine the engine, validate export format, and resolve the actual render format.

    Returns (engine, scad_path, actual_format, error_tuple_or_none).
    If error_tuple_or_none is not None, it is (message, status_code).

    ``allow_commons_quota`` is passed only by ``/api/render`` and
    ``/api/render-stream``: there a tier without the CadQuery/graph engine may
    still re-render a Commons cartridge under its daily quota
    (services/engine/commons_render_quota.py). The payload is then flagged
    ``METERED_FLAG`` and the route must admit the render before running it.
    Every other caller keeps the 403.
    """
    from services.core.tier_service import check_feature
    from services.engine.commons_render_quota import METERED_FLAG, metered_access

    project_slug = payload['project_slug']
    export_format = payload['export_format']
    scad_path = payload['scad_path']

    manifest = get_manifest(project_slug)
    # Per-mode engine resolution enables dual-engine cartridges (e.g. legacy
    # OpenSCAD modes alongside CadQuery modes). `scad_path` already points at the
    # active mode's render source, and the engine comes from the same resolver
    # (services/engine/render_source.py), so the two always agree — a user
    # cartridge's graph source renders with the graph engine.
    mode_id = payload.get('mode') or data.get('mode')
    if mode_id == "legacy":
        mode_id = data.get('mode')
    engine = render_engine_for_mode(manifest, mode_id)

    # Dual-engine fallback: CadQuery for formats the primary engine can't produce
    if mode_id and engine in ("openscad", "implicit") and export_format in ('step', 'glb', 'gltf'):
        mode_config = next((m for m in manifest.modes if m['id'] == mode_id), None)
        if mode_config and mode_config.get('cq_file'):
            # cq_file comes from editable project.json; resolve it within the
            # cartridge directory so a manifest cannot point the runner at a file
            # outside the cartridge.
            # The join is relative to the primary file's directory, as before; the
            # containment root is the cartridge directory.
            scad_dir = os.path.dirname(scad_path)
            root = getattr(manifest, "project_dir", None) or scad_dir
            try:
                cq_path = resolve_within_dir(
                    root, mode_config['cq_file'], start=scad_dir,
                    strict=getattr(manifest, "user_authored", True),
                )
            except ValueError as exc:
                return engine, scad_path, None, (str(exc), 400)
            engine = "cadquery"
            scad_path = str(cq_path)

    # Validate engine+format compatibility
    payload.pop(METERED_FLAG, None)
    metered = allow_commons_quota and metered_access(tier, engine, manifest)

    if engine == "cadquery":
        if not check_feature(tier, "cadquery_engine") and not metered:
            return engine, scad_path, None, ("CadQuery engine is not available for your tier.", 403)
        if export_format not in Config.CADQUERY_ALLOWED_EXPORT_FORMATS:
            return engine, scad_path, None, (f"Export format '{export_format}' is not supported by CadQuery engine.", 400)
    elif engine == "graph":
        # Graph documents transpile to CadQuery scripts (services/engine/graph_engine.py),
        # so they gate and format-check like a paid backend kernel of their own.
        if not check_feature(tier, "graph_engine") and not metered:
            return engine, scad_path, None, ("Graph engine is not available for your tier.", 403)
        if export_format not in Config.GRAPH_ALLOWED_EXPORT_FORMATS:
            return engine, scad_path, None, (f"Export format '{export_format}' is not supported by graph engine.", 400)
    elif engine == "implicit":
        if export_format not in Config.IMPLICIT_ALLOWED_EXPORT_FORMATS:
            return engine, scad_path, None, (f"Export format '{export_format}' is not supported by implicit engine.", 400)
    elif (
        engine == "openscad"
        and export_format not in Config.OPENSCAD_ALLOWED_EXPORT_FORMATS
        and export_format not in TRIMESH_CONVERTIBLE
    ):
        return engine, scad_path, None, (f"Export format '{export_format}' is not supported by OpenSCAD engine.", 400)

    if metered:
        payload[METERED_FLAG] = True

    # Determine actual render format
    if engine in ("cadquery", "graph"):
        actual_format = export_format
    elif engine == "implicit":
        actual_format = 'stl'
    else:
        actual_format = export_format if export_format in Config.OPENSCAD_ALLOWED_EXPORT_FORMATS else 'stl'

    return engine, scad_path, actual_format, None


# ──────────────────────────────────────────────
# Part Rendering (shared between sync and stream)
# ──────────────────────────────────────────────

def _render_static_part(part, static_stl_map, stl_prefix, export_format, project_slug):
    """Handle a pre-existing static STL part. Returns (part_info, log_line) or None."""
    if part not in static_stl_map:
        return None
    static_path = static_stl_map[part]
    if not static_path.is_file():
        return None

    serve_url = f"/api/projects/{project_slug}/parts/{static_path.name}"
    if export_format != 'stl' and export_format in TRIMESH_CONVERTIBLE:
        conv_filename = f"{stl_prefix}{part}_static.{export_format}"
        conv_path = os.path.join(STATIC_FOLDER, conv_filename)
        if convert_mesh(str(static_path), conv_path):
            serve_url = f"/static/{publish_artifact_best_effort(conv_path)}"

    try:
        size_bytes = os.path.getsize(static_path)
    except OSError:
        size_bytes = None

    return {
        "type": part,
        "url": serve_url,
        "size_bytes": size_bytes,
    }, f"[{part}] static STL: {static_path.name}\n"


def _check_cache(payload, part, export_format):
    """Check render cache for a part. Returns cached entry dict or None."""
    if payload.get('ignore_cache', False):
        return None
    cached = render_cache.get(
        payload['project_slug'], payload['scad_filename'],
        payload['params'], part, export_format,
        scad_content_hash=payload.get('scad_content_hash'),
        tessellation=payload.get('tessellation', TESSELLATION_PRINT),
    )
    return cached if generator_output.cache_entry_usable(cached, payload) else None


def cold_part_count(payload: dict) -> int:
    """How many parts of this request the worker would actually compute.

    Static parts and render-cache hits cost no worker time. Asked before a
    metered render (commons_render_quota): a request with no cold part is not
    counted, and the free tiers' hourly budget is charged per cold part.
    Static parts are checked without the conversion `_render_static_part` would
    do, so asking has no side effects.
    """
    static_stl_map = payload.get("static_stl_map") or {}
    export_format = payload.get("export_format")
    cold = 0
    for part in payload.get("parts") or []:
        static_path = static_stl_map.get(part)
        if static_path is not None and getattr(static_path, "is_file", lambda: False)():
            continue
        if _check_cache(payload, part, export_format):
            continue
        cold += 1
    return cold


def request_has_pending_work(request_id: str | None) -> bool:
    """Whether any job of this render request is still queued or held by a worker.

    "Held" means in the active set with a live lease (its metadata key, which
    the worker refreshes while it renders). Errors answer True: the caller uses
    this to decide whether the worker is still busy for this request, and
    "busy" is the safe answer.
    """
    if not request_id:
        return False
    try:
        for _raw, task in _iter_queued_tasks():
            if task.get("request_id") == request_id:
                return True
        for job_id in _decoded_job_ids(r.smembers(ACTIVE_RENDER_JOBS_KEY)):
            if _active_job_meta(job_id).get("request_id") == request_id:
                return True
    except Exception:
        logger.debug("Could not inspect pending work for request %s", request_id, exc_info=True)
        return True
    return False


def _is_metered(payload: dict) -> bool:
    from services.engine.commons_render_quota import METERED_FLAG
    return bool(payload.get(METERED_FLAG))


def _post_render_convert(output_path, output_filename, part, stl_prefix,
                          actual_format, export_format):
    """Handle post-render format conversion and STL→GLB delivery conversion.

    Returns (final_path, final_filename, viewer_filename).

    - final_filename: the file in the requested export_format (used for download).
    - viewer_filename: a GLB version for the 3D viewer (only populated when
      export_format == 'stl' and conversion succeeds; None otherwise).

    The two are kept separate so that a download request for 'stl' delivers a
    real STL file while the viewer can still consume the GLB.
    """
    serve_path, serve_filename = output_path, output_filename
    viewer_filename = None

    if actual_format != export_format:
        final_filename = f"{stl_prefix}{part}.{export_format}"
        final_path = os.path.join(STATIC_FOLDER, final_filename)
        if convert_mesh(output_path, final_path):
            serve_path, serve_filename = final_path, final_filename
        else:
            logger.warning("Format conversion to %s failed for part %s", export_format, part)

    if export_format == "stl":
        glb_filename = f"{stl_prefix}{part}.glb"
        glb_path = os.path.join(STATIC_FOLDER, glb_filename)

        # Prefer 3MF → GLB conversion (preserves per-face colors from OpenSCAD)
        threemf_path = output_path.rsplit('.stl', 1)[0] + '.3mf' if output_path.endswith('.stl') else None
        if threemf_path and os.path.isfile(threemf_path):
            if convert_mesh(threemf_path, glb_path):
                viewer_filename = glb_filename
                logger.info("Color-preserving 3MF→GLB conversion for part %s", part)
            elif stl_to_glb(output_path, glb_path):
                viewer_filename = glb_filename
        elif stl_to_glb(output_path, glb_path):
            # Fallback: STL → GLB (no colors, but still works)
            viewer_filename = glb_filename

    return serve_path, serve_filename, viewer_filename


def _coerce_channel(value) -> str:
    """Decode Redis pubsub channel names consistently across client versions."""
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def _read_render_worker_last_seen() -> int | None:
    """Return the last worker heartbeat timestamp from Redis."""
    try:
        raw = r.get(RENDER_WORKER_HEARTBEAT_KEY)
        if not raw:
            return None

        if isinstance(raw, bytes):
            raw = raw.decode("utf-8", errors="replace")
        return int(float(raw.strip()))
    except Exception:
        return None


def is_render_worker_available() -> bool:
    """Return True when the dedicated render worker has published heartbeat."""
    last_seen = _read_render_worker_last_seen()
    if last_seen is None:
        return False
    return (int(time.time()) - last_seen) <= RENDER_WORKER_HEARTBEAT_TTL_SECONDS * 2


def get_render_worker_status() -> dict:
    """Return render worker and queue status for readiness/operations surfaces."""
    last_seen = _read_render_worker_last_seen()
    now = int(time.time())
    age_seconds = None if last_seen is None else max(0, now - last_seen)
    available = (
        age_seconds is not None
        and age_seconds <= RENDER_WORKER_HEARTBEAT_TTL_SECONDS * 2
    )

    try:
        queue_depth = r.llen(RENDER_QUEUE)
    except Exception:
        queue_depth = None

    # Pruned, not `scard`: the raw cardinality counts entries whose lease has
    # already expired, which is how "active jobs 1, queue depth 0" survived two
    # rollouts. See prune_active_jobs.
    active_jobs = active_job_count()

    return {
        "available": available,
        "heartbeat_key": RENDER_WORKER_HEARTBEAT_KEY,
        "heartbeat_ttl_seconds": RENDER_WORKER_HEARTBEAT_TTL_SECONDS,
        "last_seen": last_seen,
        "age_seconds": age_seconds,
        "queue_depth": queue_depth,
        "active_jobs": active_jobs,
    }


def _parse_stream_payload(message_data) -> dict | None:
    """Parse JSON from Redis payload and normalize missing protocol metadata."""
    if message_data is None:
        return None
    try:
        payload = json.loads(message_data)
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    payload.setdefault("stream_protocol", RENDER_STREAM_SCHEMA_VERSION)
    return payload


def _sse_event(payload: dict) -> str:
    """Serialize one render event as an SSE data frame."""
    return f"data: {json.dumps(payload)}\n\n"


def _sanitize_terminal_payload(payload: dict | None) -> dict:
    """Strip protocol metadata and event envelope for client-facing artifacts."""
    payload = payload or {}
    clean = payload.copy()
    if isinstance(clean.get("part_entry"), dict) and "type" in clean["part_entry"]:
        nested = clean.pop("part_entry")
        if isinstance(nested, dict):
            merged = nested.copy()
            for key, value in clean.items():
                if key in {"event", "stream_protocol", "part_entry"}:
                    continue
                if key not in merged:
                    merged[key] = value
            clean = merged
    clean.pop("event", None)
    clean.pop("stream_protocol", None)
    clean.pop("generator_output", None)  # envelope-level, never per part
    return clean


@dataclass
class RenderStatus:
    """What happened to a render, recorded by the render loop itself.

    Settling a metered render (commons_render_quota) reads this, never the
    log text: the log carries worker output, and the worker echoes the
    visitor's own parameters (a nameplate whose text is "ERROR"), so any
    substring test on it is under the visitor's control.
    """

    completed_parts: int = 0   # parts delivered (rendered, cached or static)
    errored_parts: int = 0     # the worker reported an error for the part
    crashed_parts: int = 0     # ...of which the engine process died of a crash signal
    timed_out: bool = False    # we stopped waiting for a part
    cancelled: bool = False    # the request or a part was cancelled
    worker_lost: bool = False  # no live render worker to hand the part to
    finished: bool = False     # the loop ran to its end


def _take_crash_signal(event: dict) -> int | None:
    """Remove the worker's crash-signal field from *event* and return it.

    The field is worker -> API only (render_contract), so it is removed here,
    before the event can be forwarded to a client. Anything but a known crash
    signal number counts as absent.
    """
    value = event.pop(RENDER_FIELD_CRASH_SIGNAL, None)
    if isinstance(value, int) and not isinstance(value, bool) and value in CRASH_SIGNALS:
        return value
    return None


def _record_part_error(status: RenderStatus, crash_signal: int | None) -> None:
    status.errored_parts += 1
    if crash_signal is not None:
        status.crashed_parts += 1


def _tick(on_tick) -> None:
    """Call the caller's per-iteration hook; it must never break a render."""
    if on_tick is None:
        return
    try:
        on_tick()
    except Exception:
        logger.debug("render on_tick hook failed", exc_info=True)


def _part_deadline(per_part_seconds: float, deadline: float | None) -> float:
    limit = time.time() + per_part_seconds
    return limit if deadline is None else min(limit, deadline)


def render_parts_sync(data: dict, payload: dict, engine: str, scad_path: str, actual_format: str, tier: str,
                      *, status: RenderStatus | None = None, on_tick=None, deadline: float | None = None):
    """Render every part, one worker job at a time, and wait for each.

    ``status`` (filled in place), ``on_tick`` (called on every wait iteration)
    and ``deadline`` (an absolute time no part wait may pass) are for metered
    renders; other callers leave them out and see no change.
    """
    status = status if status is not None else RenderStatus()
    parts_to_render = payload['parts']
    stl_prefix = payload['stl_prefix']
    export_format = payload['export_format']
    project_slug = payload['project_slug']
    static_stl_map = payload.get('static_stl_map', {})
    
    request_id = payload.get("request_id")

    generated_parts = []
    combined_log = ""
    cache_hits, cache_total = 0, 0

    cancel_epoch = snapshot_cancel_epoch()
    clear_request_cancel(request_id)

    timed_out = False
    for part in parts_to_render:
        # /api/render answers only when every part is done, so a caller can
        # cancel it only by supplying its own `request_id` up front — which is
        # exactly what the field is for on this path.
        if is_request_cancelled(request_id):
            combined_log += f"[{part}] INFO: Render cancelled by user request\n"
            status.cancelled = True
            break

        static_result = _render_static_part(part, static_stl_map, stl_prefix, export_format, project_slug)
        if static_result:
            generated_parts.append(static_result[0])
            combined_log += static_result[1]
            status.completed_parts += 1
            continue
            
        output_filename = f"{stl_prefix}{part}.{actual_format}"
        output_path = os.path.join(STATIC_FOLDER, output_filename)
        cache_total += 1
        
        cached = _check_cache(payload, part, export_format)
        if cached:
            cache_hits += 1
            combined_log += f"[{part}] cache HIT\n"
            generated_parts.append({"type": part, "url": f"/static/{cache_entry_key(cached)}", "size_bytes": cached["size_bytes"],
                                    **generator_output.part_fields_from_cache(cached)})
            status.completed_parts += 1
            continue

        if deadline is not None and time.time() >= deadline:
            # Out of time before this part was even queued: do not start it.
            combined_log += f"[{part}] ERROR: Render timed out before this part was queued\n"
            status.timed_out = True
            break

        if not is_render_worker_available():
            status.worker_lost = True
            return None, "Render worker unavailable or not healthy", (cache_hits, cache_total)

        job_id = str(uuid.uuid4())
        render_channel = render_channel_for_job(job_id)
        final_channel = render_final_channel_for_job(job_id)
        part_sub = r.pubsub(ignore_subscribe_messages=True)
        part_sub.subscribe(render_channel)
        part_sub.subscribe(final_channel)

        task = {
            "cancel_epoch": cancel_epoch,
            "request_id": payload.get("request_id"),
            "mode": payload.get("mode"),
            "scad_filename": payload.get("scad_filename"),
            "job_id": job_id, "stream": False, "engine": engine, "part": part, 
            "payload": payload, "scad_path": scad_path, "output_path": output_path, 
            "export_format": export_format
        }
        r.rpush(RENDER_QUEUE, json.dumps(task))

        part_deadline = _part_deadline(RENDER_PART_WAIT_TIMEOUT_SECONDS, deadline)
        part_complete = False
        while not part_complete:
            _tick(on_tick)
            if time.time() > part_deadline:
                combined_log += f"[{part}] ERROR: Render timed out while waiting for completion\n"
                _notify_error(job_id, part, "Render job timed out")
                status.timed_out = True
                if _is_metered(payload):
                    # Nobody waits for it any more: stop the worker too.
                    cancel_render_jobs([job_id])
                    timed_out = True
                break

            message = part_sub.get_message(timeout=1.0)
            if not message:
                continue

            channel = _coerce_channel(message.get("channel", ""))
            event_payload = _parse_stream_payload(message.get("data"))
            if not event_payload:
                logger.debug("Skipping non-JSON render payload for job %s", job_id)
                continue

            event_type = event_payload.get("event")
            if channel == final_channel and is_terminal_render_event(event_payload):
                if event_type == RENDER_EVENT_PART_DONE:
                    part_entry = _sanitize_terminal_payload(event_payload)
                    combined_log += part_entry.pop("log", "")
                    generated_parts.append(part_entry)
                    status.completed_parts += 1
                elif event_type == RENDER_EVENT_ERROR:
                    combined_log += f"[{event_payload.get('part', 'unknown')}] ERROR: {event_payload.get('error', event_payload.get('message'))}\n"
                    _record_part_error(status, _take_crash_signal(event_payload))
                elif event_type == RENDER_EVENT_CANCELLED:
                    combined_log += f"[{event_payload.get('part', 'unknown')}] INFO: {event_payload.get('message')}\n"
                    status.cancelled = True
                else:
                    combined_log += f"[{event_payload.get('part', 'unknown')}] INFO: {event_type}\n"
                part_complete = True
            elif channel == render_channel and event_type in {
                RENDER_EVENT_PART_DONE,
                RENDER_EVENT_ERROR,
                RENDER_EVENT_CANCELLED,
            }:
                # Legacy/compat fallback: handle terminal payloads on primary channel.
                if event_type == RENDER_EVENT_PART_DONE:
                    part_entry = _sanitize_terminal_payload(event_payload)
                    combined_log += part_entry.pop("log", "")
                    generated_parts.append(part_entry)
                    status.completed_parts += 1
                elif event_type == RENDER_EVENT_ERROR:
                    combined_log += f"[{event_payload.get('part', 'unknown')}] ERROR: {event_payload.get('error', event_payload.get('message'))}\n"
                    _record_part_error(status, _take_crash_signal(event_payload))
                else:
                    combined_log += f"[{event_payload.get('part', 'unknown')}] INFO: {event_payload.get('message')}\n"
                    status.cancelled = True
                part_complete = True

        part_sub.close()
        if timed_out:
            # A metered render stops at its first timeout rather than queueing
            # more free work behind a part that never finished.
            break
    else:
        status.finished = True

    return generated_parts, combined_log, (cache_hits, cache_total)

def render_parts_stream(data: dict, payload: dict, engine: str, scad_path: str, actual_format: str,
                        *, status: RenderStatus | None = None, on_tick=None, deadline: float | None = None):
    """Stream a render as SSE. ``status``/``on_tick``/``deadline``: see render_parts_sync."""
    status = status if status is not None else RenderStatus()
    parts_to_render = payload["parts"]
    stl_prefix = payload["stl_prefix"]
    export_format = payload["export_format"]
    project_slug = payload["project_slug"]
    static_stl_map = payload.get("static_stl_map", {})

    num_parts = len(parts_to_render)
    generated_parts = []
    request_id = payload.get("request_id")
    job_ids: list[str] = []

    # A fresh render supersedes any cancel still flagged against a reused
    # request_id, so a client that supplies a fixed one is not stuck cancelled
    # for the rest of CANCEL_TTL_SECONDS.
    cancel_epoch = snapshot_cancel_epoch()
    clear_request_cancel(request_id)

    # Hand the client its cancellation identity before any work starts. The
    # request_id is usable immediately and covers the parts that do not exist
    # yet; job_ids fill in below as each part is queued.
    yield _sse_event(build_render_event(
        RENDER_EVENT_JOB,
        request_id=request_id,
        job_ids=list(job_ids),
    ))

    stream_timed_out = False
    for i, part in enumerate(parts_to_render):
        # Parts are queued one at a time, so this is the only place a cancel can
        # stop the parts that have not been queued yet.
        if is_request_cancelled(request_id):
            status.cancelled = True
            yield _sse_event(build_render_event(
                RENDER_EVENT_CANCELLED,
                part=part,
                message="Render cancelled by user request",
                reason="user_request",
            ))
            break

        static_result = _render_static_part(part, static_stl_map, stl_prefix, export_format, project_slug)
        if static_result:
            generated_parts.append(static_result[0])
            status.completed_parts += 1
            progress = ((i + 1) / num_parts) * 100
            yield _sse_event(build_render_event(
                    RENDER_EVENT_PART_DONE,
                    part=part,
                    progress=progress,
                    part_index=i,
                    total_parts=num_parts,
                )
            )
            continue

        output_filename = f"{stl_prefix}{part}.{actual_format}"
        output_path = os.path.join(STATIC_FOLDER, output_filename)

        cached = _check_cache(payload, part, export_format)
        if cached:
            part_entry = {
                "type": part,
                "url": f"/static/{cache_entry_key(cached)}",
                "size_bytes": cached["size_bytes"],
                **generator_output.part_fields_from_cache(cached),
            }
            generated_parts.append(part_entry)
            status.completed_parts += 1
            progress = ((i + 1) / num_parts) * 100
            yield _sse_event(build_render_event(
                    RENDER_EVENT_PART_DONE,
                    part=part,
                    progress=progress,
                    part_index=i,
                    total_parts=num_parts,
                    cached=True,
                    **part_entry, **generator_output.envelope_fields(payload),
                )
            )
            continue

        if deadline is not None and time.time() >= deadline:
            # Out of time before this part was even queued: do not start it.
            status.timed_out = True
            yield _sse_event(build_render_event(
                RENDER_EVENT_ERROR,
                part=part,
                error="Render stream timed out before this part was queued",
                message="Render stream timed out before this part was queued",
            ))
            break

        if not is_render_worker_available():
            status.worker_lost = True
            unavailable_error = build_render_event(
                RENDER_EVENT_ERROR,
                part=part,
                error="Render worker unavailable or not healthy",
                message="Render worker unavailable or not healthy",
            )
            unavailable_complete = build_render_event(
                RENDER_EVENT_COMPLETE,
                parts=generated_parts,
                progress=100,
                error="Render worker unavailable or not healthy",
                part=part,
            )
            yield _sse_event(unavailable_error)
            yield _sse_event(unavailable_complete)
            return

        part_base = (i / num_parts) * PROGRESS_TOTAL
        part_weight = PROGRESS_TOTAL / num_parts

        job_id = str(uuid.uuid4())
        pubsub = r.pubsub(ignore_subscribe_messages=True)
        render_channel = render_channel_for_job(job_id)
        final_channel = render_final_channel_for_job(job_id)
        pubsub.subscribe(render_channel)
        pubsub.subscribe(final_channel)

        task = {
            "cancel_epoch": cancel_epoch,
            "request_id": payload.get("request_id"),
            "mode": payload.get("mode"),
            "scad_filename": payload.get("scad_filename"),
            "job_id": job_id,
            "stream": True,
            "engine": engine,
            "part": part,
            "payload": payload,
            "scad_path": scad_path,
            "output_path": output_path,
            "export_format": export_format,
            "part_index": i,
            "num_parts": num_parts,
            "part_base": part_base,
            "part_weight": part_weight,
        }
        r.rpush(RENDER_QUEUE, json.dumps(task))
        job_ids.append(job_id)
        yield _sse_event(build_render_event(
            RENDER_EVENT_JOB,
            request_id=request_id,
            job_ids=list(job_ids),
        ))

        done = False
        part_deadline = _part_deadline(RENDER_STREAM_PART_TIMEOUT_SECONDS, deadline)

        while not done:
            _tick(on_tick)
            if time.time() > part_deadline:
                timeout_event = build_render_event(
                    RENDER_EVENT_ERROR,
                    part=part,
                    error="Render stream timed out waiting for completion",
                    message="Render stream timed out waiting for completion",
                )
                yield f"data: {json.dumps(timeout_event)}\n\n"
                _notify_error(job_id, part, "Render stream timed out waiting for completion")
                status.timed_out = True
                if _is_metered(payload):
                    cancel_render_jobs([job_id])
                    stream_timed_out = True
                break

            message = pubsub.get_message(timeout=0.2)
            if not message:
                continue

            channel = _coerce_channel(message.get("channel", ""))
            event_data = _parse_stream_payload(message.get("data"))
            if event_data is None:
                logger.debug("Skipping malformed render payload for part %s", part)
                continue

            crash_signal = _take_crash_signal(event_data)
            if channel == render_channel:
                yield f"data: {json.dumps(event_data)}\n\n"
                if event_data.get("event") == RENDER_EVENT_PART_DONE and event_data.get("type"):
                    generated_parts.append(_sanitize_terminal_payload(event_data))
                    status.completed_parts += 1
                    done = True
                continue

            if channel != final_channel:
                continue

            event_type = event_data.get("event")
            if event_type == RENDER_EVENT_PART_DONE:
                generated_parts.append(_sanitize_terminal_payload(event_data))
                status.completed_parts += 1
                done = True
            elif event_type == RENDER_EVENT_ERROR:
                _record_part_error(status, crash_signal)
                logger.error(
                    "Render stream error for part %s: %s",
                    event_data.get("part"),
                    event_data.get("error"),
                )
                yield f"data: {json.dumps(event_data)}\n\n"
                done = True
            elif event_type == RENDER_EVENT_CANCELLED:
                status.cancelled = True
                logger.info(
                    "Render stream cancelled for part %s (reason=%s)",
                    event_data.get("part"),
                    event_data.get("reason"),
                )
                yield f"data: {json.dumps(event_data)}\n\n"
                done = True
            elif event_type:
                logger.info("Render stream event for part %s: %s", part, event_type)
                yield f"data: {json.dumps(event_data)}\n\n"
                done = True
            else:
                generated_parts.append(event_data)
                status.completed_parts += 1
                done = True

        pubsub.close()
        if stream_timed_out:
            break
    else:
        status.finished = True

    yield _sse_event(build_render_event(
            RENDER_EVENT_COMPLETE,
            parts=generated_parts,
            progress=100,
            **generator_output.envelope_fields(payload),
        )
    )


# ──────────────────────────────────────────────
# Cancellation
#
# Three scopes, one mechanism. The worker (apps/worker/render_worker.py::
# _is_cancelled) polls two Redis keys for every job it runs: the global
# CANCEL_ALL_KEY and the per-job CANCEL_JOB_PREFIX + job_id. Scoped cancellation
# therefore needs no worker change — it sets the per-job key the worker already
# honours, for the jobs it is allowed to touch, instead of the global one.
#
# The third key, CANCEL_REQUEST_PREFIX + request_id, is read here rather than by
# the worker: a multi-part render enqueues its parts one at a time, so stopping
# a request means stopping the render loop from queueing the parts that do not
# exist yet.
# ──────────────────────────────────────────────


def _request_cancel_key(request_id: str) -> str:
    return f"{CANCEL_REQUEST_PREFIX}{request_id}"


def is_request_cancelled(request_id: str | None) -> bool:
    """True while a scoped cancel is outstanding for this render request."""
    if not request_id:
        return False
    try:
        return bool(r.get(_request_cancel_key(request_id)))
    except Exception:
        # Fail open: an unreachable Redis must not silently abort live renders.
        logger.debug("Failed to read cancel flag for request %s", request_id, exc_info=True)
        return False


def clear_request_cancel(request_id: str | None) -> None:
    """Drop any stale cancel flag before a request's first part is queued.

    `request_id` is caller-suppliable, so a client that reuses a fixed one would
    otherwise inherit its own previous cancellation for CANCEL_TTL_SECONDS and
    watch every later render die instantly. A new render supersedes an old
    cancel.
    """
    if not request_id:
        return
    try:
        r.delete(_request_cancel_key(request_id))
    except Exception:
        logger.debug("Failed to clear cancel flag for request %s", request_id, exc_info=True)


def _iter_queued_tasks():
    """Yield (raw_entry, parsed_task) for each readable entry in the render queue."""
    try:
        raw_tasks = r.lrange(RENDER_QUEUE, 0, -1)
    except Exception as e:
        logger.warning("Failed to read pending render queue items: %s", e)
        return
    for raw_task in raw_tasks:
        if not raw_task:
            continue
        try:
            task = json.loads(raw_task)
        except json.JSONDecodeError:
            continue
        if isinstance(task, dict):
            yield raw_task, task


def _active_job_meta(job_id: str) -> dict:
    """Return the worker's metadata for an active job, or {} when unreadable."""
    try:
        meta = r.get(f"{ACTIVE_RENDER_META_PREFIX}{job_id}")
    except Exception:
        logger.debug("Failed to read meta for active render %s", job_id, exc_info=True)
        return {}
    if not meta:
        return {}
    try:
        parsed = json.loads(meta)
    except json.JSONDecodeError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


# ──────────────────────────────────────────────
# Active-job set: membership that ends on its own
# ──────────────────────────────────────────────
#
# `ACTIVE_RENDER_JOBS_KEY` is a plain Redis SET. The worker `sadd`s a job at
# start and `srem`s it at finish, both unconditionally — correct whenever the
# worker reaches its `finally`. A pod roll, an OOM kill or a node eviction never
# does, so the id stays in the set with nothing left to remove it, and
# `/api/health` reports `active jobs 1` against `queue depth 0` forever:
# observed in production across five samples and two rollouts on 2026-09-02.
#
# The fix is a LEASE, not a bigger cleanup. `yantra_render_job_meta:<job_id>`
# already carries a TTL and is already written and deleted alongside every set
# mutation, so it is exactly the per-job expiring key the set lacks — it just
# was never *read* as one. A member whose lease is gone is, by definition, a job
# no live worker is holding:
#
#   * the worker refreshes the lease while it holds the job
#     (`apps/worker/render_worker.py::_refresh_active_job_leases`, on the
#     heartbeat tick), so a legitimately long render is never pruned;
#   * the lease outlives RENDER_TIMEOUT_S plus the post-render conversion by
#     ACTIVE_JOB_LEASE_GRACE_SECONDS, so even a worker that stops beating has to
#     be gone longer than any real job before its entries are dropped;
#   * a worker that dies stops refreshing, and every entry it held falls out on
#     its own.
#
# Pruning happens on the read paths (health, cancel, the admin view). It is a
# bounded cleanup that never grows the set it walks and never raises: a Redis
# failure degrades to "leave it alone", never to sweeping live work.


def _decoded_job_ids(raw_members) -> list[str]:
    """Normalise Redis set members to non-empty strings."""
    job_ids = []
    for raw in raw_members or []:
        job_id = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else str(raw)
        if job_id:
            job_ids.append(job_id)
    return job_ids


def _lease_expiry_age() -> int:
    """Seconds after which a lease is too old to belong to a live render.

    A lease that somehow outlived its TTL — a Redis restored from a snapshot, a
    key written by an older worker with the smaller TTL — is still bounded by
    the job's own ceiling: nothing legitimately renders for longer than
    RENDER_TIMEOUT_S plus the conversion grace.
    """
    return RENDER_TIMEOUT_S + ACTIVE_JOB_LEASE_GRACE_SECONDS


def _job_lease_expired(job_id: str, now: float) -> bool:
    """Whether `job_id`'s lease is gone, or stamped too long ago to be live."""
    try:
        raw_meta = r.get(f"{ACTIVE_RENDER_META_PREFIX}{job_id}")
    except Exception:
        # Redis just failed. Report "not expired" so a blip never sweeps live work.
        return False

    if not raw_meta:
        return True

    meta = _active_job_meta(job_id)
    try:
        started_at = float(meta.get("started_at") or 0)
    except (TypeError, ValueError):
        started_at = 0.0

    # An unreadable or unstamped lease still proves a worker wrote one recently
    # enough for it not to have expired; leave that one to the TTL.
    if started_at <= 0:
        return False
    return (now - started_at) > _lease_expiry_age()


def prune_active_jobs() -> tuple[list[str], list[str]]:
    """Drop expired members from the active-job set. Returns `(live, dropped)`.

    Safe to call from any read path: it only removes ids whose lease is already
    gone, and a Redis failure yields `([], [])` rather than raising into a health
    check.
    """
    try:
        members = _decoded_job_ids(r.smembers(ACTIVE_RENDER_JOBS_KEY))
    except Exception as e:
        logger.warning("Failed to read the active render job set: %s", e)
        return [], []

    now = time.time()
    live: list[str] = []
    dropped: list[str] = []
    for job_id in members:
        (dropped if _job_lease_expired(job_id, now) else live).append(job_id)

    for job_id in dropped:
        try:
            r.srem(ACTIVE_RENDER_JOBS_KEY, job_id)
            r.delete(f"{ACTIVE_RENDER_META_PREFIX}{job_id}")
            r.delete(f"{CANCEL_JOB_PREFIX}{job_id}")
        except Exception as e:
            logger.warning("Failed to drop stale active render job %s: %s", job_id, e)

    if dropped:
        logger.info(
            "Active render jobs: dropped %d expired lease(s) (%s); %d still active",
            len(dropped), ", ".join(sorted(dropped)), len(live),
        )
    return live, dropped


def active_job_ids() -> list[str]:
    """Job ids a live worker is currently holding, pruning expired leases first."""
    live, _dropped = prune_active_jobs()
    return live


def active_job_count() -> int | None:
    """Truthful count of active render jobs, or None when Redis is unreachable.

    None rather than 0 on failure, matching how `get_render_worker_status`
    already reports an unreadable queue depth: "we could not tell" must not be
    published as "nothing is running".
    """
    try:
        r.scard(ACTIVE_RENDER_JOBS_KEY)
    except Exception:
        return None
    return len(active_job_ids())


def reconcile_active_jobs() -> list[str]:
    """Worker-start reconciliation: drop everything no live worker can be holding.

    Called once by `apps/worker/render_worker.py::run_worker` before it consumes
    anything. At that moment this process holds no jobs, and it is the only
    render worker (one replica), so every surviving entry belongs to the
    instance this one replaced — a pod roll, a crash, an eviction. Those are
    dropped outright rather than waiting out their lease, which is what makes
    `/api/health` truthful immediately after a rollout instead of one lease
    later.

    Returns the ids dropped, so the caller can log what it inherited.
    """
    try:
        members = _decoded_job_ids(r.smembers(ACTIVE_RENDER_JOBS_KEY))
    except Exception as e:
        logger.warning("Active render job reconciliation skipped (Redis): %s", e)
        return []

    dropped: list[str] = []
    for job_id in members:
        try:
            r.srem(ACTIVE_RENDER_JOBS_KEY, job_id)
            r.delete(f"{ACTIVE_RENDER_META_PREFIX}{job_id}")
            r.delete(f"{CANCEL_JOB_PREFIX}{job_id}")
        except Exception as e:
            logger.warning("Failed to reconcile active render job %s: %s", job_id, e)
            continue
        dropped.append(job_id)

    if dropped:
        logger.warning(
            "Reconciled %d orphaned active render job(s) left by a previous "
            "worker instance: %s",
            len(dropped), ", ".join(sorted(dropped)),
        )
    return dropped


def _cancel_matching(matches) -> list[str]:
    """Cancel every queued and active job the `matches(task)` predicate accepts.

    Queued entries are pruned from RENDER_QUEUE so they never start; active jobs
    get the per-job cancel key the worker polls. Both are told on their render
    channel. `matches` receives the queue task dict, or for an active job its
    worker metadata with `job_id` merged in — a job whose metadata has expired
    matches nothing but a job_id, which is the conservative direction: we cancel
    only what we can still attribute.

    Returns the job_ids actually marked.
    """
    cancelled: list[str] = []

    for raw_task, task in _iter_queued_tasks():
        job_id = task.get("job_id")
        if not job_id or not matches(task):
            continue
        try:
            r.lrem(RENDER_QUEUE, 0, raw_task)
        except Exception as e:
            logger.warning("Failed to prune queued render %s: %s", job_id, e)
            continue
        _notify_cancelled(job_id, task.get("part"), emit_final=True)
        cancelled.append(job_id)

    # Deliberately the RAW set, not `active_job_ids()`. Cancelling is not a
    # reporting path: a caller holding a job_id holds a capability, and a lease
    # this process cannot read is not proof the render stopped — the worker
    # polls `yantra_render_cancel_job:<job_id>` regardless of any lease. Pruning
    # here would also delete the very cancel key being set. Truthfulness of the
    # *count* is a health concern (see prune_active_jobs); cancelling errs
    # toward acting on what the caller named.
    try:
        active_jobs = [jid for jid in r.smembers(ACTIVE_RENDER_JOBS_KEY) if jid]
    except Exception as e:
        logger.warning("Failed to read active render jobs for cancellation: %s", e)
        active_jobs = []

    for job_id in active_jobs:
        if job_id in cancelled:
            continue
        meta = _active_job_meta(job_id)
        if not matches({**meta, "job_id": job_id}):
            continue
        try:
            _set_job_cancel(job_id)
        except Exception as e:
            logger.warning("Failed to mark active render %s for cancellation: %s", job_id, e)
            continue
        _notify_cancelled(job_id, meta.get("part", ""), emit_final=True)
        cancelled.append(job_id)

    return cancelled


def cancel_render_jobs(job_ids) -> list[str]:
    """Cancel exactly the named jobs, and nothing else.

    `job_id`s are server-generated UUID4s published only on the requesting
    client's own SSE stream (the `job` event), so knowing one is the proof of
    entitlement that lets this endpoint stay open to anonymous callers.
    """
    wanted = {job_id for job_id in job_ids if job_id}
    if not wanted:
        return []
    cancelled = _cancel_matching(lambda task: task.get("job_id") in wanted)
    logger.info(
        "Render cancel by job_id: %d requested, %d marked", len(wanted), len(cancelled)
    )
    return cancelled


def cancel_request(request_id: str) -> list[str]:
    """Cancel one render request: its queued and active parts, and its future ones.

    The flag is set first so the render loop stops queueing further parts even if
    the sweep below races the part currently in flight.
    """
    if not request_id:
        return []
    try:
        r.set(_request_cancel_key(request_id), "1", ex=CANCEL_TTL_SECONDS)
    except Exception as e:
        logger.warning("Render cancel requested but Redis is unavailable: %s", e)
        return []

    cancelled = _cancel_matching(lambda task: task.get("request_id") == request_id)
    logger.info("Render cancel by request_id: %d jobs marked", len(cancelled))
    return cancelled


def snapshot_cancel_epoch() -> str:
    """Capture one boundary for every part of this request, including later frames.

    An empty string records admission before any live drain. It must remain
    distinct from an omitted snapshot when dispatching a later part.
    """
    try:
        return r.get(CANCEL_ALL_KEY) or ""
    except Exception:
        logger.debug("Failed to read cancel epoch", exc_info=True)
        return ""


def cancel_all_renders() -> bool:
    """Cancel every render on the box, queued and active, for every caller.

    Reachable over HTTP only via `POST /api/render-cancel {"all": true}`, which
    requires the platform-admin claim — the single backend replica means "every render"
    is literal, so this is an operator tool, not a client one.
    """
    # The TTL bounds the signal for in-flight tasks. It is not a cooldown.
    # Distinct tokens also distinguish back-to-back drains in the same second.
    epoch = uuid.uuid4().hex
    try:
        r.set(CANCEL_ALL_KEY, epoch, ex=CANCEL_EVENT_TTL_SECONDS)
    except Exception as e:
        logger.warning("Render cancel requested but Redis is unavailable: %s", e)
        return False

    def predates_drain(task):
        admitted = task.get("cancel_epoch")
        # A newer concurrent drain owns its own sweep.
        return admitted != epoch and (not admitted or snapshot_cancel_epoch() == epoch)

    cancelled = _cancel_matching(predates_drain)
    if cancelled:
        logger.info("Render cancel-all requested; marked %d jobs", len(cancelled))
    return bool(cancelled)


def _notify_cancelled(job_id: str, part: str, emit_final: bool = True) -> None:
    payload = build_render_event(
        RENDER_EVENT_CANCELLED,
        part=part or "",
        message="Render cancelled by user request",
        reason="user_request",
    )
    payload_json = json.dumps(payload)
    try:
        r.publish(render_channel_for_job(job_id), payload_json)
        if emit_final:
            r.publish(render_final_channel_for_job(job_id), payload_json)
    except Exception:
        logger.debug("Failed to notify cancellation for job %s", job_id, exc_info=True)


def _notify_error(job_id: str, part: str, message: str, emit_final: bool = True) -> None:
    payload = build_render_event(
        RENDER_EVENT_ERROR,
        part=part or "",
        error=message,
        message=message,
    )
    payload_json = json.dumps(payload)
    try:
        r.publish(render_channel_for_job(job_id), payload_json)
        if emit_final:
            r.publish(render_final_channel_for_job(job_id), payload_json)
    except Exception:
        logger.debug("Failed to notify render error for job %s", job_id, exc_info=True)


def _set_job_cancel(job_id: str) -> None:
    r.set(f"{CANCEL_JOB_PREFIX}{job_id}", "1", ex=CANCEL_TTL_SECONDS)


def cancel_openscad_render() -> bool:
    """Backward-compatible cancellation hook for OpenSCAD jobs."""
    return _cancel_by_engine("openscad")


def cancel_cadquery_render() -> bool:
    """Backward-compatible cancellation hook for CadQuery jobs."""
    return _cancel_by_engine("cadquery")


# `cancel_active_render()` used to live here as a "backward-compatible alias"
# for cancel_all_renders(). Its only caller was the unauthenticated WebSocket
# render channel, which gave any anonymous client a cancel-everything button.
# The alias is removed so that path cannot be reopened by accident; cancelling
# from a request goes through routes/engine/render.py::cancel_render_endpoint.


def _cancel_by_engine(engine: str) -> bool:
    """Cancel only jobs currently tracked for a specific engine."""
    return bool(_cancel_matching(lambda task: task.get("engine") == engine))
