# Keep the worksheet previews aligned with the catalogue

Studio offers five temporary illustrations for the Vancouver job review.
The two stock blanks and the paint roller use numeric selections. The other
two studies use complete presets from the public Solid designs.

| Study | Design, mode and preset | What to compare |
| --- | --- | --- |
| Plate | `outlet-plate` · `single_gang` · `rocker_outline` | An 81.28 × 123.698 × 5.08 mm outline. The rocker opening and screw details illustrate the design. Verify fit and electrical suitability independently. |
| Brackets | `shelf-bracket` · `bracket_pair` · `undrilled_pair` | Two unbraced, undrilled brackets. The 381.425 mm clear gap plus one 28.575 mm width gives 410 mm between centres. No fastener layout or load rating is specified. |

The plate lies in XY with its face towards +Z. Bracket spacing runs along X,
with the arms extending along +Y and +Z. All coordinates are in millimetres.
The meshes are static approximations for comparing shape and size.

Keep the exact control types, including checkboxes and the selected opening.
The plate preset carries the diameter for the unused round mode. The pair
retains a screw diameter with zero holes per arm. Studio requires the matching
catalogue revision and complete selection to show the corresponding study.

## Check a committed catalogue

From a Yantra4D checkout with the public `projects` submodule initialized,
run the offline verifier with Python 3.11 or newer.

```sh
python3 -IB scripts/dev/installation_previews.py
```

This reads the checkout under `--repo` when supplied. It checks the published
model index, the committed gitlink, the checked-out Commons revision,
the Spec pin, thirteen committed source and licence files, five GLB meshes,
their input values and the nine links in the source notice. It makes no
request to Studio or the render service.

The fast check compares hashes, mesh metadata and the selected controls
against the pinned inputs. Run the script tests to inspect the two new GLB
meshes directly, including triangle counts, closed edges, openings and spacing.
Use the geometry dependencies and landing lockfile listed in the verifier
for an independent offline rebuild.

```sh
python3 -m pytest scripts/tests/test_installation_previews.py -q
python3 scripts/dev/installation_previews.py --rebuild
```

The rebuild runs the pinned design inputs through the local compiler and
CadQuery toolchain. It checks native solids and bounds before comparing the
exported bytes with each recorded mesh digest. Only the roller uses the
landing compressor. Pass `--landing-deps` with a prepared landing directory
if its locked dependencies are installed elsewhere.

Studio first looks up each design in the landing index. Both this verifier
and the CI script tests require the first row for each design to have a plain
GLB filename at either `lod0` or `lod1`. A missing or malformed entry prevents
the temporary illustration from appearing even when the pin matches. Fix the
index at its source before updating the attribution. Check the deployed meshes
separately, since a valid filename alone cannot establish availability.

## Review a revision change

If the Commons revision moves while these particular designs stay the same,
prepare the public submodule and landing model index for the **same** revision
using the usual catalogue process. Stage the reviewed `projects` gitlink.
Keep the existing illustration files and licence text in place.

```sh
patch_file="$(mktemp)"
python3 -IB scripts/dev/installation_previews.py --pin-patch > "$patch_file"
cat "$patch_file"
```

Stop on any error. An empty successful result means the links already match.
Otherwise review the proposed change. Expect one replacement in
`apps/studio/src/assets/installation-previews/manifest.json` and nine
replacements in the adjacent `NOTICE.md`. Check the target is the reviewed
public Commons revision. Apply the reviewed patch from the repository root.

```sh
git apply --check "$patch_file" && git apply "$patch_file"
git diff -- apps/studio/src/assets/installation-previews
```

Commit the two files with the catalogue update. Run the committed check
again and verify the worksheet previews and source links in Studio before
release. The helper leaves the index, working files and all five display
meshes untouched. It reads committed submodule sources. Local edits inside
the submodule are outside the proposed update.

If a source, licence, compiler revision or geometry changes, review it
separately. Check the design, attribution, dimensions and display mesh
against the new source. No pin-only patch can approve a change in design
or establish fit, electrical suitability or load capacity.
