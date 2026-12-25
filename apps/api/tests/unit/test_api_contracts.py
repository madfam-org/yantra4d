import json
from pathlib import Path

import pytest
import yaml
from openapi_schema_validator import validate

# ---------------------------------------------------------------------------
# OpenAPI Setup
# ---------------------------------------------------------------------------

OPENAPI_PATH = Path(__file__).parent.parent.parent.parent.parent / "docs" / "reference" / "openapi.yaml"
with open(OPENAPI_PATH) as f:
    OPENAPI_SPEC = yaml.safe_load(f)

def assert_matches_schema(data, schema_name):
    """Validate a Python dict against a schema component in the OpenAPI spec."""
    from referencing import Registry, Resource
    from referencing.jsonschema import DRAFT202012

    schema = OPENAPI_SPEC["components"]["schemas"][schema_name]
    resource = Resource.from_contents(OPENAPI_SPEC, default_specification=DRAFT202012)
    registry = Registry().with_resource("openapi.yaml", resource)

    try:
        validate(instance=data, schema=schema, registry=registry)
    except Exception as e:
        pytest.fail(f"JSON schema validation failed for {schema_name}: {e}")

# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def sample_project(tmp_path):
    """Create a minimal project on disk and return its slug."""
    slug = "contract-test"
    project_dir = tmp_path / slug
    project_dir.mkdir()
    manifest = {
        "project": {"thumbnail": "thumb.png", "tags": ["test"], "difficulty": "beginner", 
            "name": "Contract Test Project",
            "slug": slug,
            "version": "1.0.0",
            "description": {"en": "Test project for contract validation", "es": "Proyecto de prueba"}
        },
        "modes": [
            {
                "id": "default",
                "scad_file": "main.scad",
                "label": {"en": "Default", "es": "Predeterminado"},
                "parts": ["body"],
                "estimate": {"base_units": 1, "formula": "constant"},
            }
        ],
        "parts": [
            {
                "id": "body",
                "render_mode": 0,
                "label": {"en": "Body", "es": "Cuerpo"},
                "default_color": "#3498db",
            }
        ],
        "parameters": [
            {
                "id": "size",
                "type": "slider",
                "default": 10,
                "min": 5,
                "max": 50,
                "step": 1,
                "label": {"en": "Size", "es": "Tamaño"},
                "visible_in_modes": ["default"],
            }
        ],
        "presets": [
            {
                "id": "small",
                "label": {"en": "Small", "es": "Pequeño"},
                "values": {"size": 10},
            }
        ],
        "estimate_constants": {
            "base_time": 5,
            "per_unit": 2,
            "per_part": 8,
            "fn_factor": 48,
            "wasm_multiplier": 3,
            "warning_threshold_seconds": 60,
        },
    }
    (project_dir / "project.json").write_text(json.dumps(manifest))
    (project_dir / "main.scad").write_text("cube($size);")
    return slug


@pytest.fixture
def app(sample_project):
    from app import create_app

    flask_app = create_app()
    flask_app.config["TESTING"] = True
    return flask_app


@pytest.fixture
def client(app):
    return app.test_client()


# ---------------------------------------------------------------------------
# /api/health
# ---------------------------------------------------------------------------

class TestHealthContract:
    def test_returns_200(self, client):
        res = client.get("/api/health")
        assert res.status_code == 200
        assert_matches_schema(res.get_json(), "HealthResponse")

    def test_has_required_fields(self, client):
        data = client.get("/api/health").get_json()
        assert "status" in data
        assert "checks" in data
        assert isinstance(data["status"], str)
        assert isinstance(data["checks"], dict)
        assert "openscad" in data["checks"]


# ---------------------------------------------------------------------------
# /api/projects
# ---------------------------------------------------------------------------

class TestProjectsListContract:
    def test_returns_200(self, client):
        res = client.get("/api/projects")
        assert res.status_code == 200
        data = res.get_json()
        assert isinstance(data, list)
        for d in data:
            assert_matches_schema(d, "ProjectSummary")

    def test_returns_array(self, client):
        data = client.get("/api/projects").get_json()
        assert isinstance(data, list)

    def test_project_entry_shape(self, client, sample_project):
        data = client.get("/api/projects").get_json()
        assert len(data) >= 1
        entry = next((p for p in data if p["slug"] == sample_project), None)
        assert entry is not None
        # Required fields
        assert "slug" in entry
        assert "name" in entry


# ---------------------------------------------------------------------------
# GET /api/materials
# ---------------------------------------------------------------------------

class TestMaterialsListContract:
    def test_matches_the_documented_schema(self, client):
        """The reference described `{"materials": [...]}`; the API answers the list itself."""
        res = client.get("/api/materials")
        assert res.status_code == 200
        body = res.get_json()
        assert body, "an empty list would match any array schema"
        schema = OPENAPI_SPEC["paths"]["/api/materials"]["get"]["responses"]["200"]["content"][
            "application/json"]["schema"]
        validate(instance=body, schema=schema)


