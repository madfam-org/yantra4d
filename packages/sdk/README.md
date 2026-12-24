# @yantra4d/sdk

Headless SDK for rendering Yantra4D Cartridges (parametric 3D print designs).

## Installation

```bash
npm install @yantra4d/sdk
```

## Usage

```typescript
import { YantraEngine } from '@yantra4d/sdk'
import type { YantraCartridge } from '@yantra4d/sdk'

// Initialize engine pointing at a Yantra4D API backend
const engine = new YantraEngine({ apiBase: 'https://api.yantra4d.com' })

// Load a cartridge (project manifest)
const cartridge: YantraCartridge = {
  manifest: await fetch('https://api.yantra4d.com/api/projects/gridfinity/manifest').then(r => r.json())
}

// Get default parameter values
const defaults = engine.getDefaultParams(cartridge)
// { grid_x: 2, grid_y: 2, ... }

// Validate parameters against constraints
const violations = engine.evaluateConstraints(cartridge, { grid_x: 100 })
// {
//   grid_x: ['Value must be <= 6', 'Large grids (>24 cells) may be slow to render'],
//   grid_y: ['Large grids (>24 cells) may be slow to render'],
// }

// Render a model
const result = await engine.render(cartridge, {
  mode: 'baseplate',
  params: { grid_x: 3, grid_y: 3 },
  parts: ['baseplate'],
})
console.log(result.url) // URL to the rendered GLB file
```

## API

### `YantraEngine`

#### `constructor(options: { apiBase: string })`

Create an engine instance pointing at a Yantra4D API backend.

#### `getDefaultParams(cartridge): Record<string, any>`

Extract default values from all parameters in the manifest.

#### `evaluateConstraints(cartridge, params, options?): Record<string, string[]>`

Validate parameters against the manifest, as the Studio does. Returns a map of parameter ID to violation messages (an empty object if everything passes). It checks:

- **Min/max bounds**: the `min`/`max` of each parameter you pass
- **Constraints**: the formula in `constraints[].expression` (or `rule`, its older name), e.g. `grid_x * grid_y <= 24`. A formula that is false is a violation, reported on the parameters in `applies_to`, or on those the formula names

Parameters you leave out count with their default value, so constraints that name them are still checked.

**Errors and warnings.** A constraint with `"severity": "error"` stops a render in the Studio; any other is only a warning. Both are reported by default. To get only the errors, plus the min/max checks:

```typescript
const errors = engine.evaluateConstraints(cartridge, params, { errorsOnly: true })
```

**Formulas** can use `+ - * / %`, `< <= > >= == != === !==`, `&& || !`, `c ? a : b` and parentheses, over numbers and parameter IDs. The SDK also accepts `sin`, `cos`, `tan`, `abs`, `sqrt`, `pow`, `min`, `max`, `floor`, `ceil`, `round`, `PI`, `E`, `true` and `false`; the Studio does not, so don't use them in a manifest you publish. Formulas are parsed, never run as code. One that can't be evaluated (an unknown name, a division by zero, more than 256 characters or 128 tokens) is skipped, as in the Studio.

#### `render(cartridge, options): Promise<RenderResult>`

Request a server-side render. Returns `{ url, logs }`.

## Types

- `YantraManifest` — Full project manifest
- `YantraParameter` — Parameter definition (slider, select, boolean, etc.)
- `YantraMode` — Mode definition (SCAD file, parts, estimate)
- `YantraPart` — Part definition (render mode, color)
- `YantraCartridge` — Self-contained project bundle (manifest + optional asset loaders)
- `RenderOptions` — Render request options (mode, params, parts, colors)
- `RenderResult` — Render response (url, logs)

## License

AGPL-3.0
