import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'

// Switching modes, with the router, the URL listener, the undo history and the
// localStorage persistence all REAL. The fault this file pins was in how they
// meet: the URL listener ran after every render and put back the mode the URL
// (or, with no mode in the URL, localStorage) still named, one render behind
// the state. On a project whose presets have no `id` the URL never changed at
// all, so the two swapped places until React gave up with "Maximum update depth
// exceeded". A mocked listener cannot show any of that.

const mocks = vi.hoisted(() => ({ manifestContext: null, navigate: null, pathname: '' }))

vi.mock('../../contexts/project/ManifestProvider', () => ({ useManifest: () => mocks.manifestContext }))
vi.mock('../../contexts/system/LanguageProvider', () => ({ useLanguage: () => ({ t: k => k }) }))
vi.mock('../render/useRender', () => {
  const render = {
    parts: [], setParts: vi.fn(), logs: '', setLogs: vi.fn(), loading: false, progress: 0,
    checkCache: () => null, evictCache: vi.fn(), handleGenerate: vi.fn(), automaticRenderHeld: false,
  }
  return { useRender: () => render }
})
vi.mock('../render/useImageExport', () => ({ useImageExport: () => ({}) }))
vi.mock('../editor/useKeyboardShortcuts', () => ({ useKeyboardShortcuts: vi.fn() }))
vi.mock('../render/useParameterPreviewCache', () => ({ useParameterPreviewCache: () => ({}) }))
vi.mock('../system/useTier', () => ({ useTier: () => ({ limits: {} }) }))
vi.mock('../../services/core/apiClient', () => ({ apiFetch: vi.fn() }))

import { useProjectParams } from './useProjectParams'

const parameters = [
  { id: 'width', type: 'slider', default: 10 },
  { id: 'deck_gap', type: 'slider', default: 2, visible_in_modes: ['device'] },
  { id: 'lid_angle', type: 'slider', default: 30, visible_in_modes: ['lid'] },
]

const MAX_DRAWS = 60

/** Opens `/project/demo` + `path` and records every mode the page draws. */
function open({ presets, path = '', params = parameters, more = {} }) {
  const manifest = {
    project: { slug: 'demo' },
    modes: [{ id: 'device', parts: ['body'] }, { id: 'lid', parts: ['lid'] }],
    parts: [],
    parameters: params,
    presets,
    ...more,
  }
  mocks.manifestContext = {
    manifest,
    presets: presets ?? [],
    projectSlug: 'demo',
    renderRevision: 'r1',
    getDefaultParams: () => Object.fromEntries(params.map(p => [p.id, p.default])),
    getDefaultColors: () => ({}),
    getLabel: () => '',
    getCameraViews: () => [],
  }
  const drawn = []
  const viewerRef = { current: null }
  const hook = renderHook(() => {
    mocks.pathname = useLocation().pathname
    mocks.navigate = useNavigate()
    const value = useProjectParams({ viewerRef })
    drawn.push(value.mode)
    // An endless swap would hang the run instead of failing it.
    if (drawn.length > MAX_DRAWS) throw new Error(`mode never settles: ${drawn.slice(0, 6).join(', ')}, ...`)
    return value
  }, {
    wrapper: ({ children }) => <MemoryRouter initialEntries={[`/project/demo${path}`]}>{children}</MemoryRouter>,
  })
  drawn.length = 0
  return { ...hook, drawn }
}

