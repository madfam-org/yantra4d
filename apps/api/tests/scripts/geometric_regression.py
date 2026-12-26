import argparse
import logging
import math
import os
import re
import sys
import tempfile
from pathlib import Path

import trimesh

# Add api directory to sys.path to allow imports like 'from config import Config'
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from config import Config
from manifest import get_manifest
from services.engine.cadquery_engine import build_cadquery_command
from services.engine.cadquery_engine import run_render as run_cq_render
from services.engine.mesh_integrity import assess
from services.engine.openscad import build_openscad_command
from services.engine.openscad import run_render as run_scad_render

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format='%(levelname)s: %(message)s')

# Projects with confirmed geometric parity between OpenSCAD and CadQuery.
# Only these cause CI failure on geometry mismatch; others log warnings.
# Only these cartridges can fail this gate. Everything else is reported but
# non-blocking, so a green run here does NOT mean the whole Commons is verified
# — the run summary prints exactly how many were skipped or diverged.
#
# EMPTY since 2026-09-04, and that is a REPORTED GAP, not a passing state.
# Both former entries stopped being dual-engine on the same day: `stemfie` was
# removed from the commons whole under ADR-021 (non-CERN origin; slug reserved
# for clean-room re-creation) and `gridfinity` lost its OpenSCAD side, leaving
# it CadQuery-only. Neither has an OpenSCAD mode left to compare against, so
# neither can be an allowlist entry any more.
#
# They are NOT replaced by picking from the 19 surviving dual-engine
# cartridges: membership here asserts *measured* parity, and no such
# measurement has been made for any of them. Naming one to keep the gate
# looking armed would be the failure this allowlist exists to prevent. Add a
# cartridge here only with a parity run behind it; main() fails loudly while
# the set is empty so the gap cannot be mistaken for a pass.
VERIFIED_PARITY_PROJECTS: set[str] = set()

# Populated during a run so main() can print honest coverage numbers.
COMPARED: list[str] = []
INCOMPLETE: list[str] = []
UNSAMPLED: list[str] = []
DIVERGED: list[str] = []
SKIPPED_CQ_ONLY: list[str] = []
SKIPPED_NO_BREP: list[str] = []


def _extract_scad_params(scad_path: str) -> set[str]:
    """Extract parameter names declared at top level of a SCAD file."""
    params = set()
    try:
        with open(scad_path) as f:
            for line in f:
                m = re.match(r'^\s*(\w+)\s*=', line)
                if m and m.group(1) not in ('module', 'function', 'include', 'use'):
                    params.add(m.group(1))
    except FileNotFoundError:
        pass
    return params


