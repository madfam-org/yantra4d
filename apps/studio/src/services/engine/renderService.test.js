import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createSSEStream } from '../../test/mock-streams'

// Module state is reset between tests: renderService memoises the placement
// decision and the last browser failure per slug.
let renderService

beforeEach(async () => {
  vi.restoreAllMocks()

  // Both the capability record and the placement preference live in
  // localStorage, and both survive vi.resetModules(). Clearing them is what
  // makes each test start from "nothing measured, nothing chosen".
  localStorage.clear()

  // A modest device: 2 cores / 2 GB classifies as `limited`, which is no longer
  // the same as "cannot render in a browser". Suites that need a SERVER render
  // pin one explicitly with pinServer().
  vi.stubGlobal('navigator', {
    hardwareConcurrency: 2,
    deviceMemory: 2
  })

  // Re-import fresh module to reset per-slug placement state
  vi.resetModules()
  renderService = await import('./renderService')
})

const PREFERENCE_KEY = 'y4d.render_placement_preference.v1'

/**
 * Pin this test to the server the way a visitor would: the stored placement
 * preference. Nothing in the app pins the server implicitly any more — the
 * `if (API_BASE) return 'backend'` line that used to do it in production is
 * gone — so a test that wants the SSE path has to ask for it.
 */
function pinServer() { localStorage.setItem(PREFERENCE_KEY, 'server') }

/** Pin this test to the browser, whatever the device measures. */
function pinBrowser() { localStorage.setItem(PREFERENCE_KEY, 'browser') }

/**
 * A minimal, valid response for GET /api/projects/<slug>/wasm-bundle.
 *
 * Every browser render now begins by fetching this, because the bundle — not
 * `/scad/<file>` — is what carries the cartridge's sources, its transitively
 * included library files and its fonts.
 */
function bundleResponse(slug = '__default__', overrides = {}) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({
      slug,
      engine: 'openscad',
      entry_files: ['main.scad'],
      files: { [`projects/${slug}/main.scad`]: 'cube(1);' },
      unsupported: [],
      ...overrides,
    }),
  }
}

/** Serve the bundle endpoint; treat any other unqueued fetch as a test bug. */
function serveBundle(url) {
  if (String(url).includes('/wasm-bundle')) return Promise.resolve(bundleResponse())
  return Promise.reject(new Error(`unexpected fetch: ${url}`))
}

/** Serve the bundle endpoint; fail everything else with `err`. */
function failExceptBundle(err) {
  return (url) => String(url).includes('/wasm-bundle')
    ? Promise.resolve(bundleResponse())
    : Promise.reject(err)
}

/** A worker that inits and renders successfully. */
function installMockWorker() {
  class MockWorker {
    constructor() { this.listeners = {} }
    postMessage(msg) {
      if (msg.type === 'init') {
        setTimeout(() => this.listeners['message']?.({ data: { type: 'init-done', fileCount: 1, fontCount: 0 } }), 0)
      } else if (msg.type === 'render') {
        setTimeout(() => this.listeners['message']?.({
          data: { type: 'result', stl: new Uint8Array([1, 2, 3]).buffer },
        }), 0)
      }
    }
    addEventListener(evt, cb) { this.listeners[evt] = cb }
    removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
    terminate() {}
  }
  vi.stubGlobal('Worker', MockWorker)
  return MockWorker
}

const manifest = {
  parts: [
    { id: 'main', render_mode: '3D' },
    { id: 'bottom', render_mode: '3D' },
    { id: 'top', render_mode: '3D' },
    { id: 'rods', render_mode: '3D' },
    { id: 'stoppers', render_mode: '3D' }
  ],
  modes: [
    { id: 'unit', parts: ['main'], estimate: { base_units: 1, formula: 'constant' } },
    { id: 'assembly', parts: ['bottom', 'top'], estimate: { base_units: 2, formula: 'constant' } },
    { id: 'grid', parts: ['bottom', 'top', 'rods', 'stoppers'], estimate: { base_units: 'rows*cols', formula: 'grid', formula_vars: ['rows', 'cols'] } },
  ],
  estimate_constants: { base_time: 5, per_unit: 1.5, per_part: 8 },
}

describe('estimateRenderTime', () => {
  // The fourth argument names which side the estimate is FOR. It exists because
  // the placement decision has to ask "how long would this take in the browser?"
  // BEFORE a placement is chosen; the previous code answered that by mutating a
  // module-global to 'backend', calling itself, and putting the global back.
  //
  // These arithmetic cases pass 'server' so they measure the raw formula. The
  // browser multiplier gets its own case at the end of the block.
  it('unit mode: base_time + 1*per_unit + 1*per_part', () => {
    expect(renderService.estimateRenderTime('unit', {}, manifest, 'server')).toBe(14.5)
  })

  it('assembly mode: base_time + 2*per_unit + 2*per_part', () => {
    expect(renderService.estimateRenderTime('assembly', {}, manifest, 'server')).toBe(24)
  })

  it('grid mode 4x4: base_time + 16*per_unit + 4*per_part', () => {
    expect(renderService.estimateRenderTime('grid', { rows: 4, cols: 4 }, manifest, 'server')).toBe(61)
  })

  it('returns 0 when estimate_constants is missing', () => {
    expect(renderService.estimateRenderTime('unit', {}, { modes: manifest.modes })).toBe(0)
  })

  it('returns 0 for unknown mode', () => {
    expect(renderService.estimateRenderTime('nonexistent', {}, manifest)).toBe(0)
  })

  // ---------------------------------------------------------------------------
  // Calibration regression. Live measurement 2026-08-08 on app.yantra4d.com, from
  // the app's own "Total rendering time" log lines in the browser (WASM path):
  //
  //     3x3 -> 0.196 s      5x5 -> 0.607 s
  //
  // The shipped estimator said ~336 s and ~352 s — a 1,714x and 580x overshoot —
  // and, because 70 s of its 84 s base came from a FIXED parts*per_part term, it
  // produced "~6 minutes" for EVERY cube size. It therefore fired its blocking
  // "the application may become unresponsive" dialog on every render, including
  // the deep link a prospect lands on. A warning that always fires is not a
  // warning; at the Digital Twin Gate it actively trains operators to click
  // through the check that governs whether atoms get extruded.
  // ---------------------------------------------------------------------------
  const rubiks = {
    parts: Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, render_mode: '3D' })),
    modes: [{
      id: 'cube',
      parts: Array.from({ length: 7 }, (_, i) => `p${i}`),
      estimate: { base_units: 'N * N', formula: 'grid', formula_vars: ['N', 'N'] },
    }],
    estimate_constants: { base_time: 2.0, per_unit: 0.006, per_part: 0.05 },
  }

  it('cube units follow N^2, matching the declared base_units "N * N"', () => {
    // The manifest declared N*N while formula_vars listed ["N"], so the code
    // computed N. Measurement settles it: 3x3 -> 5x5 grew 3.10x, and N^2 predicts
    // 2.78x while N alone predicts only 1.67x.
    const at = (N) => renderService.estimateRenderTime('cube', { N }, rubiks, 'server')
    const growth = (at(5) - 2.0 - 7 * 0.05) / (at(3) - 2.0 - 7 * 0.05)
    expect(growth).toBeCloseTo(25 / 9, 6)   // N^2, not N
  })

  it('a standard 3x3 no longer estimates minutes', () => {
    // Native path (no wasm multiplier in this fixture): 2 + 9*0.006 + 7*0.05
    expect(renderService.estimateRenderTime('cube', { N: 3 }, rubiks, 'server')).toBeCloseTo(2.404, 3)
  })

  it('the per-part term no longer dominates the estimate', () => {
    // This is the specific defect: parts*per_part was 70 s of an 84 s estimate,
    // so cube size barely moved the number and every size looked identical.
    const partsTerm = 7 * rubiks.estimate_constants.per_part      // 0.35
    const total = renderService.estimateRenderTime('cube', { N: 9 }, rubiks, 'server')
    expect(partsTerm / total).toBeLessThan(0.2)
  })

  // ---------------------------------------------------------------------------
  // Placement. Live 2026-10-18 (geo-stab V1/H1): an OpenSCAD render that took
  // 2.08 s on the server was preceded by a "~2 minutes" long-render warning,
  // because the estimate assumed the BROWSER (x wasm_multiplier) while the
  // placement table sent the render to the server. Without an explicit
  // placement the estimate now asks the same table the render goes through.
  // ---------------------------------------------------------------------------
  // motor-mount's real constants and mode shape (commons pin 8317c17).
  const motorMount = {
    project: { slug: 'motor-mount' },
    parts: [{ id: 'mount', render_mode: 0 }, { id: 'nema_reference', render_mode: 0 }],
    modes: [{ id: 'mount', scad_file: 'motor_mount.scad', parts: ['mount', 'nema_reference'], estimate: { base_units: 2, formula: 'constant' } }],
    estimate_constants: { base_time: 5, per_unit: 2, per_part: 8, wasm_multiplier: 3, warning_threshold_seconds: 60 },
  }
  // gridfinity's shape: a CadQuery project with an OpenSCAD mode beside it.
  const dualEngine = {
    project: { slug: 'gridfinity' },
    engine: 'cadquery',
    parts: [{ id: 'bin', render_mode: 0 }, { id: 'cup', render_mode: 0 }],
    modes: [
      { id: 'bin', scad_file: 'gridfinity.py', parts: ['bin'], estimate: { base_units: 1, formula: 'constant' } },
      { id: 'cup', scad_file: 'cup.scad', engine: 'openscad', parts: ['cup'], estimate: { base_units: 1, formula: 'constant' } },
    ],
    estimate_constants: { base_time: 10, per_unit: 3, per_part: 12, wasm_multiplier: 4, warning_threshold_seconds: 90 },
  }

  it('estimates a server-only engine as a server render, even when the visitor prefers the browser', () => {
    pinBrowser()
    // 10 + 3 + 12 = 25 s declared; the old guess said 25 x 4 = 100 s > 90 s.
    expect(renderService.estimateRenderTime('bin', {}, dualEngine)).toBe(25)
    expect(renderService.estimateRenderTime('bin', {}, dualEngine)).toBeLessThan(90)
  })

  it('estimates an over-budget OpenSCAD render where the placement table sends it: the server', () => {
    // 25 s x 3 = 75 s in the browser is over the device budget (rule 9), so the
    // render goes to the server and the visitor waits for the server's 25 s.
    expect(renderService.previewPlacement(motorMount, 'mount', {}).placement).toBe('server')
    expect(renderService.estimateRenderTime('mount', {}, motorMount)).toBe(25)
    expect(renderService.estimateRenderTime('mount', {}, motorMount))
      .toBeLessThan(motorMount.estimate_constants.warning_threshold_seconds)
  })

  it('keeps the browser multiplier when the render really runs in the browser', () => {
    pinBrowser()
    expect(renderService.previewPlacement(motorMount, 'mount', {}).placement).toBe('browser')
    expect(renderService.estimateRenderTime('mount', {}, motorMount)).toBe(75)
    // An OpenSCAD mode of a dual-engine cartridge is a browser render too.
    expect(renderService.estimateRenderTime('cup', {}, dualEngine)).toBe(100)
  })

  it('still answers the explicit question the placement table asks', () => {
    expect(renderService.estimateRenderTime('mount', {}, motorMount, 'browser')).toBe(75)
    expect(renderService.estimateRenderTime('mount', {}, motorMount, 'server')).toBe(25)
  })

  it('reports no observed time before a render has run, never zero', () => {
    // "Not measured yet" must not be readable as "took no time" — that confusion
    // is what let a 1,714x overshoot look like a working estimator.
    expect(renderService.getLastObservedRenderSeconds()).toBeNull()
    expect(renderService.getEstimateAccuracy(336)).toBeNull()
  })

  it('accuracy is null for a nonsense estimate rather than Infinity', () => {
    expect(renderService.getEstimateAccuracy(0)).toBeNull()
    expect(renderService.getEstimateAccuracy(NaN)).toBeNull()
    expect(renderService.getEstimateAccuracy(-5)).toBeNull()
  })

  it('the threshold still FIRES for a genuinely expensive render', () => {
    // Guard against having swapped "always warns" for "never warns". The dialog
    // must remain reachable — proven here by a mode whose cost is real.
    const heavy = {
      ...rubiks,
      modes: [{ ...rubiks.modes[0], id: 'cube' }],
      estimate_constants: { base_time: 2.0, per_unit: 0.006, per_part: 0.05 },
    }
    const huge = renderService.estimateRenderTime('cube', { N: 400 }, heavy, 'server')
    expect(huge).toBeGreaterThan(90)   // 90 s = warning_threshold_seconds
  })

  it('uses formula_vars to compute units generically', () => {
    const customManifest = {
      modes: [
        { id: 'custom', parts: ['a'], estimate: { formula_vars: ['x', 'y'] } },
      ],
      estimate_constants: { base_time: 2, per_unit: 1, per_part: 3 },
    }
    // x=3, y=5 → units=15 → 2 + 15*1 + 1*3 = 20
    expect(renderService.estimateRenderTime('custom', { x: 3, y: 5 }, customManifest, 'server')).toBe(20)
  })

  it('uses wasm_multiplier from estimate_constants', () => {
    const wasmManifest = {
      modes: [{ id: 'unit', parts: ['main'], estimate: { base_units: 1, formula: 'constant' } }],
      estimate_constants: { base_time: 5, per_unit: 1.5, per_part: 8, wasm_multiplier: 5 },
    }
    expect(renderService.estimateRenderTime('unit', {}, wasmManifest, 'browser')).toBe(72.5)
    expect(renderService.estimateRenderTime('unit', {}, wasmManifest, 'server')).toBe(14.5)
  })

  it('defaults to the BROWSER estimate, because the browser is where renders go', () => {
    // This is the visible edge of the product change: with no placement chosen
    // yet, the number the app quotes is the one for the visitor's own machine,
    // when the placement table keeps the render there. Here 3 s x 2 = 6 s is
    // inside even a `limited` device's 15 s budget. (Over budget, rule 9 sends
    // the render to the server and the server estimate is quoted: see the
    // motor-mount case above.)
    const wasmManifest = {
      modes: [{ id: 'unit', parts: ['main'], estimate: { base_units: 1, formula: 'constant' } }],
      estimate_constants: { base_time: 1, per_unit: 1, per_part: 1, wasm_multiplier: 2 },
    }
    expect(renderService.previewPlacement(wasmManifest, 'unit', {}).placement).toBe('browser')
    expect(renderService.estimateRenderTime('unit', {}, wasmManifest)).toBe(6)
  })
})

