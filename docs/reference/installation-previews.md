# Keep the worksheet previews aligned with the catalogue

Studio offers three temporary illustrations for the Vancouver job review. Two
depict a single stock piece and the third depicts a paint roller. Studio shows
an illustration only when both the catalogue revision and the complete set of
dimensions match. Other revisions use the labelled default preview.

## Check a committed catalogue

From a Yantra4D checkout with the public `projects` submodule initialized,
run the offline verifier with Python 3.11 or newer.

```sh
python3 -IB scripts/dev/installation_previews.py
```

This reads the checkout under `--repo` when supplied. It checks the published
model index, the committed gitlink, the checked-out Commons revision,
the Spec pin, seven committed source and licence files, three GLB meshes,
their input values and the five links in the source notice. It makes no
request to Studio or the render service.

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
`apps/studio/src/assets/installation-previews/manifest.json` and five
replacements in the adjacent `NOTICE.md`. Check the target is the reviewed
public Commons revision. Apply the reviewed patch from the repository root.

```sh
git apply --check "$patch_file" && git apply "$patch_file"
git diff -- apps/studio/src/assets/installation-previews
```

Commit the two files with the catalogue update. Run the committed check
again and verify the worksheet previews and source links in Studio before
release. The helper leaves the index, working files and all three display
meshes untouched. It reads committed submodule sources. Local edits inside
the submodule are outside the proposed update.

If a source, licence, compiler revision or geometry changes, review it
separately. Check the design, attribution, dimensions and display mesh
against the new source. See the version notes in the verifier before using
`--rebuild` for a local byte comparison. The illustrations convey shape
and size only. They cannot establish fit or capacity.
