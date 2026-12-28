// Called by installation_previews.py on a temporary roller mesh only.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [, , repo, landing] = process.argv
const { loadBudgets, loadDeps, optimizeGlb, targetsFor } = await import(
  pathToFileURL(join(repo, 'scripts/dev/optimize-commons-models.mjs'))
)
const budgets = loadBudgets(join(repo, 'apps/landing/perf-budgets.json'))
const { lod0 } = targetsFor(budgets, 'paint-roller')
const { before, outputs, skippedPrimitives } = await optimizeGlb(readFileSync(0), { lod0 }, await loadDeps(landing))
assert.equal(skippedPrimitives, 0)
assert.equal(outputs.lod0.triangles, before.triangles, 'unexpected simplification')
assert.ok(outputs.lod0.withinBytes && outputs.lod0.reachedTriangleBudget)
process.stdout.write(outputs.lod0.bytes)