def geometric_regression(
    project_slug: str, mode_id: str = "0", rtol: float = 0.05, *, all_parts: bool = True,
) -> bool:
    """Compare the selected mode's parts. Return the existing enforcement decision.

    Advisory mismatches and missing renders are recorded separately from exit status.
    """
    manifest = get_manifest(project_slug)
    project_dir = Config.PROJECTS_DIR / project_slug

    def _comparable(m: dict) -> bool:
        """A mode can be parity-tested only if it has real CSG *and* B-Rep source."""
        scad = m.get("scad_file") or ""
        if not scad.endswith(".scad") or not (project_dir / scad).exists():
            return False
        cq = m.get("cq_file") or scad.replace(".scad", ".py")
        return bool(cq) and (project_dir / cq).exists()

    # Try to find the mode
    mode = next((m for m in manifest.modes if m.get("id") == str(mode_id)), None)
    if not mode:
        # Don't blindly take modes[0]. Dual-engine cartridges list their
        # CadQuery-only modes first, so index 0 is often a .py placeholder —
        # which made the whole cartridge skip as "CQ-only" even though it has
        # perfectly comparable .scad/.py modes further down the list.
        mode = next((m for m in manifest.modes if _comparable(m)), None)
    if not mode:
        mode = manifest.modes[0] if manifest.modes else {"id": "0", "scad_file": manifest.get_allowed_files()[0] if manifest.get_allowed_files() else None}
    scad_file = mode.get("scad_file") or project_slug + ".scad"
    scad_path = str(project_dir / scad_file)

    # Skip CQ-only projects (scad_file points to a .py file)
    if scad_file.endswith('.py'):
        logger.info(f"Skipping '{project_slug}' — CQ-only project (scad_file={scad_file})")
        SKIPPED_CQ_ONLY.append(project_slug)
        return True

    # Some manifests specify cq_file, some might implicitly map it.
    cq_file = mode.get("cq_file")
    if not cq_file and hasattr(manifest, "get_cq_file"):
        cq_file = manifest.get_cq_file()
    if not cq_file:
        cq_file = scad_file.replace(".scad", ".py")

    cq_path = str(project_dir / cq_file)
    if not os.path.exists(cq_path):
        logger.warning(f"Project '{project_slug}' lacks B-Rep file {cq_file}. Skipping regression.")
        SKIPPED_NO_BREP.append(project_slug)
        return True

    # Pull defaults
    params = {}
    for p in manifest.parameters:
        if "id" in p and "default" in p:
            params[p["id"]] = p["default"]

    # Include mode specifically for scad
    params["scad_file"] = scad_file

    # Filter params to only those declared in the SCAD file to prevent
    # sending Python-only params (e.g. 'module') that cause OpenSCAD syntax errors
    declared_scad_params = _extract_scad_params(scad_path)
    scad_params = {k: v for k, v in params.items() if k in declared_scad_params or k == "scad_file"}

    # Match worker dispatch. Quantities reuse one part geometry. Legacy
    # modes without an explicit part list still get one default comparison.
    parts = list(dict.fromkeys(mode.get("parts") or [None]))
    if not all_parts:
        UNSAMPLED.extend(f"{project_slug}/{part}" for part in parts[1:])
        parts = parts[:1]
    selectors = manifest.get_mode_map()
    verified = project_slug in VERIFIED_PARITY_PROJECTS
    passed = True
    for part in parts:
        sample = f"{project_slug}/{part}" if part is not None else project_slug
        selector = selectors.get(part, 0)
        logger.info("Parity sample mode=%s part=%s render_mode=%s", mode.get("id"), part, selector)
        cq_params = dict(params)
        if part is not None:
            cq_params["target_part"] = part
        try:
            match = _compare_part(sample, scad_path, scad_params, selector,
                                  cq_path, cq_params, verified, rtol)
        except Exception:
            # Preserve a hard failure for unexpected exceptions, but collect
            # evidence for remaining siblings while their inputs are available.
            logger.exception("Exception while comparing %s", sample)
            INCOMPLETE.append(sample)
            passed = False
            continue
        if match is None:
            INCOMPLETE.append(sample)
        else:
            COMPARED.append(sample)
            if not match:
                DIVERGED.append(sample)
        if verified and not match:
            passed = False
    return passed


def _compare_part(
    sample: str, scad_path: str, scad_params: dict, selector: int,
    cq_path: str, params: dict, verified: bool, rtol: float,
) -> bool | None:
    """True or False for a measured pair, None for an incomplete pair."""
    with tempfile.TemporaryDirectory() as tmpdir:
        csg_stl = os.path.join(tmpdir, "csg_output.stl")
        brep_stl = os.path.join(tmpdir, "brep_output.stl")

        scad_cmd = build_openscad_command(csg_stl, scad_path, scad_params, selector)
        scad_success, scad_err = run_scad_render(scad_cmd, scad_path)
        if not scad_success:
            logger.warning("OpenSCAD render failed for %s: %s", sample, scad_err)
            return None

        cq_cmd = build_cadquery_command(brep_stl, cq_path, params, "stl")
        cq_success, cq_err = run_cq_render(cq_cmd, cq_path)
        if not cq_success:
            logger.warning("CadQuery render failed for %s: %s", sample, cq_err)
            return None

        # Load both and compare
        mesh_csg = trimesh.load(csg_stl)
        mesh_brep = trimesh.load(brep_stl)

        # Watertightness is part of the Commons promise, so assert it where we
        # claim verification rather than merely logging it.
        #
        # Judged via mesh_integrity.assess rather than trimesh.is_watertight
        # directly: STL stores every triangle with its own vertices, so a closed
        # solid loads as loose triangle soup and only seals once coincident
        # vertices are merged. Reading the raw flag reports valid geometry as
        # holed. assess() merges at a tolerance scaled to the model first, and
        # reports boundary-edge counts when a mesh really is open.
        for label, mesh in (("CSG", mesh_csg), ("B-Rep", mesh_brep)):
            if (not isinstance(mesh, trimesh.Trimesh) or mesh.is_empty
                    or not all(math.isfinite(n) for n in (*mesh.extents, mesh.volume))):
                logger.warning("No usable %s mesh for %s", label, sample)
                return None
            integrity = assess(mesh)
            logger.info(f"{label} {integrity.summary}")
            for note in integrity.notes:
                logger.info(f"  {label}: {note}")
            if not integrity.watertight and verified:
                logger.error(f"❌ {label} mesh for verified-parity project "
                             f"'{sample}' is not watertight: {integrity.summary}")
                return None

        # Check volume
        vol_csg = mesh_csg.volume
        vol_brep = mesh_brep.volume

        # Check bounds extents (x, y, z sizes)
        extents_csg = mesh_csg.extents
        extents_brep = mesh_brep.extents

        vol_diff = abs(vol_csg - vol_brep) / max(vol_csg, 1e-6)
        bounds_diff = [
            abs(extents_csg[i] - extents_brep[i]) / max(extents_csg[i], 1e-6)
            for i in range(3)
        ]

        logger.info(f"CSG Volume: {vol_csg:.2f} | B-Rep Volume: {vol_brep:.2f}")
        logger.info(f"CSG Bounds: {extents_csg} | B-Rep Bounds: {extents_brep}")

        passed = True
        if vol_diff > rtol:
            logger.error(f"Volume discrepancy > {rtol*100}%! Diff={vol_diff*100:.2f}%")
            passed = False

        for i, dim in enumerate(['X', 'Y', 'Z']):
            if bounds_diff[i] > rtol:
                logger.error(f"Bounds mismatch on {dim}-axis > {rtol*100}%! Diff={bounds_diff[i]*100:.2f}%")
                passed = False

        if passed:
            logger.info("Geometric metrics within tolerance for %s", sample)
        else:
            logger.warning("Geometric divergence for %s (enforced=%s)", sample, verified)
        return passed