/** The modes drawn, without repeats: `a, a, b, b` is `a, b`. */
const steps = drawn => drawn.filter((mode, i) => mode !== drawn[i - 1])

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('switching mode with the real router and URL listener', () => {
  const VALUES = { width: 25 }
  const shapes = [
    ['no presets at all', undefined],
    ['an empty preset list', []],
    ['presets with no id', [{ values: VALUES }, { values: { width: 40 } }]],
    ['presets with ids', [{ id: 'first', values: VALUES }, { id: 'second', values: { width: 40 } }]],
  ]

  it.each(shapes)('goes to the new mode once and stays there: %s', (_, presets) => {
    const { result, drawn } = open({ presets })
    expect(result.current.mode).toBe('device')

    act(() => { result.current.setMode('lid') })

    expect(result.current.mode).toBe('lid')
    expect(steps(drawn)).toEqual(['lid'])
    expect(JSON.parse(localStorage.getItem('demo-mode'))).toBe('lid')

    drawn.length = 0
    act(() => { result.current.setMode('device') })
    expect(result.current.mode).toBe('device')
    expect(steps(drawn)).toEqual(['device'])
  })

  it.each(shapes)('names the mode in the address, on opening and after a switch: %s', (_, presets) => {
    const suffix = presets?.[0]?.id ? '/first' : ''
    const { result } = open({ presets })
    expect(mocks.pathname).toBe(`/project/demo/device${suffix}`)

    act(() => { result.current.setMode('lid') })
    expect(mocks.pathname).toBe(`/project/demo/lid${suffix}`)
  })

  it.each(shapes)('the Back button returns to the previous mode: %s', (_, presets) => {
    const { result, drawn } = open({ presets })
    act(() => { result.current.setMode('lid') })
    drawn.length = 0

    act(() => { mocks.navigate(-1) })

    expect(result.current.mode).toBe('device')
    // The first draw is the router's own, before the page has followed it.
    expect(steps(drawn)).toEqual(['lid', 'device'])
  })

  it('opens in the mode used last time and still switches from there', () => {
    localStorage.setItem('demo-mode', JSON.stringify('lid'))
    const { result } = open({ presets: undefined })
    expect(result.current.mode).toBe('lid')
    expect(mocks.pathname).toBe('/project/demo/lid')

    act(() => { result.current.setMode('device') })
    expect(result.current.mode).toBe('device')
  })

  it('puts parameters of the mode left behind back to their defaults, and keeps shared ones', () => {
    const { result } = open({ presets: undefined })
    act(() => { result.current.setParams(p => ({ ...p, width: 77, deck_gap: 9 })) })

    act(() => { result.current.setMode('lid') })

    expect(result.current.params).toMatchObject({ width: 77, deck_gap: 2, lid_angle: 30 })
  })

  it('one switch is at most one undo step', () => {
    const { result } = open({ presets: undefined })
    act(() => { result.current.setParams(p => ({ ...p, deck_gap: 9 })) })
    act(() => { result.current.setMode('lid') })

    act(() => { result.current.undoParams() })
    expect(result.current.params.deck_gap).toBe(9)
    act(() => { result.current.undoParams() })
    expect(result.current.params.deck_gap).toBe(2)
    expect(result.current.canUndo).toBe(false)
  })

  it('keeps what the visitor changed when the new mode needs another preset', () => {
    const presets = [
      { id: 'for_device', visible_in_modes: ['device'], values: { width: 10 } },
      { id: 'for_lid', visible_in_modes: ['lid'], values: { width: 15, lid_angle: 45 } },
    ]
    const { result } = open({ presets })
    act(() => { result.current.setParams(p => ({ ...p, width: 77 })) })

    act(() => { result.current.setMode('lid') })

    expect(mocks.pathname).toBe('/project/demo/lid/for_lid')
    expect(result.current.params).toMatchObject({ width: 77, lid_angle: 45 })
  })

  it.each(shapes)('one tap reported twice is one step for Back: %s', (_, presets) => {
    const { result } = open({ presets })
    act(() => { result.current.setMode('lid'); result.current.setMode('lid') })
    expect(result.current.mode).toBe('lid')

    act(() => { mocks.navigate(-1) })
    expect(result.current.mode).toBe('device')

    act(() => { result.current.setMode('lid') })
    expect(result.current.mode).toBe('lid')
  })

  it.each(shapes)('a shared link keeps its values over the first preset: %s', (_, presets) => {
    const shared = `?p=${btoa(JSON.stringify({ width: 88 }))}`
    window.history.replaceState(null, '', `/project/demo/device${shared}`)
    const { result } = open({ presets, path: `/device${shared}` })
    expect(result.current.params.width).toBe(88)
  })

  it('opens a grid mode with its grid preset, not with the defaults', () => {
    const { result } = open({
      params: [{ id: 'cols', type: 'slider', default: 1, visible_in_modes: ['grid'] }],
      more: {
        modes: [{ id: 'unit', parts: [] }, { id: 'grid', parts: [], estimate: { formula: 'grid' } }],
        grid_presets: { default: 'rendering', rendering: { values: { cols: 2 } } },
      },
    })
    act(() => { result.current.setMode('grid') })
    expect(result.current.params.cols).toBe(2)
  })

  it.each([
    ['with an id', { id: 'open_lid' }],
    ['with no id', {}],
  ])('a preset that names another mode goes there once and applies its values: %s', (_, identity) => {
    const presets = [
      { ...(identity.id && { id: 'first' }), values: { width: 25 } },
      { ...identity, mode: 'lid', values: { width: 40, lid_angle: 60 } },
    ]
    const { result, drawn } = open({ presets })
    act(() => { result.current.setParams(p => ({ ...p, deck_gap: 9 })) })
    drawn.length = 0

    act(() => { result.current.handleApplyPreset(presets[1]) })

    expect(result.current.mode).toBe('lid')
    expect(steps(drawn)).toEqual(['lid'])
    expect(result.current.params).toMatchObject({ width: 40, lid_angle: 60, deck_gap: 2 })
  })
})
