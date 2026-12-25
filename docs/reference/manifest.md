# Project Manifest

The project manifest (`projects/{slug}/project.json`) is the single source of truth for modes, parameters, parts, colors, labels, estimation formulas, verification checks, and optional hyperobject metadata. Both the backend and frontend consume it, making the webapp fully data-driven and project-agnostic. A formal JSON Schema is available at `schemas/project-manifest.schema.json`.

---

## How It Works

1. **Backend** (`manifest.py`): Multi-project manifest registry. `discover_projects()` scans `PROJECTS_DIR` for subdirectories with `project.json`. `get_manifest(slug)` loads and caches per-project `ProjectManifest` instances. Falls back to `SCAD_DIR` for single-project mode.
2. **Frontend** (`ManifestProvider.jsx`): Fetches `/api/projects` on mount, then `/api/projects/{slug}/manifest` for the active project. On failure (backend down), falls back to a bundled copy at `src/config/fallback-manifest.json`.
3. **All UI controls** (sliders, checkboxes, color pickers, tabs, labels, tooltips) are rendered from manifest data — no hardcoded parameter definitions in the frontend.

---

## Schema

```jsonc
{
  "project": {
    "name": "Gridfinity Extended", // Display name (used in header)
    "slug": "gridfinity",         // Used for localStorage keys, export filenames
    "version": "1.0.0",
    "thumbnail": "/docs/images/gridfinity_thumb.png", // Path to gallery image
    "tags": ["storage", "modular", "organization"],
    "difficulty": "beginner",
    "force_backend": true,                        // Optional, SOFT hint only — see "Render placement" below
    "hard_reload": true,                          // Optional: prevents preset persistence across reloads
    "unlisted": true,                              // Optional: hidden from public listings, accessible via direct URL
    "guest_render_limit": 50,                      // Optional: per-project guest render limit override (renders/hour)
    "welcome": {                                    // Optional: first-visit welcome overlay
      "enabled": true,
      "heading": { "en": "Welcome", "es": "Bienvenido" },
      "body": { "en": "Description text" },
      "features": [{ "icon": "🎚️", "text": { "en": "Feature description" } }],
      "cta_label": { "en": "Get Started" }
    }
  },

  "modes": [
    {
      "id": "unit",                         // Unique mode identifier
      "scad_file": "half_cube.scad",        // Which SCAD file to render
      "cq_file": "half_cube.py",            // Optional: CadQuery Python script for this mode
      "label": { "en": "Unit", "es": "Unidad" },  // Tab label (bilingual)
      "parts": ["main"],                    // Part IDs rendered in this mode
      "part_quantities": {                   // Optional: per-part quantity formulas
        "bottom": "rows * cols",             // Formula referencing parameter IDs
        "rods": "cols",                      // Evaluated client-side by safeFormula
        "stoppers": "2"                      // Constant string or number also accepted
      },
      "estimate": {
        "base_units": 1,                    // Fixed unit count, or "rows*cols"
        "formula": "constant",              // "constant" or "grid"
        "formula_vars": ["rows", "cols"]    // Optional: param names multiplied to compute units
      }
    }
    // ... more modes
  ],

  "parts": [
    {
      "id": "main",                         // Part identifier (matches SCAD render_mode)
      "render_mode": 0,                     // Integer passed to OpenSCAD as render_mode
      "label": { "en": "Color", "es": "Color" },  // Color picker label
      "default_color": "#e5e7eb",           // Default hex color
      "look": "metal",                      // Optional: the real object's material, for the viewer only:
                                            //   print (default), metal, wood, clear, fabric or plain
      "look_grain": "longest"               // Optional, metal and wood: "longest" (default) or "frame"
    }
    // ... more parts
  ],

  "parameters": [
    {
      "id": "size",                         // Parameter name (sent to backend)
      "type": "slider",                     // "slider", "checkbox", or "text"
      "default": 20.0,
      "min": 10, "max": 50, "step": 0.5,   // Slider range (ignored for checkboxes)
      "label": { "en": "Size (mm)", "es": "Tamaño (mm)" },
      "tooltip": { "en": "...", "es": "..." },
      "description": { "en": "...", "es": "..." },  // Optional, shown below slider
      "group": "visibility",                // Optional grouping (renders with header)
      "visibility_level": "basic",           // Optional: "basic" (default) or "advanced"
      "hidden": true,                        // Optional: no control is shown; the default is still sent
      "parent": "show_walls",               // Optional: parent param ID (for hierarchy)
      "visible_in_modes": ["unit", "assembly"],  // Which modes show this parameter (`modes` is accepted as the same list; visible_in_modes wins if both)
      "widget": {                            // Optional: custom widget type
        "type": "color-gradient"             // "color-gradient" or "component-picker"
        // If type="component-picker", add: "catalog": "nopscadlib/ball_bearings"
      },
      "preview_hint": {                      // Optional: hover-to-preview visual hint
        "type": "axis_scale",                // "axis_scale" | "part_highlight" | "toggle_geometry" | "none"
        "axis": "x",                         // "x" | "y" | "z" | "radial" (for axis_scale)
        "scale_factor": 42,                  // mm of change per unit (optional, auto-inferred from bbox)
        "affected_parts": ["cup", "baseplate"]  // Part IDs that change (optional, defaults to mode parts)
      },
      "maxlength": 30                        // Optional: max characters for text params
    }
    // ... more parameters
  ],

  "camera_views": [
    {
      "id": "iso",                                    // View identifier
      "label": { "en": "Isometric", "es": "Isométrico" },  // Button label (bilingual)
      "position": [50, 50, 50]                        // Where to look from, as a point around the origin.
                                                      // Only the direction counts: the Studio centres the
                                                      // part and stands where it fits. A view with the id
                                                      // "detail" is a close-up: used exactly, looking at
                                                      // the origin of your geometry (not where the Studio
                                                      // draws the axes: they start at the part's lowest
                                                      // corner). The project opens from the side of its
                                                      // "iso" view, or of its first view if it has no "iso".
    }
    // ... more views
  ],

  "parameter_groups": [
    {
      "id": "visibility",                             // Group ID (matches param.group)
      "label": { "en": "Visibility", "es": "Visibilidad" },  // Section header label
      "levels": [                                    // Optional: enables Basic/Advanced toggle
        {"id": "basic", "label": {"en": "Basic", "es": "Básico"}},
        {"id": "advanced", "label": {"en": "Advanced", "es": "Avanzado"}}
      ]
    }
    // ... more groups
  ],

  "viewer": {
    "default_color": "#e5e7eb"                        // Fallback mesh color
  },

  "constraints": [                            // Optional: cross-parameter validation rules
    {
      "rule": "width_units * depth_units <= 24",  // Expression evaluated with current params
      "message": { "en": "Max 24 grid cells", "es": "Máximo 24 celdas" },
      "severity": "warning",                 // "warning" or "error" (error blocks render)
      "applies_to": ["width_units", "depth_units"]  // Params highlighted on violation
    }
  ],

  "bom": {                                   // Optional: bill of materials
    "hardware": [
      {
        "id": "magnets_6x2",                // Unique hardware item ID
        "label": { "en": "N52 6×2mm Magnets", "es": "Imanes N52 6×2mm" },
        "quantity_formula": "(enable_magnets ? 4 : 0) + (bp_enable_magnets ? 4 * width_units * depth_units : 0)",
        "unit": "pcs",                       // Display unit
        "supplier_url": "https://..."        // Optional: link to supplier
      }
    ]
  },

  "presets": [                               // Optional: named sets of parameter values
    {
      "id": "small_bin",                     // Identity: in the address, and how the Studio knows the active preset.
                                             // `slug` is accepted in its place. Give one, and keep it unique
      "label": { "en": "Small Bin", "es": "Contenedor Chico" },
      "mode": "cup",                         // Optional: mode this preset switches to
      "visible_in_modes": ["cup"],           // Optional: modes that offer it. Default: all
      "values": { "width_units": 1, "depth_units": 1 }
    }
  ],

  "grid_presets": {                          // Optional: rendering/manufacturing quality presets
    "rendering": {
      "emoji": "🪽",
      "label": { "en": "Quick Preview", "es": "Vista Rápida" },
      "values": { "width_units": 2, "depth_units": 1 }  // Param overrides for this preset
    },
    "manufacturing": {
      "emoji": "⭐",
      "label": { "en": "Large Grid", "es": "Rejilla Grande" },
      "values": { "width_units": 4, "depth_units": 4 }
    },
    "default": "rendering"                   // Which preset to apply by default
  },

  "render": {                              // Optional, HARD: where a render is allowed to happen
    "server_only": true,                   // Never render in the browser
    "browser_max_estimate_seconds": 20     // Optional: prefer the server above this estimate
  },

  "export_formats": ["stl", "3mf", "off", "step", "glb", "gltf", "obj"],  // Optional: supported export formats (default: ["stl"])

  "print_estimation": {                     // Optional: print estimation defaults
    "enabled": true,                        // Show print estimate UI (default: true; set false to hide)
    "default_material": "pla",              // "pla", "petg", "abs", or "tpu"
    "default_infill": 0.2                   // 0.0 to 1.0
  },

  "difficulty": "beginner",               // Optional: "beginner", "intermediate", "advanced"

  "materials": [                           // Optional: material profiles for print estimation
    { "id": "pla", "label": {"en": "PLA"}, "density_g_cm3": 1.24, "cost_per_kg": 20 },
    { "id": "petg", "label": {"en": "PETG"}, "density_g_cm3": 1.27, "cost_per_kg": 25 }
  ],

  "verification": {                        // Optional: multi-stage STL quality checks
    "stages": [
      {
        "id": "geometry",
        "label": {"en": "Geometry Check"},
        "checks": ["watertight", "volume_positive", "no_degenerate_faces"]
      },
      {
        "id": "printability",
        "label": {"en": "Printability Check"},
        "checks": ["min_wall_thickness", "overhang_angle", "bed_adhesion"]
      }
    ]
  },

  "assembly_steps": [                      // Optional: step-by-step assembly instructions
    {
      "step": 1,
      "label": {"en": "Print all parts", "es": "Imprime todas las piezas"},
      "visible_parts": ["main"],
      "camera": {"position": [60, 60, 60], "target": [0, 0, 0]}
    }
  ],

  "estimate_constants": {
    "base_time": 1.5,     // Base SERVER seconds for any render
    "per_unit": 0.25,     // Added per unit (grid cell or fixed count)
    "fn_factor": 64,      // OpenSCAD $fn resolution factor
    "per_part": 0.25,     // Added per part in the mode
    "wasm_multiplier": 3, // Applied only when the render runs in the browser (WASM)
    "warning_threshold_seconds": 60, // Above this estimate: confirm a user-initiated
                                     // render, skip an automatic one with a notice
    "wasm_timeout_seconds": 120      // Optional: ceiling on one browser render (default 120)
  }
}
```

