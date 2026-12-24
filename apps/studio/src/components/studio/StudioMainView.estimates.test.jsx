import { useEffect } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'

// The two estimate buttons over the viewer, pressed on the page with the REAL
// ProjectProvider, useProjectParams, useRender and TierProvider behind them. The
// buttons once called a `setLoading` that useProjectParams does not return, so
// they did nothing, and the tests passed because their stub of that hook had one.
// Only the network and the page around them are stubbed here.

const mocks = vi.hoisted(() => ({ manifestContext: null, viewer: null, project: null, upgrade: vi.fn() }))

vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/project/demo' }),
  useNavigate: () => vi.fn(),
}))
vi.mock('../../contexts/auth/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: true }),
  isAuthEnabled: true,
}))
vi.mock('../../contexts/project/ManifestProvider', () => ({ useManifest: () => mocks.manifestContext }))
vi.mock('../../contexts/system/LanguageProvider', () => {
  const t = (key, params) => (params ? `${key} ${Object.values(params).join(' ')}` : key)
  return { useLanguage: () => ({ t, language: 'en' }) }
})
vi.mock('../../hooks/system/useHashNavigation', () => ({
  useHashNavigation: () => ({ currentView: 'studio', isDemo: false }),
  parseHash: () => ({}),
  buildHash: () => '#',
}))
vi.mock('../../hooks/project/useProjectActions', () => ({ useProjectActions: () => ({}) }))
vi.mock('../../hooks/editor/useAssemblyGuide', () => ({ useAssemblyGuide: () => ({}) }))
vi.mock('../../hooks/render/useParameterPreviewCache', () => ({
  useParameterPreviewCache: () => ({ cachedVariants: new Map(), preRenderStatus: 'idle' }),
}))
vi.mock('../../hooks/render/usePrerenderedPreview', () => ({
  usePrerenderedPreview: () => ({ current: null, reportFailure: () => {} }),
}))
vi.mock('../../hooks/system/useUnitSystem', () => ({
  useUnitSystem: () => ({ unit: 'mm', format: v => `${v}mm`, formatVolume: v => `${v} mm³` }),
}))
vi.mock('../../hooks/system/useUpgradePrompt', () => ({
  useUpgradePrompt: () => ({ triggerUpgradePrompt: mocks.upgrade }),
}))
vi.mock('../../services/engine/renderService', () => ({
  renderParts: vi.fn(),
  cancelRender: vi.fn(() => Promise.resolve()),
  cancelRenderOnUnload: vi.fn(() => true),
  cancelSupersededRender: vi.fn(() => false),
  estimateRenderTime: vi.fn(() => 1),
}))
vi.mock('../viewer/Viewer', () => ({
  default: function MockViewer(props) {
    useEffect(() => { mocks.viewer = props })
    return <div data-testid="viewer" data-loading={String(props.loading)} />
  },
}))
vi.mock('./GraphViewFrame', () => ({ default: ({ children }) => <div>{children}</div> }))
vi.mock('./ModelInfoPanel', () => ({ default: () => null }))
vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }))

import { toast } from 'sonner'
import StudioMainView from './StudioMainView'
import { ProjectProvider, useProject } from '../../contexts/project/ProjectProvider'
import { TierProvider } from '../../contexts/auth/TierProvider'
import { renderParts } from '../../services/engine/renderService'
import { setTokenGetter } from '../../services/core/apiClient'

const { upgrade } = mocks
const STRESS = '/api/projects/demo/simulate/stress'
const ESTIMATE = '/api/projects/demo/simulate/optimize'
const JOB = `${ESTIMATE}/job-1`

const manifest = {
  engine: 'openscad',
  project: { slug: 'demo' },
  modes: [{ id: 'box', parts: ['body', 'lid'] }, { id: 'tray', parts: ['tray'] }],
  parts: [],
  parameters: [
    { id: 'wall', type: 'slider', default: 2, min: 1, max: 5, step: 0.25, label: 'Wall' },
    { id: 'rounded', type: 'checkbox', default: 1 },
    { id: 'depth', type: 'slider', default: 8, min: 1, max: 9, step: 1, visible_in_modes: ['tray'] },
  ],
}

