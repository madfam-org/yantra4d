import json

import pytest


def _create_project(tmp_path, slug="store-test"):
    project_dir = tmp_path / slug
    project_dir.mkdir(exist_ok=True)
    manifest = {
        "project": {"name": "Store Test", "slug": slug, "version": "1.0.0"},
        "modes": [{"id": "default", "scad_file": "main.scad", "estimate": 100}],
        "estimate_constants": {"base": 1},
        "verification": [],
        "parameter_groups": [],
        "export_formats": [],
        "parameters": [
            {"id": "hidden_param", "hidden": True},
            {"id": "mode_param", "visible_in_modes": ["other"]},
            {"id": "dev_param", "group": "dev", "visibility_level": 1, "visible_in_modes": ["default"]},
            {"id": "normal_param"}
        ],
        "presets": [
            {"id": "p1", "label": "Preset 1", "values": {"normal_param": 10}},
            {"slug": "by-slug", "label": "Preset by slug", "values": {"normal_param": 20}}
        ]
    }
    (project_dir / "project.json").write_text(json.dumps(manifest))
    return project_dir

@pytest.fixture
def app(tmp_path):
    _create_project(tmp_path)
    from app import create_app
    flask_app = create_app()
    flask_app.config["TESTING"] = True
    return flask_app

@pytest.fixture
def client(app):
    return app.test_client()

class TestStorefrontAPI:
    def test_get_storefront_manifest(self, client):
        res = client.get("/api/projects/store-test/storefront")
        assert res.status_code == 200
        data = res.get_json()
        assert data["slug"] == "store-test"
        assert data["storefront"] is True
        
        manifest = data["manifest"]
        assert "estimate_constants" not in manifest
        assert "verification" not in manifest
        
        # Check params stripped
        params = manifest["parameters"]
        # hidden_param removed, normal_param and dev_param (without dev fields) should remain
        assert len(params) == 3
        
        # Check mode stripped
        mode = manifest["modes"][0]
        assert "scad_file" not in mode
        assert "estimate" not in mode
        assert data["constraint_scope"] == {"default": ["dev_param", "normal_param"]}
        assert "constraint_scope" not in manifest
        assert all("visible_in_modes" not in p for p in params)
        
    def test_get_storefront_manifest_not_found(self, client):
        res = client.get("/api/projects/missing/storefront")
        assert res.status_code == 404

    def test_get_storefront_manifest_mode_filter(self, client):
        res = client.get("/api/projects/store-test/storefront?mode=default")
        assert res.status_code == 200
        data = res.get_json()
        params = data["manifest"]["parameters"]
        # hidden removed, mode_param removed (since mode="default" but it's only in "other"), 
        # dev_param stays, normal_param stays
        param_ids = [p["id"] for p in params]
        assert "dev_param" in param_ids
        assert "normal_param" in param_ids
        assert "mode_param" not in param_ids
        assert data["constraint_scope"] == {"default": ["dev_param", "normal_param"]}

    def test_constraint_scope_keeps_visibility_separate_from_axis_selection(self):
        from routes.integrations.storefront import _constraint_scope, _sanitize_for_storefront

        manifest = {
            "modes": [{"id": "gears"}, {"id": "housing"}],
            "parameters": [
                {"id": "teeth", "visible_in_modes": ["gears"]},
                {"id": "wall", "modes": ["housing"]},
                {"id": "both"},
                {"id": "private", "hidden": True},
            ],
        }
        safe = _sanitize_for_storefront(manifest)
        before = json.dumps(safe)
        assert _constraint_scope(manifest, safe) == {
            "gears": ["teeth", "both"], "housing": ["wall", "both"],
        }
        assert json.dumps(safe) == before
        filtered = _sanitize_for_storefront(manifest, "housing")
        assert _constraint_scope(manifest, filtered) == {
            "gears": ["both"], "housing": ["wall", "both"],
        }
        manifest["parameters"][0]["visible_in_modes"] = "gears"
        assert _constraint_scope(manifest, safe) is None

    @pytest.mark.parametrize(
        ("modes", "params"),
        [
            ([{"id": "a"}, {"id": "a"}], [{"id": "width"}]),
            ([{"id": ""}], [{"id": "width"}]),
            ([], [{"id": "width"}]),
            ([{"id": "a"}], [{"id": ""}]),
            ([{"id": "a"}], [{"label": "Missing"}]),
            ([{"id": "a"}], [{"id": "width"}, {"id": "width"}]),
            ([{"id": "a"}], [{"id": "width"}, {"id": "width", "hidden": True}]),
            ([{"id": "a"}], [{"id": "width", "modes": ["a", None]}]),
            ([{"id": "a"}], [{"id": "width", "visible_in_modes": "a"}]),
        ],
    )
    def test_ambiguous_declarations_keep_the_manifest_but_omit_scope(self, modes, params):
        from routes.integrations.storefront import _constraint_scope, _sanitize_for_storefront

        original = {"modes": modes, "parameters": params}
        safe = _sanitize_for_storefront(original)
        before = json.dumps(safe)
        assert _constraint_scope(original, safe) is None
        assert json.dumps(safe) == before

    def test_filtered_parameter_name_cannot_stand_for_two_inputs(self):
        from routes.integrations.storefront import _constraint_scope, _sanitize_for_storefront

        original = {
            "modes": [{"id": "a"}, {"id": "b"}],
            "parameters": [
                {"id": "depth", "visible_in_modes": ["a"]},
                {"id": "depth", "visible_in_modes": ["b"]},
            ],
        }
        safe = _sanitize_for_storefront(original, "a")
        assert safe["parameters"] == [{"id": "depth"}]
        assert _constraint_scope(original, safe) is None

    def test_ambiguous_parameters_have_no_public_scope(self, client, tmp_path):
        original = {
            "project": {"name": "Store Test", "slug": "store-test", "version": "1.0.0"},
            "modes": [{"id": "default"}],
            "parameters": [
                {"id": "count", "hidden": True, "default": 17},
                {"id": "count", "default": 3},
            ],
        }
        (tmp_path / "store-test" / "project.json").write_text(json.dumps(original))
        res = client.get("/api/projects/store-test/storefront")
        assert res.status_code == 200
        data = res.get_json()
        assert data["constraint_scope"] is None
        assert data["manifest"]["parameters"] == [{"id": "count", "default": 3}]

    def test_get_share_url(self, client):
        res = client.get("/api/projects/store-test/share/p1")
        assert res.status_code == 200
        data = res.get_json()
        assert data["preset_id"] == "p1"
        assert data["preset_label"] == "Preset 1"
        assert data["values"] == {"normal_param": 10}
        assert "share_url" in data
        assert "preset=p1" in data["share_url"]
        assert "normal_param=10" in data["share_url"]
        # Regression: URL must use path-based format, never hash fragment
        assert "/project/store-test?" in data["share_url"]
        assert "#" not in data["share_url"]

    def test_get_share_url_for_a_preset_named_by_slug(self, client):
        res = client.get("/api/projects/store-test/share/by-slug")
        assert res.status_code == 200
        data = res.get_json()
        assert data["preset_label"] == "Preset by slug"
        assert "preset=by-slug" in data["share_url"]

    def test_get_share_url_not_found_project(self, client):
        res = client.get("/api/projects/missing/share/p1")
        assert res.status_code == 404

    def test_get_share_url_not_found_preset(self, client):
        res = client.get("/api/projects/store-test/share/missing")
        assert res.status_code == 404
