import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import en from '../../locales/en.json'

vi.mock('../../contexts/project/ProjectProvider', () => ({ useProject: vi.fn() }))
vi.mock('../../contexts/system/LanguageProvider', () => ({ useLanguage: vi.fn() }))
vi.mock('../../services/core/backendDetection', () => ({
  isBackendAvailable: vi.fn(async () => true),
  getApiBase: vi.fn(() => 'http://localhost:5000'),
  resetDetection: vi.fn(),
}))

import RenderPlacementControl from './RenderPlacementControl'
import { useProject } from '../../contexts/project/ProjectProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { renderParts, resetPlacementState } from '../../services/engine/renderService'
import * as apiClient from '../../services/core/apiClient'
import { CAPABILITY_VERSION } from '../../services/engine/renderCapability'
import { createSSEStream } from '../../test/mock-streams'

// The real render service on purpose: the fault was that a render changed sides
// and nothing told this panel, which a stand-in service would hide.
const project = (slug, base_time) => ({
  engine: 'openscad',
  project: { slug },
  parts: [{ id: 'main', render_mode: 0 }],
  modes: [{ id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1, formula: 'constant' } }],
  estimate_constants: { base_time, per_unit: 0, per_part: 0 },
})
const bundle = {
  ok: true, status: 200, headers: { get: () => null },
  json: async () => ({ slug: 'x', engine: 'openscad', entry_files: ['main.scad'], files: { 'projects/x/main.scad': 'cube(1);' }, unsupported: [] }),
}
const badge = () => screen.getByTestId('render-placement-badge').textContent
const reason = () => screen.getByTestId('render-placement-reason').textContent

/** A browser engine that holds its render until the test lets it finish. */
function browserEngine({ failInit = false } = {}) {
  const held = []
  vi.stubGlobal('Worker', class {
    constructor() { this.on = {} }
    postMessage(msg) {
      if (msg.type === 'init') setTimeout(() => this.on.message?.({ data: failInit ? { type: 'init-error', error: 'no memory' } : { type: 'init-done' } }), 0)
      if (msg.type === 'render') held.push(() => this.on.message?.({ data: { type: 'result', stl: new Uint8Array([1]).buffer } }))
    }
    addEventListener(name, fn) { this.on[name] = fn }
    removeEventListener(name, fn) { if (this.on[name] === fn) delete this.on[name] }
    terminate() {}
  })
  return held
}

async function show(manifest) {
  useProject.mockReturnValue({ manifest, mode: 'unit', params: {}, projectSlug: manifest.project.slug, exportFormat: 'stl' })
  render(<RenderPlacementControl />)
  // The capability probe re-reads the placement once when it settles. Let it,
  // or that refresh hides a panel nobody told about the render.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}

beforeEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  // The record a finished probe writes, so no benchmark runs here.
  localStorage.setItem('y4d.render_capability.v1', JSON.stringify({
    version: CAPABILITY_VERSION, tier: 'capable', benchmarkMs: 100, at: Date.now(),
    signals: { wasm: true, simd: true, cores: 8, memoryGb: 8, mobile: false, crossOriginIsolated: false, saveData: false, reducedData: false },
  }))
  resetPlacementState()
  URL.createObjectURL = vi.fn(() => 'blob:abc')
  useLanguage.mockReturnValue({ t: key => en[key] ?? key })
})

describe('RenderPlacementControl before Generate', () => {
  it.each([
    [null, null, 'Server rendering'],
    [0, 10, 'Server rendering · 0 left this hour'],
    [1, 10, 'Server rendering · 1 left this hour'],
    [5, 10, 'Server rendering · 5 left this hour'],
    [null, apiClient.UNLIMITED, 'Server rendering · Unlimited'],
    [5, apiClient.UNLIMITED, 'Server rendering · Unlimited'],
  ])('labels the server allowance before Generate (%s of %s)', async (remaining, limit, label) => {
    vi.spyOn(apiClient, 'useRateLimit').mockReturnValue({ remaining, limit, tier: null })
    await show(project('heavy', 100))
    expect(badge()).toBe(label)
  })

  it('keeps the server allowance off the browser label', async () => {
    vi.spyOn(apiClient, 'useRateLimit').mockReturnValue({ remaining: 1, limit: 10, tier: null })
    await show(project('light', 1))
    expect(badge()).toBe('Browser rendering (free)')
  })
})

describe('RenderPlacementControl while a render runs', () => {
  it('names the browser as soon as it takes over from a full server', async () => {
    const heavy = project('heavy', 100)
    const held = browserEngine()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => String(url).includes('/wasm-bundle')
      ? bundle
      : { ok: false, status: 429, headers: { get: () => null }, text: async () => '{"error":"Rate limit exceeded"}' })
    await show(heavy)
    expect(badge()).toBe('Server rendering')

    let done
    await act(async () => {
      done = renderParts('unit', {}, heavy, { project: 'heavy' })
      await vi.waitFor(() => expect(held).toHaveLength(1))
    })
    // Still rendering, and already right.
    expect(badge()).toBe('Browser rendering (free)')
    expect(reason()).toBe(en['placement.reason.server_limit_reached'])

    await act(async () => { held[0](); await done })
    expect(badge()).toBe('Browser rendering (free)')
  })

  it('names the server when the browser fails and the server takes over', async () => {
    const light = project('light', 1)
    browserEngine({ failInit: true })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => String(url).includes('/wasm-bundle')
      ? bundle
      : {
          ok: true, status: 200, headers: { get: () => null },
          body: createSSEStream(['data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}', '']),
        })
    await show(light)
    expect(badge()).toBe('Browser rendering (free)')

    await act(async () => { await renderParts('unit', {}, light, { project: 'light' }) })
    expect(badge()).toBe('Server rendering')
    expect(reason()).toBe(en['placement.reason.browser_failed'])
  })
})
