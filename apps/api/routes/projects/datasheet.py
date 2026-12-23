"""
Datasheet Blueprint
Handles /api/projects/<slug>/datasheet endpoint for PDF generation.
Uses reportlab if available, falls back to HTML.
"""
import html
import io
import json
import logging

from flask import Blueprint, Response, request

from services.core.project_access import require_project_access
from utils.project_resolver import require_project
from utils.route_helpers import error_response
from utils.validators import require_valid_slug

datasheet_bp = Blueprint("datasheet", __name__)
logger = logging.getLogger(__name__)

try:
    from reportlab.lib import colors as rl_colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        Paragraph,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    HAS_REPORTLAB = True
except ImportError:
    HAS_REPORTLAB = False


def _load_manifest(project_dir):
    manifest_path = project_dir / "project.json"
    if not manifest_path.is_file():
        return None
    with open(manifest_path) as f:
        return json.load(f)


def _localized(val, lang="en") -> str:
    """Text for ``lang`` from a manifest value: a plain string or a translation map."""
    if isinstance(val, dict):
        val = val.get(lang, val.get("en", ""))
    return "" if val is None else str(val)


def _get_label(obj, key="label", lang="en") -> str:
    return _localized(obj.get(key, obj.get("id", "")), lang)


def _hardware_rows(manifest: dict, lang: str) -> list[list[str]]:
    """Item, quantity and unit for each part in the bill of materials.

    The manifest schema allows ``{"hardware": [...]}`` and two older formats
    that are a bare list and name the part ``item``.
    """
    bom = manifest.get("bom") or {}
    hardware = bom if isinstance(bom, list) else bom.get("hardware") or []
    return [
        [
            _get_label(item, "label" if "label" in item else "item", lang),
            str(item.get("quantity_formula", item.get("qty", ""))),
            item.get("unit", "pcs"),
        ]
        for item in hardware
    ]


def _assembly_rows(manifest: dict, lang: str) -> list[tuple]:
    """Number, label and note for each assembly step.

    An older format is a bare translation map, numbered by its position.
    """
    return [
        (
            step.get("step", position),
            _localized(step["label"] if "label" in step else step, lang),
            _localized(step.get("notes"), lang),
        )
        for position, step in enumerate(manifest.get("assembly_steps") or [], start=1)
    ]


def _pdf_table(header: list[str], rows: list[list[str]], widths: list[int]):
    """A bordered table whose cells wrap, so a long label never covers the next column."""
    cell = ParagraphStyle("DatasheetCell", fontName="Helvetica", fontSize=9, leading=11)
    table = Table(
        [header, *([Paragraph(html.escape(text), cell) for text in row] for row in rows)],
        colWidths=widths,
    )
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), rl_colors.grey),
        ("TEXTCOLOR", (0, 0), (-1, 0), rl_colors.whitesmoke),
        ("GRID", (0, 0), (-1, -1), 0.5, rl_colors.grey),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    return table


def _generate_pdf(manifest: dict, params: dict, lang: str = "en") -> bytes:
    """Generate a PDF datasheet using reportlab."""
    # Paragraph parses its text as markup, so manifest text is escaped first.
    esc = html.escape
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=15 * mm, bottomMargin=15 * mm)
    styles = getSampleStyleSheet()
    elements = []

    # Title
    project = manifest.get("project", {})
    elements.append(Paragraph(f"{esc(str(project.get('name', 'Project')))} — Datasheet", styles["Title"]))
    elements.append(Spacer(1, 10))

    if project.get("description"):
        elements.append(Paragraph(esc(_localized(project["description"], lang)), styles["Normal"]))
        elements.append(Spacer(1, 10))

    # Parameters table
    elements.append(Paragraph("Parameters", styles["Heading2"]))
    param_data = []
    for p in manifest.get("parameters", []):
        label = _get_label(p, "label", lang)
        value = params.get(p["id"], p.get("default", ""))
        param_data.append([label, str(value)])

    if param_data:
        elements.append(_pdf_table(["Parameter", "Value"], param_data, [200, 200]))
        elements.append(Spacer(1, 10))

    # BOM table
    hardware = _hardware_rows(manifest, lang)
    if hardware:
        elements.append(Paragraph("Bill of Materials", styles["Heading2"]))
        elements.append(_pdf_table(["Item", "Quantity", "Unit"], hardware, [200, 100, 100]))
        elements.append(Spacer(1, 10))

    # Assembly steps
    steps = _assembly_rows(manifest, lang)
    if steps:
        elements.append(Paragraph("Assembly Instructions", styles["Heading2"]))
        for number, label, notes in steps:
            elements.append(Paragraph(f"Step {number}: {esc(label)}", styles["Normal"]))
            if notes:
                elements.append(Paragraph(f"  Note: {esc(notes)}", styles["Italic"]))
        elements.append(Spacer(1, 10))

    doc.build(elements)
    return buf.getvalue()


def _generate_html(manifest: dict, params: dict, lang: str = "en") -> str:
    """Generate a simple HTML datasheet as fallback."""
    esc = html.escape
    project = manifest.get("project", {})
    name = esc(str(project.get("name", "")))
    out = f"<html><head><title>{name} Datasheet</title></head><body>"
    out += f"<h1>{name} — Datasheet</h1>"

    if project.get("description"):
        out += f"<p>{esc(_localized(project['description'], lang))}</p>"

    out += "<h2>Parameters</h2><table border='1' cellpadding='4'><tr><th>Parameter</th><th>Value</th></tr>"
    for p in manifest.get("parameters", []):
        label = esc(_get_label(p, "label", lang))
        value = esc(str(params.get(p["id"], p.get("default", ""))))
        out += f"<tr><td>{label}</td><td>{value}</td></tr>"
    out += "</table>"

    hardware = _hardware_rows(manifest, lang)
    if hardware:
        out += "<h2>Bill of Materials</h2><table border='1' cellpadding='4'><tr><th>Item</th><th>Qty</th><th>Unit</th></tr>"
        for row in hardware:
            out += "<tr>" + "".join(f"<td>{esc(cell)}</td>" for cell in row) + "</tr>"
        out += "</table>"

    out += "</body></html>"
    return out


@datasheet_bp.route("/api/projects/<slug>/datasheet", methods=["GET"])
@require_valid_slug
@require_project()
@require_project_access
def generate_datasheet(slug: str, project_dir) -> Response | tuple[Response, int]:
    """Generate a project datasheet as PDF (if reportlab available) or HTML."""
    manifest = _load_manifest(project_dir)
    if not manifest:
        return error_response("Project not found", 404)

    lang = request.args.get("lang", "en")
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

    fmt = request.args.get("format", "pdf" if HAS_REPORTLAB else "html")

    if fmt == "pdf" and HAS_REPORTLAB:
        pdf_bytes = _generate_pdf(manifest, params, lang)
        return Response(
            pdf_bytes,
            mimetype="application/pdf",
            headers={"Content-Disposition": f"attachment; filename={slug}_datasheet.pdf"},
        )

    html = _generate_html(manifest, params, lang)
    return Response(html, mimetype="text/html")