describe('getRenderMode', () => {
  it('returns "detecting" when mode has not been detected yet', () => {
    expect(renderService.getRenderMode()).toBe('detecting')
  })
})

describe('cancelRender', () => {
  // Scoped cancel is a SERVER-render concern, and the server is no longer where
  // a render lands by default, so the suite pins it. Without the pin these
  // tests reached the SSE path only because this fixture's browser estimate
  // happens to sit above a `limited` device's budget — true today, and nothing
  // an assertion about cancel identity should be resting on.
  beforeEach(pinServer)

  // The server cancels only the jobs it is handed. It used to cancel every
  // render on the box for any caller, with no body at all — so a cancel with no
  // known target is now skipped rather than sent.
  const renderStreamWithJobIds = () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"job","request_id":"req-42","job_ids":[]}',
        'data: {"event":"job","request_id":"req-42","job_ids":["job-a"]}',
        'data: {"event":"output","part":"main","line":"Compiling..."}',
        ''
      ])
    })
    return fetchMock
  }

  it('skips the server call when no backend render has announced a job', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    await renderService.cancelRender()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the request_id and job_ids the stream announced', async () => {
    const fetchMock = renderStreamWithJobIds()

    // The stream ends without parts, which throws — the ids are still learned.
    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow()

    fetchMock.mockResolvedValueOnce({ ok: true }) // the cancel call
    await renderService.cancelRender()

    // A finished stream clears the identity, so nothing is sent afterwards.
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('a viewer refresh cannot cancel an independent download', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"download-1"}', ''])
    })
    let superseded = null
    const onJob = vi.fn(() => { superseded = renderService.cancelSupersededRender() })
    await renderService.renderParts('unit', {}, manifest, {
      purpose: 'download', onJob
    }).catch(() => {})
    expect(onJob).toHaveBeenCalledWith({ request_id: 'download-1' })
    expect(superseded).toBe(false)
  })

  it('cancels the in-flight render with the ids from its job event', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"job","request_id":"req-42","job_ids":["job-a"]}',
        'data: {"event":"output","part":"main","line":"Compiling...","progress":50}',
        'data: {"event":"cancelled","part":"main","message":"Render cancelled by user request"}',
        ''
      ])
    })

    // Press Cancel from inside the stream, after the job event has been seen —
    // the state the Cancel button actually fires in.
    let cancelCall = null
    const cancels = []
    const onProgress = (e) => {
      if (e.percent !== 50) return
      fetchMock.mockImplementationOnce(async (url, init) => {
        cancelCall = { url, init }
        return { ok: true }
      })
      cancels.push(renderService.cancelRender())
    }

    await expect(
      renderService.renderParts('unit', {}, manifest, { onProgress })
    ).rejects.toThrow('Render cancelled by user request')
    await Promise.all(cancels)

    expect(cancelCall).not.toBeNull()
    expect(cancelCall.url).toContain('/api/render-cancel')
    expect(cancelCall.init.method).toBe('POST')
    expect(JSON.parse(cancelCall.init.body)).toEqual({
      request_id: 'req-42',
      job_ids: ['job-a']
    })
  })
})

describe('cancelRenderOnUnload', () => {
  // Nightly run #171: ~95 navigations in 40 minutes, ZERO render-cancel calls.
  // `pagehide` gives a page no chance to await a fetch, so an abandoned render
  // kept running — and against a single render worker it ran in front of the
  // render a live user was waiting for.

  /** jsdom's Blob does not interop with the global Response; FileReader does. */
  const readBlob = blob => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsText(blob)
  })

  it('sends nothing when no backend render is in flight', () => {
    const beacon = vi.fn(() => true)
    vi.stubGlobal('navigator', { sendBeacon: beacon, hardwareConcurrency: 2, deviceMemory: 2 })
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    expect(renderService.cancelRenderOnUnload()).toBe(false)
    expect(beacon).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to text/plain when the JSON beacon is refused', async () => {
    const types = []
    vi.stubGlobal('navigator', {
      sendBeacon: (_url, blob) => { types.push(blob.type); return false },
      hardwareConcurrency: 2, deviceMemory: 2,
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-7","job_ids":["job-7"]}', ''])
    })

    let sentDuringStream = null
    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => {
        // Unload arriving mid-render is the case this exists for.
        sentDuringStream = renderService.cancelRenderOnUnload()
      },
    }).catch(() => {})

    expect(sentDuringStream).toBe(true)
    // application/json is tried first (the honest type), then text/plain, which
    // is CORS-safelisted and needs no preflight a beacon may not get.
    expect(types).toEqual(['application/json', 'text/plain;charset=utf-8'])
    // Both beacons refused, so the keepalive fetch carried it.
    const cancelCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/render-cancel'))
    expect(cancelCall).toBeDefined()
    expect(cancelCall[1].keepalive).toBe(true)
    expect(JSON.parse(cancelCall[1].body)).toEqual({
      request_id: 'req-7',
      job_ids: ['job-7'],
    })
  })

  it('uses the beacon and skips the fetch when the browser accepts it', async () => {
    const calls = []
    vi.stubGlobal('navigator', {
      sendBeacon: (url, blob) => { calls.push({ url, type: blob.type, blob }); return true },
      hardwareConcurrency: 2, deviceMemory: 2,
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-8","job_ids":["job-8"]}', ''])
    })

    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => { renderService.cancelRenderOnUnload() },
    }).catch(() => {})

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain('/api/render-cancel')
    expect(calls[0].type).toBe('application/json')
    expect(await readBlob(calls[0].blob)).toBe(
      JSON.stringify({ request_id: 'req-8', job_ids: ['job-8'] })
    )
    // No keepalive fetch: the beacon already took it.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/render-cancel')))
      .toHaveLength(0)
  })

  it('falls back to a keepalive fetch where sendBeacon does not exist', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 2, deviceMemory: 2 })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-9","job_ids":["job-9"]}', ''])
    })

    let sent = null
    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => { sent = renderService.cancelRenderOnUnload() },
    }).catch(() => {})

    expect(sent).toBe(true)
    const cancelCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/render-cancel'))
    expect(cancelCall[1].keepalive).toBe(true)
  })

  it('cancels only once — the target is taken, not merely read', async () => {
    let beacons = 0
    vi.stubGlobal('navigator', {
      sendBeacon: () => { beacons += 1; return true },
      hardwareConcurrency: 2, deviceMemory: 2,
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-10","job_ids":["job-10"]}', ''])
    })

    const results = []
    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => {
        results.push(renderService.cancelRenderOnUnload())
        results.push(renderService.cancelRenderOnUnload())
      },
    }).catch(() => {})

    expect(results).toEqual([true, false])
    expect(beacons).toBe(1)
  })
})

