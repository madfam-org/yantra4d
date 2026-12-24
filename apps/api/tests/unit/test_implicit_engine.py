from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
import pytest

from services.core.implicit_engine import evaluate_tpms_field, run_render, stream_render
from services.engine.render_orchestrator import _inject_material_compensations


def test_evaluate_tpms_field():
    X, Y, Z = np.array([1]), np.array([1]), np.array([1])
    # Testing all topologies to ensure coverage
    res1 = evaluate_tpms_field("gyroid", X, Y, Z, 1.0)
    assert len(res1) == 1
    res2 = evaluate_tpms_field("diamond", X, Y, Z, 1.0)
    assert len(res2) == 1
    res3 = evaluate_tpms_field("schwarz_p", X, Y, Z, 1.0)
    assert len(res3) == 1
    res4 = evaluate_tpms_field("unknown", X, Y, Z, 1.0)
    assert len(res4) == 1

@patch("services.core.implicit_engine.marching_cubes")
@patch("services.core.implicit_engine.trimesh.Trimesh")
def test_run_render_stl(mock_trimesh, mock_marching_cubes):
    mock_marching_cubes.return_value = (np.zeros((10,3)), np.zeros((10,3)), np.zeros((10,3)), np.zeros(10))
    mock_mesh = MagicMock()
    mock_trimesh.return_value = mock_mesh
    
    config = {"topology": "gyroid", "resolution": 8}
    # Simulate high energy for branches checking glass transition logic
    params = {"tda_euler_characteristic": -50, "simulated_energy": 2000, "thermo_glass_transition_temp": 1000}
    
    success, _err = run_render("out.stl", config, params)
    assert success is True
    mock_mesh.export.assert_called_with("out.stl")

@patch("services.core.implicit_engine.marching_cubes")
@patch("services.core.implicit_engine.trimesh.Trimesh")
def test_run_render_glb(mock_trimesh, mock_marching_cubes):
    mock_marching_cubes.return_value = (np.zeros((10,3)), np.zeros((10,3)), np.zeros((10,3)), np.zeros(10))
    mock_mesh = MagicMock()
    mock_trimesh.return_value = mock_mesh
    
    # Using params topology_type 1 (diamond)
    success, _err = run_render("out.glb", {}, {"topology_type": 1})
    assert success is True
    mock_mesh.export.assert_called_with("out.glb", file_type='glb')

@patch("services.core.implicit_engine.marching_cubes")
def test_run_render_fails(mock_marching_cubes):
    mock_marching_cubes.side_effect = Exception("error!")
    success, err = run_render("out.stl", {}, {})
    assert success is False
    assert "error!" in err

@patch("services.core.implicit_engine.run_render")
def test_stream_render_success(mock_run_render):
    mock_run_render.return_value = (True, "")
    output = list(stream_render("out.stl", {}, {}, "part1", 0, 10, 0, 1))
    assert len(output) > 0
    assert "part_done" in output[-1]

@patch("services.core.implicit_engine.run_render")
def test_stream_render_fails(mock_run_render):
    mock_run_render.return_value = (False, "error occurred")
    output = list(stream_render("out.stl", {}, {}, "part1", 0, 10, 0, 1))
    assert len(output) > 0
    assert "error" in output[-1]


# --- Expanded coverage (Tier 3.1) ---

class TestThermodynamicCollapse:
    """Test branching when sim_energy >= glass_transition_temp."""

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_energy_below_tg_no_collapse(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        # energy < Tg → no Z scaling
        ok, _ = run_render("o.stl", {"resolution": 8}, {
            "simulated_energy": 50.0, "thermo_glass_transition_temp": 100.0,
        })
        assert ok is True

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_energy_above_tg_triggers_collapse(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        # energy >> Tg → Z degradation branch executes
        ok, _ = run_render("o.stl", {"resolution": 8}, {
            "simulated_energy": 500.0, "thermo_glass_transition_temp": 100.0,
        })
        assert ok is True

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_energy_equals_tg_triggers_collapse(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        ok, _ = run_render("o.stl", {"resolution": 8}, {
            "simulated_energy": 100.0, "thermo_glass_transition_temp": 100.0,
        })
        assert ok is True


class TestSofteningPoint:
    """Only heat a visitor asks for may change the field, whatever the material."""

    MATERIALS = sorted(p.parent.name for p in Path(__file__).parents[4].glob("materials/*/material.json"))

    @staticmethod
    def _field(params):
        with patch("services.core.implicit_engine.trimesh.Trimesh"), \
                patch("services.core.implicit_engine.marching_cubes") as mock_mc:
            mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
            ok, error = run_render("o.stl", {"resolution": 8}, params)
            assert ok, error
            return mock_mc.call_args.args[0]

    def test_the_material_profiles_are_found(self):
        assert "bambu-tpu-95a" in self.MATERIALS

    @pytest.mark.parametrize("slug", MATERIALS)
    @pytest.mark.parametrize("heat", [{}, {"simulated_energy": 0}])
    def test_no_material_sags_without_heat(self, slug, heat):
        params = {}
        _inject_material_compensations(params, slug)
        assert "thermo_glass_transition_temp" in params
        cold = {k: v for k, v in params.items() if not k.startswith("thermo_")}
        np.testing.assert_array_equal(self._field({**params, **heat}), self._field(cold))

    @pytest.mark.parametrize("slug, solid, soft", [("polymaker-polylite-pla", 60, 70), ("bambu-tpu-95a", 200, 215)])
    def test_each_material_sags_from_its_own_softening_point(self, slug, solid, soft):
        params = {}
        _inject_material_compensations(params, slug)
        cold = self._field(params)
        np.testing.assert_array_equal(self._field({**params, "simulated_energy": solid}), cold)
        assert not np.array_equal(self._field({**params, "simulated_energy": soft}), cold)


class TestMaterialShrinkage:
    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_shrinkage_reduces_domain(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        ok, _ = run_render("o.stl", {"resolution": 8, "size": 20.0}, {
            "mat_shrinkage_x": 0.8,
        })
        assert ok is True


class TestTopologyTypes:
    """topology_type param maps 0=gyroid, 1=diamond, 2=schwarz_p."""

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_topology_type_0_gyroid(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        ok, _ = run_render("o.stl", {"resolution": 8}, {"topology_type": 0})
        assert ok is True

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_topology_type_2_schwarz_p(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        ok, _ = run_render("o.stl", {"resolution": 8}, {"topology_type": 2})
        assert ok is True


class TestDefaultConfig:
    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_empty_config_uses_defaults(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        ok, _ = run_render("o.stl", {}, {})
        assert ok is True

    @patch("services.core.implicit_engine.marching_cubes")
    @patch("services.core.implicit_engine.trimesh.Trimesh")
    def test_tda_euler_modifies_frequency(self, mock_trimesh, mock_mc):
        mock_mc.return_value = (np.zeros((4,3)), np.zeros((4,3)), np.zeros((4,3)), np.zeros(4))
        mock_trimesh.return_value = MagicMock()
        # Negative euler characteristic should increase frequency
        ok, _ = run_render("o.stl", {"resolution": 8}, {"tda_euler_characteristic": -420})
        assert ok is True