# ---------------------------------------------------------------------------
# /api/projects/<slug>/manifest
# ---------------------------------------------------------------------------

class TestManifestContract:
    def test_returns_200(self, client, sample_project):
        res = client.get(f"/api/projects/{sample_project}/manifest")
        assert res.status_code == 200
        assert_matches_schema(res.get_json(), "Manifest")

    def test_has_top_level_keys(self, client, sample_project):
        data = client.get(f"/api/projects/{sample_project}/manifest").get_json()
        for key in ("project", "modes", "parts", "parameters", "estimate_constants"):
            assert key in data, f"Missing top-level key: {key}"

    def test_project_section_shape(self, client, sample_project):
        data = client.get(f"/api/projects/{sample_project}/manifest").get_json()
        proj = data["project"]
        assert proj["slug"] == sample_project
        assert isinstance(proj["name"], str)
        assert isinstance(proj["version"], str)

    def test_modes_are_array(self, client, sample_project):
        data = client.get(f"/api/projects/{sample_project}/manifest").get_json()
        modes = data["modes"]
        assert isinstance(modes, list)
        assert len(modes) >= 1
        mode = modes[0]
        for key in ("id", "scad_file", "label", "parts", "estimate"):
            assert key in mode, f"Mode missing key: {key}"

    def test_parts_are_array(self, client, sample_project):
        data = client.get(f"/api/projects/{sample_project}/manifest").get_json()
        parts = data["parts"]
        assert isinstance(parts, list)
        assert len(parts) >= 1
        part = parts[0]
        for key in ("id", "render_mode", "label", "default_color"):
            assert key in part, f"Part missing key: {key}"

    def test_parameters_are_array(self, client, sample_project):
        data = client.get(f"/api/projects/{sample_project}/manifest").get_json()
        params = data["parameters"]
        assert isinstance(params, list)
        if len(params) > 0:
            p = params[0]
            for key in ("id", "type", "default"):
                assert key in p, f"Parameter missing key: {key}"

    def test_nonexistent_project_returns_404(self, client):
        res = client.get("/api/projects/nonexistent-slug/manifest")
        assert res.status_code == 404


# ---------------------------------------------------------------------------
# /api/estimate
# ---------------------------------------------------------------------------

class TestEstimateContract:
    def test_returns_200(self, client, sample_project):
        res = client.post(
            "/api/estimate",
            json={"project": sample_project, "mode": "default", "scad_file": "main.scad", "parameters": {}},
        )
        assert res.status_code == 200
        assert_matches_schema(res.get_json(), "EstimateResponse")

    def test_has_estimated_seconds(self, client, sample_project):
        data = client.post(
            "/api/estimate",
            json={"project": sample_project, "mode": "default", "scad_file": "main.scad", "parameters": {}},
        ).get_json()
        assert "estimated_seconds" in data
        assert isinstance(data["estimated_seconds"], (int, float))
        assert data["estimated_seconds"] > 0


# ---------------------------------------------------------------------------
# /api/render (shape validation only — no real OpenSCAD)
# ---------------------------------------------------------------------------

class TestRenderContract:
    def test_missing_mode_returns_400(self, client):
        res = client.post("/api/render", json={})
        assert res.status_code == 400

    def test_bad_mode_returns_error(self, client, sample_project):
        res = client.post(
            "/api/render",
            json={"project": sample_project, "mode": "nonexistent", "scad_file": "main.scad", "parameters": {}},
        )
        # Should get 400 or 404 for invalid mode
        assert res.status_code in (400, 404, 500)

    def test_goc1_envelope_matches_render_response(self, client, sample_project, monkeypatch):
        """The GOC-1 fields (and viewer_url) are documented in RenderResponse."""
        part = {
            "type": "body", "url": "/static/contract-test_preview_0a1b2c_body.stl", "size_bytes": 12,
            "viewer_url": "/static/contract-test_preview_0a1b2c_body.glb",
            "sha256": "a" * 64, "media_type": "model/stl", "instance_id": "b" * 64,
            "variables_url": "/static/contract-test_preview_0a1b2c_body.stl.variables.json",
        }
        monkeypatch.setattr("routes.engine.render.render_parts_sync", lambda *a: ([part], "", (0, 1)))
        res = client.post("/api/render", json={"project": sample_project, "mode": "default",
                                               "parameters": {"size": 12}})
        assert res.status_code == 200
        body = res.get_json()
        assert body["generator_output"]["format_version"] == "1.0.0"
        assert_matches_schema(body, "RenderResponse")
        for key in ("viewer_url", "sha256", "media_type", "instance_id", "variables_url"):
            assert key in OPENAPI_SPEC["components"]["schemas"]["RenderResponse"]["properties"]["parts"]["items"][
                "properties"]