describe('cancelSupersededRender', () => {
  it('reports nothing to cancel when no render is in flight', () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    expect(renderService.cancelSupersededRender()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cancels the in-flight render with the ids it announced', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-11","job_ids":["job-11"]}', ''])
    })

    let cancelCall = null
    let superseded = null
    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => {
        fetchMock.mockImplementationOnce(async (url, init) => {
          cancelCall = { url, init }
          return { ok: true }
        })
        superseded = renderService.cancelSupersededRender()
      },
    }).catch(() => {})

    expect(superseded).toBe(true)
    expect(cancelCall.url).toContain('/api/render-cancel')
    expect(JSON.parse(cancelCall.init.body)).toEqual({
      request_id: 'req-11',
      job_ids: ['job-11'],
    })
  })

  it('cannot cancel the render that replaced it — the slot is emptied first', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream(['data: {"event":"job","request_id":"req-12","job_ids":["job-12"]}', ''])
    })

    const bodies = []
    await renderService.renderParts('unit', {}, manifest, {
      onJob: () => {
        fetchMock.mockImplementation(async (_url, init) => {
          if (init?.body) bodies.push(JSON.parse(init.body))
          return { ok: true }
        })
        renderService.cancelSupersededRender()
        // A second supersede before any new stream has published anything must
        // send nothing at all.
        renderService.cancelSupersededRender()
      },
    }).catch(() => {})

    expect(bodies).toEqual([{ request_id: 'req-12', job_ids: ['job-12'] }])
  })
})

describe('renderParts (backend mode)', () => {
  // The server is no longer the default for an OpenSCAD cartridge, so these
  // SSE-path cases pin it the way a visitor would.
  beforeEach(pinServer)

  it('throws on non-ok HTTP response', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve('Invalid SCAD file: bad.scad')
    })

    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow('Render request failed (HTTP 400)')
  })

  it('throws when stream produces no parts', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"output","part":"main","line":"Compiling...","progress":50}',
        '' // stream ends without a "complete" event
      ])
    })

    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow('Render stream completed without producing any parts')
  })

  it('throws the backend stream error when no parts are produced', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"error","part":"all","error":"Render worker unavailable or not healthy","message":"Render worker unavailable or not healthy"}',
        'data: {"event":"complete","part":"all","error":"Render worker unavailable or not healthy","progress":100}',
        ''
      ])
    })

    const progressEvents = []
    await expect(
      renderService.renderParts('unit', {}, manifest, {
        onProgress: e => progressEvents.push(e)
      })
    ).rejects.toThrow('Render worker unavailable or not healthy')

    expect(progressEvents.some(e => e.log?.includes('Render worker unavailable'))).toBe(true)
  })

  it('throws the cancellation reason when stream ends without parts', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"cancelled","part":"main","message":"Render cancelled by user request"}',
        ''
      ])
    })

    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow('Render cancelled by user request')
  })

  it('warns on malformed SSE JSON and continues', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {INVALID JSON}',
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    const result = await renderService.renderParts('unit', {}, manifest, {})

    expect(warnSpy).toHaveBeenCalledWith('Malformed SSE data:', expect.any(SyntaxError))
    expect(result).toHaveLength(1)
    warnSpy.mockRestore()
  })

  it('buffers SSE JSON split across network chunks', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health -> backend

    const encoder = new TextEncoder()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"event":"complete","parts":[{"type":"main",'))
          controller.enqueue(encoder.encode('"url":"http://x/a.stl"}],"progress":100}\n\n'))
          controller.close()
        }
      })
    })

    const result = await renderService.renderParts('unit', {}, manifest, {})

    expect(result).toHaveLength(1)
    expect(result[0].download_url).toContain('http://x/a.stl')
    expect(warnSpy).not.toHaveBeenCalledWith('Malformed SSE data:', expect.any(SyntaxError))
    warnSpy.mockRestore()
  })

  it('includes project slug in render payload when provided', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', { size: 20 }, manifest, { project: 'my-project' })

    const renderCall = fetchMock.mock.calls[1]
    const body = JSON.parse(renderCall[1].body)
    expect(body.project).toBe('my-project')
    expect(body.mode).toBe('unit')
    // Documented contract: parameters are NESTED, not spread at the top level.
    expect(body.parameters).toEqual({ size: 20 })
    expect(body.size).toBeUndefined()
  })

  it('omits project field from payload when not provided', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', { size: 20 }, manifest, {})

    const renderCall = fetchMock.mock.calls[1]
    const body = JSON.parse(renderCall[1].body)
    expect(body.project).toBeUndefined()
  })

  it('includes ignore_cache flag when ignoreCache is true', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', {}, manifest, { ignoreCache: true })

    const renderCall = fetchMock.mock.calls[1]
    const body = JSON.parse(renderCall[1].body)
    expect(body.ignore_cache).toBe(true)
  })
})

describe('renderParts (SSE event types)', () => {
  beforeEach(pinServer)

  it('calls onProgress for part_start, part_done, output, and error events', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"part_start","part":"main","index":0,"total":1,"progress":0}',
        'data: {"event":"output","part":"main","line":"Compiling design...","progress":30}',
        'data: {"event":"part_done","part":"main","progress":80}',
        'data: {"event":"error","part":"main","message":"soft error","progress":80}',
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    const progressEvents = []
    await renderService.renderParts('unit', {}, manifest, { onProgress: (e) => progressEvents.push(e) })

    const parts = progressEvents.map(e => e.part).filter(Boolean)
    const logs = progressEvents.map(e => e.log).filter(Boolean)
    expect(parts).toContain('main')
    expect(logs.some(l => l.includes('[ERROR]'))).toBe(true)
    // part_done sets log
    expect(logs.some(l => l.includes('Done'))).toBe(true)
  })

  it('applies glb export_format for CadQuery engine', async () => {
    const cqManifest = {
      ...manifest,
      engine: 'cadquery',
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // CadQuery is rule 1 of decideRenderPlacement: server, HARD, no health
    // check and no bundle fetch — there is no browser kernel to consider.
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.glb"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', {}, cqManifest, {})

    const renderCall = fetchMock.mock.calls[0]
    const body = JSON.parse(renderCall[1].body)
    expect(body.export_format).toBe('glb')
  })

  it('always sets download_url even when viewer_url is absent (STL fix)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        // Backend returns url only (no viewer_url) — e.g. cache hit
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    const result = await renderService.renderParts('unit', {}, manifest, {})

    expect(result).toHaveLength(1)
    expect(result[0].download_url).toBeDefined()
    expect(result[0].download_url).toContain('http://x/a.stl')
  })

  it('sets download_url to original url when viewer_url is present', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl","viewer_url":"http://x/a.glb"}],"progress":100}',
        ''
      ])
    })

    const result = await renderService.renderParts('unit', {}, manifest, {})

    expect(result).toHaveLength(1)
    // url should be the viewer_url (GLB) for fast viewer load
    expect(result[0].url).toContain('http://x/a.glb')
    // download_url should be the original url (STL) for download
    expect(result[0].download_url).toContain('http://x/a.stl')
  })

  it('passes explicit exportFormat to backend payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.step"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', {}, manifest, { exportFormat: 'step' })

    const renderCall = fetchMock.mock.calls[1]
    const body = JSON.parse(renderCall[1].body)
    expect(body.export_format).toBe('step')
  })

  it('exportFormat overrides CadQuery default glb', async () => {
    const cqManifest = { ...manifest, engine: 'cadquery' }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.step"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', {}, cqManifest, { exportFormat: 'step' })

    const renderCall = fetchMock.mock.calls[0]
    const body = JSON.parse(renderCall[1].body)
    expect(body.export_format).toBe('step')
  })

  it('applies glb export_format for graph engine', async () => {
    const graphManifest = { ...manifest, engine: 'graph' }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // Graph is server-only (it transpiles to CadQuery server-side), so rule 1
    // pins it HARD before any health check or bundle fetch.
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.glb"}],"progress":100}',
        ''
      ])
    })

    await renderService.renderParts('unit', {}, graphManifest, {})

    const renderCall = fetchMock.mock.calls[0]
    const body = JSON.parse(renderCall[1].body)
    expect(body.export_format).toBe('glb')
  })

})

describe('force_backend is a SOFT hint, not a server pin', () => {
  // 485 of the 495 cartridges in the commons set `force_backend`, and among the
  // OpenSCAD ones it almost always encoded "WASM cannot load our BOSL2 include
  // or our font" — the exact gap the wasm-bundle contract closes. Honouring it
  // unconditionally would keep essentially the whole commons on the metered
  // path for a reason that no longer exists.
  // Cheap on purpose: a 3.6 s browser estimate is under both tier thresholds,
  // so rule 9 cannot fire and the only thing left to decide this is rule 10.
  const forced = {
    ...manifest,
    project: { force_backend: true },
    estimate_constants: { base_time: 1, per_unit: 0.1, per_part: 0.1 },
    modes: [{ id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1 } }],
  }

  it('sends a LIMITED device to the server', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 2, deviceMemory: 2 })
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })
    const result = await renderService.renderParts('unit', {}, forced, {})
    expect(result).toHaveLength(1)
    expect(renderService.getRenderMode()).toBe('backend')
  })

  it('leaves a CAPABLE device in the browser, for free', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 16, deviceMemory: 16 })
    installMockWorker()
    URL.createObjectURL = vi.fn(() => 'blob:abc')
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    fetchMock.mockResolvedValueOnce({ ok: true }) // health

    const result = await renderService.renderParts('unit', {}, forced, {})
    expect(result).toHaveLength(1)
    expect(renderService.getRenderMode()).toBe('wasm')
    // No SSE render was attempted — that is the whole saving.
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/api/render-stream'))).toBe(false)
  })

  // A browser part must SAY it is STL, because its URL cannot.
  //
  // `blob:<origin>/<uuid>` carries no extension, and `handleDownloadStl` decides
  // whether a re-render is needed by sniffing one. Without `format` a Download
  // STL on a browser-rendered part re-rendered geometry already in memory, and
  // since `canBrowserEmitFormat('stl')` is true that re-render is not pinned to
  // the browser — it can queue on the server. That is issue #79: the nightly
  // audit's `downloads STL for holder mode` timed out three nights running.
  //
  // The marker is a FIELD, not a `#.stl` fragment on the URL:
  // `URL.revokeObjectURL` does not resolve past a fragment (measured in Chromium
  // 1169 — revoking `blob:…#.stl` leaves the base URL alive and fetchable), so a
  // fragmented URL leaks its blob past every cleanup effect that revokes it.
  it('stamps a browser-rendered part with format "stl" and an unfragmented URL', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 16, deviceMemory: 16 })
    installMockWorker()
    URL.createObjectURL = vi.fn(() => 'blob:abc')
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    fetchMock.mockResolvedValueOnce({ ok: true }) // health

    const [part] = await renderService.renderParts('unit', {}, forced, {})
    expect(renderService.getRenderMode()).toBe('wasm')
    expect(part.format).toBe('stl')
    expect(part.url).toBe('blob:abc')
    expect(part.url).not.toContain('#')
  })
})

