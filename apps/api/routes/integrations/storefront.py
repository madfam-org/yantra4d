"""
Storefront Blueprint — customer-facing view of a project.

Endpoints:
  GET /api/projects/<slug>/storefront
      Returns a storefront-safe manifest: developer fields stripped,
      only customer-relevant data exposed. The sibling constraint_scope
      lists public parameter IDs per mode for cross-parameter review.
      It is null when the scope cannot be determined.

  GET /api/projects/<slug>/share/<preset_id>
      Returns a shareable configuration URL for a specific preset.
"""

import json
import logging

from flask import Blueprint, jsonify, request

from services.core.project_access import require_project_access
from utils.project_resolver import find_project_dir
from utils.route_helpers import error_response
from utils.validators import require_valid_slug

storefront_bp = Blueprint("storefront", __name__)
logger = logging.getLogger(__name__)

# Fields stripped from the storefront manifest (developer-only)
_STRIP_PARAM_FIELDS = {"group", "visibility_level", "hidden", "visible_in_modes"}
_STRIP_MODE_FIELDS = {"scad_file", "estimate"}
_STRIP_ROOT_FIELDS = {
    "estimate_constants", "verification", "parameter_groups",
    "export_formats",
}


def _load_manifest(slug: str) -> dict | None:
    project_dir = find_project_dir(slug)
    if project_dir is None:
        return None
    p = project_dir / "project.json"
    if not p.is_file():
        return None
    return json.loads(p.read_text())


def _sanitize_for_storefront(manifest: dict, mode_id: str | None = None) -> dict:
    """
    Return a copy of the manifest with developer-only fields removed.
    Optionally filter parameters to a specific mode.
    """
    import copy
    m = copy.deepcopy(manifest)

    # Strip root-level developer fields
    for field in _STRIP_ROOT_FIELDS:
        m.pop(field, None)

    # Strip developer fields from parameters
    params = m.get("parameters", [])
    filtered_params = []
    for p in params:
        # Skip hidden parameters
        if p.get("hidden"):
            continue
        # Filter by mode if requested
        if mode_id and "visible_in_modes" in p and mode_id not in p["visible_in_modes"]:
            continue
        # Strip developer-only fields
        clean = {k: v for k, v in p.items() if k not in _STRIP_PARAM_FIELDS}
        filtered_params.append(clean)
    m["parameters"] = filtered_params

    # Strip developer fields from modes
    for mode in m.get("modes", []):
        for field in _STRIP_MODE_FIELDS:
            mode.pop(field, None)

    return m


def _constraint_scope(manifest: dict, safe: dict) -> dict[str, list[str]] | None:
    """Public parameter IDs usable together per mode, separate from the pinned manifest."""
    modes = [mode.get("id") for mode in safe.get("modes", [])]
    if not modes or not all(isinstance(mode, str) and mode.strip() for mode in modes):
        return None
    if len(set(modes)) != len(modes):
        return None
    scope = {mode: [] for mode in modes}
    public = {p["id"] for p in safe["parameters"] if isinstance(p.get("id"), str)}
    if len(public) != len(safe["parameters"]) or not all(key.strip() for key in public):
        return None
    assigned: set[str] = set()
    for param in manifest.get("parameters", []):
        key = param.get("id")
        if not isinstance(key, str) or key not in public:
            continue
        # A filtered or hidden duplicate cannot attest to the public input.
        if key in assigned or param.get("hidden"):
            return None
        assigned.add(key)
        visible = param.get("visible_in_modes", modes)
        applies = param.get("modes", [])
        for names in (visible, applies):
            if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
                return None
        for mode in modes:
            if mode in visible and (not applies or mode in applies):
                scope[mode].append(key)
    return scope if assigned == public else None


@storefront_bp.route("/api/projects/<slug>/storefront", methods=["GET"])
@require_valid_slug
@require_project_access
def get_storefront_manifest(slug: str):
    """
    Return a storefront-safe manifest for the given project.
    Query params:
      ?mode=<mode_id>  — filter parameters to this mode only
    """
    manifest = _load_manifest(slug)
    if not manifest:
        return error_response(f"Project '{slug}' not found", 404)

    mode_id = request.args.get("mode")
    safe = _sanitize_for_storefront(manifest, mode_id)

    return jsonify({
        "slug": slug,
        "storefront": True,
        "manifest": safe,
        "constraint_scope": _constraint_scope(manifest, safe),
    })


@storefront_bp.route("/api/projects/<slug>/share/<preset_id>", methods=["GET"])
@require_valid_slug
@require_project_access
def get_share_url(slug: str, preset_id: str):
    """
    Return a shareable URL for a specific preset configuration.
    The URL encodes the preset's parameter values as query params.
    """
    manifest = _load_manifest(slug)
    if not manifest:
        return error_response(f"Project '{slug}' not found", 404)

    presets = manifest.get("presets", [])
    # Some manifests name their presets with `slug` instead of `id`.
    preset = next((p for p in presets if (p.get("id") or p.get("slug")) == preset_id), None)
    if not preset:
        return error_response(f"Preset '{preset_id}' not found in project '{slug}'", 404)

    from utils.studio_url import build_project_url

    values = preset.get("values", {})
    share_url = build_project_url(slug, mode="storefront", preset_id=preset_id, params=values)

    return jsonify({
        "slug": slug,
        "preset_id": preset_id,
        "preset_label": preset.get("label", preset_id),
        "values": values,
        "share_url": share_url,
    })
