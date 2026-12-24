"""
BOM Blueprint
Handles /api/projects/<slug>/bom endpoint for bill of materials export.
"""
import ast
import csv
import io
import json
import logging
import operator

from flask import Blueprint, Response, jsonify, request

from services.core.project_access import require_project_access
from utils.project_resolver import find_project_dir, require_project
from utils.route_helpers import error_response
from utils.validators import require_valid_slug

bom_bp = Blueprint("bom", __name__)
logger = logging.getLogger(__name__)

_SAFE_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}


def _safe_eval_formula(formula, params: dict):
    """Evaluate a simple arithmetic formula with parameter substitution.

    Uses an AST-based evaluator that only permits numeric constants and
    basic arithmetic operators (+, -, *, /). No builtins, no attribute
    access, no function calls.
    """
    if isinstance(formula, (int, float)):
        return formula

    expr = str(formula)
    # Substitute parameter names with their values (longest-first to avoid partial matches)
    for key, value in sorted(params.items(), key=lambda x: -len(x[0])):
        expr = expr.replace(key, str(value))

    try:
        tree = ast.parse(expr, mode="eval")
    except SyntaxError:
        raise ValueError(f"Unsafe expression: {formula}")

    return _eval_node(tree.body, formula)


def _eval_node(node, original_formula):
    """Recursively evaluate an AST node, allowing only safe operations."""
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.BinOp):
        op = _SAFE_OPS.get(type(node.op))
        if op is None:
            raise ValueError(f"Unsafe expression: {original_formula}")
        return op(_eval_node(node.left, original_formula), _eval_node(node.right, original_formula))
    if isinstance(node, ast.UnaryOp):
        op = _SAFE_OPS.get(type(node.op))
        if op is None:
            raise ValueError(f"Unsafe expression: {original_formula}")
        return op(_eval_node(node.operand, original_formula))
    raise ValueError(f"Unsafe expression: {original_formula}")


def hardware_items(manifest: dict) -> list[dict]:
    """Bought parts in the bill of materials, each with ``id``, ``label`` and
    ``quantity_formula``.

    The manifest schema allows ``{"hardware": [...]}`` and two older formats that
    are a bare list, name the part ``item`` and give it no id.
    """
    bom = manifest.get("bom") or {}
    if isinstance(bom, dict):
        return bom.get("hardware") or []
    return [
        {
            **item,
            "id": item.get("id", f"item_{position}"),
            "label": item.get("label", item.get("item")),
            "quantity_formula": item.get("quantity_formula", item.get("qty", 1)),
        }
        for position, item in enumerate(bom, start=1)
    ]


def _load_manifest(slug: str):
    project_dir = find_project_dir(slug)
    if project_dir is None:
        return None
    manifest_path = project_dir / "project.json"
    if not manifest_path.is_file():
        return None
    with open(manifest_path) as f:
        return json.load(f)


@bom_bp.route("/api/projects/<slug>/bom", methods=["GET"])
@require_valid_slug
@require_project()
@require_project_access
def get_bom(slug: str, project_dir) -> Response | tuple[Response, int]:
    """Return BOM as JSON or CSV based on Accept header / format query param."""
    manifest_path = project_dir / "project.json"
    if not manifest_path.is_file():
        return error_response("Project manifest not found", 404)
    with open(manifest_path) as f:
        manifest = json.load(f)

    hardware = hardware_items(manifest)
    if not hardware:
        return error_response("No BOM defined for this project", 404)

    # Get parameter values from query string
    params = {}
    for p in manifest.get("parameters", []):
        val = request.args.get(p["id"])
        if val is not None:
            try:
                params[p["id"]] = float(val) if "." in val else int(val)
            except ValueError:
                params[p["id"]] = val
        else:
            params[p["id"]] = p.get("default", 0)

    rows = []
    for item in hardware:
        try:
            qty = _safe_eval_formula(item["quantity_formula"], params)
        except Exception:
            qty = item["quantity_formula"]

        label = item.get("label", item["id"])
        if isinstance(label, dict):
            label = label.get("en", label.get("es", item["id"]))

        rows.append({
            "id": item["id"],
            "label": label,
            "quantity": qty,
            "unit": item.get("unit", "pcs"),
            "supplier_url": item.get("supplier_url", ""),
        })

    fmt = request.args.get("format", "json")
    if fmt == "csv" or "text/csv" in (request.headers.get("Accept") or ""):
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=["id", "label", "quantity", "unit", "supplier_url"])
        writer.writeheader()
        writer.writerows(rows)
        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": f"attachment; filename={slug}_bom.csv"},
        )

    return jsonify({"bom": rows})