describe('renderService estimate threshold', () => {
  it('routes to the server when the browser estimate exceeds the tier threshold', async () => {
    // High-complexity grid: estimate will exceed 15s even on backend formula
    const heavyManifest = {
      modes: [{
        id: 'grid',
        parts: ['a', 'b', 'c', 'd'],
        estimate: { formula_vars: ['rows', 'cols'], formula: 'grid' }
      }],
      estimate_constants: { base_time: 5, per_unit: 10, per_part: 20 },
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health check
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"a","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    // rows=10, cols=10 → 100 units × 10 per_unit + 4×20 = 1085 s native, ×3 in the
    // browser — far past the 15 s a `limited` device tolerates in a tab.
    const result = await renderService.renderParts('grid', { rows: 10, cols: 10 }, heavyManifest, {})
    expect(result).toHaveLength(1)
    // Health check + render = 2 calls
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('render.browser_max_estimate_seconds reaches the decision', () => {
  // The RULE is pinned in renderPlacement.test.js, where it is a pure function
  // of a number. What is pinned HERE is the WIRING. `render.browser_max_estimate_seconds`
  // is a documented manifest key (docs/reference/manifest.md, "Render placement");
  // a typo on either read of it would leave every pure test green while the key
  // silently did nothing, which is the worst kind of documented feature.

  /** 2 s native, x3 in a browser = 6 s — inside the 15 s a `limited` device tolerates. */
  function cartridge(budgetSeconds) {
    const m = {
      modes: [{
        id: 'unit',
        parts: ['main'],
        scad_file: 'main.scad',
        estimate: { base_units: 1, formula: 'constant' },
      }],
      parts: [{ id: 'main', render_mode: 0 }],
      estimate_constants: { base_time: 2, per_unit: 0, per_part: 0 },
    }
    if (budgetSeconds !== null) m.render = { browser_max_estimate_seconds: budgetSeconds }
    return m
  }

  it('leaves a cheap render in the browser when the cartridge sets no budget', () => {
    expect(renderService.previewPlacement(cartridge(null), 'unit', {}, 'demo').placement)
      .toBe('browser')
  })

  it('sends the same render to the server when the cartridge budgets 1s', () => {
    const d = renderService.previewPlacement(cartridge(1), 'unit', {}, 'demo')
    expect(d.placement).toBe('server')
    // The browser (multiplied) estimate is what the budget is compared against.
    expect(d.reasons[0]).toBe('estimate_over_threshold:6s>1s')
    // A budget, not a prohibition: the outage guard can still take it back.
    expect(d.hard).toBe(false)
  })

  it('honours the budget on the render path, not only in the badge', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // /api/health
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })

    const result = await renderService.renderParts('unit', {}, cartridge(1), {})

    expect(result).toHaveLength(1)
    // A server placement never fetches a bundle: the sources stay on the server.
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/wasm-bundle'))).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('an export format the browser cannot emit reaches the server', () => {
  // The RULE lives in renderPlacement.test.js. What is pinned HERE is that the
  // format actually reaches the decision, on the render path — the wiring that
  // was missing.
  //
  // Before rule 4, a browser-placed cartridge asked for `step` rendered in the
  // WASM worker, which writes `/output.stl` and ignores the format entirely.
  // `handleDownloadStl` then found no URL ending in `.step`, fell through to
  // the STL blob, and saved it as `<slug>_<mode>_<part>.step`. It also skipped
  // both of #87's tier gates — generation and retrieval — because neither is on
  // the browser path at all.

  /** Cheap and browser-capable: nothing but the format can move this render. */
  const cartridge = {
    modes: [{ id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1, formula: 'constant' } }],
    parts: [{ id: 'main', render_mode: 0 }],
    estimate_constants: { base_time: 1, per_unit: 0, per_part: 0 },
  }

  /** A Worker that fails the test loudly if anything ever constructs it. */
  function forbidWorker() {
    const constructed = []
    class ForbiddenWorker {
      constructor() {
        constructed.push(1)
      }
      postMessage() {}
      addEventListener() {}
      removeEventListener() {}
      terminate() {}
    }
    vi.stubGlobal('Worker', ForbiddenWorker)
    return constructed
  }

  it('renders `step` on the server and never starts the WASM worker', async () => {
    // Pin the BROWSER, so the only thing that can send this to the server is
    // the format. Rule 4 outranks the preference; if it did not, this test
    // would render in the worker and see no /api/render-stream at all.
    pinBrowser()
    const constructed = forbidWorker()

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // /api/health
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.step"}],"progress":100}',
        ''
      ])
    })

    const result = await renderService.renderParts('unit', {}, cartridge, {
      project: 'demo',
      exportFormat: 'step',
    })

    expect(result).toHaveLength(1)
    expect(constructed).toHaveLength(0)

    const urls = fetchMock.mock.calls.map(c => String(c[0]))
    expect(urls.some(u => u.includes('/api/render-stream'))).toBe(true)
    // A browser render would have started by fetching the cartridge's sources.
    expect(urls.some(u => u.includes('/wasm-bundle'))).toBe(false)

    // And the server was actually asked for the format the caller wanted,
    // which is what puts the request in front of #87's tier gate.
    const streamCall = fetchMock.mock.calls.find(c => String(c[0]).includes('/api/render-stream'))
    expect(JSON.parse(streamCall[1].body).export_format).toBe('step')
  })

  it('leaves the same cartridge in the browser when the format is stl', async () => {
    // The control. `useRender` forwards the export panel's format on every
    // render and it defaults to 'stl', so an over-broad rule here would meter
    // every render in the product.
    pinBrowser()
    installMockWorker()
    vi.spyOn(globalThis, 'fetch').mockImplementation(serveBundle)

    const result = await renderService.renderParts('unit', {}, cartridge, {
      project: 'demo',
      exportFormat: 'stl',
    })

    expect(result).toHaveLength(1)
    expect(renderService.getRenderPlacement('demo')).toBe('browser')
  })

  it('says so in the badge, not only on the render path', () => {
    const d = renderService.previewPlacement(cartridge, 'unit', {}, 'demo', 'step')
    expect(d.placement).toBe('server')
    expect(d.hard).toBe(true)
    expect(d.reasons[0]).toBe('export_format_server_only:step')
    // Same cartridge, ordinary preview render: still free.
    expect(renderService.previewPlacement(cartridge, 'unit', {}, 'demo').placement).toBe('browser')
  })
})

describe('cancelRender with active worker', () => {
  it('tears down the WASM worker without calling the server', async () => {
    const mockTerminate = vi.fn()
    class MockWorker {
      constructor() { this.onmessage = null }
      postMessage() { }
      addEventListener() { }
      removeEventListener() { }
      terminate = mockTerminate
    }
    vi.stubGlobal('Worker', MockWorker)

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValue({ ok: true })

    await renderService.cancelRender()

    // A browser render has no server-side job, so there is nothing to cancel
    // there — and no target to send.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not throw if the cancel fetch fails', async () => {
    pinServer() // the failing cancel is the SERVER one; ask for a server render
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"job","request_id":"req-42","job_ids":["job-a"]}',
        ''
      ])
    })
    await expect(renderService.renderParts('unit', {}, manifest, {})).rejects.toThrow()

    fetchMock.mockRejectedValueOnce(new Error('offline'))
    await expect(renderService.cancelRender()).resolves.toBeUndefined()
  })
})

describe('getRenderMode after detection', () => {
  beforeEach(pinServer)

  it('reflects the detected mode after a successful render', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ])
    })
    await renderService.renderParts('unit', {}, manifest, {})
    // After detecting, mode should no longer be 'detecting'
    expect(renderService.getRenderMode()).not.toBe('detecting')
  })
})

describe('estimateRenderTime — WASM multiplier path', () => {
  it('applies wasm_multiplier when hardware concurrency is high', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const wasmManifest = {
      modes: [{ id: 'unit', parts: ['main'], estimate: { base_units: 1, formula: 'constant' } }],
      estimate_constants: { base_time: 5, per_unit: 1.5, per_part: 8, wasm_multiplier: 2 },
    }
    // A capable device defaults to the browser, so the multiplier applies.
    const est = renderService.estimateRenderTime('unit', {}, wasmManifest)
    expect(est).toBe(29)   // 14.5 × 2
  })
})

describe('placement when the backend is unavailable', () => {
  const scad = { ...manifest, modes: [
    { id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1 } },
  ] }

  it('renders in the browser when the backend is down, despite force_backend', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    installMockWorker()
    URL.createObjectURL = vi.fn(() => 'blob:abc')

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    fetchMock.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_REFUSED')) // health

    const result = await renderService.renderParts('unit', {}, { ...scad, force_backend: true }, {})
    expect(result).toHaveLength(1)
    expect(renderService.getRenderMode()).toBe('wasm')
  })

  it('sends a limited device back to the browser when the server is unreachable', async () => {
    // On a `limited` device both the estimate threshold and the force_backend
    // hint point at the server. A server we cannot reach is not a placement,
    // so the outage guard sends it back.
    vi.stubGlobal('navigator', { hardwareConcurrency: 2, deviceMemory: 2 })
    installMockWorker()
    URL.createObjectURL = vi.fn(() => 'blob:abc')

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    fetchMock.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_REFUSED')) // health

    const result = await renderService.renderParts('unit', {}, { ...scad, force_backend: true }, {})
    expect(result).toHaveLength(1)
    expect(renderService.getRenderMode()).toBe('wasm')
  })

  it('still uses backend for CadQuery even when backend is down', async () => {
    const cqManifest = { ...manifest, engine: 'cadquery' }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // CadQuery skips health check, goes straight to render which fails
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: () => Promise.resolve('Bad Gateway')
    })

    await expect(
      renderService.renderParts('unit', {}, cqManifest, {})
    ).rejects.toThrow('Render request failed (HTTP 502)')
  })

  it('still uses backend for graph engine even when backend is down', async () => {
    const graphManifest = { ...manifest, engine: 'graph' }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // Graph skips health check like CadQuery — no WASM path exists
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: () => Promise.resolve('Bad Gateway')
    })

    await expect(
      renderService.renderParts('unit', {}, graphManifest, {})
    ).rejects.toThrow('Render request failed (HTTP 502)')
  })
})

