import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// The render the Studio starts BY ITSELF when a project opens, against tier
// limits that answer late or not at all. Real useProjectParams, useRender,
// engineGate and TierProvider: the fault was in how they meet, not in any one
// of them. Only the network and the page around the hook are stubbed.

const mocks = vi.hoisted(() => ({
  isAuthEnabled: true,
  preview: vi.fn(),
  isAuthenticated: false,
  manifest: null,
  replies: {},
}))

vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/project/demo' }),
  useNavigate: () => mocks.navigate,
}))
vi.mock('../../contexts/auth/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: mocks.isAuthenticated }),
  get isAuthEnabled() { return mocks.isAuthEnabled },
}))
vi.mock('../../contexts/project/ManifestProvider', () => ({
  useManifest: () => mocks.manifestContext,
}))
vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => ({ t: mocks.t }),
}))
vi.mock('../system/useHashNavigation', () => ({
  useHashNavigation: () => ({ currentView: mocks.currentView, isDemo: false }),
  parseHash: () => ({}),
  buildHash: () => '#',
}))
vi.mock('../system/useLocalStoragePersistence', () => ({ useLocalStoragePersistence: vi.fn() }))
vi.mock('./useShareableUrl', () => ({
  useShareableUrl: () => ({ copyShareUrl: vi.fn() }),
  getSharedParams: () => ({}),
}))
vi.mock('../render/useImageExport', () => ({
  useImageExport: () => ({ handleExportImage: vi.fn(), handleExportAllViews: vi.fn() }),
}))
vi.mock('../editor/useKeyboardShortcuts', () => ({ useKeyboardShortcuts: vi.fn() }))
vi.mock('../render/useParameterPreviewCache', () => ({
  useParameterPreviewCache: options => {
    mocks.preview(options)
    return { cachedVariants: new Map(), preRenderStatus: 'idle' }
  },
}))
vi.mock('../system/useUpgradePrompt', () => ({
  useUpgradePrompt: () => ({ triggerUpgradePrompt: mocks.triggerUpgradePrompt }),
}))
vi.mock('../../services/core/apiClient', () => ({ apiFetch: vi.fn() }))
vi.mock('../../services/engine/renderService', () => ({
  renderParts: vi.fn(),
  cancelRender: vi.fn(() => Promise.resolve()),
  cancelRenderOnUnload: vi.fn(() => true),
  cancelSupersededRender: vi.fn(() => false),
  estimateRenderTime: vi.fn(() => 10),
}))
vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }))

import { SampleContext } from './useSample'
import { useProjectParams } from './useProjectParams'
import { TierProvider } from '../../contexts/auth/TierProvider'
import { apiFetch } from '../../services/core/apiClient'
import { renderParts } from '../../services/engine/renderService'
import { toast } from 'sonner'

const GUEST = { cadquery_engine: false, graph_engine: false, backend_renders_per_hour: 10, commons_brep_renders_per_day: 3 }
const PRO = { cadquery_engine: true, graph_engine: true, backend_renders_per_hour: 150, commons_brep_renders_per_day: -1 }
const TIERS = { guest: GUEST, pro: PRO }

// gridfinity's shape: a CadQuery project with an OpenSCAD mode.
const cadquery = {
  engine: 'cadquery',
  modes: [{ id: 'bin', parts: ['bin'] }, { id: 'cup', engine: 'openscad', parts: ['cup'] }],
  parts: [],
  parameters: [{ id: 'size', type: 'slider', default: 20 }],
}
const openscad = { ...cadquery, engine: 'openscad', modes: [{ id: 'cup', parts: ['cup'] }] }

const ok = body => ({ ok: true, json: async () => body })

/** One pending API answer the test settles when it wants to. */
function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const advance = ms => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const settle = fn => act(async () => { fn(); await vi.advanceTimersByTimeAsync(0) })

