# Nesting dolls in Studio

Last Updated: 2026-12-27

Open `/projects?set=nesting-vessel` or choose the nesting vessel in the project catalog.
The first view is the 32 mm mouse on its print plate. The plate uses millimetres.
Both halves face up. Isolate the base or cap to inspect the bore. Choose a radial
clearance between 0.15 and 0.50 mm in 0.05 mm steps. Type a value in the mm
field or drag the slider. Enter or focus loss rounds to the nearest supported
step within the limits. Escape cancels the edit. The second reading shows the
difference across the diameter, twice the selected gap.

Use the 32 and 80 mm controls for the two test-ring pairs. The gap stays selected
when changing size. The settings action opens the standard pair or ring preset in
the cartridge editor and includes the diameter, clearance and coupon flag in the
existing share format. The editor needs the regular CAD service for a fresh render.
The set viewer reads local, precomputed assets and requires no job or login.

## What the views mean

- **Print layout** shows the actual two-body factory pose. The two bodies have
  separate origins 4 mm beyond a full diameter apart. Each cap rests on its crown.
- **Open a doll** registers both axes, turns the cap through 180° around X and
  raises it to the full height. Type or drag the lift in 0.1 mm steps, up to 60%
  of the diameter. Changing size keeps the same proportion.
- **Full set** shares one scale and datum across mouse, fox, jaguar, zebra and
  white elephant. Select a figure in the scene or list to look inside.
- **Cutaway** shows the selected host and every smaller, empty figure. Each
  nested child rests 1.8 mm above its parent’s foot. Orbit or use the rotation,
  zoom and reset buttons. The front is clipped for inspection. The dark
  section edges follow the actual mesh intersections at the selected gap.
- **Paint guide** projects the original front study on the exterior. The backs
  use the ground colour. Finishes are a visual proposal. The printable geometry
  stays smooth, and both joint faces stay bare.

A browser without WebGL receives static plate views at the original gap and the
committed front elevations. The static images do not update with clearance.
Test both ring sizes in the final material and check paint and printed joints by
hand before making the whole set. Geometry checks cannot predict printer fit.

## Recreate the assets

Use an exact, clean public projects checkout and the [factory preset archive
environment](factory-preset-archive.md). The fit sweep additionally needs
`y4d_spec` with its geometry dependencies. In this recipe `OUT` points to a
fresh directory outside the repository. The source is the staged public gitlink.

```sh
PIN=$(git rev-parse :projects)
python scripts/dev/render_commons_presets.py build --projects-root projects --reuse-worker \
  --pin "$PIN" --slugs nesting-vessel --out "$OUT" \
  --preset mouse --preset fox --preset jaguar --preset zebra --preset elephant
python scripts/dev/sync_nesting_set.py "$OUT"
python scripts/dev/render_nesting_fit.py
python scripts/dev/sync_nesting_set.py "$OUT" --check
python scripts/dev/render_nesting_fit.py --check
python -m unittest discover -s scripts/tests -p test_nesting_set.py
```

The first sync verifies each manifest, body, source entry, projection and
asset hash, then copies the serving subset without modifying native bytes.
The sweep evaluates the same cartridge through the spec runner, keeping only
the changing bases and two common test caps. It checks for a closed solid and
identical caps at both clearance extremes. A re-render can differ with a different
tessellator or GLB exporter. Review those differences alongside changes to the source.

`figures.json` and `fit.json` record source and asset hashes. The app rejects
cross-revision combinations. Mesh positions are never stretched to simulate a fit.
For another pin, regenerate both together when the cartridge changes. Run the
normal commons regeneration steps for catalog, landing, counts and value audit.

The solid cartridge and source-derived meshes use CERN-OHL-W-2.0. The viewer
links directly to the corresponding source revision. Studio code remains under
the platform license.

## From the screen to the bed

The STL button exports the selected print bodies at the selected gap in
millimetres, Z up. It reads the original GLBs and applies the inverse factory
coordinate transform. Moving the camera, opening the doll, applying a front
study or using the section view never alters the body. An STL stores no colour.

**Colour 3MF** writes the same selected base, cap or pair on the A1 bed.
It applies the four swatches from the source elevation to the exterior.
Slot 1 is the solid ground and slots 2–4 are accents. Read the swatches
from left to right or check the file description. The file carries paint
assignments only. Load four matching PLA slots in your own slicer profile. The back, lap and
inside retain the ground. Keep the ring trials plain. One animal per session
allows each one its own palette.

The export stores [Bambu surface attributes](https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/Format/bbs_3mf.cpp)
using the [facet subdivision convention](https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/TriangleSelector.cpp).
Subdivision only classifies the colour within the original triangle. It
leaves the vertex table, face count, orientation and joint dimensions intact.
A generic 3MF reader may show the plain part. Select the actual printer and
filaments yourself. Compare the slot order against the swatches, check both
halves on the first layer, then inspect the sliced markings and purge volume.
Use the SVG for hand finishing if narrow strokes disappear. Leave the
mating surfaces uncoated.

Choose the case from the set header or open
`/projects?set=nesting-vessel&plates=a1`. The numbered plan shows each
part's **footprint** on a 256 × 256 mm bed, including its quantity and
orientation. For the holes, relief and channel, inspect the actual 3MF in
the slicer. See the [flat case recipe](fold-flat-case.md) for the print
order, assembly directions and source checks.