const json = (status, body) => ({ ok: status < 400, status, json: async () => body, headers: new Headers() })
const FIELD = { points: [[0, 0, 0]], stresses: [40], min: 40, max: 40 }
const stressAnswer = {
  status: 'success',
  meshes: [
    { mesh_file: 'demo_preview_1_body.glb', simulation: { ...FIELD, min: 30 } },
    { mesh_file: 'demo_preview_1_lid.glb', simulation: { ...FIELD, max: 90 } },
  ],
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/** Answers by path; a path without one is a 404. */
let replies, requests, tier
const asked = path => requests.filter(r => r.path === path)
const advance = ms => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const button = name => screen.getByRole('button', { name })
const press = async name => { fireEvent.click(button(name)); await advance(0) }

function Capture() {
  const project = useProject()
  useEffect(() => { mocks.project = project })
  return null
}

/** Open the project and let its first render finish. */
async function open() {
  const view = render(
    <TierProvider><ProjectProvider><Capture /><StudioMainView /></ProjectProvider></TierProvider>,
  )
  await advance(1000)
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.clear()
  tier = 'pro'
  requests = []
  replies = {}
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = new URL(url, 'http://studio.test').pathname
    requests.push({ path, init, body: init.body ? JSON.parse(init.body) : undefined })
    if (path === '/api/me') return json(200, { tier, limits: {} })
    if (path === '/api/tiers') return json(200, {})
    const reply = replies[path]
    return (await (typeof reply === 'function' ? reply() : reply)) ?? json(404, { error: 'not found' })
  }))
  setTokenGetter(async () => 'session-token')
  let n = 0
  renderParts.mockImplementation(async () => {
    n += 1
    return ['body', 'lid'].map(type => ({ type, url: `/static/demo_preview_${n}_${type}.glb?t=${n}` }))
  })
  const defaults = Object.fromEntries(manifest.parameters.map(p => [p.id, p.default]))
  mocks.manifestContext = {
    manifest,
    getDefaultParams: () => defaults,
    getDefaultColors: () => ({}),
    getLabel: (p, key) => p?.[key] ?? '',
    getCameraViews: () => [],
    projectSlug: 'demo',
    presets: [],
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  setTokenGetter(async () => null)
})