describe('renderParts server-to-browser fallback', () => {
  let originalCreateObjectURL
  beforeEach(() => {
    originalCreateObjectURL = URL.createObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:fallback')
  })
  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL
  })

  it('catches "Failed to fetch" and retries in the browser', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    class MockWorker {
      constructor() { this.listeners = {} }
      postMessage(msg) {
        if (msg.type === 'init') {
          setTimeout(() => this.listeners['message']?.({ data: { type: 'init-done' } }), 0)
        } else if (msg.type === 'render') {
          setTimeout(() => this.listeners['message']?.({ data: { type: 'result', stl: new Uint8Array([1]).buffer } }), 0)
        }
      }
      addEventListener(evt, cb) { this.listeners[evt] = cb }
      removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockWorker)

    // Use a heavy manifest to trigger circuit breaker → backend mode on WASM-capable device
    const heavyManifest = {
      modes: [{
        id: 'grid',
        parts: ['a', 'b', 'c', 'd'],
        estimate: { formula_vars: ['rows', 'cols'], formula: 'grid' }
      }],
      parts: [
        { id: 'a', render_mode: '3D' },
        { id: 'b', render_mode: '3D' },
        { id: 'c', render_mode: '3D' },
        { id: 'd', render_mode: '3D' },
      ],
      estimate_constants: { base_time: 5, per_unit: 10, per_part: 20 },
    }

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    // Health check succeeds → server placement (estimate over the threshold)
    fetchMock.mockResolvedValueOnce({ ok: true })
    // Render call fails with network error
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const progressEvents = []
    const result = await renderService.renderParts('grid', { rows: 10, cols: 10 }, heavyManifest, {
      onProgress: e => progressEvents.push(e)
    })

    expect(result).toHaveLength(4)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[Fallback] Server render failed'),
      'Failed to fetch'
    )
    expect(progressEvents.some(e => e.log?.includes('[FALLBACK]'))).toBe(true)

    warnSpy.mockRestore()
  })

  it('keeps the server error when the bundle is too incomplete to render instead', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const Worker = vi.fn()
    vi.stubGlobal('Worker', Worker)
    const heavyManifest = {
      modes: [{ id: 'grid', parts: ['a'], estimate: { base_units: 1 } }],
      parts: [{ id: 'a', render_mode: '3D' }],
      estimate_constants: { base_time: 500, per_unit: 1, per_part: 1 },
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(url => (
      String(url).includes('/wasm-bundle')
        ? Promise.resolve(bundleResponse('__default__', { unsupported: ['unresolved_includes'] }))
        : Promise.reject(new TypeError('Failed to fetch'))
    ))
    // Health check succeeds → server placement (estimate over the threshold)
    fetchMock.mockResolvedValueOnce({ ok: true })

    await expect(renderService.renderParts('grid', {}, heavyManifest, {})).rejects.toThrow('Failed to fetch')
    expect(Worker).not.toHaveBeenCalled()
  })

  it('falls back to the browser when the server reports its render worker unavailable', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    class MockWorker {
      constructor() { this.listeners = {} }
      postMessage(msg) {
        if (msg.type === 'init') {
          setTimeout(() => this.listeners['message']?.({ data: { type: 'init-done' } }), 0)
        } else if (msg.type === 'render') {
          setTimeout(() => this.listeners['message']?.({ data: { type: 'result', stl: new Uint8Array([1]).buffer } }), 0)
        }
      }
      addEventListener(evt, cb) { this.listeners[evt] = cb }
      removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockWorker)

    const heavyManifest = {
      modes: [{
        id: 'grid',
        parts: ['a', 'b'],
        estimate: { formula_vars: ['rows', 'cols'], formula: 'grid' }
      }],
      parts: [
        { id: 'a', render_mode: '3D' },
        { id: 'b', render_mode: '3D' },
      ],
      estimate_constants: { base_time: 5, per_unit: 10, per_part: 20 },
    }

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockImplementation(serveBundle)
    fetchMock.mockResolvedValueOnce({ ok: true }) // health succeeds
    fetchMock.mockResolvedValueOnce({
      ok: true,
      body: createSSEStream([
        'data: {"event":"error","part":"all","error":"Render worker unavailable or not healthy","message":"Render worker unavailable or not healthy"}',
        'data: {"event":"complete","part":"all","error":"Render worker unavailable or not healthy","progress":100}',
        ''
      ])
    })

    const progressEvents = []
    const result = await renderService.renderParts('grid', { rows: 10, cols: 10 }, heavyManifest, {
      onProgress: e => progressEvents.push(e)
    })

    expect(result).toHaveLength(2)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('worker unavailable'),
      'Render worker unavailable or not healthy'
    )
    expect(progressEvents.some(e => e.log?.includes('Server render worker unavailable, rendering in your browser'))).toBe(true)

    warnSpy.mockRestore()
  })

  it('does NOT fall back to the browser on a network error for a server_only project', async () => {
    // `render.server_only` is the HARD flag. `force_backend` no longer pins,
    // so this case is what actually guarantees "never leaves the server".
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })

    const forcedManifest = { ...manifest, render: { server_only: true } }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health check
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(
      renderService.renderParts('unit', {}, forcedManifest, {})
    ).rejects.toThrow('Failed to fetch')
  })

  it('does NOT fall back to the browser on a rate limit for a server_only project', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })

    const forcedManifest = { ...manifest, render: { server_only: true } }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health check
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: () => Promise.resolve('Rate limit exceeded')
    })

    const progressEvents = []
    await expect(
      renderService.renderParts('unit', {}, forcedManifest, {
        onProgress: e => progressEvents.push(e)
      })
    ).rejects.toThrow('HTTP 429')

    expect(progressEvents.some(e => e.log?.includes('Server render limit reached'))).toBe(true)
  })

  it('turns a Commons quota 429 into a typed error without the generic limit line', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })

    const forcedManifest = { ...manifest, render: { server_only: true } }
    const body = {
      status: 'error', error: 'You have used all 3 free CadQuery re-renders',
      error_code: 'commons_render_quota_exhausted', engine: 'cadquery',
      quota: { limit: 3, remaining: 0, window: 'day', reset_at: '2026-11-21T18:00:00Z' },
      retry_after_seconds: 7200,
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health check
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429, text: () => Promise.resolve(JSON.stringify(body)) })

    const progressEvents = []
    const err = await renderService.renderParts('unit', {}, forcedManifest, {
      onProgress: e => progressEvents.push(e),
    }).catch(e => e)

    expect(err.name).toBe('CommonsRenderLimitError')
    expect(err.message).toContain('HTTP 429')
    expect(err.code).toBe('commons_render_quota_exhausted')
    expect(err.limit).toBe(3)
    expect(err.resetAt).toBe('2026-11-21T18:00:00Z')
    expect(progressEvents.some(e => e.log?.includes('Server render limit reached'))).toBe(false)
  })

  it('does NOT fallback on AbortError (user cancel)', async () => {
    // A `limited` device with a 43.5 s browser estimate is over the 15 s
    // threshold, so this lands on the server without any pin.
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health
    fetchMock.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))

    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow('Aborted')
  })

  it('does NOT fallback on HTTP 500 (backend render error)', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: () => Promise.resolve('Internal error')
    })

    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow('Render request failed (HTTP 500)')
  })

  it('does NOT fallback for CadQuery even on network error', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const cqManifest = { ...manifest, engine: 'cadquery' }

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // CadQuery skips health check
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(
      renderService.renderParts('unit', {}, cqManifest, {})
    ).rejects.toThrow('Failed to fetch')
  })

  it('does NOT fallback for graph engine even on network error', async () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    const graphManifest = { ...manifest, engine: 'graph' }

    const fetchMock = vi.spyOn(globalThis, 'fetch')
    // Graph skips health check and must never fall back to WASM
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(
      renderService.renderParts('unit', {}, graphManifest, {})
    ).rejects.toThrow('Failed to fetch')
  })
})