The estimate is `base_time + units × per_unit + parts × per_part` server seconds,
times `wasm_multiplier` only for a render the placement table keeps in the browser.
The Studio asks the same table the render goes through, so a CadQuery, graph or
implicit mode, or an OpenSCAD render whose browser estimate is over the browser
budget (and therefore goes to the server), is estimated as a server render.
The values above are the scaffold `services/core/manifest_generator.py` writes.
They were fitted on 2026-10-18 to five live OpenSCAD server renders (1.2 to 9.6 s):
the old scaffold (5 / 2 / 8) over-predicted those renders 3× to 25×. Measure your
own cartridge and override them; mesh-heavy geometry is not captured by either term.

## Render placement: `render.server_only` vs `project.force_backend`

Four manifest keys influence where a render runs, and they are deliberately
**not** the same strength.

| Key | Location | Strength | Meaning |
|-----|----------|----------|---------|
| `render.server_only` | top-level `render` object (boolean) | **HARD** | This cartridge cannot be rendered client-side. Nothing overrides it -- not `?render=wasm`, not the visitor's placement preference. |
| `modes[*].engine` | per mode | **HARD, per mode** | The kernel this one mode renders with. A mode whose engine is `cadquery`, `graph` or `implicit` is server-only; its siblings are unaffected. |
| `render.browser_max_estimate_seconds` | top-level `render` object (number) | budget | Above this *estimated browser* render time the Studio prefers the server even on a capable device. Replaces the Studio's per-tier default (45 s capable / 15 s limited). A budget, not a prohibition. |
| `project.force_backend` | `project` object (boolean) | **SOFT hint** | "Prefer the server." Honoured only when the visitor's device measures as `limited`. |

