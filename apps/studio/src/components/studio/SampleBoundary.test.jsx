import { StrictMode } from 'react'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { SampleBoundary, SampleNotice } from './SampleBoundary'
import { useProjectParams } from '../../hooks/project/useProjectParams'
import { samplePath } from '../../lib/sampleDimensions'

const state = vi.hoisted(() => ({ manifest: null, preview: vi.fn(), generate: vi.fn() }))
vi.mock('../../contexts/project/ManifestProvider', () => ({ useManifest: () => state.manifest }))
vi.mock('../../contexts/system/LanguageProvider', () => ({ useLanguage: () => ({ t: key => key }) }))
vi.mock('../feedback/SplashScreen', () => ({ default: () => <p>Waiting</p> }))
vi.mock('../../hooks/render/useRender', () => ({
  useRender: () => ({ parts: [], handleGenerate: state.generate, checkCache: () => null }),
}))
vi.mock('../../hooks/render/useParameterPreviewCache', () => ({ useParameterPreviewCache: state.preview }))
vi.mock('../../hooks/render/useImageExport', () => ({ useImageExport: () => ({}) }))
vi.mock('../../hooks/editor/useKeyboardShortcuts', () => ({ useKeyboardShortcuts: vi.fn() }))
vi.mock('../../hooks/system/useTier', () => ({ useTier: () => ({ limits: { backend_renders_per_hour: -1 } }) }))
vi.mock('../../services/core/apiClient', () => ({ apiFetch: vi.fn() }))

const manifest = {
  project: { slug: 'paint-roller' },
  modes: [{ id: 'roller', parts: ['body'] }],
  parameters: [
    { id: 'sleeve_width', type: 'slider', min: 90, max: 270, step: 5, default: 180 },
    { id: 'sleeve_diameter', type: 'slider', min: 30, max: 70, step: 2, default: 48 },
    { id: 'grip_length', type: 'slider', min: 80, max: 160, step: 2, default: 112 },
  ],
  presets: [{ id: 'trim', values: { sleeve_width: 90, sleeve_diameter: 30, grip_length: 112 } }],
  parts: [],
}
const sample = sleeve_width => samplePath(manifest, { sleeve_width, sleeve_diameter: 48, grip_length: 112 })
const draft = { mode: 'roller', preset: 'trim', params: { sleeve_width: 165, sleeve_diameter: 50, grip_length: 112 }, colors: { body: '#ffffff' }, looks: {} }
const readDraft = () => Object.fromEntries(Object.keys(draft).map(k => [k, JSON.parse(localStorage.getItem('paint-roller-' + k))]))

function Editor() {
  const { params, setParams, handleApplyPreset, copyShareUrl } = useProjectParams({ viewerRef: { current: null } })
  return (
    <>
      <SampleNotice />
      <output>{JSON.stringify(params)}</output>
      <button onClick={() => setParams(prev => ({ ...prev, sleeve_width: 250 }))}>Edit</button>
      <button onClick={() => handleApplyPreset(manifest.presets[0])}>Trim</button>
      <button onClick={copyShareUrl}>Copy</button>
    </>
  )
}

function Harness() {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  return (
    <>
      <span data-testid="route">{pathname + search}</span>
      <button onClick={() => navigate(sample(260))}>Another</button>
      <button onClick={() => navigate(-1)}>Back</button>
      <SampleBoundary><Editor /></SampleBoundary>
    </>
  )
}

const open = path => render(<StrictMode><MemoryRouter initialEntries={[path]}><Harness /></MemoryRouter></StrictMode>)
const press = text => fireEvent.click(screen.getByText(text))
const point = () => JSON.parse(screen.getByRole('status').textContent)

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  localStorage.clear()
  for (const [key, value] of Object.entries(draft)) localStorage.setItem('paint-roller-' + key, JSON.stringify(value))
  state.preview.mockReturnValue({})
  state.manifest = {
    projectSlug: 'paint-roller', manifest, presets: manifest.presets, ready: true, loading: false,
    getDefaultParams: () => ({ sleeve_width: 180, sleeve_diameter: 48, grip_length: 112 }),
    getDefaultColors: () => ({}), getCameraViews: () => [], getLabel: () => '',
  }
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('temporary Studio editor', () => {
  it('keeps presets, edits, Copy, Back and all five stored fields independent', () => {
    const writeText = vi.fn().mockResolvedValue()
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    open(sample(240))
    expect(point()).toEqual({ sleeve_width: 240, sleeve_diameter: 48, grip_length: 112 })
    expect(readDraft()).toEqual(draft)
    press('Edit')
    press('Copy')
    expect(writeText).toHaveBeenCalledWith(window.location.origin + sample(250))
    press('Trim')
    expect(point()).toEqual({ sleeve_width: 90, sleeve_diameter: 30, grip_length: 112 })
    expect(screen.getByTestId('route').textContent).toBe(sample(240))
    press('Another')
    expect(point()).toEqual({ sleeve_width: 260, sleeve_diameter: 48, grip_length: 112 })
    press('Back')
    expect(point()).toEqual({ sleeve_width: 240, sleeve_diameter: 48, grip_length: 112 })
    act(() => vi.advanceTimersByTime(5000))
    expect(readDraft()).toEqual(draft)
    expect(state.generate).not.toHaveBeenCalled()
    expect(state.preview.mock.calls.every(([options]) => !options.backgroundRenders)).toBe(true)
    fireEvent.click(screen.getByTestId('sample-return'))
    expect(screen.queryByTestId('sample-notice')).toBeNull()
    expect(point()).toEqual(draft.params)
  })

  it('leaves a simultaneous draft edit intact after an early close', () => {
    const view = open(sample(240))
    press('Edit')
    localStorage.setItem('paint-roller-params', JSON.stringify({ sleeve_width: 100, sleeve_diameter: 54, grip_length: 112 }))
    view.unmount()
    act(() => vi.advanceTimersByTime(5000))
    expect(readDraft()).toEqual({ ...draft, params: { sleeve_width: 100, sleeve_diameter: 54, grip_length: 112 } })
  })

  it.each([
    ['loading', sample(240), { loading: true }],
    ['failed fetch with old manifest', sample(240), { manifestError: 'server_unreachable' }],
    ['missing', '/project/paint-roller?sample=', {}],
    ['mixed', sample(240) + '&p=stale', {}],
  ])('never mounts the editor for %s', (label, address, flags) => {
    Object.assign(state.manifest, flags)
    open(address)
    expect(screen.queryByText('Edit')).toBeNull()
    if (flags.loading) expect(screen.getByText('Waiting')).toBeTruthy()
    else expect(screen.getByTestId('sample-invalid')).toBeTruthy()
    act(() => vi.advanceTimersByTime(5000))
    expect(state.generate).not.toHaveBeenCalled()
    expect(state.preview).not.toHaveBeenCalled()
    expect(readDraft()).toEqual(draft)
  })
})
