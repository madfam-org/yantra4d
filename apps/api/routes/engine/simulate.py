"""
Simulate Blueprint

What each endpoint computes today:
- stress: a geometry-derived stress ESTIMATE (``stress_proxy_v1``), not a
  finite-element solve.
- physics: needs a physics solver backend; without one it answers 501
  ``physics_solver_unavailable`` and creates no job.
- optimize: a deterministic heuristic parameter estimate; no stress solver runs.
"""
import logging

from flask import Blueprint, jsonify, request

import rate_limits
from extensions import limiter
from middleware.auth import require_tier
from services.core.project_access import (
    artifact_slug_candidates,
    check_static_artifact_access,
    require_project_access,
)
from services.engine.render_artifacts import MESH_EXTENSIONS, find_latest_render_key
from services.geometry.stress_analyzer import compute_stress_field
from services.storage import local_artifact
from services.storage.base import InvalidArtifactKey, normalize_key
from tasks.optimization_tasks import METHOD as OPTIMIZE_METHOD
from tasks.optimization_tasks import get_opt_status, queue_optimization
from tasks.simulation_tasks import (
    PhysicsSolverUnavailable,
    get_job_status,
    physics_solver_available,
    queue_simulation,
)
from utils.route_helpers import error_response, handle_exceptions
from utils.validators import require_valid_slug

logger = logging.getLogger(__name__)

simulate_bp = Blueprint('simulate', __name__)

STRESS_METHOD = "geometry_proxy"
PHYSICS_SOLVER_UNAVAILABLE = "physics_solver_unavailable"
#: Meshes one stress request may name. The largest mode in the Commons has 7 parts.
MAX_STRESS_MESHES = 32


def _physics_unavailable_response():
    return error_response(
        "Physics simulation is not available: no physics solver is configured on this server.",
        501,
        error_code=PHYSICS_SOLVER_UNAVAILABLE,
    )


def _named_mesh_keys(slug: str, mesh_files) -> tuple[list[str], object]:
    """The store keys a stress request names, or the refusal to answer with.

    A name is the part of a render's URL after ``/static/``. It must be a mesh of
    *slug*. A slug may itself contain the ``_preview_`` marker, so the name is also
    held to the rule ``/static`` applies, which checks every project it could be from.
    """
    if not isinstance(mesh_files, list) or not 0 < len(mesh_files) <= MAX_STRESS_MESHES:
        return [], error_response(f"mesh_files must list 1 to {MAX_STRESS_MESHES} render files.", 400)

    keys = []
    for name in mesh_files:
        try:
            key = normalize_key(name)
        except InvalidArtifactKey:
            return [], error_response("mesh_files names an invalid render file.", 400)
        if slug not in artifact_slug_candidates(key) or not key.lower().endswith(MESH_EXTENSIONS):
            return [], error_response(f"mesh_files names a file that is not a render of '{slug}'.", 400)
        denied = check_static_artifact_access(key)
        if denied:
            return [], denied
        keys.append(key)
    return keys, None


@simulate_bp.route('/api/projects/<slug>/simulate/stress', methods=['POST'])
@require_valid_slug
@require_tier("pro")
@limiter.limit(rate_limits.ANALYSIS_THICKNESS)
@handle_exceptions
@require_project_access
def simulate_stress(slug: str):
    """Estimate stress fields from render geometry (not FEA).

    With ``mesh_files`` it answers one field per named render, in ``meshes``: the
    Studio names the parts on its stage. Without it, it answers the project's
    latest render in ``simulation``, which may be any one part and may come from
    another visitor's settings.
    """
    data = request.get_json(silent=True) or {}

    mesh_files = data.get("mesh_files")
    if mesh_files is not None:
        mesh_keys, refusal = _named_mesh_keys(slug, mesh_files)
        if refusal:
            return refusal
    else:
        latest = find_latest_render_key(slug)
        mesh_keys = [latest] if latest is not None else []

    no_mesh = f"No rendered mesh found for project '{slug}'."
    if not mesh_keys:
        return error_response(no_mesh, 409)

    fields = []
    try:
        force_x = data.get("force_x", 0.0)
        force_y = data.get("force_y", -10.0)
        force_z = data.get("force_z", 0.0)

        # The solver reads a mesh file; `local_artifact` provides one on either
        # backend — the artifact itself on disk, a temporary copy from a bucket.
        for mesh_key in mesh_keys:
            with local_artifact(mesh_key) as mesh_path:
                if mesh_path is None:
                    return error_response(no_mesh, 409)
                fields.append(compute_stress_field(
                    str(mesh_path), force_vector=(force_x, force_y, force_z)
                ))
    except FileNotFoundError:
        return error_response("Render file disappeared during the stress estimate", 404)
    except Exception as e:
        logger.exception("Stress estimate failed for %s", slug)
        return error_response(f"Stress estimate failed: {e!s}", 500)

    body = {
        "status": "success",
        "method": STRESS_METHOD,
        "approximation": True,
        "project": slug,
        "force_vector": {
            "x": force_x,
            "y": force_y,
            "z": force_z,
        },
    }
    if mesh_files is not None:
        body["meshes"] = [
            {"mesh_file": key, "simulation": field}
            for key, field in zip(mesh_keys, fields, strict=True)
        ]
    else:
        body["mesh_file"] = mesh_keys[0].rsplit("/", 1)[-1]
        body["simulation"] = fields[0]
    return jsonify(body)

