# Material looks

What a part's surface is drawn as in the Studio viewer: printed plastic, metal, wood, glass or
fabric. A part opens in its real-world material where somebody has chosen one, and as printed
plastic everywhere else (the owner's decision, 2026-12-24).

A look is appearance only. It does not touch the geometry, the render, the exported files, the
print estimate, or the **Material Target**, which is the filament the tolerances are worked out for.

## The looks

| Look | Shown as | Drawn from |
|---|---|---|
| `plain` | No texture | The surface every part had before |
| `print` | Printed plastic | 0.2 mm layers along Z; diagonal passes on faces that look up or down |
| `metal` | Brushed metal | Fine lines along the part's longest side |
| `wood` | Wood | Growth rings, fibres and pores, cut from one trunk that lies outside the part |
| `clear` | Glass or acrylic | See-through where it faces the camera, denser at a glancing angle, solid where it catches light |
| `fabric` | Fabric | A plain weave of 1.5 mm threads |

The part's colour tints every look.

![One part without a texture and in the five looks](../images/material-looks/looks.jpg)

- [`lib/lookShaders.ts`](../../apps/studio/src/lib/lookShaders.ts) holds the patterns. Each is a
  function of the point's position on the part in millimetres, added to three's standard material as
  it is compiled. There are no image files, so nothing to download or license, and no texture
  coordinates, which server renders do not have. A pattern finer than the pixels that draw it fades
  to its average or is drawn coarser, so nothing shimmers.
- [`components/viewer/PartMaterial.tsx`](../../apps/studio/src/components/viewer/PartMaterial.tsx)
  is the material. `Viewer.tsx` uses it for parts, sweep frames and the animated grid.
- Wireframe, ghosting, the stress map and version comparison (red and green) replace the look while
  they are on. Highlight, outlines, clipping, exploded view and side-by-side comparison work with it.
- `clear` replaces the transmission material that `glass: true` used to select. That material drew
  the whole scene a second time in every frame.

- `metal` turns the lighting photo upright for itself. The photos have the sky along Y and the
  viewer stands its parts on Z, so a flat top mirrored the street: brown, dark, and easily taken for
  wood. It also drops most of the photo's tint and mirrors the viewer's pale floor on sides that look
  down. The other looks still take the photo as every part did before.

The additions hang on `#include` lines of three's own shader. If an upgrade renames one, the look
disappears without an error, so `lookShaders.test.ts` checks each of them.

## Defaults and choices

Every part opens as `print`, because every cartridge here is made to be printed. The exceptions are
parts whose real-world material somebody has chosen, held for now in
[`lib/materialLooks.ts`](../../apps/studio/src/lib/materialLooks.ts):

| Cartridge | Opens as |
|---|---|
| `framing-hyperobject` | Frame and backing wood, glazing clear |
| `extrusion-hyperobject` | Rail and frame metal, module track printed plastic |
| `tpu-pleat-panel` | Fabric |

A part marked `glass: true` opens clear (today only the slides of `custom-msh`).

![Four cartridges before and after](../images/material-looks/pilots-before-after.jpg)

![Eighteen cartridges with the default, as their previews open](../images/material-looks/default.jpg)

The visitor changes a look in **View → Color and finish**. Only what they chose is saved, under
`{slug}-looks` in the browser, so a default that is added or corrected later still reaches people
who have been there before. **Reset to Defaults** clears it. Share links carry neither colours nor
looks.

## The prerendered preview

Until something is rendered, the stage shows the landing's prerendered model. That file is one mesh
of every part in the first mode, and nothing in it says which triangles belong to which part. It
wears a look when all of those parts share it, which with this default is nearly always. Parts with
different looks, as in `framing-hyperobject`, stay plain until the first render. 596 of the 626
cartridges have a single part there, and only those previews wear the part's colour.

## Cost

Measured on 2026-12-24 on one desktop Mac with an AMD GPU, in Chromium, at twice the pixel density,
while the view turned. All of them held 60 frames a second before and after. No phone was measured.

| | GPU time per frame (median), before | After |
|---|---|---|
| `gridfinity`, 87,866 triangles | 1.7–2.1 ms | 2.0–2.7 ms |
| `framing-hyperobject` | 1.5 ms | 1.3–2.6 ms |
| `extrusion-hyperobject` | 1.5 ms | 2.0 ms |
| `tpu-pleat-panel` | 1.6 ms | 1.9–2.0 ms |
| `custom-msh` assembly, the one with glass | 6.3 ms | 3.0 ms |

Time from the mesh arriving to the model on screen did not change beyond the noise (four loads each;
medians moved between 64 ms faster and 54 ms slower). The Studio's scripts grew by 5.6 kB gzipped.

## Proposed: a manifest field

A real-world material belongs to the cartridge, not to the Studio. Nothing reads this field yet:

```json
{ "id": "frame_assembly", "default_color": "#8b4513", "look": "wood", "look_grain": "frame" }
```

- `look`: one of the names above. An unknown name is ignored, so an older Studio shows printed plastic.
- `look_grain`: optional, `longest` (default) or `frame`, for a part made of boards that meet at the
  corners. Only `metal` and `wood` use it.

The field would be defined in `hyperobjects-spec` and written in the solid Commons. The Studio would
then read it in `defaultLooks`, and the table there would go away.

## Finding the other real-world materials

The manifests do not say what a part is made of. Counted on 2026-12-24, at Commons `772bbfb`: of
1,728 parts in 626 cartridges, 3 have a name that mentions a material and 1 is marked as glass. So
the exceptions cannot be worked out from the manifests; a person has to choose them.

53 cartridges mention metal, fabric, wood or glass in their name, description or tags. That is the
list to read, not the answer: a bracket *for* a steel tube is still plastic. Each exception becomes
a `look` in that cartridge's manifest, and new cartridges choose one when they are authored.
