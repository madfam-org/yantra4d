"""Tests for datasheet generation API."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))


@pytest.fixture
def app(tmp_path, monkeypatch):
    from config import Config
    monkeypatch.setattr(Config, "PROJECTS_DIR", tmp_path)

    project_dir = tmp_path / "test-project"
    project_dir.mkdir()
    manifest = {
        "project": {"thumbnail": "thumb.png", "tags": ["test"], "difficulty": "beginner", "name": "Test Project", "slug": "test-project", "version": "1.0.0", "description": "A test project"},
        "modes": [{"id": "default", "scad_file": "main.scad", "label": {"en": "Default"}, "parts": ["main"], "estimate": {"base_units": 1, "formula": "constant"}}],
        "parts": [{"id": "main", "render_mode": 0, "label": {"en": "Main"}, "default_color": "#fff"}],
        "parameters": [
            {"id": "width", "type": "number", "default": 50, "min": 10, "max": 100, "label": {"en": "Width"}},
            {"id": "height", "type": "number", "default": 30, "label": {"en": "Height"}},
        ],
        "estimate_constants": {"base_time": 5, "per_unit": 2, "per_part": 8},
        "bom": {
            "hardware": [
                {"id": "screw", "label": {"en": "M3 Screw"}, "quantity_formula": "4", "unit": "pcs"},
                {"id": "nut", "label": {"en": "M3 Nut"}, "quantity_formula": "4", "unit": "pcs"},
            ]
        },
        "assembly_steps": [
            {"step": 1, "label": {"en": "Attach base"}, "notes": {"en": "Use M3 screws"}},
            {"step": 2, "label": {"en": "Add top plate"}},
        ],
    }
    (project_dir / "project.json").write_text(json.dumps(manifest))
    (project_dir / "main.scad").write_text("cube(10);")

    from app import create_app
    flask_app = create_app()
    flask_app.config["TESTING"] = True
    return flask_app


@pytest.fixture
def client(app):
    return app.test_client()


class TestDatasheetHTML:
    def test_html_datasheet(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html")
        assert res.status_code == 200
        assert res.content_type.startswith("text/html")
        html = res.get_data(as_text=True)
        assert "Test Project" in html
        assert "Width" in html

    def test_html_includes_params(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html&width=75")
        html = res.get_data(as_text=True)
        assert "75" in html

    def test_html_includes_bom(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html")
        html = res.get_data(as_text=True)
        assert "M3 Screw" in html

    def test_html_includes_description(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html")
        html = res.get_data(as_text=True)
        assert "A test project" in html

    def test_lang_param(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html&lang=en")
        assert res.status_code == 200


class TestDatasheetPDF:
    def test_pdf_with_reportlab(self, client):
        try:
            import reportlab  # noqa: F401
        except ImportError:
            pytest.skip("reportlab not installed")
        res = client.get("/api/projects/test-project/datasheet?format=pdf")
        assert res.status_code == 200
        assert res.content_type == "application/pdf"
        assert res.headers.get("Content-Disposition")

    def test_pdf_fallback_to_html(self, client, monkeypatch):
        monkeypatch.setattr("routes.projects.datasheet.HAS_REPORTLAB", False)
        res = client.get("/api/projects/test-project/datasheet?format=pdf")
        assert res.status_code == 200
        assert res.content_type.startswith("text/html")


class TestDatasheetRealManifests:
    """Shapes the published cartridges use, which the plain fixture above does not."""

    @pytest.fixture
    def manifest(self, app, tmp_path):
        path = tmp_path / "test-project" / "project.json"

        def update(**changes):
            data = json.loads(path.read_text())
            data["project"].update(changes.pop("project", {}))
            data.update(changes)
            path.write_text(json.dumps(data))

        # Every published cartridge translates its description.
        update(project={"description": {"en": "A bin", "es": "Una caja"}})
        return update

    @staticmethod
    def _pdf_text(monkeypatch, client, query=""):
        """Everything the PDF prints, read from the paragraphs that were built."""
        datasheet = pytest.importorskip("routes.projects.datasheet")
        if not datasheet.HAS_REPORTLAB:
            pytest.skip("reportlab not installed")
        printed = []
        real = datasheet.Paragraph

        def record(text, *args, **kwargs):
            paragraph = real(text, *args, **kwargs)
            printed.append(paragraph.getPlainText())
            return paragraph

        monkeypatch.setattr(datasheet, "Paragraph", record)
        res = client.get(f"/api/projects/test-project/datasheet?format=pdf{query}")
        assert res.status_code == 200
        assert res.data.startswith(b"%PDF-")
        return printed

    def test_pdf_prints_the_description_in_the_requested_language(self, client, manifest, monkeypatch):
        assert "A bin" in self._pdf_text(monkeypatch, client)
        assert "Una caja" in self._pdf_text(monkeypatch, client, "&lang=es")
        # No French text: English, as for every other label.
        assert "A bin" in self._pdf_text(monkeypatch, client, "&lang=fr")

    def test_html_prints_the_description_in_the_requested_language(self, client, manifest):
        body = client.get("/api/projects/test-project/datasheet?format=html&lang=es").get_data(as_text=True)
        assert "<p>Una caja</p>" in body

    def test_pdf_prints_markup_characters_as_text(self, client, manifest, monkeypatch):
        manifest(
            project={"name": "Grommet & <Fitting>", "description": {"en": "Walls < 2 mm & <b> stays"}},
            assembly_steps=[{"step": 1, "label": {"en": "Insert springs & <caps>"}, "notes": {"en": "a < b"}}],
        )
        printed = self._pdf_text(monkeypatch, client)
        assert "Grommet & <Fitting> — Datasheet" in printed
        assert "Walls < 2 mm & <b> stays" in printed
        assert "Step 1: Insert springs & <caps>" in printed

    @pytest.mark.parametrize("quantity", [{"quantity_formula": "hinges"}, {"qty": 6}])
    def test_older_bom_lists_are_printed(self, client, manifest, monkeypatch, quantity):
        manifest(bom=[{"item": {"en": "Hinge screws", "es": "Tornillos"}, **quantity}])
        shown = str(next(iter(quantity.values())))
        printed = self._pdf_text(monkeypatch, client, "&lang=es")
        assert "Tornillos" in printed
        assert shown in printed
        body = client.get("/api/projects/test-project/datasheet?format=html&lang=es").get_data(as_text=True)
        assert f"<td>Tornillos</td><td>{shown}</td>" in body

    def test_unnumbered_steps_are_numbered_in_order(self, client, manifest, monkeypatch):
        manifest(assembly_steps=[{"en": "Print it", "es": "Imprime"}, {"en": "Close it", "es": "Cierra"}])
        printed = self._pdf_text(monkeypatch, client, "&lang=es")
        assert "Step 1: Imprime" in printed
        assert "Step 2: Cierra" in printed


class TestDatasheetErrors:
    def test_nonexistent_project(self, client):
        res = client.get("/api/projects/nonexistent/datasheet")
        assert res.status_code == 404

    def test_default_format(self, client):
        res = client.get("/api/projects/test-project/datasheet")
        assert res.status_code == 200

    def test_param_type_coercion(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html&width=75.5")
        assert res.status_code == 200
        html = res.get_data(as_text=True)
        assert "75.5" in html

    def test_param_string_value(self, client):
        res = client.get("/api/projects/test-project/datasheet?format=html&width=abc")
        assert res.status_code == 200