@simulate_bp.route('/api/projects/<slug>/simulate/physics', methods=['POST'])
@require_valid_slug
@require_tier("pro")
@limiter.limit(rate_limits.SIMULATE_PHYSICS)
@handle_exceptions
@require_project_access
def start_physics_simulation(slug: str):
    """Queue a PPF physics simulation on the configured solver backend.

    Fails closed: without a solver backend it answers 501
    ``physics_solver_unavailable`` and creates no job.
    """
    if not physics_solver_available():
        return _physics_unavailable_response()

    data = request.get_json(silent=True) or {}
    
    parts = data.get("parts", [])
    kinematics = data.get("kinematics", {})
    
    if not parts or not kinematics:
        return error_response("Missing parts or kinematics manifest payload.", 400)
        
    try:
        job_id = queue_simulation(slug, parts, kinematics)
    except PhysicsSolverUnavailable:
        return _physics_unavailable_response()
    except Exception as e:
        logger.exception("Failed to dispatch simulation job")
        return error_response(f"Job dispatch failed: {e!s}", 500)
        
    return jsonify({
        "status": "success",
        "message": "Physics simulation queued.",
        "job_id": job_id
    }), 202

@simulate_bp.route('/api/projects/<slug>/simulate/physics/<job_id>', methods=['GET'])
@require_valid_slug
@handle_exceptions
@require_project_access
def get_physics_simulation_status(slug: str, job_id: str):
    """Polls the status of the asynchronous physics simulation task."""
    status_data = get_job_status(job_id)
    
    if not status_data:
        return error_response("Job not found.", 404)
        
    if status_data.get("slug") != slug:
        return error_response("Job does not belong to this project.", 403)
        
    response = {
        "status": status_data["status"],
        "progress": status_data["progress"],
        "frames": status_data["frames"],
        "error": status_data["error"],
    }
    for key in ["duration_ms", "metadata", "frames_generated", "created_at", "started_at", "finished_at"]:
        if key in status_data:
            response[key] = status_data[key]

    return jsonify(response)

@simulate_bp.route('/api/projects/<slug>/simulate/optimize', methods=['POST'])
@require_valid_slug
@require_tier("pro")
@limiter.limit(rate_limits.SIMULATE_OPTIMIZE)
@handle_exceptions
@require_project_access
def start_optimization(slug: str):
    """Start a heuristic parameter estimate (deterministic rule; no stress solver runs)."""
    data = request.get_json(silent=True) or {}
    original_params = data.get("params", {})
    
    if not original_params:
        return error_response("Missing base parameters for optimization constraint.", 400)
    
    try:
        job_id = queue_optimization(slug, original_params)
    except Exception as e:
        logger.exception("Failed to dispatch the heuristic parameter estimate")
        return error_response(f"Job dispatch failed: {e!s}", 500)

    return jsonify({
        "status": "success",
        "job_id": job_id,
        "method": OPTIMIZE_METHOD,
        "approximation": True,
    }), 202

@simulate_bp.route('/api/projects/<slug>/simulate/optimize/<job_id>', methods=['GET'])
@require_valid_slug
@handle_exceptions
@require_project_access
def get_optimization_status(slug: str, job_id: str):
    """Poll a heuristic parameter estimate job.

    ``current_sigma`` is a deprecated alias of ``current_score``, kept for one
    release so existing clients keep working. Both hold a heuristic score from
    a deterministic rule, not a computed stress; read ``current_score``.
    """
    status_data = get_opt_status(job_id)
    
    if not status_data:
        return error_response("Optimization job not found.", 404)
        
    if status_data.get("slug") != slug:
        return error_response("Optimization job does not belong to this project.", 403)
        
    response = {
        "status": status_data["status"],
        "method": status_data.get("method", OPTIMIZE_METHOD),
        "approximation": True,
        "progress": status_data["progress"],
        "best_params": status_data["best_params"],
        "logs": status_data["logs"],
        "error": status_data["error"],
    }
    for key in ["duration_ms", "current_score", "best_iteration", "current_params", "cancel_requested", "created_at", "started_at", "finished_at"]:
        if key in status_data:
            response[key] = status_data[key]
    if "current_score" in response:
        # Deprecated alias for one release; same value as current_score.
        response["current_sigma"] = response["current_score"]

    return jsonify(response)
