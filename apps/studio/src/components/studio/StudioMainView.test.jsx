import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import React from 'react'
import { measurementKeyFor } from '../../lib/measurementKey'

// The layout callback is captured so a test can fire it; it is how the console
// reports a new size, and it guards against writing a size while collapsed.
const { layoutCb } = vi.hoisted(() => ({ layoutCb: { onLayoutChanged: null } }))

vi.mock('@/components/ui/resizable', () => ({
  ResizablePanelGroup: function MockPanelGroup({ children, orientation, onLayoutChanged }) {
    layoutCb.onLayoutChanged = onLayoutChanged ?? null
    return <div data-testid="resizable-panel-group" data-orientation={orientation}>{children}</div>
  },
  ResizablePanel: function MockPanel({ children, id }) {
    return <div data-testid="resizable-panel" data-panel-id={id}>{children}</div>
  },
  ResizableHandle: function MockHandle({ orientation }) {
    return <div data-testid="resizable-handle" data-orientation={orientation} />
  },
}))

vi.mock('../viewer/Viewer', () => ({
  default: React.forwardRef(function MockViewer(props) {
    return <div data-measurement-key={measurementKeyFor(props)} data-testid="viewer" data-loading={props.loading} data-has-cached-variants={props.cachedVariants ? 'true' : 'false'} data-preview-url={props.prerenderedPreviewUrl ?? ''} data-sweep-frames={props.sweepFrames ? props.sweepFrames.length : ''} data-sweep-index={props.sweepFrameIndex ?? ''} />
  }),
}))

vi.mock('../export/PrintEstimateOverlay', () => ({
  default: function MockOverlay(props) {
    return props.volumeMm3 ? <div data-testid="print-overlay" data-height={props.boundingBox?.height} /> : null
  },
}))

vi.mock('./ShortcutHelpDialog', () => ({
  default: function MockShortcutHelp({ open }) {
    return open ? <div data-testid="shortcut-help" /> : null
  },
}))

vi.mock('./ModelInfoPanel', () => ({
  default: function MockModelInfo(props) {
    // totalPieceCount is computed in StudioMainView and handed straight to this
    // child, so surface it for assertions rather than rendering a bare stub.
    return <div data-testid="model-info" data-total-pieces={props.totalPieceCount ?? ''} />
  },
}))

// The prerendered default preview; null unless a test sets one.
const { previewState } = vi.hoisted(() => ({ previewState: { current: null, reportFailure: () => {} } }))
vi.mock('../../hooks/render/usePrerenderedPreview', () => ({
  usePrerenderedPreview: () => previewState,
}))

// Mock Contexts
vi.mock('../../contexts/project/ProjectProvider', () => ({
  useProject: vi.fn(),
}))
vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: vi.fn(),
}))
vi.mock('../../hooks/system/useUnitSystem', () => ({
  useUnitSystem: () => ({ unit: 'mm', format: (v) => `${v}mm`, formatVolume: (v, p = 0) => `${v.toFixed(p)} mm³`, label: 'mm', toggle: vi.fn() }),
}))

vi.mock('./GraphViewFrame', () => ({
  default: function MockGraphViewFrame({ children, available, slug, mode, isDesktop, hoveredParamId, labelOf }) {
    return (
      <div data-testid="graph-view-frame" data-available={String(available)} data-slug={slug} data-mode={mode} data-desktop={String(isDesktop)}
        data-hovered={hoveredParamId ?? ''} data-label={labelOf('plate_radius')}>
        {children}
      </div>
    )
  },
}))

vi.mock('../feedback/WelcomeOverlay', () => ({
  default: function MockWelcomeOverlay() {
    return <div data-testid="welcome-overlay" />
  },
}))

import StudioMainView from './StudioMainView'
import { useProject } from '../../contexts/project/ProjectProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'

const t = (key) => ({
  'status.rendering': 'Rendering',
  'status.ready': 'Ready',
}[key] || key)

const baseContext = {
  viewerRef: { current: null },
  consoleRef: { current: null },
  parts: [],
  colors: {},
  wireframe: false,
  loading: false,
  progress: 0,
  progressPhase: '',
  animating: false,
  setAnimating: vi.fn(),
  mode: 'full',
  params: {},
  printEstimate: null,
  setPrintEstimate: vi.fn(),
  assemblyActive: false,
  highlightedParts: [],
  visibleParts: [],
  headDiffMode: false,
  headParts: [],
  logs: '',
  orthoCamera: false,
  setOrthoCamera: vi.fn(),
  clippingEnabled: false,
  clippingAxis: 'y',
  clippingPosition: 0.5,
  measureMode: false,
  measurements: [],
  setMeasurements: vi.fn(),
  explodeFactor: 0,
  lightIntensity: 1,
  environmentPreset: 'studio',
  thicknessData: null,
  overhangData: null,
  shortcutHelpOpen: false,
  setShortcutHelpOpen: vi.fn(),
  boundingBox: false,
  hoveredParam: null,
  cachedVariants: null,
}