Engine is resolved **per mode**, not per project: an explicit `modes[*].engine`
wins, else the mode's `scad_file` extension decides (`.graph.json` -> graph,
`.py` / `.cq` -> cadquery), else `project.engine` (default `openscad`). A project
whose engine is `implicit` renders every mode with the implicit engine and
ignores per-mode overrides. `gridfinity` is the canonical dual-engine cartridge:
`project.engine: "cadquery"` with three modes declaring `engine: "openscad"`,
and those three render in the browser while `bin` and `baseplate` stay on the
server.

```json
{
  "render": {
    "server_only": false,
    "browser_max_estimate_seconds": 30
  }
}
```

The [WASM bundle](../guides/wasm-mode.md#wasm-bundle-endpoint) carries its own
veto: a non-empty `unsupported` or `unresolved` list means the server is
required for a faithful render regardless of what any of these keys says.

### Why `force_backend` was demoted

485 of the 495 cartridges in the commons set `project.force_backend: true`. Among
the OpenSCAD ones it almost always encoded a **client limitation, not a property
of the model**: the cartridge opens with `include <../../libs/BOSL2/std.scad>`
(nearly all of them) or calls `text()` (8 of them), and the old browser path
fetched neither library files nor fonts, so it could not have rendered them.

The `wasm-bundle` contract closes that gap -- the browser now receives the whole
transitively-resolved include graph plus the cartridge's fonts. Continuing to
treat the flag as a pin would keep essentially the entire commons on the metered
server path for a reason that no longer exists, and demoting it to a preference
is what lets those cartridges become browser-first without editing 490 manifests.

So the flag is now a hint, and cartridges that genuinely must run server-side --
a model that reaches for something the WASM build cannot do, or output that must
come from the same binary the shop runs -- declare `render.server_only: true`
instead. Use `browser_max_estimate_seconds` for merely *expensive*. Engines
`cadquery`, `graph` and `implicit` are server-only by nature and need no flag at
all.

One thing that pins the server is not a manifest key at all: the **requested
export format**. The browser kernel only ever writes STL, so an explicit
`export_format` of anything else is a hard server placement regardless of what
the manifest says — see
[`docs/guides/wasm-mode.md`](../guides/wasm-mode.md#export-formats-are-a-server-capability).

The full precedence table lives in
[`docs/guides/wasm-mode.md`](../guides/wasm-mode.md).


### Hyperobject Metadata (optional)

Projects can optionally declare `hyperobject` metadata to be classified as **Bounded 4D Hyperobjects** in the Yantra4D Commons:

```jsonc
{
  "hyperobject": {
    // domain: household | industrial | medical | commercial | infrastructure | agriculture |
    //         construction | energy | wearable | consumer-electronics | soft-robotics | music |
    //         hybrid
    //         (legacy one-offs still accepted, not for new work: consumer | electronics | play)
    "domain": "medical",
    "cdg_interfaces": [                // Common Denominator Geometry interfaces
      {
        "id": "iso_8037_standard",
        "label": { "en": "ISO 8037 Microscope Slide", "es": "Estándar ISO 8037" },
        // geometry_type: grid | rail | thread | socket | pocket | snap | bolt_pattern | profile |
        //                spline | surface | flange | boss | threaded_socket | seal | hinge |
        //                screen | port | engraving | polyhedron | fem_mesh | custom
        "geometry_type": "pocket",
        "standard": "ISO 8037-1:2003", // ISO/internal standard
        "parameters": ["slide_standard", "custom_slide_length"]  // References to manifest param IDs
      }
    ],
    "material_awareness": {
      "shrinkage_compensation": false,  // Adapts geometry to shrinkage curves
      "recycled_material_toggle": false, // Loosened tolerance for recycled filament
      "tolerance_by_material": true     // Material-specific tolerance profiles
    },
    "societal_benefit": {              // Human-readable commons value statement
      "en": "Enables labs to fabricate precision slide holders",
      "es": "Permite a laboratorios fabricar portaobjetos de precisión"
    },
    "commons_license": "CERN-OHL-W-2.0"  // SPDX license identifier
  }
}
```

The `hyperobject` block is a validated property of the manifest schema: an undeclared `domain`
or `geometry_type` fails `python3 scripts/qa/validate_manifests.py`. `material_awareness` also
accepts a bare `true` — the legacy shorthand for "this cartridge is material-aware" that two
commons cartridges (`flange-plate`, `spacer-block`) still ship; new cartridges use the object
form shown above. `project.hyperobject` is the older nested location and carries the same
`domain` vocabulary; new cartridges declare the top-level block instead.

**Reference implementations**:
- See `projects/microscope-slide-holder/project.json` for the first hyperobject in the commons.
- See `projects/scara-robotics/project.json` for the benchmark dual-engine parity implementation.

---

## Parameter Preview Hints

The optional `preview_hint` field on parameters enables hover-to-preview in the 3D viewport. When a user hovers over a parameter control, the viewer shows directional arrows, range labels, or part highlights to indicate how that parameter affects model geometry — without requiring a full render.

### Hint types

| Type | Visual | Use for |
|------|--------|---------|
| `axis_scale` | Double-headed arrow along axis + min/max labels | Width, height, depth, diameter sliders |
| `part_highlight` | Amber glow on affected parts | Non-dimensional sliders, selects |
| `toggle_geometry` | Amber glow on affected parts | Checkboxes that add/remove geometry |
| `none` | No visual hint | Parameters with no geometric effect |

### Auto-inference

If `preview_hint` is omitted, the system infers it from the parameter label:
- Labels containing "width" or "x" → `axis_scale` on X
- Labels containing "depth", "length", or "y" → `axis_scale` on Y
- Labels containing "height" or "z" → `axis_scale` on Z
- Labels containing "diameter" or "radius" → `axis_scale` radial
- Other sliders → `part_highlight`
- Checkboxes → `toggle_highlight`

Explicit `preview_hint` overrides auto-inference. Use it when the label doesn't match the actual geometric effect or when you want to specify `scale_factor` or `affected_parts`.

### Cached geometry ghost overlay

After a render completes, the studio looks up the top 3 dimensional parameters at their min and max values in IndexedDB. On hover, if cached variants exist, semi-transparent purple (`#a855f7`) ghost meshes appear alongside the directional arrows, showing the actual geometry at min/max bounds without requiring a new render. Missing variants are rendered in the background (one server render each, up to 6 per completed render) only when the visitor's server-render budget is unlimited (`backend_renders_per_hour: -1`); on a metered tier (guest, essentials, pro) they would spend the hourly quota the visitor's own renders need, so the studio shows the arrows alone.

- **Breathing animation**: opacity cycles between 0.08 and 0.16 at 0.5 Hz
- **Reduced motion**: when `prefers-reduced-motion: reduce` is active, ghost meshes use static 0.12 opacity (no animation)
- **Background pre-renders** (unlimited budgets only) run when the UI is idle (via `requestIdleCallback`), one at a time, and are cancelled by the next parameter or mode change
- **Cache key**: same IDB cache used by the render pipeline (`renderCache.ts`), keyed by `project + mode + params + format`

### Example

```json
{
  "id": "width_units",
  "type": "slider",
  "label": { "en": "Width (units)" },
  "preview_hint": {
    "type": "axis_scale",
    "axis": "x",
    "scale_factor": 42,
    "affected_parts": ["cup", "baseplate"]
  }
}
```

---

## Dual-Engine Routing and the `cq_file` Field

Each mode entry can declare both a `scad_file` (OpenSCAD `.scad` script) and an optional `cq_file` (CadQuery `.py` script). When both are present, the backend uses automatic engine routing based on the requested export format:

> **Path resolution.** `scad_file` and `cq_file` are resolved **relative to the project directory** (`project_dir / scad_file`), and the referenced file must exist at exactly that path. A subdirectory path is fine — e.g. a CadQuery cartridge whose sources live under `geometry/` declares `"cq_file": "geometry/main.py"`, not `"main.py"`. A path that names a file the cartridge does not actually ship (a stale flat filename, a since-moved script) makes the render read a non-existent path and exit non-zero — surfaced in the Studio as "Render failed with code 1".

- **OpenSCAD engine** is the default and handles `stl`, `3mf`, and `off` natively. Additional formats (`obj`, `glb`, `gltf`, `3mf`, `off`, `ply`) are available via automatic trimesh post-render conversion from STL.
- **CadQuery engine** is used when the requested format requires B-Rep capabilities that OpenSCAD cannot provide, such as `step`. Dual-engine fallback also activates for `glb` and `gltf` when a `cq_file` is present.
- **Implicit engine** natively produces STL. Other mesh formats (`obj`, `glb`, `gltf`, `3mf`, `off`) are available via trimesh conversion. STEP export requires a `cq_file` fallback.
- **Graph engine** renders node-graph documents (`.graph.json`, contract: `packages/schemas/graph.schema.json`) by transpiling them server-side into sandboxed CadQuery scripts, so it shares CadQuery's export formats including `step`. A mode selects it with `"engine": "graph"` or automatically via a `.graph.json` `scad_file`. Manifest parameters drive node params through the `binding` field (`"nodeId.param"`, or a list to drive several node params from one parameter). Tier-gated by the `graph_engine` feature key; free tiers re-render Commons graph cartridges under the daily `commons_brep_renders_per_day` quota (docs/guides/rate-limiting.md). Reference cartridges: `projects/spacer-block/` (primitives + bindings), `projects/flange-plate/` (profiles, extrude, polar pattern, CDG interfaces).

#### Graph node vocabulary

Nodes produce either a **solid** or a **profile** (a 2D sketch, consumed only by `extrude`); the transpiler enforces socket types, and an output must always be a solid.

| Group | Nodes |
|-------|-------|
| Solids | `box`, `cylinder`, `sphere` |
| Profiles | `profile_rect`, `profile_circle`, `profile_polygon` → `extrude` |
| Booleans | `union`, `cut`, `intersect` |
| Transforms | `translate`, `rotate`, `mirror` |
| Patterns | `pattern_linear`, `pattern_polar` |
| Finishing | `fillet`, `chamfer`, `shell`, `hole` |

Two rules follow from the security model, and shape how cartridges are authored:

- **No expressions.** Every emitted value is a validated literal or a bound parameter, which is what keeps generated scripts safe. Derived values must therefore be separate parameters — a polar pattern exposes both `count` and `angle` rather than computing `360 / count`.
- **Structural params are not bindable.** Selectors, axes and planes stay literal so a render-time value cannot change the emitted code's shape. Numeric params bind freely; pattern counts are additionally clamped in the generated code so a slider cannot detonate a union loop in the render worker.

`revolve` is deliberately absent: an unbounded revolve can exhaust memory, and the render worker must not host an operation that can hang a job.

If a user requests a STEP export and the mode has a `cq_file`, the backend automatically falls back to the CadQuery engine to produce the STEP file. If no `cq_file` is declared, the backend returns a 400 error for STEP. For mesh formats like OBJ, GLB, and GLTF, the backend renders as STL first and converts via trimesh — no `cq_file` required.

### Mode entry with dual-engine support

```jsonc
{
  "id": "unit",
  "scad_file": "unit.scad",     // Primary: OpenSCAD rendering (STL, 3MF, OFF native; OBJ, GLB, GLTF via trimesh)
  "cq_file": "unit.py",         // Fallback: CadQuery rendering (STEP, GLB, GLTF native)
  "label": { "en": "Unit" },
  "parts": ["main"],
  "estimate": { "base_units": 1, "formula": "constant" }
}
```

### Export format capabilities by engine

| Engine | Native Formats | Via Trimesh Conversion | Via CQ Fallback |
|--------|---------------|----------------------|-----------------|
| OpenSCAD | `stl`, `3mf`, `off` | `obj`, `glb`, `gltf`, `ply` | `step` (requires `cq_file`) |
| CadQuery | `stl`, `step`, `glb`, `gltf`, `3mf`, `obj`, `vrml`, `amf` | — | — |
| Implicit | `stl` | `obj`, `glb`, `gltf`, `3mf`, `off` | `step` (requires `cq_file`) |
| Graph | stl, step, glb, gltf, 3mf, obj, vrml, amf | — | Transpiles to CadQuery, so it shares CadQuery's formats. STEP needs no `cq_file`. |

Except for graph modes, which produce STEP natively, to advertise STEP support in the UI, add `"step"` to the manifest's `export_formats` array and provide a `cq_file` for each mode that should support it. For OBJ and GLB, no `cq_file` is needed — trimesh conversion handles these automatically.

### Reference projects

- `projects/gridfinity/project.json` — all three modes declare `cq_file` alongside `scad_file`, with `"export_formats": ["stl", "3mf", "off", "step", "glb", "gltf", "obj"]`.
- `projects/scara-robotics/project.json` — benchmark dual-engine parity implementation.
- `projects/spacer-block/project.json`, `projects/flange-plate/project.json` — graph-engine cartridges (see [authoring guide](../guides/graph-cartridges.md)).
- `apps/api/tests/fixtures/cartridges/cq-hyperobject-test/project.json` — CadQuery-only test fixture (not a cartridge; see RFC 0038 P2).

---

## Part looks: `look` and `look_grain`

What the Studio draws a part as. A part without `look` is drawn as printed plastic, or as
clear if it is marked `glass: true`. Name a real-world material only when the cartridge's own
text says the object is made of it, or replaces one that is. Appearance only: the render, the
exported files and the print estimate ignore it. Values, grain and examples:
[Material looks](../architecture/material-looks.md).

## Backend Accessors (`manifest.py`)

The `ProjectManifest` class provides:

| Method | Returns | Description |
|--------|---------|-------------|
| `get_allowed_files()` | `{filename: Path}` | All SCAD files referenced by modes |
| `get_parts_map()` | `{scad_filename: [part_ids]}` | Parts per SCAD file |
| `get_mode_map()` | `{part_id: render_mode_int}` | Render mode integers for OpenSCAD |
| `mode_engine(mode_id)` | Resolve the engine for one mode (explicit `engine`, then `.graph.json`/`.py` inference, then project default) |
| `get_scad_file_for_mode(mode_id)` | `str \| None` | SCAD filename for a mode |
| `get_parts_for_mode(mode_id)` | `[str]` | Part IDs for a mode |
| `calculate_estimate_units(mode_id, params)` | `int` | Unit count for time estimation |
| `as_json()` | `dict` | Raw data for API serialization |

The render route also accepts an optional `export_format` field in render payloads. Accepted values: `stl`, `3mf`, `off`, `step`, `glb`, `gltf`, `obj`. OpenSCAD natively supports `stl`, `3mf`, `off`; additional mesh formats (`obj`, `glb`, `gltf`) are produced via automatic trimesh conversion from STL. CadQuery natively supports `stl`, `step`, `glb`, `gltf`, `3mf`, `obj`, and others. Implicit engine natively produces `stl`; other mesh formats are converted via trimesh. STEP requires CadQuery (direct or via `cq_file` fallback). Requesting an unsupported format returns a 400 error. When `export_format` is `"stl"`, the backend automatically converts the result to GLB for optimized web delivery (all engines).

Module-level functions:
- `discover_projects()` — Scan `PROJECTS_DIR` for subdirectories with `project.json`
- `get_manifest(slug=None)` — Load and cache a project manifest by slug (falls back to `SCAD_DIR`)

---

## Frontend Accessors (`ManifestProvider.jsx`)

The `useManifest()` hook provides:

| Property / Method | Description |
|-------------------|-------------|
| `manifest` | Raw manifest object |
| `loading` | `true` while fetching |
| `projectSlug` | `manifest.project.slug` |
| `projects` | List of available projects (`[{slug, name, version}]`) |
| `switchProject(slug)` | Switch to a different project (re-fetches manifest) |
| `getMode(modeId)` | Mode object by ID |
| `getParametersForMode(modeId)` | Parameters visible in that mode |
| `getPartColors(modeId)` | Part definitions (with labels + default colors) for that mode |
| `getDefaultParams()` | `{param_id: default_value}` for all parameters |
| `getDefaultColors()` | `{part_id: default_color}` for all parts |
| `getLabel(obj, key, lang)` | Resolve bilingual label from an object |
| `getCameraViews()` | Array of `{id, label, position}` camera view configs |
| `getGroupLabel(groupId, lang)` | Translated label for a parameter group section |
| `getViewerConfig()` | Viewer settings (e.g., `default_color`) |
| `getEstimateConstants()` | Estimate constants including `wasm_multiplier`, `warning_threshold_seconds` |

Additional hooks for Phase 1 features:

| Hook / Utility | Location | Description |
|----------------|----------|-------------|
| `useShareableUrl({ params, mode, projectSlug, defaultParams })` | `hooks/useShareableUrl.js` | Generates shareable URLs with encoded param diff; `copyShareUrl()` copies to clipboard |
| `getSharedParams()` | `hooks/useShareableUrl.js` | Reads `?p=` query param and decodes shared parameter state |
| `useUndoRedo(initialValue)` | `hooks/useUndoRedo.js` | Returns `[value, setValue, { undo, redo, canUndo, canRedo }]` with 50-entry history |
| `computeVolumeMm3(geometry)` | `lib/printEstimator.js` | Computes STL volume using signed tetrahedra method |
| `computeBoundingBox(geometry)` | `lib/printEstimator.js` | Computes bounding box from Three.js geometry |
| `estimatePrint(volumeMm3, bbox, materialId, overrides)` | `lib/printEstimator.js` | Estimates print time, filament weight/length/cost |
| `getMaterialProfiles()` | `lib/printEstimator.js` | Returns available material profiles (PLA, PETG, ABS, TPU) |

---

## Estimation Formulas

Each mode declares an `estimate` block:

- **`formula: "constant"`**: Uses `base_units` directly (e.g., `1` for unit, `2` for assembly).
- **`formula_vars`** (preferred): When present, the unit count is computed as the product of the named parameter values. For example, `"formula_vars": ["rows", "cols"]` computes `rows × cols`.
- **Legacy `formula: "grid"`**: Equivalent to `formula_vars: ["rows", "cols"]`. Supported for backward compatibility.

The total estimated time is:

```
estimated_seconds = base_time + (num_units × per_unit) + (num_parts × per_part)
```

When the render will run in the **browser** — the default placement — the estimate is multiplied by `wasm_multiplier` (default: 3), because the WASM kernel is slower than the native one. A server placement uses the unmultiplied value. The multiplied number is also what rule 9 compares against `render.browser_max_estimate_seconds`.

If the estimate exceeds `warning_threshold_seconds` (default: 60), what happens next depends on **who asked for the render**:

- **User-initiated** — the Generate button, Force re-render, `Ctrl+Enter`, save-and-render in the code editor, the optimizer follow-up. A confirmation dialog is shown before rendering, as it always has been: confirm to render, cancel to do nothing. The storefront's Download STL has no dialog: it renders at once and shows its progress on the button.
- **Automatic** — the debounced render the studio runs on load and after every parameter change. Nothing is rendered and **no dialog is opened**. The studio raises a non-blocking notice instead (`toast.auto_render_skipped` — "Long render skipped — about N min. Press Generate to render.") and leaves the render waiting for an explicit Generate, which then confirms as above.

Below the threshold both kinds render immediately, with no dialog and no notice.

The distinction is carried by `GenerateOptions.automatic`, the third argument of `handleGenerate` in `apps/studio/src/hooks/render/useRender.ts`; only the debounced effect in `hooks/project/useProjectParams.ts` sets it, so a new caller is user-initiated unless it opts in. A project whose defaults estimate over the threshold therefore loads quietly rather than greeting every visitor with a modal over a pointer-blocking overlay.

---

## Adding a New SCAD Project

### Multi-Project Mode (recommended)

1. **Write your `.scad` files** with a `render_mode` parameter convention (integer selects which part to export).
2. **Create a project directory** under `projects/`: `projects/my-project/`
3. **Create `project.json`** in that directory, declaring your modes, parts, parameters, and labels. Validate against `schemas/project-manifest.schema.json`.
4. **Place `.scad` files** in the same directory.
5. **Restart the backend** — the new project appears in `/api/projects` and the frontend project selector.

Alternatively, use the CLI tool: `tools/yantra4d-init <scad-directory> --slug my-project --install`

See [Multi-Project Platform](../guides/multi-project.md) and [Developer Experience Guide](../guides/devx-guide.md) for details.

### Single-Project Mode (legacy)

1. **Set `SCAD_DIR`** environment variable to point at your project directory.
2. **Copy `project.json`** to `apps/studio/src/config/fallback-manifest.json` for offline mode.
3. **Restart the backend**.

No frontend or backend code changes are required in either mode.

### Minimal Template

Ensure your `project.json` follows this root structure. **Common mistake:** defining `name` or `modes` at the top level without the `project` wrapper.

```json
{
  "project": {
    "name": "My Project",
    "slug": "my-project",
    "version": "0.0.1"
  },
  "modes": [],
  "parts": [],
  "parameters": []
}
```

---

## Relationship to Other Docs

- The backend loader is part of the architecture described in [Web Interface](../architecture/web_interface.md)
- Verification modes map to manifest mode IDs, as described in [Verification Suite](../guides/verification.md)

[Back to Index](../index.md)