function open(manifest, sample = null) {
  const defaults = { size: 20 }
  mocks.manifestContext = {
    manifest,
    getDefaultParams: () => defaults,
    getDefaultColors: () => ({}),
    getLabel: id => id,
    getCameraViews: () => [],
    projectSlug: 'demo',
    presets: [],
  }
  const wrapper = ({ children }) => (
    <TierProvider><SampleContext.Provider value={sample}>{children}</SampleContext.Provider></TierProvider>
  )
  return renderHook(() => useProjectParams({ viewerRef: { current: null } }), { wrapper })
}

let me, tiers

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.clear()
  mocks.currentView = 'studio'
  mocks.isAuthEnabled = true
  mocks.isAuthenticated = false
  mocks.t = (key, params) => (params ? `${key} ${Object.values(params).join(' ')}` : key)
  mocks.navigate = vi.fn()
  mocks.triggerUpgradePrompt = vi.fn()
  me = deferred()
  tiers = deferred()
  apiFetch.mockImplementation(url => (url.endsWith('/api/me') ? me.promise : tiers.promise))
  renderParts.mockImplementation(async mode => [{ type: mode, url: `/static/${mode}.glb` }])
})

afterEach(() => { vi.useRealTimers() })

it.each(['projects', 'onboard'])('does not auto-render the fallback project in %s', async view => {
  mocks.currentView = view
  const { rerender } = open(openscad)
  await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })); tiers.resolve(ok(TIERS)) })
  await advance(4000)
  expect(renderParts).not.toHaveBeenCalled()

  mocks.currentView = 'studio'
  rerender()
  await advance(4000)
  expect(renderParts).toHaveBeenCalledTimes(1)
})

it.each([
  ['studio', null, true],
  ['projects', null, false],
  ['onboard', null, false],
  ['studio', { size: 25 }, false],
])('limits background previews to an active editor (%s, sample %j)', async (view, sample, enabled) => {
  mocks.currentView = view
  open(openscad, sample)
  const limits = { ...PRO, backend_renders_per_hour: -1 }
  await settle(() => { me.resolve(ok({ tier: 'pro', limits })); tiers.resolve(ok({ ...TIERS, pro: limits })) })
  await advance(4000)
  expect(mocks.preview).toHaveBeenLastCalledWith(expect.objectContaining({ backgroundRenders: enabled }))
  if (!enabled) expect(renderParts).not.toHaveBeenCalled()
})

