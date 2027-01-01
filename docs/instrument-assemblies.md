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
   check the part, then open the source cartridge. Surface area and volume
   are estimates from the archived mesh in `inspection.json`. They stay
   the same when you cut the view. Repeated instances have separate IDs
   and may use different dimensions.
3. Turn off **Highlights** to examine the finishes. They illustrate the
   roles and source colours of the parts. They do not certify materials.
   Turn highlights back on for the selected part, its linked components
   and playing marks. A dot on a control shows its rest position from the
   instrument twin. A distributed gesture such as shaking a tambourine
   has no single contact point.
4. Enable **Section** to look inside. Choose X, Y or Z, move the slider or
   enter a position in assembly millimetres. **Flip side** exchanges the
   retained and removed halves. A device with a stencil buffer colours cut
   walls while leaving cavities open. Changing the set of visible parts
   clears the section. The section and lighting affect only the view.
5. Download the complete geometry pack or the parts list. Follow the graph
   link for the corresponding native sound definition. [Vibes Lab](https://vibes-lab.madfam.io/?port=62#classical-guitar)
   opens the frequency response and [Nuit One](https://nuit.one/practice/synesthesia?instrument=classical-guitar&port=62)
   opens practice at the same zero-based position. Nuit requires sign-in.

The diagram and both player links follow each position as you move.
After a rapid change, pause briefly before copying the browser address.
Switching instruments saves the last position for **Back**.

Links from the players keep supported settings when you change position
on the same instrument. On a wire, the ring marks a supplied `contact`
percentage from the active stop or nut towards the saddle on each sounding
string. For example, [25% on the stopped fourth string](https://app.yantra4d.com/projects?instrument=classical-guitar&port=62&contact=25)
is about 144.78 mm from the second fret. Changing instruments clears the
playing settings. Unknown, repeated or invalid settings are omitted.

On the 230 tuned bars the line crosses the top face at the requested
distance from the local −Y end. A drum's circle follows the vibrating
radius inside its rim. On the tabla, only the off-centre load of the
bayan gives the model a physical angle. The small ring there sits on the
modelled membrane plane, including where a patch covers it. A paired stroke
can have a different radius on each head. On a gong, bell or cymbal the
distance runs along the approximate mid-surface of the metal from the
crown or central opening. A bell's grip limits how close the mallet can
land. When effort is missing and affects the result, Studio reports the
range of possible distances. No particular angle is assumed for a circle.

A directed stroke shows the order in which a course sounds.
[Reverse on the stopped mandolin](https://app.yantra4d.com/projects?instrument=mandolin&port=7&stroke=reverse&contact=67)
crosses `string_02` first and reaches `string_01` about 2.963 ms later.
Forward follows the graph's source order. Times come from the distances
between successive playing points at the player's specified 1 m/s.

## Inspect a fingering or a distance

**Inspect tone holes** shows a fixed fingering for the current note.
Select a number to find the corresponding hole or pad. Use the playing
position selector to change the note. A filled circle means covered,
an outline means open and a split circle means partly open. The split
symbol is the same for every partial opening. The percentage gives the
open area. At [clarinet port 36](https://app.yantra4d.com/projects?instrument=clarinet&port=36),
only 0.18% of hole 2 is open. This value describes the acoustic model.
It gives no pad height. Selecting an open hole outside the linked parts
returns to the whole assembly. The ocarina numbers its eight top holes
first and its two back holes last.

**Inspect valves** lists the buttons in playing order. For example,
[trumpet port 4](https://app.yantra4d.com/projects?instrument=trumpet&port=4)
uses button 1. Select it to compare its 15.4 mm travel with the 179.897 mm
of extra air path through the loop. On the
[trombone](https://app.yantra4d.com/projects?instrument=trombone&port=0),
the added path is twice the slide extension. Lines show the declared
travel and the mesh stays at rest. These marks say nothing about the
clearance of hidden linkages or the seal of a moving piston.

For a [theremin sweep](https://app.yantra4d.com/projects?instrument=theremin&port=33&to=45&sweep=1000),
the pitch antenna gap goes from 137.879 to 70.766 mm over one second.
Follow the line from the antenna to the starting dot and the final ring.
The model supplies a distance along the normal of the pitch antenna.
It does not place the other hand. The assembly dimensions exclude these
marks. On the jaw harp, the readings give the partial number and the
model's formant frequency for that playing position.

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
- The viewer preserves the source positions, indices and component frames.
  At a shared corner of one mesh it blends the exported normals within
  Studio's 20° crease angle. Grain and weave use the local part coordinates.
  The finishes and section plane are absent from the downloadable geometry.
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

Studio's [playing coordinates](../apps/studio/src/components/instruments/playing.json)
derive from the pinned public `sound-hyperobjects` graphs, © 2026 Innovaciones
MADFAM S.A.S. de C.V. The file includes their MIT notice. Each model keeps
the graph digest. The extractor checks the archive and graph digests, port
order, speaking endpoints and bar axes before recording any coordinates.
It retains 65 samples per metal profile and interpolates between adjacent
stations. A revised graph requires a matching catalogue and archive.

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
python scripts/dev/instrument_playing.py --sounds "$SOUNDS"
python -m pytest -q scripts/tests/test_instrument_packs.py scripts/tests/test_instrument_geometry.py scripts/tests/test_instrument_playing.py
cd apps/studio
npx --no-install vitest run src/components/instruments
```

The two scripts check the committed release. Add `--write` to each when
regenerating it. The playing coordinate check also runs independently on
the committed archives with the Python standard library. A different CAD kernel can change tessellation, vertex
order and digests. Investigate any mismatch before updating a release.

## Check the exported geometry against the sound model

The builder runs the [geometry checks](../scripts/dev/instrument_geometry.py)
before accepting an archive. Its final JSON line reports the number of
elements checked and the largest absolute error in each comparison.
For the current release the checks cover 4,919 part instances, 9,921,448
triangles, 1,599 control locations and 4,673 systems over 3,575 positions.

- Identical vertex positions on a mesh are joined for the edge test.
  Every triangle must have positive area. Every edge must occur twice
  with opposite directions. This preserves cracks even at hard edges.
- Controls must lie within the oriented bounds of their parts. Solid
  contacts must also lie on the surface. Inlet and open hole centres
  can lie in air. The fret datum lies inside the crown. Normal and
  motion axis lengths must be within 0.0002 of one.
- For 3,566 speaking spans, the builder compares the open wire ends to
  the cut planes and computes the length from the nut or active stop to
  the saddle. At 1,482 fixed crown contacts the wire centreline should
  clear the surface by half the wire diameter. At another 321 contacts,
  each qanun lever should close the gap to three strings and each
  hurdy-gurdy key to two. The check compares the gap at rest with the
  declared stroke and tests the moving surface against each wire at full
  travel. It recomputes the fundamental from length, tension, bending
  stiffness and linear density.
- Other families use their own dimensions and controls. For example,
  a slide extends both legs of the bore, while a valve contributes only
  the length of the selected loop. Electronic keys retain the declared
  note and dip.

The comparison limits are 0.002 mm for lengths, 0.002 cm³ for the vessel
volume and 0.001 cents for the wire fundamental. They accommodate rounding
in the files. They do not describe machining tolerances or measured pitch.
The assembly meshes describe the rest pose. Check travel against the
mating solids separately, especially for hinged keys.