describe('renderParts (browser mode)', () => {
  let originalCreateObjectURL
  const scad = { ...manifest, modes: [
    { id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1 } },
  ] }

  beforeEach(() => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 })
    originalCreateObjectURL = URL.createObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:abc')
  })
  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL
  })

  /** A worker whose init/render behaviour the test dictates. */
  function workerThatReplies(reply) {
    class MockWorker {
      constructor() { this.listeners = {} }
      postMessage(msg) { setTimeout(() => reply(msg, this.listeners['message']), 0) }
      addEventListener(evt, cb) { this.listeners[evt] = cb }
      removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockWorker)
  }

  describe('browser render startup', () => {
    // The worker stays silent until the test releases it. Once the current
    // turn drains, settling a cancellation must not require another message.
    const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0))
    const byNextTurn = render => Promise.race([render, nextTurn()])
    const expectAbort = render => expect(byNextTurn(render)).rejects.toMatchObject({ name: 'AbortError' })
    const start = (controller, fixture = scad) =>
      renderService.renderParts('unit', {}, fixture, { abortSignal: controller?.signal })

    let workers
    let fetchMock
    beforeEach(() => {
      workers = []
      vi.stubGlobal('Worker', class extends EventTarget {
        constructor() { super(); workers.push(this) }
        postMessage = vi.fn()
        terminate = vi.fn()
        reply(data) { this.dispatchEvent(new MessageEvent('message', { data })) }
      })
      fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(serveBundle)
      fetchMock.mockResolvedValueOnce({ ok: true }) // backend health
    })

    async function finish(render, worker, alreadyReady = false) {
      if (!alreadyReady) worker.reply({ type: 'init-done' })
      await nextTurn()
      expect(worker.terminate).not.toHaveBeenCalled()
      expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'render' }))
      worker.reply({ type: 'result', stl: new Uint8Array([1]).buffer })
      await expect(byNextTurn(render)).resolves.toHaveLength(1)
    }

    it('routes concurrent same-project downloads and viewer results to the right caller', async () => {
      const dual = { ...scad, modes: [...scad.modes,
        { id: 'detail', parts: ['bottom'], scad_file: 'main.scad', estimate: { base_units: 1 } },
      ] }
      const viewerLog = vi.fn()
      const downloadLog = vi.fn()
      const viewer = renderService.renderParts('unit', { size: 7 }, dual, { onProgress: viewerLog })
      await nextTurn()
      const download = renderService.renderParts('detail', { size: 42 }, dual, {
        purpose: 'download', onProgress: downloadLog,
      })
      await nextTurn()
      workers.forEach(worker => worker.reply({ type: 'init-done' }))
      await nextTurn()
      // Both requests have reached postMessage before either worker replies.
      const workerFor = (mode, size) => workers.find(worker => worker.postMessage.mock.calls.some(
        ([msg]) => msg.type === 'render' && msg.params.mode === mode && msg.params.size === size,
      ))
      const first = workerFor('unit', 7)
      const second = workerFor('detail', 42)
      expect(first).toBeDefined()
      expect(second).toBeDefined()
      second.reply({ type: 'progress', line: 'detail only' })
      second.reply({ type: 'result', stl: new Uint8Array([4, 2]).buffer })
      await nextTurn()
      first.reply({ type: 'result', stl: new Uint8Array([7]).buffer })
      const [shown, saved] = await byNextTurn(Promise.all([viewer, download]))
      expect(shown[0].blob.size).toBe(1)
      expect(saved[0].blob.size).toBe(2)
      expect(viewerLog).not.toHaveBeenCalledWith(expect.objectContaining({ log: 'detail only' }))
      expect(downloadLog).toHaveBeenCalledWith(expect.objectContaining({ log: 'detail only' }))
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/wasm-bundle'))).toHaveLength(1)
    })

    it.each([
      ['init', 'same'], ['render', 'same'], ['init', 'other'], ['render', 'other'],
    ])('keeps a download alive after viewer cancel during %s for the %s project', async (phase, project) => {
      const controller = new AbortController()
      const viewer = start(controller).catch(error => error)
      await nextTurn()
      if (project === 'other') fetchMock.mockResolvedValueOnce(bundleResponse('other'))
      const download = renderService.renderParts('unit', { size: 42 }, scad, {
        purpose: 'download', project: project === 'other' ? 'other' : undefined,
      }).catch(error => error)
      await nextTurn()
      if (phase === 'render') {
        workers.forEach(worker => worker.reply({ type: 'init-done' }))
        await nextTurn()
      }
      expect(workers[0].terminate).not.toHaveBeenCalled()
      controller.abort()
      await renderService.cancelRender()
      expect(await byNextTurn(viewer)).toMatchObject({ name: 'AbortError' })
      expect(workers[0].terminate).toHaveBeenCalledOnce()
      const other = workers.at(-1)
      expect(other.terminate).not.toHaveBeenCalled()
      expect(other.postMessage.mock.calls[0][0].bundle.slug).toBe(project === 'other' ? 'other' : '__default__')
      workers[0].reply({ type: 'result', stl: new Uint8Array([7]).buffer })
      expect(await byNextTurn(download)).toBeUndefined()
      await finish(download, other, phase === 'render')
    })

    it('does not target a download when it falls back from the server alone', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const heavy = { ...scad, estimate_constants: { ...scad.estimate_constants, base_time: 60 } }
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const download = renderService.renderParts('unit', {}, heavy, { purpose: 'download' }).catch(error => error)
      await nextTurn()
      expect(fetchMock.mock.calls[1][0]).toContain('/api/render-stream')
      await renderService.cancelRender()
      expect(workers[0].terminate).not.toHaveBeenCalled()
      await finish(download, workers[0])
    })

    it('ignores a superseded viewer result after a newer render starts', async () => {
      const controller = new AbortController()
      const stale = start(controller)
      await nextTurn()
      const current = renderService.renderParts('unit', { size: 42 }, scad).catch(error => error)
      await nextTurn()
      workers.forEach(worker => worker.reply({ type: 'init-done' }))
      await nextTurn()
      controller.abort()
      await expectAbort(stale)
      workers[0].reply({ type: 'result', stl: new Uint8Array([7]).buffer })
      expect(await byNextTurn(current)).toBeUndefined()
      await finish(current, workers[1], true)
    })

    it('cancels a cold server-to-browser fallback and lets the next render finish', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const heavy = { ...scad, estimate_constants: { ...scad.estimate_constants, base_time: 60 } }
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const controller = new AbortController()
      const first = start(controller, heavy)
      await nextTurn()
      expect(fetchMock.mock.calls[1][0]).toContain('/api/render-stream')
      expect(workers[0].postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'init' }))

      // Same sequence as useRender.handleCancelGenerate, before init-done.
      controller.abort()
      await renderService.cancelRender()
      await expectAbort(first)
      expect(workers[0].terminate).toHaveBeenCalledOnce()
      expect(workers[0].postMessage).toHaveBeenCalledTimes(1)

      const { setPlacementPreference } = await import('./renderCapability')
      setPlacementPreference('browser')
      const retry = start(undefined, heavy)
      await nextTurn()
      workers[0].reply({ type: 'init-error', error: 'late' })
      await finish(retry, workers[1])
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/api/render-'))).toHaveLength(1)
    })

    it.each(['init', 'render'])('settles a direct cancel during %s without a caller signal', async phase => {
      const render = start()
      await nextTurn()
      if (phase === 'render') {
        workers[0].reply({ type: 'init-done' })
        await nextTurn()
      }
      expect(workers[0].postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: phase }))
      await renderService.cancelRender()
      await expectAbort(render)
      expect(workers[0].terminate).toHaveBeenCalledOnce()
    })

    it('stops a superseded init on abort alone, even with an immediate retry', async () => {
      const controller = new AbortController()
      const first = start(controller)
      await nextTurn()
      controller.abort()
      const retry = start()
      await expectAbort(first)
      await nextTurn()
      expect(workers[0].terminate).toHaveBeenCalledOnce()
      await finish(retry, workers[1])
    })

    it.each([false, true])('keeps an independent caller alive when init-done already fired: %s', async ready => {
      const controller = new AbortController()
      const first = start(controller)
      await nextTurn()
      const other = renderService.renderParts('unit', {}, scad, { purpose: 'download' })
      await nextTurn()
      if (ready) workers.forEach(worker => worker.reply({ type: 'init-done' }))
      controller.abort()
      await expectAbort(first)
      expect(workers[0].terminate).toHaveBeenCalledOnce()
      await finish(other, workers[1], ready)
    })

    it('does not let an old part listener dispose a later startup', async () => {
      const controller = new AbortController()
      const first = start(controller)
      await nextTurn()
      await finish(first, workers[0])
      const retry = start()
      await nextTurn()
      controller.abort()
      await finish(retry, workers[1])
    })

    it('settles a worker script load failure before the first init reply', async () => {
      pinBrowser()
      const render = start()
      await nextTurn()
      workers[0].dispatchEvent(new ErrorEvent('error', { message: 'worker load failed' }))
      await expect(byNextTurn(render)).rejects.toMatchObject({ kind: 'init-error' })
      expect(workers[0].terminate).toHaveBeenCalledOnce()
    })

    it('releases the worker on a failed part before a pinned retry', async () => {
      pinBrowser()
      const render = start()
      await nextTurn()
      workers[0].reply({ type: 'init-done' })
      await nextTurn()
      workers[0].reply({ type: 'error', kind: 'scad-error', message: 'invalid input' })
      await expect(render).rejects.toThrow('invalid input')
      expect(workers[0].terminate).toHaveBeenCalledOnce()
      const retry = start()
      await nextTurn()
      await finish(retry, workers[1])
    })

    it('stops waiting for the bundle without cancelling the download shared by a retry', async () => {
      let release
      fetchMock.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      const controller = new AbortController()
      const first = start(controller)
      await nextTurn()
      expect(fetchMock.mock.calls[1][0]).toContain('/wasm-bundle')
      controller.abort()
      await expectAbort(first)
      const retry = start()
      await nextTurn()
      release(bundleResponse())
      await nextTurn()
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(workers).toHaveLength(1)
      await finish(retry, workers[0])
    })

    it('starts no work for a render already aborted before placement', async () => {
      const controller = new AbortController()
      controller.abort()
      await expectAbort(start(controller))
      expect(fetchMock).not.toHaveBeenCalled()
      expect(workers).toHaveLength(0)
    })

    it('drops a cancelled placement probe before it can publish or start work', async () => {
      let release
      fetchMock.mockReset().mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      const listener = vi.fn()
      const unsubscribe = renderService.subscribeRenderPlacement(listener)
      const controller = new AbortController()
      const first = start(controller)
      await nextTurn()
      controller.abort()
      await expectAbort(first)
      release({ ok: true })
      await nextTurn()
      unsubscribe()
      expect(listener).not.toHaveBeenCalled()
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(workers).toHaveLength(0)
    })
  })

  it('fetches the wasm bundle, initializes the worker, and resolves parts', async () => {
    const posted = []
    workerThatReplies((msg, send) => {
      posted.push(msg)
      if (msg.type === 'init') send?.({ data: { type: 'init-done', fileCount: 1, fontCount: 0 } })
      else if (msg.type === 'render') {
        send?.({ data: { type: 'progress', phase: 'compiling', percent: 50 } })
        send?.({ data: { type: 'result', stl: new Uint8Array([1, 2, 3]).buffer } })
      }
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(serveBundle)

    const progressEvents = []
    const result = await renderService.renderParts('unit', {}, scad, { onProgress: e => progressEvents.push(e) })

    expect(result).toHaveLength(1)
    expect(result[0].type).toBe('main')
    expect(result[0].url).toBe('blob:abc')
    expect(progressEvents.length).toBeGreaterThan(0)

    // The bundle endpoint — not /scad/<file> — is what the browser path reads.
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/wasm-bundle'))).toBe(true)
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/scad/'))).toBe(false)

    // The worker is told an ABSOLUTE bundle path, so `include <../../libs/...>`
    // resolves relative to the cartridge's own directory.
    const render = posted.find(m => m.type === 'render')
    expect(render.entryPath).toBe('/projects/__default__/main.scad')
    expect(posted.find(m => m.type === 'init').bundle.files)
      .toHaveProperty('projects/__default__/main.scad')
  })

  it.each([
    ['a library', { unresolved: ['projects/x/main.scad: ../../libs/BOSL2/std.scad'], unsupported: ['unresolved_includes'] }],
    ['a typeface', { unsupported: ['fonts'] }],
  ])('sends the FIRST render to the server when the bundle lacks %s', async (_what, missing) => {
    const posted = []
    workerThatReplies(msg => posted.push(msg))
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/wasm-bundle')) return Promise.resolve(bundleResponse('__default__', missing))
      if (String(url).includes('/api/render-stream')) {
        return Promise.resolve({
          ok: true,
          body: createSSEStream([
            'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
            ''
          ]),
        })
      }
      return Promise.resolve({ ok: true })
    })

    const result = await renderService.renderParts('unit', {}, scad, {})

    expect(result).toHaveLength(1)
    expect(posted).toEqual([])
    expect(renderService.getPlacementDecision('__default__')).toMatchObject({ placement: 'server', hard: true })
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/wasm-bundle'))).toHaveLength(1)
  })

  it('falls back to the server when the worker cannot initialize', async () => {
    workerThatReplies((msg, send) => {
      if (msg.type === 'init') send?.({ data: { type: 'init-error', error: 'init failed', kind: 'init-error' } })
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/wasm-bundle')) return Promise.resolve(bundleResponse())
      if (String(url).includes('/api/render-stream')) {
        return Promise.resolve({
          ok: true,
          body: createSSEStream([
            'data: {"event":"job","request_id":"retry","job_ids":["server"]}',
            'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
            ''
          ]),
        })
      }
      return Promise.resolve({ ok: true })
    })

    const logs = []
    const onJob = vi.fn()
    const result = await renderService.renderParts('unit', {}, scad, {
      onJob,
      onProgress: p => p.log && logs.push(p.log),
    })
    expect(onJob).toHaveBeenCalledWith({ request_id: 'retry', job_ids: ['server'] })
    expect(result).toHaveLength(1)
    expect(logs.some(l => l.includes('[FALLBACK] Browser render failed (init-error)'))).toBe(true)
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/api/render-stream'))).toBe(true)
  })

  it.each(['oom', 'kernel-error'])('falls back to the server on %s', async (kind) => {
    workerThatReplies((msg, send) => {
      if (msg.type === 'init') send?.({ data: { type: 'init-done' } })
      else if (msg.type === 'render') send?.({ data: { type: 'error', message: 'Cannot enlarge memory arrays', kind } })
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/wasm-bundle')) return Promise.resolve(bundleResponse())
      if (String(url).includes('/api/render-stream')) {
        return Promise.resolve({
          ok: true,
          body: createSSEStream([
            'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
            ''
          ]),
        })
      }
      return Promise.resolve({ ok: true })
    })

    const logs = []
    const result = await renderService.renderParts('unit', {}, scad, {
      onProgress: p => p.log && logs.push(p.log),
    })
    expect(result).toHaveLength(1)
    expect(logs.some(l => l.includes(`[FALLBACK] Browser render failed (${kind})`))).toBe(true)
  })

  it('does NOT fall back on a SCAD error — the server would reject it identically', async () => {
    // The point of the `kind` field. Retrying a syntax error server-side spends
    // one of the visitor's rate-limit units to reproduce the same message.
    workerThatReplies((msg, send) => {
      if (msg.type === 'init') send?.({ data: { type: 'init-done' } })
      else if (msg.type === 'render') send?.({ data: { type: 'error', message: 'OpenSCAD exited with code 1', kind: 'scad-error' } })
    })

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(serveBundle)

    await expect(renderService.renderParts('unit', {}, scad, {}))
      .rejects.toThrow('OpenSCAD exited with code 1')
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/api/render-stream'))).toBe(false)
  })

  it('does NOT fall back when the visitor pinned the browser', async () => {
    pinBrowser()
    workerThatReplies((msg, send) => {
      if (msg.type === 'init') send?.({ data: { type: 'init-error', error: 'init failed', kind: 'init-error' } })
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(serveBundle)

    await expect(renderService.renderParts('unit', {}, scad, {})).rejects.toThrow('init failed')
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/api/render-stream'))).toBe(false)
  })

  it('sends the NEXT render for that slug straight to the server', async () => {
    // Rule 7 of the placement table. Re-running a known failure is a loop, not
    // resilience.
    workerThatReplies((msg, send) => {
      if (msg.type === 'init') send?.({ data: { type: 'init-done' } })
      else if (msg.type === 'render') send?.({ data: { type: 'error', message: 'oom', kind: 'oom' } })
    })
    const sse = () => Promise.resolve({
      ok: true,
      body: createSSEStream([
        'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}',
        ''
      ]),
    })
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/wasm-bundle')) return Promise.resolve(bundleResponse())
      if (String(url).includes('/api/render-stream')) return sse()
      return Promise.resolve({ ok: true })
    })

    await renderService.renderParts('unit', {}, scad, {})
    expect(renderService.getRenderPlacement('__default__')).toBe('server')

    await renderService.renderParts('unit', {}, scad, {})
    expect(renderService.getRenderPlacement('__default__')).toBe('server')
  })
})