describe('Stress map', () => {
  it('asks for the parts on the stage as the signed-in visitor, and paints the answer', async () => {
    const answer = deferred()
    replies[STRESS] = answer.promise
    await open()
    await press('sim.stress_run')

    const [request] = asked(STRESS)
    expect(request.init.method).toBe('POST')
    expect(request.init.headers.Authorization).toBe('Bearer session-token')
    expect(request.body.mesh_files).toEqual(['demo_preview_1_body.glb', 'demo_preview_1_lid.glb'])
    expect(button('sim.stress_busy')).toHaveAttribute('aria-disabled', 'true')

    // A second press while it runs does not send a second request.
    await press('sim.stress_busy')
    expect(asked(STRESS)).toHaveLength(1)

    await act(async () => { answer.resolve(json(200, stressAnswer)); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.viewer.stressData).toMatchObject({ min: 30, max: 90, parts: { body: {}, lid: {} } })
    expect(screen.getByText('sim.stress_key')).toBeInTheDocument()

    await press('sim.stress_hide')
    expect(mocks.viewer.stressData).toBeNull()
    expect(button('sim.stress_run')).toBeInTheDocument()
  })

  it('leaves the render progress alone, before and after a real render starts', async () => {
    const answer = deferred()
    replies[STRESS] = answer.promise
    await open()
    await press('sim.stress_run')
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-loading', 'false')

    // A real render starts while the estimate is out, and the estimate ends first.
    const rendering = deferred()
    renderParts.mockImplementation(() => rendering.promise)
    await act(async () => { mocks.project.setParams(prev => ({ ...prev, wall: 3 })) })
    await advance(600)
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-loading', 'true')
    await act(async () => { answer.resolve(json(200, stressAnswer)); await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-loading', 'true')

    await act(async () => { rendering.resolve([{ type: 'body', url: '/static/demo_preview_9_body.glb' }]) })
    await advance(1000)
    // The map was of the parts before, so the new ones start without it.
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-loading', 'false')
    expect(mocks.viewer.stressData).toBeNull()
    expect(button('sim.stress_run')).toBeInTheDocument()
  })

  it('drops an answer that arrives after a new render replaced the parts', async () => {
    const answer = deferred()
    replies[STRESS] = answer.promise
    await open()
    await press('sim.stress_run')
    await act(async () => { mocks.project.setParams(prev => ({ ...prev, wall: 3 })) })
    await advance(1000)
    expect(asked(STRESS)[0].init.signal.aborted).toBe(true)
    await act(async () => { answer.resolve(json(200, stressAnswer)); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.viewer.stressData).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    ['no longer has the render', () => json(409, { error: 'No rendered mesh' }), 'sim.error_no_render'],
    ['has had enough requests', () => json(429, { error: 'Rate limit exceeded' }), 'sim.error_rate_limited'],
    ['fails', () => json(500, { error: 'Stress estimate failed: boom' }), 'sim.error_failed'],
    ['answers something that is not JSON', () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError() } }), 'sim.error_failed'],
    ['cannot be reached', () => { throw new TypeError('Failed to fetch') }, 'sim.error_failed'],
    ['leaves a part out', () => json(200, { meshes: stressAnswer.meshes.slice(1) }), 'sim.error_failed'],
    ['refuses a private project', () => json(403, { error_code: 'project_locked' }), 'sim.error_failed'],
  ])('says so when the server %s, and can be pressed again', async (_name, reply, message) => {
    replies[STRESS] = reply
    await open()
    await press('sim.stress_run')
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(message)
    expect(upgrade).not.toHaveBeenCalled()
    expect(button('sim.stress_run')).not.toHaveAttribute('aria-disabled')
  })

  it('explains itself for a model made in the browser, without a request', async () => {
    renderParts.mockImplementation(async () => [{ type: 'body', url: 'blob:http://studio.test/1' }])
    await open()
    await press('sim.stress_run')
    expect(asked(STRESS)).toHaveLength(0)
    expect(toast.error.mock.calls[0][0]).toMatch(/^sim.stress_browser_render/)
  })
})

describe('Parameter estimate', () => {
  it('sends the sliders of this mode, then sets the estimate on its slider and says what changed', async () => {
    let polls = 0
    replies[ESTIMATE] = json(202, { status: 'success', job_id: 'job-1' })
    replies[JOB] = () => {
      polls += 1
      return polls < 2
        ? json(200, { status: 'running', progress: 40, logs: ['Gen 06'] })
        : json(200, { status: 'success', progress: 100, logs: ['Gen 15'], best_params: { wall: 3.612 } })
    }
    await open()
    await press('sim.optimize_run')

    const [request] = asked(ESTIMATE)
    expect(request.init.headers.Authorization).toBe('Bearer session-token')
    expect(request.body).toEqual({ params: { wall: 2 } })

    await advance(800)
    expect(button(/^sim.optimize_running 40/)).toHaveTextContent('Gen 06')
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-loading', 'false')
    await advance(800)

    // 3.612 is not a value the slider can hold: its step is 0.25.
    expect(mocks.project.params.wall).toBe(3.5)
    expect(toast.success).toHaveBeenCalledWith('sim.optimize_applied Wall 2 3.5 act.undo')

    // The Studio renders the new values by itself, once.
    const before = renderParts.mock.calls.length
    await advance(3000)
    expect(renderParts.mock.calls.length).toBe(before + 1)
    expect(renderParts.mock.calls.at(-1)[1].wall).toBe(3.5)

    await act(async () => { mocks.project.undoParams() })
    expect(mocks.project.params.wall).toBe(2)
  })

  it('stays inside the slider range', async () => {
    replies[ESTIMATE] = json(202, { job_id: 'job-1' })
    replies[JOB] = json(200, { status: 'success', best_params: { wall: 40 } })
    await open()
    await press('sim.optimize_run')
    await advance(800)
    expect(mocks.project.params.wall).toBe(5)
  })

  it('says when the estimate changes nothing', async () => {
    replies[ESTIMATE] = json(202, { job_id: 'job-1' })
    replies[JOB] = json(200, { status: 'success', best_params: { wall: 2.05 } })
    await open()
    await press('sim.optimize_run')
    await advance(800)
    expect(mocks.project.params.wall).toBe(2)
    expect(toast.info).toHaveBeenCalledWith('sim.optimize_unchanged')
  })

  it.each([
    ['the job is not known', () => json(404, { error: 'Optimization job not found.' }), 800],
    ['the job failed', () => json(200, { status: 'failed', error: 'boom' }), 800],
    ['the job never ends', () => json(200, { status: 'running', progress: 10, logs: [] }), 32_000],
  ])('stops with a message when %s', async (_name, reply, after) => {
    replies[ESTIMATE] = json(202, { job_id: 'job-1' })
    replies[JOB] = reply
    await open()
    await press('sim.optimize_run')
    await advance(after)
    expect(toast.error).toHaveBeenCalledWith('sim.error_failed')
    expect(button('sim.optimize_run')).not.toHaveAttribute('aria-disabled')
    const polls = asked(JOB).length
    await advance(5000)
    expect(asked(JOB)).toHaveLength(polls)
  })
})

describe('a plan without the estimates', () => {
  it.each([
    ['sim.stress_run', STRESS],
    ['sim.optimize_run', ESTIMATE],
  ])('%s is shown locked and offers the upgrade instead of a request', async (feature, path) => {
    tier = 'guest'
    await open()
    expect(button(`sim.locked_label ${feature}`)).toHaveAttribute('title', 'tier.pro_required')
    await press(`sim.locked_label ${feature}`)
    expect(upgrade).toHaveBeenCalledWith(feature)
    expect(asked(path)).toHaveLength(0)
  })

  it.each([
    ['sim.stress_run', STRESS],
    ['sim.optimize_run', ESTIMATE],
  ])('%s offers the upgrade when only the server knows', async (feature, path) => {
    replies[path] = json(403, { error: 'Requires pro tier or above', error_code: 'requires_pro_tier_or_above' })
    await open()
    await press(feature)
    expect(upgrade).toHaveBeenCalledWith(feature)
    expect(toast.error).not.toHaveBeenCalled()
  })
})