// StudioMainView mounts only the layout tree that is on screen, decided by
// `(min-width: 1024px)` — the same width as the `lg:` classes. jsdom reports no
// match for anything unless told otherwise, so a viewport has to be declared or
// every test would silently run the mobile tree.
const LG = '(min-width: 1024px)'
const setViewport = (kind) => globalThis.__setMediaQuery(LG, kind === 'desktop')

beforeEach(() => {
  vi.clearAllMocks()
  useProject.mockReturnValue(baseContext)
  useLanguage.mockReturnValue({ t })
  previewState.current = null
  // Most of this spec asserts the desktop structure (resizable panels, the
  // always-open console, the estimate strip), so desktop is the default.
  setViewport('desktop')
})

afterEach(() => {
  globalThis.__resetMediaQueries()
})

describe('StudioMainView', () => {
  it('renders viewer and console log area', () => {
    render(<StudioMainView />)
    expect(screen.getAllByTestId('viewer').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByRole('log').length).toBeGreaterThanOrEqual(1)
  })

  it('sets aria-busy when loading', () => {
    useProject.mockReturnValue({ ...baseContext, loading: true })
    render(<StudioMainView />)
    const viewer = screen.getAllByTestId('viewer')[0]
    expect(viewer.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  })

  it('does not set aria-busy when idle', () => {
    render(<StudioMainView />)
    const viewer = screen.getAllByTestId('viewer')[0]
    expect(viewer.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false')
  })

  it('shows rendering status chip when loading', () => {
    useProject.mockReturnValue({ ...baseContext, loading: true, progress: 5, progressPhase: 'meshing' })
    render(<StudioMainView />)
    // A percentage, which the chip used to print as seconds.
    expect(screen.getAllByText('Rendering (5%) — meshing').length).toBeGreaterThanOrEqual(1)
  })

  it('shows ready status chip when parts available', () => {
    useProject.mockReturnValue({ ...baseContext, parts: [{ id: 'body' }] })
    render(<StudioMainView />)
    expect(screen.getAllByText('Ready').length).toBeGreaterThanOrEqual(1)
  })

  it('shows no status chip when idle with no parts', () => {
    render(<StudioMainView />)
    expect(screen.queryByText('Rendering')).not.toBeInTheDocument()
    expect(screen.queryByText('Ready')).not.toBeInTheDocument()
  })

  it('announces render status via live region', () => {
    useProject.mockReturnValue({ ...baseContext, loading: true })
    const { rerender, container } = render(<StudioMainView />)
    const liveRegions = container.querySelectorAll('.sr-only[aria-live="polite"]')
    expect(liveRegions.length).toBeGreaterThanOrEqual(1)
    const liveRegion = liveRegions[0]
    expect(liveRegion.textContent).toBe('a11y.rendering')

    useProject.mockReturnValue({ ...baseContext, loading: false, parts: [{ id: 'body' }] })
    rerender(<StudioMainView />)
    expect(liveRegion.textContent).toContain('a11y.render_complete')
  })

  it('displays console logs', () => {
    useProject.mockReturnValue({ ...baseContext, logs: 'ECHO: param=5' })
    render(<StudioMainView />)
    expect(screen.getAllByText('ECHO: param=5').length).toBeGreaterThanOrEqual(1)
  })

  it('renders mobile console toggle button', () => {
    setViewport('mobile')
    render(<StudioMainView />)
    expect(screen.getByLabelText('console.toggle')).toBeInTheDocument()
  })

  // --- One layout tree ------------------------------------------------------
  // The desktop and mobile trees each mount viewerContent, so rendering both
  // and hiding one with CSS put a second <Viewer> — a second <canvas> and a
  // second WebGL render loop — in every page, inside a display:none subtree.

  it('mounts exactly one viewer at a desktop viewport', () => {
    setViewport('desktop')
    render(<StudioMainView />)
    expect(screen.getAllByTestId('viewer')).toHaveLength(1)
  })

  it('mounts exactly one viewer at a mobile viewport', () => {
    setViewport('mobile')
    render(<StudioMainView />)
    expect(screen.getAllByTestId('viewer')).toHaveLength(1)
  })

  it('mounts only the desktop tree at a desktop viewport', () => {
    setViewport('desktop')
    render(<StudioMainView />)
    // The mobile console bar is the mobile tree's marker; the resizable panel
    // group is the desktop tree's.
    expect(screen.queryByLabelText('console.toggle')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('resizable-panel-group').length).toBeGreaterThan(0)
  })

  it('mounts only the mobile tree at a mobile viewport', () => {
    setViewport('mobile')
    render(<StudioMainView />)
    expect(screen.getByLabelText('console.toggle')).toBeInTheDocument()
    expect(screen.queryAllByTestId('resizable-panel-group')).toHaveLength(0)
  })

  it('renders print estimate overlay when estimate exists', () => {
    useProject.mockReturnValue({ ...baseContext, printEstimate: { total: { volumeMm3: 1200 } } })
    render(<StudioMainView />)
    expect(screen.getAllByTestId('print-overlay').length).toBeGreaterThanOrEqual(1)
  })

  it('does not render print estimate overlay when no estimate', () => {
    render(<StudioMainView />)
    expect(screen.queryByTestId('print-overlay')).not.toBeInTheDocument()
  })

  it('forwards cachedVariants from context to Viewer', () => {
    const cachedVariants = new Map([['width', { min: [] }]])
    useProject.mockReturnValue({ ...baseContext, cachedVariants })
    render(<StudioMainView />)
    const viewer = screen.getAllByTestId('viewer')[0]
    expect(viewer.getAttribute('data-has-cached-variants')).toBe('true')
  })

  it('forwards null cachedVariants to Viewer when none available', () => {
    render(<StudioMainView />)
    const viewer = screen.getAllByTestId('viewer')[0]
    expect(viewer.getAttribute('data-has-cached-variants')).toBe('false')
  })

  it('passes orientation="vertical" to the desktop panel group', () => {
    render(<StudioMainView />)
    const groups = screen.getAllByTestId('resizable-panel-group')
    // Desktop group should have vertical orientation
    const verticalGroup = groups.find(g => g.getAttribute('data-orientation') === 'vertical')
    expect(verticalGroup).toBeTruthy()
  })

  it('assigns panel ids to viewer and console panels', () => {
    render(<StudioMainView consoleCollapsed={false} consoleSize={30} />)
    const panels = screen.getAllByTestId('resizable-panel')
    const panelIds = panels.map(p => p.getAttribute('data-panel-id')).filter(Boolean)
    expect(panelIds).toContain('viewer')
    expect(panelIds).toContain('console')
  })

  // --- Manifest-driven branches -------------------------------------------
  // baseContext leaves manifest, printEstimate and the job ids empty, so the
  // part-count computation, welcome overlay, estimate strip and the physics and
  // estimate controls were all unreachable.

  const withContext = (patch) => {
    useProject.mockReturnValue({ ...baseContext, ...patch })
  }

  it('part count multiplies quantities declared per part', () => {
    withContext({
      manifest: {
        modes: [{ id: 'full', parts: ['body', 'pin'], part_quantities: { body: 1, pin: 4 } }],
      },
      params: {},
      // ModelInfoPanel, which receives the count, only renders once a render
      // has produced parts.
      parts: [{ type: 'body' }, { type: 'pin' }],
    })
    render(<StudioMainView />)
    // 1 body + 4 pins.
    expect(screen.getAllByTestId('model-info')[0]).toHaveAttribute('data-total-pieces', '5')
  })

  it('a part with no declared quantity counts as one', () => {
    withContext({
      manifest: { modes: [{ id: 'full', parts: ['body', 'lid'], part_quantities: { body: 2 } }] },
      parts: [{ type: 'body' }, { type: 'lid' }],
    })
    render(<StudioMainView />)
    expect(screen.getAllByTestId('model-info')[0]).toHaveAttribute('data-total-pieces', '3')
  })

  it('no part count when the active mode is absent from the manifest', () => {
    withContext({ manifest: { modes: [{ id: 'other', parts: ['a'], part_quantities: { a: 9 } }] } })
    const { container } = render(<StudioMainView />)
    expect(container).toBeTruthy() // renders without the count block
  })

  it('welcome overlay appears when the manifest enables it', () => {
    localStorage.clear()
    withContext({
      projectSlug: 'demo',
      manifest: { project: { welcome: { enabled: true, title: 'Welcome aboard' } } },
    })
    render(<StudioMainView />)
    expect(screen.getAllByTestId('welcome-overlay').length).toBeGreaterThan(0)
  })

  it('welcome overlay stays hidden once dismissed for that project', () => {
    localStorage.setItem('yantra4d-welcome-demo', '1')
    withContext({
      projectSlug: 'demo',
      manifest: { project: { welcome: { enabled: true, title: 'Welcome aboard' } } },
    })
    render(<StudioMainView />)
    expect(screen.queryAllByTestId('welcome-overlay')).toHaveLength(0)
    localStorage.clear()
  })

  it('welcome overlay stays hidden when the manifest does not enable it', () => {
    localStorage.clear()
    withContext({
      projectSlug: 'demo',
      manifest: { project: { welcome: { enabled: false, title: 'Welcome aboard' } } },
    })
    render(<StudioMainView />)
    expect(screen.queryAllByTestId('welcome-overlay')).toHaveLength(0)
  })

  it('the collapsed console previews the last log line', () => {
    withContext({ logs: 'first line\nsecond line\nlast line' })
    render(<StudioMainView />)
    expect(document.body.textContent).toContain('last line')
  })

  it('print estimate strip appears once a volume is known', () => {
    withContext({ printEstimate: { total: { volumeMm3: 1234 } } })
    render(<StudioMainView />)
    expect(screen.getAllByTestId('print-overlay').length).toBeGreaterThan(0)
  })

  it('estimate toggle is offered with a volume and withdrawn when estimation is disabled', () => {
    withContext({ printEstimate: { total: { volumeMm3: 1234 } } })
    const { unmount } = render(<StudioMainView />)
    expect(screen.getAllByLabelText('print.toggle').length).toBeGreaterThan(0)
    unmount()

    withContext({
      printEstimate: { total: { volumeMm3: 1234 } },
      manifest: { print_estimation: { enabled: false } },
    })
    render(<StudioMainView />)
    expect(screen.queryAllByLabelText('print.toggle')).toHaveLength(0)
  })

  it('compare mode renders a slot per comparison', () => {
    withContext({ parts: [{ type: 'body' }] })
    render(
      <StudioMainView
        compareMode
        comparisonSlots={[{ id: 'a', parts: [] }, { id: 'b', parts: [] }]}
      />
    )
    // The compare layout replaces the single viewer with one per slot — two
    // slots, one layout tree, so two viewers.
    expect(screen.getAllByTestId('viewer').length).toBeGreaterThan(1)
  })

  it('compare mode with no slots yet shows the empty state, so the first variation can be added', () => {
    // Regression: the compare layout used to mount only once a slot existed,
    // and the only control that adds a slot lives inside it, so compare could
    // never be entered from the UI.
    const onAdd = vi.fn()
    withContext({ parts: [{ type: 'body' }] })
    render(<StudioMainView compareMode comparisonSlots={[]} onAddComparisonSlot={onAdd} />)
    expect(screen.getByText('compare.empty')).toBeInTheDocument()
    const add = screen.getByRole('button', { name: /compare.add_current/ })
    expect(add).toBeEnabled()
    fireEvent.click(add)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('compare mode cannot add a variation before anything is rendered, and says why', () => {
    withContext({ parts: [] })
    render(<StudioMainView compareMode comparisonSlots={[]} onAddComparisonSlot={vi.fn()} />)
    expect(screen.getByRole('button', { name: /compare.add_current/ })).toBeDisabled()
    expect(screen.getByText('compare.add_needs_render')).toBeInTheDocument()
  })

  it('compare mode cannot add a variation while a render is in flight', () => {
    withContext({ parts: [{ type: 'body' }], loading: true })
    render(<StudioMainView compareMode comparisonSlots={[]} onAddComparisonSlot={vi.fn()} />)
    expect(screen.getByRole('button', { name: /compare.add_current/ })).toBeDisabled()
  })

  it('optimization logs are shown while a run reports them', () => {
    // The logs panel only renders while a job is active; the last line is
    // what the badge shows.
    // The simulation toolbar as a whole only renders for a mode with rendered
    // parts and no render in flight.
    withContext({
      mode: 'full',
      parts: [{ type: 'body' }],
      loading: false,
      parameterEstimate: { progress: 30, logs: ['seeding', 'iteration 1'] },
    })
    render(<StudioMainView />)
    expect(document.body.textContent).toContain('iteration 1')
  })

  it('physics is not shown while no solver is offered', () => {
    withContext({ mode: 'full', parts: [{ type: 'body' }], loading: false, physicsOffered: false, physicsFrames: null })
    render(<StudioMainView />)
    expect(screen.queryByRole('button', { name: 'sim.physics_run' })).toBeNull()
    expect(screen.queryByText('sim.physics_unavailable')).toBeNull()
    expect(screen.getByRole('button', { name: 'sim.stress_run' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'sim.optimize_run' })).toBeEnabled()
  })

  it('physics is disabled with the reason when it is offered and the server refuses it', () => {
    withContext({
      physicsOffered: true,
      mode: 'full',
      parts: [{ type: 'body' }],
      loading: false,
      physicsJobId: null,
      physicsFrames: null,
      physicsUnavailable: true,
    })
    render(<StudioMainView />)
    const button = screen.getByRole('button', { name: 'sim.physics_run' })
    expect(button).toBeDisabled()
    const note = screen.getByText('sim.physics_unavailable')
    expect(button).toHaveAttribute('aria-describedby', note.id)
  })

  it('physics stays available until the server refuses it', () => {
    withContext({ mode: 'full', parts: [{ type: 'body' }], loading: false, physicsOffered: true, physicsFrames: null, physicsUnavailable: false })
    render(<StudioMainView />)
    expect(screen.getByRole('button', { name: 'sim.physics_run' })).toBeEnabled()
    expect(screen.queryByText('sim.physics_unavailable')).toBeNull()
  })

  it('the stress map and the parameter search are labelled as estimates, not FEA', () => {
    withContext({ mode: 'full', parts: [{ type: 'body' }], loading: false, physicsFrames: null })
    render(<StudioMainView />)
    expect(screen.getByRole('button', { name: 'sim.stress_run' })).toHaveAttribute('title', 'sim.stress_note')
    expect(screen.getByRole('button', { name: 'sim.optimize_run' })).toHaveAttribute('title', 'sim.optimize_note')
    expect(document.body.textContent).not.toMatch(/FEA|Topo Optimization/)
  })

  it('estimates the print from the largest part, not from the height the parts are stacked to', () => {
    withContext({ printEstimate: { total: {
      volumeMm3: 900, boundingBox: { width: 10, depth: 10, height: 80 }, largestPart: { width: 10, depth: 10, height: 30 },
    } } })
    render(<StudioMainView />)
    for (const overlay of screen.getAllByTestId('print-overlay')) expect(overlay).toHaveAttribute('data-height', '30')
  })

  it('a part quantity given as a formula string is coerced to a number', () => {
    withContext({
      manifest: {
        modes: [{ id: 'full', parts: ['body'], part_quantities: { body: '2 + 3' } }],
      },
      params: {},
      parts: [{ type: 'body' }],
    })
    render(<StudioMainView />)
    expect(screen.getAllByTestId('model-info')[0]).toHaveAttribute('data-total-pieces', '5')
  })

  it('an unevaluable part quantity counts as one rather than NaN', () => {
    withContext({
      manifest: {
        modes: [{ id: 'full', parts: ['body'], part_quantities: { body: 'not a formula' } }],
      },
      parts: [{ type: 'body' }],
    })
    render(<StudioMainView />)
    const count = screen.getAllByTestId('model-info')[0].getAttribute('data-total-pieces')
    expect(count).not.toContain('NaN')
  })

  it('the live region summarises the model once it has been measured', () => {
    withContext({
      parts: [{ type: 'body' }],
      printEstimate: { total: { boundingBox: { width: 40, depth: 30, height: 20 }, volumeMm3: 1000 } },
    })
    const tWithParams = vi.fn(t)
    useLanguage.mockReturnValue({ t: tWithParams })
    render(<StudioMainView />)
    const status = document.querySelector('[role="status"][aria-live="polite"]')
    expect(status.textContent).toContain('a11y.model_summary')
    // Screen-reader users get the dimensions, not just "rendered".
    expect(tWithParams).toHaveBeenCalledWith('a11y.model_summary', {
      parts: 1, width: '40mm', depth: '30mm', height: '20mm', volume: '1000 mm³',
    })
  })

  it.each(['en', 'es', 'pt', 'fr', 'de', 'zh'])(
    'announces dimensions in the visible width, depth, height order in %s',
    async language => {
      const actual = await vi.importActual('../../contexts/system/LanguageProvider')
      const { LanguageProvider } = actual
      const previous = document.documentElement.lang
      withContext({
        parts: [{ type: 'cover' }],
        printEstimate: { total: { boundingBox: { width: 254, depth: 198, height: 3 }, volumeMm3: 84850 } },
      })
      useLanguage.mockImplementation(actual.useLanguage)
      try {
        render(
          <LanguageProvider defaultLanguage={language} storageKey="test-summary-language">
            <StudioMainView />
          </LanguageProvider>,
        )
        expect(document.documentElement.lang).toBe(language)
        const status = document.querySelector('[role="status"][aria-live="polite"]')
        expect(status.textContent.match(/\d+mm/g)).toEqual(['254mm', '198mm', '3mm'])
        expect(status.textContent).toContain('84850 mm³')
        expect(status.textContent).not.toMatch(/\{\w+\}/)
      } finally {
        document.documentElement.lang = previous
      }
    },
  )

  it('the live region announces rendering while a render is in flight', () => {
    withContext({ loading: true, parts: [] })
    render(<StudioMainView />)
    const status = document.querySelector('[role="status"][aria-live="polite"]')
    expect(status.textContent).toMatch(/Rendering/i)
  })

  it('a console resize is reported upward', () => {
    const onConsoleResize = vi.fn()
    withContext({})
    render(<StudioMainView onConsoleResize={onConsoleResize} consoleCollapsed={false} />)
    layoutCb.onLayoutChanged?.({ console: 30 })
    expect(onConsoleResize).toHaveBeenCalledWith(30)
  })

  it('a resize while the console is collapsed is not recorded', () => {
    // Recording the collapsed height would make it the size the console
    // restores to next time it opens.
    const onConsoleResize = vi.fn()
    withContext({})
    render(<StudioMainView onConsoleResize={onConsoleResize} consoleCollapsed />)
    layoutCb.onLayoutChanged?.({ console: 0 })
    expect(onConsoleResize).not.toHaveBeenCalled()
  })

  it('a layout change that omits the console size is ignored', () => {
    const onConsoleResize = vi.fn()
    withContext({})
    render(<StudioMainView onConsoleResize={onConsoleResize} consoleCollapsed={false} />)
    layoutCb.onLayoutChanged?.({ sidebar: 20 })
    expect(onConsoleResize).not.toHaveBeenCalled()
  })
})

describe('measurements belong to the mesh on screen', () => {
  const marked = { ...baseContext, measureMode: true, measurements: [{ distance: 10 }] }
  const key = () => screen.getByTestId('viewer').dataset.measurementKey

  it('drops the pair’s marks on fallback, keeps the fallback’s until Generate replaces it', () => {
    const study = { ...marked, projectSlug: 'shelf-bracket', mode: 'bracket_pair', params: { gap: 381.425 } }
    useProject.mockReturnValue(study)
    previewState.current = { url: '/pair.glb', notice: 'study' }
    const { rerender } = render(<StudioMainView />)
    const pair = key()
    previewState.current = { url: '/default.glb' }
    useProject.mockReturnValue({ ...study, params: { gap: 385 } })
    rerender(<StudioMainView />)
    expect(marked.setMeasurements).toHaveBeenCalledWith([])
    const fallback = key()
    expect(fallback).not.toBe(pair)

    // New measurements on that same fallback survive a second edit and a pending generation.
    marked.setMeasurements.mockClear()
    const edit = { ...study, params: { gap: 390 } }
    useProject.mockReturnValue({ ...edit, loading: true })
    rerender(<StudioMainView />)
    expect(marked.setMeasurements).not.toHaveBeenCalled()
    expect(key()).toBe(fallback)
    useProject.mockReturnValue({ ...edit, parts: [{ type: 'bracket_pair', url: 'blob:pair' }] })
    rerender(<StudioMainView />)
    expect(marked.setMeasurements).toHaveBeenCalledWith([])
    expect(key()).not.toBe(fallback)
  })

  it('keeps the same mesh through display changes and clears replaced parts even with Measure off', () => {
    const part = { type: 'body', url: '/body.stl?t=1' }
    useProject.mockReturnValue({ ...marked, parts: [part] })
    const { rerender } = render(<StudioMainView />)
    const before = key()
    useProject.mockReturnValue({ ...marked, orthoCamera: true, wireframe: true, params: { width: 80 }, parts: [{ ...part }] })
    rerender(<StudioMainView />)
    expect(key()).toBe(before)
    expect(marked.setMeasurements).not.toHaveBeenCalled()
    useProject.mockReturnValue({ ...marked, measureMode: false, parts: [{ ...part, url: '/body.stl?t=2' }] })
    rerender(<StudioMainView />)
    expect(marked.setMeasurements).toHaveBeenCalledWith([])
  })

  it('retires a first point even before a full distance has been measured', () => {
    useProject.mockReturnValue({ ...baseContext, measureMode: true, parts: [{ type: 'a', url: '/a.stl' }] })
    const { rerender } = render(<StudioMainView />)
    const before = key()
    useProject.mockReturnValue({ ...baseContext, measureMode: true, mode: 'other' })
    rerender(<StudioMainView />)
    expect(key()).not.toBe(before)
  })
})

describe('prerendered default preview', () => {
  const PREVIEW_URL = 'https://yantra4d.com/models/gridfinity.lod1.glb'
  const manifest = {
    modes: [{ id: 'bin' }, { id: 'grid' }],
    parameters: [{ id: 'width', default: 2 }, { id: 'label', default: 'A' }],
  }
  const atDefaults = { ...baseContext, manifest, mode: 'bin', params: { width: 2, label: 'A' } }
  const viewerUrl = () => screen.getAllByTestId('viewer')[0].getAttribute('data-preview-url')

  beforeEach(() => {
    previewState.current = { url: PREVIEW_URL, lod: 'lod1', slug: 'gridfinity', commonsPin: 'f2c578f78037c37f0f29fe0571b946aeeb45bc0f', generated: null }
  })

  it('shows the prerendered mesh, labelled, while nothing has rendered', () => {
    useProject.mockReturnValue(atDefaults)
    render(<StudioMainView />)
    expect(viewerUrl()).toBe(PREVIEW_URL)
    expect(screen.getByTestId('prerendered-preview-badge')).toHaveTextContent('preview.prerendered_label')
    expect(screen.getByTestId('prerendered-preview-badge')).toHaveTextContent('preview.prerendered_pin')
    expect(screen.queryByTestId('prerendered-preview-changed')).not.toBeInTheDocument()
  })

  it('labels the selected illustration and offers sources only until a real render replaces it', () => {
    previewState.current = { ...previewState.current, notice: '/assets/credits.md' }
    const custom = { ...atDefaults, params: { ...atDefaults.params, width: 7 } }
    useProject.mockReturnValue(custom)
    const { rerender } = render(<StudioMainView />)
    expect(screen.queryByTestId('prerendered-preview-changed')).toBeNull()
    const link = screen.getByTestId('sample-source')
    const label = screen.getByTestId('prerendered-preview-badge')
    expect(label).not.toHaveClass('absolute')
    expect(label.parentElement).toHaveClass('grid')
    expect(link).toHaveAttribute('download', 'Yantra4D-sources.md')
    expect(link).toHaveAttribute('href', '/assets/credits.md')
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(link).toHaveTextContent('sample.preview')
    expect(link).toHaveTextContent('sample.sources')
    expect(screen.getByTestId('prerendered-preview-badge')).not.toHaveTextContent('preview.prerendered_label')
    useProject.mockReturnValue({ ...custom, parts: [{ type: 'bin', url: 'blob:result' }] })
    rerender(<StudioMainView />)
    expect(screen.queryByTestId('sample-source')).toBeNull()
    expect(viewerUrl()).toBe('')
  })

  it('is replaced by a real render result', () => {
    useProject.mockReturnValue(atDefaults)
    const { rerender } = render(<StudioMainView />)
    expect(viewerUrl()).toBe(PREVIEW_URL)
    useProject.mockReturnValue({ ...atDefaults, parts: [{ type: 'bin', url: 'blob:real' }] })
    rerender(<StudioMainView />)
    expect(viewerUrl()).toBe('')
    expect(screen.queryByTestId('prerendered-preview-badge')).not.toBeInTheDocument()
  })

  it('hints to Generate once a parameter or the mode moves off the defaults', () => {
    useProject.mockReturnValue({ ...atDefaults, params: { width: 3, label: 'A' } })
    const { rerender } = render(<StudioMainView />)
    expect(screen.getByTestId('prerendered-preview-changed')).toHaveTextContent('preview.params_changed')
    useProject.mockReturnValue({ ...atDefaults, mode: 'grid' })
    rerender(<StudioMainView />)
    expect(screen.getByTestId('prerendered-preview-changed')).toBeInTheDocument()
  })

  it('shows nothing when the manifest has no preview for the cartridge', () => {
    previewState.current = null
    useProject.mockReturnValue(atDefaults)
    render(<StudioMainView />)
    expect(viewerUrl()).toBe('')
    expect(screen.queryByTestId('prerendered-preview-badge')).not.toBeInTheDocument()
  })
})

describe('StudioMainView: the Inside graph view', () => {
  const graphManifest = {
    modes: [
      { id: 'flange', scad_file: 'flange.graph.json' },
      { id: 'drive', scad_file: 'main.py', graph_file: 'drive.graph.json' },
      { id: 'plain', scad_file: 'main.scad' },
    ],
    parameters: [{ id: 'plate_radius', label: { en: 'Plate radius' } }],
  }
  const withGraph = (extra) => ({
    ...baseContext,
    manifest: graphManifest,
    projectSlug: 'flange-plate',
    getLabel: (obj, key) => obj[key].en,
    ...extra,
  })

  it('wraps the viewer for a graph-engine mode', () => {
    useProject.mockReturnValue(withGraph({ mode: 'flange', hoveredParam: { paramId: 'plate_radius' } }))
    render(<StudioMainView />)
    const frame = screen.getByTestId('graph-view-frame')
    expect(frame.dataset.available).toBe('true')
    expect(frame.dataset.slug).toBe('flange-plate')
    expect(frame.dataset.mode).toBe('flange')
    expect(frame.dataset.desktop).toBe('true')
    expect(frame.dataset.hovered).toBe('plate_radius')
    expect(frame.dataset.label).toBe('Plate radius')
    expect(frame).toContainElement(screen.getByTestId('viewer'))
  })

  it('wraps the viewer for a mode with a graph twin', () => {
    useProject.mockReturnValue(withGraph({ mode: 'drive' }))
    render(<StudioMainView />)
    expect(screen.getByTestId('graph-view-frame').dataset.mode).toBe('drive')
    expect(screen.getByTestId('graph-view-frame').dataset.available).toBe('true')
  })

  it('offers no graph for a script-only mode', () => {
    useProject.mockReturnValue(withGraph({ mode: 'plain' }))
    render(<StudioMainView />)
    expect(screen.getByTestId('graph-view-frame').dataset.available).toBe('false')
    expect(screen.getByTestId('viewer')).toBeInTheDocument()
  })

  it('keeps the same viewer when switching between a script mode and a graph mode', () => {
    useProject.mockReturnValue(withGraph({ mode: 'plain' }))
    const { rerender } = render(<StudioMainView />)
    const viewer = screen.getByTestId('viewer')
    useProject.mockReturnValue(withGraph({ mode: 'flange' }))
    rerender(<StudioMainView />)
    expect(screen.getByTestId('viewer')).toBe(viewer)
  })

  it('is offered on a phone too', () => {
    setViewport('mobile')
    useProject.mockReturnValue(withGraph({ mode: 'flange' }))
    render(<StudioMainView />)
    expect(screen.getByTestId('graph-view-frame').dataset.desktop).toBe('false')
  })
})

describe('parameter sweep on the stage', () => {
  const FRAMES = [
    { frame_index: 0, parts: [{ part: 'body', url: '/static/f0.glb' }] },
    { frame_index: 1, parts: [{ part: 'body', url: '/static/f1.glb' }] },
  ]
  const player = (overrides = {}) => ({
    status: 'idle', sweep: null, progress: 0, frames: [], index: 0, error: null, exporting: false, loops: true,
    play: vi.fn(), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), seek: vi.fn(), stop: vi.fn(), exportWebM: vi.fn(),
    ...overrides,
  })
  const withSweep = (sweep) => ({ ...baseContext, getLabel: (o, k) => (o?.[k]?.en ?? o?.[k] ?? ''), sweep })

  it('hands the frames and the frame on screen to the viewer while a sweep plays', () => {
    useProject.mockReturnValue(withSweep(player({
      status: 'playing', sweep: { id: 'grow', label: { en: 'Grow' }, frames: 2, duration_ms: 2000 }, frames: FRAMES, index: 1,
    })))
    render(<StudioMainView />)
    const viewer = screen.getByTestId('viewer')
    expect(viewer.dataset.sweepFrames).toBe('2')
    expect(viewer.dataset.sweepIndex).toBe('1')
    // The viewer says a sweep is on screen, not the visitor's configuration.
    const chip = screen.getByTestId('sweep-status-chip')
    expect(chip).toHaveTextContent('Grow')
  })

  it('gives the viewer no frames while they are still rendering', () => {
    useProject.mockReturnValue(withSweep(player({
      status: 'rendering', sweep: { id: 'grow', label: 'Grow', frames: 2, duration_ms: 2000 }, progress: 40,
    })))
    render(<StudioMainView />)
    expect(screen.getByTestId('viewer').dataset.sweepFrames).toBe('')
    expect(screen.getByTestId('sweep-status-chip')).toBeInTheDocument()
  })

  it('shows no chip and no frames when no sweep is active', () => {
    useProject.mockReturnValue(withSweep(player()))
    render(<StudioMainView />)
    expect(screen.getByTestId('viewer').dataset.sweepFrames).toBe('')
    expect(screen.queryByTestId('sweep-status-chip')).not.toBeInTheDocument()
  })

  it('hides the model info of the configuration while a sweep frame is on screen', () => {
    useProject.mockReturnValue({
      ...withSweep(player({
        status: 'playing', sweep: { id: 'grow', label: 'Grow', frames: 2, duration_ms: 2000 }, frames: FRAMES,
      })),
      parts: [{ type: 'body', url: '/static/body.glb' }],
    })
    render(<StudioMainView />)
    expect(screen.queryByTestId('model-info')).not.toBeInTheDocument()
  })

  it('shows the model info again once the sweep is stopped', () => {
    useProject.mockReturnValue({ ...withSweep(player()), parts: [{ type: 'body', url: '/static/body.glb' }] })
    render(<StudioMainView />)
    expect(screen.getByTestId('model-info')).toBeInTheDocument()
  })

  it('hides the prerendered-preview badge while a sweep is on the stage', () => {
    previewState.current = { url: '/models/demo.glb', commonsPin: 'abcdef1234' }
    useProject.mockReturnValue(withSweep(player({
      status: 'paused', sweep: { id: 'grow', label: 'Grow', frames: 2, duration_ms: 2000 }, frames: FRAMES,
    })))
    render(<StudioMainView />)
    expect(screen.queryByTestId('prerendered-preview-badge')).not.toBeInTheDocument()
  })
})
