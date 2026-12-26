// @vitest-environment node
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { parameterWidget } from '../lib/parameterWidget'

it('recognizes the widget declarations in the pinned public commons', () => {
  const projects = resolve(__dirname, '../../../../projects')
  const unsupported: string[] = []
  let checked = 0
  for (const entry of readdirSync(projects, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const path = join(projects, entry.name, 'project.json')
    if (!existsSync(path)) continue
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    for (const parameter of manifest.parameters ?? []) {
      if (!parameter.widget) continue
      checked++
      if (!parameterWidget(parameter, manifest.project?.engine)) {
        unsupported.push(`${entry.name}/${parameter.id}: ${parameter.widget.type}`)
      }
    }
  }
  expect(checked).toBeGreaterThan(0)
  expect(unsupported.sort()).toEqual([])
})