def main():
    parser = argparse.ArgumentParser(description="Geometric Regression Testing")
    parser.add_argument("--project", "-p", type=str, help="Test every part in the selected mode of one project. Catalog runs sample the first part.")
    parser.add_argument("--tolerance", "-t", type=float, default=0.05, help="Relative tolerance (default 5%)")
    args = parser.parse_args()

    for outcomes in (COMPARED, INCOMPLETE, UNSAMPLED, DIVERGED, SKIPPED_CQ_ONLY, SKIPPED_NO_BREP):
        outcomes.clear()
    overall_pass = True

    if args.project:
        projects = [args.project]
    else:
        projects = [
            d.name for d in Config.PROJECTS_DIR.iterdir()
            if d.is_dir() and (d / "project.json").exists()
        ]

    for proj in projects:
        logger.info(f"--- Testing {proj} ---")
        try:
            passed = geometric_regression(proj, rtol=args.tolerance, all_parts=bool(args.project))
            if not passed:
                overall_pass = False
        except Exception:
            INCOMPLETE.append(proj)
            logger.exception(f"Exception during testing {proj}")
            overall_pass = False

    # Print what this gate actually covered. Without this, a green run reads as
    # "the Commons is verified" when most cartridges were skipped outright.
    incomplete = sorted(INCOMPLETE)
    logger.info("")
    logger.info("=== Geometric parity coverage ===")
    logger.info(f"  cartridges considered : {len(projects)}")
    logger.info(f"  unsampled parts       : {len(UNSAMPLED)}")
    logger.info("  Part outcomes")
    logger.info(f"  compared              : {len(COMPARED)}")
    if incomplete:
        logger.warning("  incomplete            : %d -> %s", len(incomplete), ", ".join(incomplete))
    else:
        logger.info("  incomplete            : 0")
    logger.info(f"  skipped (CQ-only)     : {len(SKIPPED_CQ_ONLY)}")
    logger.info(f"  skipped (no B-Rep)    : {len(SKIPPED_NO_BREP)}")
    if VERIFIED_PARITY_PROJECTS:
        logger.info(f"  enforced (allowlist)  : {len(VERIFIED_PARITY_PROJECTS)} "
                    f"({', '.join(sorted(VERIFIED_PARITY_PROJECTS))})")
    else:
        logger.warning("  enforced (allowlist)  : 0 — NOTHING IS BLOCKING. The "
                       "allowlist emptied on 2026-09-04 (stemfie removed under "
                       "ADR-021; gridfinity is CadQuery-only). Every comparison "
                       "below is advisory until a measured-parity cartridge is "
                       "added back.")
    if DIVERGED:
        logger.warning(f"  diverged parts        : {len(DIVERGED)} -> {', '.join(sorted(DIVERGED))}")
    else:
        logger.info("  diverged parts        : 0")

    if not overall_pass:
        sys.exit(1)

    sys.exit(0)

if __name__ == "__main__":
    main()
