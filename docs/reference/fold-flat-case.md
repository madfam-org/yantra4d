# A folding case for five nesting vessels

Last Updated: 2026-12-27

Open `/projects?set=nesting-vessel&plates=a1`. Download the two trial plates
first, then the ZIP. Use the [A1 bed dimensions](https://cdn1.bambulab.com/documentation/quick-start-b5f1a684f77/A1%20Combo%20Quick%20Start_V0%28EN%29.pdf#page=30)
and a 100% scale. A packed box would exceed the bed. Its leaves print flat,
within a 240 mm square. The layout reserves 8 mm at the edges and at least
4 mm between bounding rectangles. Verify your bed exclusions, brim, purge
area, adhesion and each layer in the slicer. On the lid faces, four reveal
cards and both clue plates, a dashed 60 × 60 mm square marks empty bed space
for a possible prime tower. Its centre and side are recorded as `reserve` in
the plate data. This window is a planning allowance. Check the real tower
and its brim in the slicer.

| Plates | Make | Feed |
| --- | --- | --- |
| 01 | Two rigid trial leaves and a square | Ink PLA |
| 02 | One trial hinge | Graphite TPU |
| 03–12 | Case, lid, rails, cards and backing pieces | Ink PLA |
| 13–14 | Five stepped beds, feet and stops | Ivory PLA |
| 15 | Pierced central spine, pulls and card join | Gold PLA |
| 16–17 | Concealed joints and lifting bands | Graphite TPU |
| 18 **or** 19 | Five indexed clues, Spanish or English | Ink PLA with optional gold after 0.60 mm |

One language means 18 sessions including the two trials. Keep TPU on the
[external spool](https://cdn1.bambulab.com/documentation/quick-start-a75adcb1d5d5e/Quick%20Start%20Guide%20for%20A1%20Combo.pdf#page=25).
Each plate takes one feed material and at most two colours. The portable
[3MF](https://github.com/3MFConsortium/spec_core) files contain mesh geometry
and build positions. Select your own printer, material, colour assignments
and settings. Do not print the spare STLs as a second set.

## Make the trial

Lay T1 twice with the clean faces down, 1.2 mm apart along the 28 mm edges.
If T2 measures 1.2 mm thick, use it on edge to set the gap. Temporarily tape
the outside and remove T2. Face the T3 channel towards the rigid panels.
Test adhesion on spare stock. Centre the web along the 28 mm edges. Mark
the first bonding area 5.4–11.4 mm in from the floor edge. Leave
the middle 6 mm free. Raise the loose plate, rolling the thin web gently
into the corner. Seat the edge on the floor. Place T2 inside beside the
web. At 90°, bond the second land about 4.2–10.2 mm above the floor.
Allow a full cure before removing the tape.
Reject whitening, pinching, loose edges or any rocking against the square.
Repeat with the intended stock and adhesive before making the full case.

The mesh checker flags 0.60 mm stock in the hinge and two clue presets.
These faces print flat. The geometry test cuts the real meshes at 0.20 mm
layer centres. It expects two continuous web layers plus one at each
bonding land, three under each word and two for the raised marks. Check
that the actual slicer keeps the small squares and the free channel.

Follow [the bilingual work order](../../scripts/dev/fold-case-guide.txt)
and the included quantities in `plates.csv`. The rigid leaves stay flat.
A second layer bridges each long seam. The lid has a pierced spine to cover
the join. Check the diagonal measurements, lid lift, opaque overlap and
order of the pulls by hand before adding any gift. This is a prototype.
Carry the loaded case from below. The small loose pieces are for adults.

## Rebuild the kit

Use the [factory environment](factory-preset-archive.md), with the geometry
extras of `y4d_spec`, NumPy and trimesh installed. Start at the repository
root with the clean, pinned public projects checkout. A work directory is
optional. Keep it local to a single toolchain and discard it after verification.

```sh
python scripts/dev/render_fold_case.py
python scripts/dev/render_fold_case.py --check
python -m unittest discover -s scripts/tests -p test_fold_case.py
```

The [assembly recipe](../../scripts/dev/fold_case.py) instantiates only the
public `fold-flat-panel` cartridge. The producer checks every shape for one
closed, positive volume, dimensions and bed contact. It reimports every 3MF
with a second reader and checks the count, transformed extents, volume, spacing
and margins. The tests also reconstruct the packed case and check that
rigid stock and the sampled webs clear one another. Loose payloads,
adhesive and sling paths need a physical trial. The reference ZIP contains the parameter record, source files,
license, part hashes and two language alternatives. The outer `case.json` adds
a hash of the complete ZIP. The two separately downloadable tests are identical
to the first two plates inside it.

The glTF is a companion for assembly players. Each node uses its part code.
Placements in `uses` are millimetres in X right, Y up, Z forward. Rigid
placements are at the substrate centre. The web follows a sampled neutral
arc around the inside corner. Pivots, guides and the nominal lid seat describe
a visual rehearsal. They cannot establish strength, fit, adhesive compatibility
or printed flex life. The sling ships flat. Its tucked shape depends on the
actual figure.