describe('opening a project whose engine the tier meters', () => {
  it('waits for limits that answer after the debounce, then leaves the render to Generate', async () => {
    open(cadquery)
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()

    await settle(() => { me.resolve(ok({ tier: 'guest', limits: GUEST })); tiers.resolve(ok(TIERS)) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()
    // Same notice as when the limits are there from the start.
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(toast.info.mock.calls[0][0]).toBe('tier.commons_auto_skipped tier.engine_cadquery 3')
  })

  it('limits that answer WITHIN the debounce are the ones it decides with', async () => {
    open(cadquery)
    await advance(300)
    await settle(() => { me.resolve(ok({ tier: 'guest', limits: GUEST })) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()
  })

  it.each([
    ['both requests fail', () => { me.reject(new Error('offline')); tiers.reject(new Error('offline')) }],
    ['both answer an HTTP error', () => { me.resolve({ ok: false }); tiers.resolve({ ok: false }) }],
  ])('spends nothing when %s', async (_name, fail) => {
    const { result } = open(cadquery)
    await settle(fail)
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()

    // Nor on a parameter change, which asks again.
    await act(async () => { result.current.setParams(prev => ({ ...prev, size: 30 })) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()
  })

  it('takes the guest limits from /api/tiers when only /api/me fails', async () => {
    open(cadquery)
    await settle(() => { me.reject(new Error('offline')) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()
    await settle(() => { tiers.resolve(ok(TIERS)) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledTimes(1)
  })

  it('waits again when the visitor signs in, instead of deciding with the old limits', async () => {
    const { rerender, result } = open(cadquery)
    await settle(() => { me.resolve(ok({ tier: 'guest', limits: GUEST })) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()

    me = deferred()
    mocks.isAuthenticated = true
    rerender()
    await act(async () => { result.current.setParams(prev => ({ ...prev, size: 30 })) })
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()

    await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect(renderParts.mock.calls[0][1]).toEqual({ size: 30 })
  })
})

describe('opening a project whose engine is not metered', () => {
  it('a tier that holds the engine renders by itself once late limits say so', async () => {
    open(cadquery)
    await advance(4000)
    expect(renderParts).not.toHaveBeenCalled()

    await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it('/api/tiers answering first does not make a Pro visitor a guest', async () => {
    open(cadquery)
    await settle(() => { tiers.resolve(ok(TIERS)) })
    await advance(4000)
    expect(toast.info).not.toHaveBeenCalled()

    await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it('an engine open to every tier does not wait, and renders once', async () => {
    open(openscad)
    await advance(600)
    expect(renderParts).toHaveBeenCalledTimes(1)

    await settle(() => { me.resolve(ok({ tier: 'guest', limits: GUEST })); tiers.resolve(ok(TIERS)) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('an engine open to every tier renders when both requests fail', async () => {
    open(openscad)
    await settle(() => { me.reject(new Error('offline')); tiers.reject(new Error('offline')) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
  })
})

describe('picking a material the manifest does not declare', () => {
  it('renders for it, and going back shows the first model without a render', async () => {
    renderParts.mockImplementation(async (mode, params) => [{ type: mode, url: `/static/${params.target_material ?? 'none'}.glb` }])
    const { result } = open(openscad)
    const pick = material => settle(() => result.current.setParams(prev => ({ ...prev, target_material: material })))
    await advance(4000)
    expect(result.current.parts[0].url).toBe('/static/none.glb')

    await pick('polymaker-polylite-pla')
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(2)
    expect(renderParts.mock.calls[1][1]).toEqual({ size: 20, target_material: 'polymaker-polylite-pla' })
    expect(result.current.parts[0].url).toBe('/static/polymaker-polylite-pla.glb')

    // What the picker sends for "Theoretical (No Compensations)".
    await pick(undefined)
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(2)
    expect(result.current.parts[0].url).toBe('/static/none.glb')
  })
})

describe('an explicit Generate', () => {
  it.each([
    ['while the limits are pending', () => {}],
    ['after both requests failed', () => { me.reject(new Error('offline')); tiers.reject(new Error('offline')) }],
  ])('renders at once %s', async (_name, before) => {
    const { result } = open(cadquery)
    await settle(before)
    await advance(4000)
    await act(async () => { await result.current.handleGenerate() })
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it('is not restarted when the limits arrive during it', async () => {
    const render = deferred()
    renderParts.mockReturnValue(render.promise)
    const { result } = open(cadquery)
    await advance(4000)
    await act(async () => { result.current.handleGenerate(); await vi.advanceTimersByTimeAsync(0) })
    expect(renderParts).toHaveBeenCalledTimes(1)

    await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect(renderParts.mock.calls[0][3].abortSignal.aborted).toBe(false)

    await settle(() => { render.resolve([{ type: 'bin', url: '/static/bin.glb' }]) })
    expect(result.current.parts).toHaveLength(1)
  })

  it('gets no "loaded from cache" or "press Generate" notice when the limits arrive after it', async () => {
    const { result } = open(cadquery)
    await advance(4000)
    await act(async () => { await result.current.handleGenerate() })
    await settle(() => { me.resolve(ok({ tier: 'guest', limits: GUEST })) })
    await advance(4000)
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('with auth disabled (local use)', () => {
  it.each([
    ['pending', () => {}],
    ['unavailable', () => { me.reject(new Error('offline')); tiers.reject(new Error('offline')) }],
  ])('renders by itself with the limits %s, as before', async (_name, before) => {
    mocks.isAuthEnabled = false
    open(cadquery)
    await settle(before)
    await advance(600)
    expect(renderParts).toHaveBeenCalledTimes(1)
  })
})

// Settings can move on while a render runs, without starting another one: back
// to a model the page still holds, or to a mode whose render waits for Generate.
describe('a render that finishes after the settings moved on', () => {
  const twoModes = { ...cadquery, modes: [{ id: 'bin', parts: ['bin'] }, { id: 'lid', parts: ['lid'] }] }
  const shown = result => result.current.parts.map(p => p.url)
  let held

  beforeEach(() => {
    held = []
    renderParts.mockImplementation((mode, params, manifest, { abortSignal }) => new Promise((resolve, reject) => {
      held.push({ params, abortSignal, finish: url => settle(() => resolve([{ type: mode, url }])) })
      abortSignal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })))
    }))
  })

  async function openAs(manifest, tier, limits) {
    const hook = open(manifest)
    await settle(() => { me.resolve(ok({ tier, limits })); tiers.resolve(ok(TIERS)) })
    await advance(1000)
    return hook
  }
  const setSize = (result, size) => settle(() => result.current.setParams(p => ({ ...p, size })))

  it('leaves the model of the selected settings on the stage', async () => {
    const { result } = await openAs(openscad, 'guest', GUEST)
    await held[0].finish('/20.glb')
    await advance(1000)
    await setSize(result, 21)
    await advance(1000)
    expect(held).toHaveLength(2)

    await setSize(result, 20)
    await advance(1000)
    await held[1].finish('/21.glb')
    await advance(1000)
    expect(result.current.params.size).toBe(20)
    expect(shown(result)).toEqual(['/20.glb'])
    expect(result.current.loading).toBe(false)
  })

  it.each(['cadquery', 'graph'])('holds temporary %s examples until Generate and retires obsolete results', async engine => {
    const sample = { size: 25 }
    const { result } = open({ ...cadquery, engine, modes: [{ id: 'bin', parts: ['bin'] }] }, sample)
    await settle(() => { me.resolve(ok({ tier: 'pro', limits: PRO })); tiers.resolve(ok(TIERS)) })
    await advance(4000)
    expect(result.current.params).toEqual(sample)
    expect(held).toHaveLength(0)

    await act(async () => { result.current.handleGenerate() })
    expect(held).toHaveLength(1)
    await held[0].finish('/25.glb')
    expect(shown(result)).toEqual(['/25.glb'])

    await setSize(result, 26)
    expect(shown(result)).toEqual([])
    await advance(4000)
    expect(held).toHaveLength(1)

    await act(async () => { result.current.handleGenerate() })
    await setSize(result, 27)
    await held[1].finish('/26.glb')
    await advance(4000)
    expect(result.current.loading).toBe(false)
    expect(shown(result)).toEqual([])
    expect(held).toHaveLength(2)

    await act(async () => { result.current.handleGenerate() })
    await held[2].finish('/27.glb')
    expect(shown(result)).toEqual(['/27.glb'])
  })

  it('keeps the finished model for when its settings are selected again', async () => {
    const { result } = await openAs(openscad, 'guest', GUEST)
    await held[0].finish('/20.glb')
    await advance(1000)
    await setSize(result, 21)
    await advance(1000)
    await setSize(result, 20)
    await held[1].finish('/21.glb')
    await advance(1000)

    await setSize(result, 21)
    await advance(1000)
    expect(shown(result)).toEqual(['/21.glb'])
    expect(held).toHaveLength(2)
  })

  it('does not put the part of one mode on the stage of another', async () => {
    const { result } = await openAs(twoModes, 'guest', GUEST)
    await act(async () => { result.current.handleGenerate() })
    expect(held).toHaveLength(1)

    await settle(() => result.current.setMode('lid'))
    await advance(1000)
    await held[0].finish('/bin.glb')
    await advance(1000)
    expect(result.current.mode).toBe('lid')
    expect(shown(result)).toEqual([])

    // The guest spent a daily render on it: going back shows it, at no charge.
    await settle(() => result.current.setMode('bin'))
    await advance(1000)
    expect(shown(result)).toEqual(['/bin.glb'])
    expect(held).toHaveLength(1)
  })

  it('still shows a requested render when the new settings have no model of their own', async () => {
    const { result } = await openAs(cadquery, 'guest', GUEST)
    await act(async () => { result.current.handleGenerate() })
    await setSize(result, 21)
    await advance(1000)
    expect(held).toHaveLength(1)
    await held[0].finish('/20.glb')
    expect(shown(result)).toEqual(['/20.glb'])
  })
})