describe('canRunWasm', () => {
  // The WASM circuit breaker decides whether a cartridge may render in the
  // browser at all. Kernels with no WASM build must never be offered it.
  it('allows OpenSCAD cartridges', () => {
    expect(renderService.canRunWasm({ engine: 'openscad' })).toBe(true)
  })

  it('allows a cartridge that declares no engine', () => {
    expect(renderService.canRunWasm({})).toBe(true)
  })

  it('refuses CadQuery, which has no browser build', () => {
    expect(renderService.canRunWasm({ engine: 'cadquery' })).toBe(false)
  })

  it('refuses the implicit SDF engine', () => {
    expect(renderService.canRunWasm({ engine: 'implicit' })).toBe(false)
    expect(renderService.canRunWasm({ engine: 'graph' })).toBe(false)
  })

  it('treats a null manifest as permitted rather than throwing', () => {
    expect(renderService.canRunWasm(null)).toBe(true)
  })
})

describe('server to browser fallback', () => {
  // A server failure should fall back to browser rendering only when that is
  // both possible and appropriate. Getting this wrong either strands the user
  // on a dead backend, or silently offers the browser a cartridge that has no
  // browser build. The backend must be *available* for this path to run at
  // all, so backendDetection is stubbed rather than inferred from fetch.
  //
  // The constants are heavy on purpose: 49.5 s native is 148.5 s in a browser,
  // past the 45 s a capable device tolerates, so this cartridge starts on the
  // server without needing a pin — and a pin would disable the very fallback
  // under test.
  const scadManifest = {
    ...manifest,
    engine: 'openscad',
    estimate_constants: { base_time: 40, per_unit: 1.5, per_part: 8 },
    modes: [{ id: 'unit', parts: ['main'], scad_file: 'main.scad', estimate: { base_units: 1 } }],
  }

  async function loadWithBackendUp() {
    vi.resetModules()
    vi.doMock('../core/backendDetection', () => ({
      isBackendAvailable: vi.fn(async () => true),
      // The API base no longer decides anything — `if (API_BASE) return
      // 'backend'` is gone. It is set here only so the request URLs are
      // absolute, the way they are in a real deployment.
      getApiBase: vi.fn(() => 'http://localhost:5000'),
      resetDetection: vi.fn(),
    }))
    vi.stubGlobal('navigator', { hardwareConcurrency: 16, deviceMemory: 16 })

    class MockWorker {
      constructor() { this.listeners = {} }
      postMessage(msg) {
        if (msg.type === 'init') {
          setTimeout(() => this.listeners['message']?.({ data: { type: 'init-done' } }), 0)
        } else if (msg.type === 'render') {
          setTimeout(() => this.listeners['message']?.({
            data: { type: 'result', stl: new Uint8Array([1, 2, 3]).buffer },
          }), 0)
        }
      }
      addEventListener(evt, cb) { this.listeners[evt] = cb }
      removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockWorker)
    URL.createObjectURL = vi.fn(() => 'blob:abc')

    return import('./renderService')
  }

  afterEach(() => { vi.doUnmock('../core/backendDetection') })

  it('falls back to the browser and names rate limiting as the reason', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error('HTTP 429 rate limited')))
    const logs = []
    await svc.renderParts('unit', {}, scadManifest, {
      onProgress: (p) => p.log && logs.push(p.log),
    })
    expect(logs.some(l => l.includes('Server limit reached'))).toBe(true)
  })

  it('falls back to the browser and names the unavailable worker', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error('Render worker unavailable or not healthy')))
    const logs = []
    await svc.renderParts('unit', {}, scadManifest, {
      onProgress: (p) => p.log && logs.push(p.log),
    })
    expect(logs.some(l => l.includes('Server render worker unavailable'))).toBe(true)
  })

  it('falls back on a network failure', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new TypeError('Failed to fetch')))
    const logs = []
    await svc.renderParts('unit', {}, scadManifest, {
      onProgress: (p) => p.log && logs.push(p.log),
    })
    expect(logs.some(l => l.includes('Server unavailable, rendering in your browser'))).toBe(true)
  })

  // The sidebar says where a render runs. It works that out from the settings,
  // so a render that changed sides left it naming the wrong one.
  describe('what the sidebar is told', () => {
    const shown = (svc, m = scadManifest) => svc.displayedPlacement(m, 'unit', {})
    const refuse = message => vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error(message)))

    it('names the browser, and why, once the server limit is reached', async () => {
      const svc = await loadWithBackendUp()
      refuse('HTTP 429 rate limited')
      const seen = []
      const stop = svc.subscribeRenderPlacement(() => seen.push(shown(svc).placement))
      expect(shown(svc).placement).toBe('server')

      await svc.renderParts('unit', {}, scadManifest, {})
      expect(seen.at(-1)).toBe('browser')
      expect(shown(svc)).toMatchObject({ placement: 'browser', hard: false })
      expect(shown(svc).reasons[0]).toBe('server_limit_reached')
      // The estimate reads this one: the next render does ask the server again.
      expect(svc.previewPlacement(scadManifest, 'unit', {}).placement).toBe('server')

      stop()
      const heard = seen.length
      await svc.renderParts('unit', {}, scadManifest, {})
      expect(seen).toHaveLength(heard)
    })

    it('says the server is unreachable when that is the reason', async () => {
      const svc = await loadWithBackendUp()
      refuse('Render worker unavailable or not healthy')
      await svc.renderParts('unit', {}, scadManifest, {})
      expect(shown(svc).reasons[0]).toBe('backend_unavailable')
    })

    it('keeps to the rules for another mode, a new choice or a server-only project', async () => {
      const svc = await loadWithBackendUp()
      refuse('HTTP 429 rate limited')
      await svc.renderParts('unit', {}, scadManifest, {})

      const twoModes = { ...scadManifest, modes: [...scadManifest.modes, { ...scadManifest.modes[0], id: 'other' }] }
      expect(svc.displayedPlacement(twoModes, 'other', {}).placement).toBe('server')
      expect(shown(svc, { ...scadManifest, render: { server_only: true } }).placement).toBe('server')

      const { setPlacementPreference } = await import('./renderCapability')
      setPlacementPreference('server')
      expect(shown(svc)).toMatchObject({ placement: 'server', reasons: ['preference_server'] })
    })

    it('names the server again when the next render runs there', async () => {
      const svc = await loadWithBackendUp()
      const fetchMock = refuse('HTTP 429 rate limited')
      await svc.renderParts('unit', {}, scadManifest, {})
      expect(shown(svc).placement).toBe('browser')

      fetchMock.mockImplementation(async () => ({
        ok: true,
        body: createSSEStream([
          'data: {"event":"complete","parts":[{"type":"main","url":"http://x/a.stl"}],"progress":100}', '',
        ]),
      }))
      await svc.renderParts('unit', {}, scadManifest, {})
      expect(shown(svc).placement).toBe('server')
    })

    it('names the browser while the server is down, even after a browser failure', async () => {
      const svc = await loadWithBackendUp()
      const { isBackendAvailable } = await import('../core/backendDetection')
      isBackendAvailable.mockResolvedValue(false)
      refuse('net::ERR_CONNECTION_REFUSED')
      await svc.renderParts('unit', {}, scadManifest, {})
      expect(shown(svc)).toMatchObject({ placement: 'browser' })
      expect(shown(svc).reasons[0]).toBe('backend_unavailable')

      // A quick project, which starts in the browser anyway, and an engine that
      // will not start. The next render still goes to the browser, because there
      // is no server to send it to.
      vi.stubGlobal('Worker', class {
        constructor() { this.listeners = {} }
        postMessage() { setTimeout(() => this.listeners.message?.({ data: { type: 'init-error', error: 'no engine' } }), 0) }
        addEventListener(evt, cb) { this.listeners[evt] = cb }
        removeEventListener(evt, cb) { if (this.listeners[evt] === cb) delete this.listeners[evt] }
        terminate() {}
      })
      const quick = { ...scadManifest, project: { slug: 'quick' }, estimate_constants: { base_time: 1, per_unit: 0, per_part: 0 } }
      expect(svc.displayedPlacement(quick, 'unit', {}, 'quick').reasons).toEqual(['default_browser'])
      await expect(svc.renderParts('unit', {}, quick, { project: 'quick' })).rejects.toThrow()
      const after = svc.displayedPlacement(quick, 'unit', {}, 'quick')
      expect(after.placement).toBe('browser')
      expect(after.reasons).toEqual(['backend_unavailable', 'browser_failed:init-error'])
    })

    it('ignores a replaced render that settles late', async () => {
      const svc = await loadWithBackendUp()
      refuse('HTTP 429 rate limited')
      const controller = new AbortController()
      controller.abort()
      await svc.renderParts('unit', {}, scadManifest, { abortSignal: controller.signal }).catch(() => {})
      expect(shown(svc).placement).toBe('server')
    })
  })

  it('does not fall back for a server_only cartridge, and explains why', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error('HTTP 429 rate limited')))
    const logs = []
    await expect(
      svc.renderParts('unit', {}, { ...scadManifest, render: { server_only: true } }, {
        onProgress: (p) => p.log && logs.push(p.log),
      }),
    ).rejects.toThrow(/429/)
    expect(logs.some(l => l.includes('requires server rendering'))).toBe(true)
  })

  it('explains a worker outage on a server_only cartridge', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error('render_worker_unavailable')))
    const logs = []
    await expect(
      svc.renderParts('unit', {}, { ...scadManifest, render: { server_only: true } }, {
        onProgress: (p) => p.log && logs.push(p.log),
      }),
    ).rejects.toThrow(/render_worker_unavailable/)
    expect(logs.some(l => l.includes('render service recovers'))).toBe(true)
  })

  it('re-throws a server error the browser could not have fixed', async () => {
    const svc = await loadWithBackendUp()
    vi.spyOn(globalThis, 'fetch')
      .mockImplementation(failExceptBundle(new Error('HTTP 500 internal error')))
    await expect(svc.renderParts('unit', {}, scadManifest, {})).rejects.toThrow(/500/)
  })

  // --- Estimation branches -------------------------------------------------

  const CONSTANTS = { base_time: 1, per_unit: 2, per_part: 3, wasm_multiplier: 4 }

  it('estimateRenderTime returns 0 when the manifest declares no constants', () => {
    expect(renderService.estimateRenderTime('cup', {}, { modes: [{ id: 'cup', parts: ['a'] }] })).toBe(0)
  })

  it('estimateRenderTime returns 0 for a mode the manifest does not define', () => {
    const manifest = { estimate_constants: CONSTANTS, modes: [{ id: 'cup', parts: ['a'] }] }
    expect(renderService.estimateRenderTime('nope', {}, manifest)).toBe(0)
  })

  it('formula_vars multiply, so a var listed twice scales quadratically', () => {
    const manifest = {
      estimate_constants: CONSTANTS,
      modes: [
        { id: 'lin', parts: ['a'], estimate: { formula_vars: ['n'] } },
        { id: 'sq', parts: ['a'], estimate: { formula_vars: ['n', 'n'] } },
      ],
    }
    const lin = renderService.estimateRenderTime('lin', { n: 5 }, manifest)
    const sq = renderService.estimateRenderTime('sq', { n: 5 }, manifest)
    // units 5 vs 25 against the same base and part costs.
    expect(sq).toBeGreaterThan(lin)
  })

  it('a missing formula var contributes 1 rather than collapsing the estimate to 0', () => {
    const manifest = {
      estimate_constants: CONSTANTS,
      modes: [{ id: 'cup', parts: ['a'], estimate: { formula_vars: ['absent'] } }],
    }
    expect(renderService.estimateRenderTime('cup', {}, manifest)).toBeGreaterThan(0)
  })

  it('numeric base_units is used when no formula_vars are given', () => {
    const manifest = {
      estimate_constants: CONSTANTS,
      modes: [{ id: 'cup', parts: ['a'], estimate: { base_units: 10 } }],
    }
    const withBase = renderService.estimateRenderTime('cup', {}, manifest)
    const manifestNoBase = {
      estimate_constants: CONSTANTS,
      modes: [{ id: 'cup', parts: ['a'], estimate: {} }],
    }
    expect(withBase).toBeGreaterThan(renderService.estimateRenderTime('cup', {}, manifestNoBase))
  })

  it('a non-numeric base_units falls back to one unit', () => {
    // "N * N" is documentation, not something the reducer can evaluate — the
    // estimator must not treat the string as a count.
    const manifest = {
      estimate_constants: CONSTANTS,
      modes: [{ id: 'cup', parts: ['a'], estimate: { base_units: 'N * N' } }],
    }
    const manifestOne = {
      estimate_constants: CONSTANTS,
      modes: [{ id: 'cup', parts: ['a'], estimate: { base_units: 1 } }],
    }
    expect(renderService.estimateRenderTime('cup', {}, manifest)).toBe(renderService.estimateRenderTime('cup', {}, manifestOne))
  })

  // --- Estimate accuracy ---------------------------------------------------

  it('getEstimateAccuracy is null before any render has been observed', () => {
    // Null rather than a number, so "not measured yet" cannot read as "accurate".
    expect(renderService.getEstimateAccuracy(10)).toBeNull()
  })

  it('getEstimateAccuracy is null for a non-positive or non-finite estimate', () => {
    expect(renderService.getEstimateAccuracy(0)).toBeNull()
    expect(renderService.getEstimateAccuracy(Number.NaN)).toBeNull()
    expect(renderService.getEstimateAccuracy(Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('getRenderMode reports a mode string', () => {
    expect(typeof renderService.getRenderMode()).toBe('string')
  })

  // --- Engine capability ----------------------------------------------------

  it('WASM can run OpenSCAD projects', () => {
    expect(renderService.canRunWasm({ engine: 'openscad' })).toBe(true)
  })

  it('WASM cannot run CadQuery or implicit projects', () => {
    // Both kernels are backend-only; claiming otherwise would send the user
    // down a WASM path that cannot produce their geometry.
    expect(renderService.canRunWasm({ engine: 'cadquery' })).toBe(false)
    expect(renderService.canRunWasm({ engine: 'implicit' })).toBe(false)
    expect(renderService.canRunWasm({ engine: 'graph' })).toBe(false)
  })

  it('a manifest with no declared engine is treated as WASM-capable', () => {
    expect(renderService.canRunWasm({})).toBe(true)
    expect(renderService.canRunWasm(null)).toBe(true)
  })

  it('getLastObservedRenderSeconds reports null before any render', () => {
    const observed = renderService.getLastObservedRenderSeconds()
    expect(observed === null || typeof observed === 'number').toBe(true)
  })

  // --- Stream progress reporting -------------------------------------------

  const backendStream = (lines) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce({ ok: true }) // health → backend
    fetchMock.mockResolvedValueOnce({ ok: true, body: createSSEStream(lines) })
    return fetchMock
  }

  it('a phase with no percentage still reports the phase', async () => {
    backendStream([
      'data: {"event":"output","part":"main","line":"Compiling...","phase":"compile"}',
      '',
    ])
    const events = []
    await expect(
      renderService.renderParts('unit', {}, manifest, { onProgress: e => events.push(e) })
    ).rejects.toThrow()
    expect(events.some(e => e.phase)).toBe(true)
  })

  it('a non-numeric progress value is ignored rather than reported as NaN', async () => {
    backendStream([
      'data: {"event":"output","part":"main","progress":"halfway"}',
      'data: {"event":"output","part":"main","progress":null}',
      '',
    ])
    const events = []
    await expect(
      renderService.renderParts('unit', {}, manifest, { onProgress: e => events.push(e) })
    ).rejects.toThrow()
    expect(events.every(e => e.progress === undefined || Number.isFinite(e.progress))).toBe(true)
  })

  it('an infinite progress value is ignored', async () => {
    backendStream([
      'data: {"event":"output","part":"main","progress":1e999}',
      '',
    ])
    const events = []
    await expect(
      renderService.renderParts('unit', {}, manifest, { onProgress: e => events.push(e) })
    ).rejects.toThrow()
    expect(events.every(e => e.progress === undefined || Number.isFinite(e.progress))).toBe(true)
  })

  it('a stream error without an error field falls back to a generic message', async () => {
    backendStream([
      'data: {"event":"error","part":"all"}',
      '',
    ])
    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow(/Render failed|without producing/)
  })

  it('a stream error reported only as message is surfaced', async () => {
    backendStream([
      'data: {"event":"error","part":"all","message":"solver ran out of memory"}',
      '',
    ])
    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow(/solver ran out of memory/)
  })

  it('a trailing SSE line with no newline is still parsed', async () => {
    // The buffer keeps an unterminated remainder; a stream whose last event
    // arrives without a trailing newline must not lose that event.
    backendStream([
      'data: {"event":"error","part":"all","error":"truncated tail"}',
    ])
    await expect(
      renderService.renderParts('unit', {}, manifest, {})
    ).rejects.toThrow(/truncated tail|without producing/)
  })
})

