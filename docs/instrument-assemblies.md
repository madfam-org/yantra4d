# Inspect an instrument assembly

Open [the classical guitar at port 62](https://app.yantra4d.com/projects?instrument=classical-guitar&port=62)
or choose **Instrument assemblies** in Studio's project directory. The 50 selections
and 12 companion designs share 3,575 playing positions. The first choice is
the guitar. A link to a different instrument opens that model directly.

1. Choose a position. Studio selects the part that receives the gesture and
   lists its resonators and related components. For a stopped string, the
   bright segment is the portion that can vibrate. Comparing the segment with
   the full part shows how much a stop shortens the string.
2. Switch between the whole assembly, the related parts and just the selected
   part. Select a part in the view or the parts list. The list also
   works without a 3D context. Use the dimensions and resolved parameters to
   check the part, then open the source cartridge. Repeated instances have
   separate IDs and may use different dimensions.
3. Download the complete geometry pack or the parts list. Follow the graph
   link for the corresponding native sound definition. [Vibes Lab](https://vibes-lab.madfam.io/?port=62#classical-guitar)
   opens the frequency response and [Nuit One](https://nuit.one/practice/synesthesia?instrument=classical-guitar&port=62)
   opens practice at the same zero-based position. Nuit requires sign-in.

**Every design is unmeasured.** Dimensions come from the exported model.
No completed specimen has been tested for dimensional fit, safe string load,
playability or acoustic agreement. Check the warnings in `PROVENANCE.json`
and the original design notes before making a physical part.

## Files and coordinates

The [release catalogue](../apps/studio/src/components/instruments/catalog.json)
pins each ZIP and identifies the mesh, solid revision, sound graph, compiled
program and playing positions. Studio downloads one selected archive at a time.
It verifies the archive and payload identities before opening the geometry.
The downloadable ZIP is the archive it inspected.

- The `.glb` model, the instrument twin and `PROVENANCE.json` are the original
  analysis export. The GLB root transforms the Z-up assembly to the Y-up
  viewer. The model uses **millimetres** throughout.
- `assembly.json` and any preset resolve the components and connections.
  `source/solid-hyperobjects/` includes the assembly, part manifests, editable
  graph definitions and build scripts at the revision in the certificate.
  `source/hyperobjects-spec/` holds any referenced standard part definitions.
  A local regeneration also needs the external toolchain.
- `parts.csv` gives one row per instance with part-frame extents, assembly
  coordinates of the centre of those bounds, mesh area, enclosed volume,
  resolved parameters, triangle count and source. Area and volume are
  tessellated estimates. `positions.csv` connects each gesture to its parts,
  wire spans and direct links to Studio, the graph, Vibes Lab and Nuit One.
  Lists, endpoint coordinates and parameter maps use JSON in CSV cells.
  `inspection.json`
  gives the whole assembly's world-space bounds and the port-to-part mapping.
  The inspector computes each wire span from its actual endpoints and checks
  it against the sound model within 0.005 mm.
- `README.txt` and `LICENSES/` include sources, terms and credits. The hardware
  source retains CERN-OHL-W-2.0. The standard definitions use Apache-2.0.
  The linked original sound graphs use MIT. Recording observations have
  separate attribution in the linked study notes. No audio ships in a pack.

## Reproduce a release

Use a clean, fully fetched `projects` checkout at this release's public
solid pin. The archive builder reads the exact revisions from Git history.
It checks each archived source against the corresponding file in the pin.
A shallow checkout can lack the earlier assembly commits.

Export each assembly from a clean checkout of the revision recorded in
its sound graph. Follow the [analysis export instructions](https://github.com/madfam-org/sound-hyperobjects/blob/main/docs/instruments/README.md#rebuild-from-a-solid).
The exporter uses [hyperobjects-spec at e303c166](https://github.com/madfam-org/hyperobjects-spec/tree/e303c166107fe08136845d23d86d35a264b841c8)
with the geometry extra, Python 3.13.7, CadQuery 2.7.0 and OCP 7.8.1.1.post1.
Pass `--analysis --tolerance 0.018 --angular-tolerance 0.09`. Use 0.009 mm
and 0.06 radians for the euphonium. Supply the `classical-650` preset only
for the classical guitar. Put the outputs in `$TWINS/<instrument>`.

For the archive build, set `SOUNDS` and `SPEC` to the absolute paths of
clean sound and compiler checkouts. Use the revisions named at the top
of [the builder](../scripts/dev/instrument_packs.py), including the sound
compiler's performance nodes. Install its dependencies, NumPy 1.26.4 and
SciPy 1.17.0 in an isolated environment. From the Yantra4D root run

```sh
export PYTHONPATH="$SPEC/src:$SOUNDS/docs/instruments"
python scripts/dev/instrument_packs.py --sounds "$SOUNDS" --packs "$TWINS"
python -m pytest -q scripts/tests/test_instrument_packs.py
cd apps/studio
npx --no-install vitest run src/components/instruments
```

The first command checks the committed release. Add `--write` only when
regenerating it. A different CAD kernel can change tessellation, vertex
order and digests. Investigate any mismatch before updating a release.
