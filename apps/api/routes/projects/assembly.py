"""
Assembly Blueprint — auto-generate assembly steps from BOSL2 attach() graphs.

Endpoints:
  GET  /api/projects/<slug>/assembly-steps
       Returns auto-generated assembly steps (does NOT modify project.json).

  POST /api/projects/<slug>/assembly-steps/write
       Writes the generated steps back into project.json (merges with manual steps).
"""

import json
import logging
from pathlib import Path

from flask import Blueprint, jsonify, request

from middleware.auth import require_tier
from routes.editor.editor import require_writable_cartridge
from services.core.assembly_generator import (
    generate_assembly_steps,
    merge_assembly_steps,
    read_assembly_steps,
)
from services.core.project_access import require_project_access
from services.core.scad_analyzer import analyze_directory
from utils.project_resolver import require_project
from utils.route_helpers import error_response
from utils.validators import require_valid_slug

assembly_bp = Blueprint("assembly", __name__)
logger = logging.getLogger(__name__)


def _load_manifest(project_dir: Path) -> dict | None:
    p = project_dir / "project.json"
    if not p.is_file():
        return None
    return json.loads(p.read_text())


@assembly_bp.route("/api/projects/<slug>/assembly-steps", methods=["GET"])
@require_valid_slug
@require_project()
@require_project_access
def get_assembly_steps(slug: str, project_dir):
    """
    Auto-generate assembly steps from BOSL2 attach() calls in the project's SCAD files.
    Returns the generated steps without modifying project.json.
    """
    manifest = _load_manifest(project_dir)
    if not manifest:
        return error_response(f"No project.json found for '{slug}'", 404)

    try:
        analysis = analyze_directory(project_dir)
    except Exception as exc:
        logger.exception("SCAD analysis failed for %s", slug)
        return error_response(f"SCAD analysis failed: {exc}", 500)

    try:
        steps = generate_assembly_steps(manifest, analysis)
    except Exception as exc:
        logger.exception("Assembly generation failed for %s", slug)
        return error_response(f"Assembly generation failed: {exc}", 500)

    existing = read_assembly_steps(manifest)
    has_manual = any(not s.get("_auto_generated") for s in existing)

    return jsonify({
        "slug": slug,
        "source": "bosl2_attach_graph",
        "has_manual_steps": has_manual,
        "step_count": len(steps),
        "assembly_steps": steps,
    })


@assembly_bp.route("/api/projects/<slug>/assembly-steps/write", methods=["POST"])
@require_valid_slug
@require_tier("pro")
@require_project_access
@require_writable_cartridge
@require_project()
def write_assembly_steps(slug: str, project_dir):
    """
    Write auto-generated assembly steps back into project.json.
    Merges with any existing manually-authored steps (manual steps take precedence).

    Body (optional JSON):
      { "merge": true }   — merge with existing manual steps (default)
      { "merge": false }  — replace all steps with generated ones
    """
    manifest = _load_manifest(project_dir)
    if not manifest:
        return error_response(f"No project.json found for '{slug}'", 404)

    body = request.get_json(silent=True) or {}
    do_merge = body.get("merge", True)

    try:
        analysis = analyze_directory(project_dir)
        generated = generate_assembly_steps(manifest, analysis)
    except Exception as exc:
        logger.exception("Assembly generation failed for %s", slug)
        return error_response(f"Assembly generation failed: {exc}", 500)

    existing = read_assembly_steps(manifest)
    final_steps = merge_assembly_steps(existing, generated) if do_merge else generated

    manifest["assembly_steps"] = final_steps

    manifest_path = project_dir / "project.json"
    try:
        manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    except OSError as exc:
        return error_response(f"Failed to write project.json: {exc}", 500)

    logger.info("Wrote %d assembly steps to %s/project.json", len(final_steps), slug)
    return jsonify({
        "slug": slug,
        "written": len(final_steps),
        "merged": do_merge,
        "assembly_steps": final_steps,
    })
