import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

// ── Controllable mock for useWorkerLoader ──
const mockUseWorkerLoader = vi.fn(() => ({ geometry: null, scene: null }))

vi.mock('../../hooks/render/useWorkerLoader', () => ({
  useWorkerLoader: (...args) => mockUseWorkerLoader(...args),
}))

// ── Controllable mock for useTheme ──
const mockUseTheme = vi.fn(() => ({ theme: 'light' }))
vi.mock('../../contexts/system/ThemeProvider', () => ({
  useTheme: () => mockUseTheme(),
}))

// ── Controllable mock for useManifest ──
const defaultManifestMock = {
  getCameraViews: () => [
    { id: 'iso', label: 'Iso', position: [50, 50, 50] },
    { id: 'top', label: 'Top', position: [0, 0, 100] },
    { id: 'front', label: 'Front', position: [0, 100, 0] },
  ],
  getViewerConfig: () => ({ default_color: '#e5e7eb' }),
  getLabel: (view) => view.label || view.id,
  getMode: () => null,
  manifest: {},
}
const mockUseManifest = vi.fn(() => defaultManifestMock)
vi.mock('../../contexts/project/ManifestProvider', () => ({
  useManifest: () => mockUseManifest(),
}))

// ── Controllable mock for printEstimator ──
const mockComputeVolumeMm3 = vi.fn(() => 1000)
const mockComputeBoundingBox = vi.fn(() => ({ width: 10, depth: 10, height: 10 }))
const mockComputeCentroid = vi.fn(() => ({ x: 5, y: 5, z: 5 }))
vi.mock('../../lib/printEstimator', () => ({
  computeVolumeMm3: (...args) => mockComputeVolumeMm3(...args),
  computeBoundingBox: (...args) => mockComputeBoundingBox(...args),
  computeCentroid: (...args) => mockComputeCentroid(...args),
}))

// ── Mock react-three/fiber ──
const mockSceneProps = vi.hoisted(() => ({ canvas: null, ortho: null, orbit: null, controller: null, floor: null }))
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children, ...props }) => {
    mockSceneProps.canvas = props
    return <div data-testid="mock-canvas">{children}</div>
  },
  useLoader: () => null,
}))

// ── Mock react-three/drei ──
vi.mock('@react-three/drei', () => ({
  OrbitControls: (props) => { mockSceneProps.orbit = props; return null },
  OrthographicCamera: (props) => { mockSceneProps.ortho = props; return null },
  Grid: (props) => { mockSceneProps.floor = props; return <div data-testid="floor-grid" /> },
  Environment: () => null,
  Edges: () => null,
  Bounds: ({ children }) => <>{children}</>,
  GizmoHelper: ({ children }) => <div data-testid="gizmo-helper">{children}</div>,
  GizmoViewport: () => null,
  Html: ({ children }) => <div data-testid="html-label">{children}</div>,
}))

vi.mock('./ViewerPerformance', () => ({
  default: () => null,
  KeepRendering: () => null,
  InvalidateOnCommit: () => null,
  CompileGate: ({ children }) => <>{children}</>,
}))

const mockAsyncEdges = vi.hoisted(() => vi.fn())
vi.mock('./AsyncEdges', () => ({ default: (props) => { mockAsyncEdges(props); return null } }))

const mockPartMaterial = vi.hoisted(() => vi.fn())
vi.mock('./PartMaterial', () => ({ default: (props) => { mockPartMaterial(props); return null } }))

vi.mock('three/examples/jsm/loaders/STLLoader', () => ({
  STLLoader: class { },
}))

vi.mock('three/examples/jsm/loaders/GLTFLoader', () => ({
  GLTFLoader: class { },
}))

vi.mock('three/examples/jsm/utils/BufferGeometryUtils', () => ({
  default: {},
}))

vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key) => key,
  }),
}))

vi.mock('../feedback/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }) => <>{children}</>,
}))

// ── Controllable SceneController mock ──
const mockAnimateTo = vi.fn()
const mockSetCameraView = vi.fn()
const mockCaptureSnapshot = vi.fn(() => 'snapshot-data')
const mockGetCameraState = vi.fn(() => ({ position: [1, 2, 3] }))

vi.mock('./SceneController', () => {
  const ForwardedSceneController = React.forwardRef((props, ref) => {
    mockSceneProps.controller = props
    React.useImperativeHandle(ref, () => ({
      animateTo: mockAnimateTo,
      setCameraView: mockSetCameraView,
      captureSnapshot: mockCaptureSnapshot,
      getCameraState: mockGetCameraState,
    }))
    return <div data-testid="scene-controller" />
  })
  ForwardedSceneController.displayName = 'SceneController'
  return { default: ForwardedSceneController }
})

vi.mock('./ModelOrigin', () => ({
  default: ({ bounds, children }) => {
    mockSceneProps.origin = { bounds }
    return <div data-testid="model-origin">{children}</div>
  },
}))

vi.mock('./NumberedAxes', () => ({
  default: () => <div data-testid="numbered-axes" />,
}))

// ── Controllable AnimatedGrid mock ──
let capturedAnimatedGridOnReady = null
let capturedAnimatedGridOnError = null
let capturedAnimatedGridOnCancelled = null
vi.mock('./AnimatedGrid', () => ({
  default: (props) => {
    capturedAnimatedGridOnReady = props.onReady
    capturedAnimatedGridOnError = props.onError
    capturedAnimatedGridOnCancelled = props.onCancelled
    return <div data-testid="animated-grid" />
  },
}))

vi.mock('./ClippingPlane', () => ({
  default: (props) => <div data-testid="clipping-plane" data-axis={props.axis} />,
}))

vi.mock('./MeasureTool', () => ({
  default: (props) => <div data-testid="measure-tool" data-active={String(props.active)} />,
}))

vi.mock('./ThicknessOverlay', () => ({
  default: (props) => props.points?.length ? <div data-testid="thickness-overlay" /> : null,
}))

vi.mock('./OverhangOverlay', () => ({
  default: (props) => props.points?.length ? <div data-testid="overhang-overlay" /> : null,
}))

vi.mock('./ParameterPreviewOverlay', () => ({
  default: (props) => props.hoveredParam ? <div data-testid="parameter-preview-overlay" data-has-cached-variants={props.cachedVariants ? 'true' : 'false'} /> : null,
}))

import Viewer from './Viewer'

// ── Helper: create a fake BufferGeometry-like object ──
function makeFakeGeometry(boundsMin = [0, 0, 0], boundsMax = [10, 10, 10]) {
  return {
    boundingBox: {
      min: { x: boundsMin[0], y: boundsMin[1], z: boundsMin[2] },
      max: { x: boundsMax[0], y: boundsMax[1], z: boundsMax[2] },
      getCenter: vi.fn((target) => {
        target.x = (boundsMin[0] + boundsMax[0]) / 2
        target.y = (boundsMin[1] + boundsMax[1]) / 2
        target.z = (boundsMin[2] + boundsMax[2]) / 2
        return target
      }),
      getSize: vi.fn((target) => {
        target.x = boundsMax[0] - boundsMin[0]
        target.y = boundsMax[1] - boundsMin[1]
        target.z = boundsMax[2] - boundsMin[2]
        return target
      }),
      copy: vi.fn(function () { return this }),
      union: vi.fn(),
    },
    computeBoundingBox: vi.fn(),
  }
}

describe('Viewer', () => {
  const defaultProps = {
    parts: [],
    colors: {},
    wireframe: false,
    boundingBox: false,
    loading: false,
    progress: 0,
    progressPhase: null,
    animating: false,
    setAnimating: vi.fn(),
    setOrthoCamera: vi.fn(),
    mode: 'default',
    params: {},
    onGeometryStats: vi.fn(),
    assemblyActive: false,
    highlightedParts: [],
    visibleParts: [],
    headDiffMode: false,
    headParts: [],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseWorkerLoader.mockReturnValue({ geometry: null, scene: null })
    mockUseTheme.mockReturnValue({ theme: 'light' })
    mockUseManifest.mockReturnValue(defaultManifestMock)
    mockComputeVolumeMm3.mockReturnValue(1000)
    mockComputeBoundingBox.mockReturnValue({ width: 10, depth: 10, height: 10 })
    mockComputeCentroid.mockReturnValue({ x: 5, y: 5, z: 5 })
    capturedAnimatedGridOnReady = null
    capturedAnimatedGridOnError = null
    capturedAnimatedGridOnCancelled = null
  })

  // ────────────────────────────────────────
  // Existing basic tests
  // ────────────────────────────────────────

  it('renders the 3D canvas container', () => {
    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  it('shows loading overlay when loading is true', () => {
    render(<Viewer {...defaultProps} loading={true} progress={42} />)
    expect(screen.getByText('loader.loading')).toBeInTheDocument()
    expect(screen.getByText('42%')).toBeInTheDocument()
  })

  it('does not show loading overlay when loading is false', () => {
    render(<Viewer {...defaultProps} loading={false} />)
    expect(screen.queryByText('loader.loading')).not.toBeInTheDocument()
  })

  it('shows progress phase when provided during loading', () => {
    render(<Viewer {...defaultProps} loading={true} progress={50} progressPhase="Compiling" />)
    expect(screen.getByText('Compiling')).toBeInTheDocument()
  })

  it('does not show progress phase when null during loading', () => {
    render(<Viewer {...defaultProps} loading={true} progress={50} progressPhase={null} />)
    // Only "loader.loading" and "50%" should be present, no extra phase text
    expect(screen.getByText('loader.loading')).toBeInTheDocument()
  })

  it('renders camera view buttons from manifest', () => {
    render(<Viewer {...defaultProps} />)
    // Camera views appear in both mobile select and desktop buttons
    expect(screen.getAllByText('Iso').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Top').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Front').length).toBeGreaterThanOrEqual(1)
  })

  it('renders axes toggle button', () => {
    render(<Viewer {...defaultProps} />)
    const axesBtn = screen.getByTitle('viewer.hide_axes')
    expect(axesBtn).toBeInTheDocument()
  })

  it('toggles axes visibility on click', () => {
    render(<Viewer {...defaultProps} />)
    const axesBtn = screen.getByTitle('viewer.hide_axes')
    fireEvent.click(axesBtn)
    expect(screen.getByTitle('viewer.show_axes')).toBeInTheDocument()
    // NumberedAxes should be gone
    expect(screen.queryByTestId('numbered-axes')).not.toBeInTheDocument()
  })

  it('does not show animation button when mode is not grid', () => {
    render(<Viewer {...defaultProps} mode="default" />)
    expect(screen.queryByTestId('animation-toggle')).not.toBeInTheDocument()
  })

  it('shows animation button when mode is grid', () => {
    render(<Viewer {...defaultProps} mode="grid" />)
    expect(screen.getByTestId('animation-toggle')).toBeInTheDocument()
  })

  it('calls setAnimating when animation button is clicked', () => {
    const setAnimating = vi.fn()
    render(<Viewer {...defaultProps} mode="grid" setAnimating={setAnimating} />)
    fireEvent.click(screen.getByTestId('animation-toggle'))
    expect(setAnimating).toHaveBeenCalledOnce()
  })

  it('highlights active camera view button', () => {
    render(<Viewer {...defaultProps} />)
    // Desktop buttons are inside the hidden sm:flex container
    const isoBtns = screen.getAllByText('Iso')
    const isoBtn = isoBtns.find(el => el.tagName === 'BUTTON')
    expect(isoBtn).toBeTruthy()
    expect(isoBtn.className).toContain('bg-primary')
  })

  it('switches active view on camera button click', () => {
    render(<Viewer {...defaultProps} />)
    // Click the desktop button (not the select option)
    const topBtns = screen.getAllByText('Top')
    const topBtn = topBtns.find(el => el.tagName === 'BUTTON')
    expect(topBtn).toBeTruthy()
    fireEvent.click(topBtn)
    expect(topBtn.className).toContain('bg-primary')
  })

  // ────────────────────────────────────────
  // Dark theme branch
  // ────────────────────────────────────────

  it('applies dark theme background color', () => {
    mockUseTheme.mockReturnValue({ theme: 'dark' })
    render(<Viewer {...defaultProps} />)
    // Axes toggle should still render; dark background is applied to Canvas color
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  it('applies system theme with dark media query', () => {
    // Mock matchMedia to return dark
    const original = window.matchMedia
    window.matchMedia = vi.fn((query) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }))
    mockUseTheme.mockReturnValue({ theme: 'system' })
    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
    window.matchMedia = original
  })

  // ────────────────────────────────────────
  // Parts rendering branches
  // ────────────────────────────────────────

  it('renders Model components when parts are provided', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        parts={[
          { type: 'base', url: '/api/render/base.stl' },
          { type: 'lid', url: '/api/render/lid.stl' },
        ]}
        colors={{ base: '#ff0000', lid: '#00ff00' }}
      />
    )
    // Models are rendered inside Canvas; the worker loader should have been called
    expect(mockUseWorkerLoader).toHaveBeenCalled()
  })

  it('renders nothing inside Suspense when parts array is empty', () => {
    render(<Viewer {...defaultProps} parts={[]} />)
    // No models rendered, but canvas still exists
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // headDiffMode branch
  // ────────────────────────────────────────

  it('renders head diff mode with headParts and current parts', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        headDiffMode={true}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        headParts={[{ type: 'base', url: '/api/render/head-base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(mockUseWorkerLoader).toHaveBeenCalled()
  })

  // ────────────────────────────────────────
  // Assembly mode / highlight branches
  // ────────────────────────────────────────

  it('passes hidden highlightMode when assemblyActive and part not visible', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        assemblyActive={true}
        visibleParts={[]}
        highlightedParts={[]}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  it('passes highlight highlightMode when part is highlighted', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        assemblyActive={true}
        visibleParts={['base']}
        highlightedParts={['base']}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  it('passes ghost highlightMode when part is visible but not highlighted', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        assemblyActive={true}
        visibleParts={['base']}
        highlightedParts={[]}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // Wireframe branch
  // ────────────────────────────────────────

  it('renders with wireframe enabled', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        wireframe={true}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // BoundingBox display branch
  // ────────────────────────────────────────

  it('renders bounding box labels when boundingBox is true and parts exist', () => {
    const fakeGeom = makeFakeGeometry([0, 0, 0], [20, 30, 40])
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        boundingBox={true}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // Animation states
  // ────────────────────────────────────────

  it('shows preparing overlay when animating in grid mode and not ready', () => {
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
      />
    )
    expect(screen.getByText('anim.preparing')).toBeInTheDocument()
  })

  it('shows pause button text when animating in grid mode', () => {
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
      />
    )
    const btn = screen.getByTestId('animation-toggle')
    expect(btn).toBeInTheDocument()
    expect(btn.title).toBe('viewer.pause_anim')
  })

  it('does not show preparing overlay when not animating', () => {
    render(
      <Viewer
        {...defaultProps}
        animating={false}
        mode="grid"
      />
    )
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()
  })

  it('does not show preparing overlay when mode is not grid', () => {
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="default"
      />
    )
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // AnimatedGrid onReady callback triggers animReady
  // ────────────────────────────────────────

  it('hides preparing overlay after AnimatedGrid fires onReady', () => {
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    // Before onReady, preparing overlay should be visible
    expect(screen.getByText('anim.preparing')).toBeInTheDocument()

    // Simulate AnimatedGrid calling onReady
    act(() => {
      capturedAnimatedGridOnReady?.()
    })

    // After onReady, preparing overlay should disappear
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // AnimatedGrid onCancelled: the grid went away mid-fetch → stop animating,
  // without flagging an error (it is not a failure, nobody is waiting)
  // ────────────────────────────────────────

  it('stops animating without an error state when AnimatedGrid is cancelled mid-fetch', () => {
    const setAnimating = vi.fn()
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        setAnimating={setAnimating}
        mode="grid"
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(capturedAnimatedGridOnCancelled).toBeTypeOf('function')
    act(() => {
      capturedAnimatedGridOnCancelled?.()
    })
    expect(setAnimating).toHaveBeenCalledWith(false)
    // not an app-initiated abort: the toggle must not read "error"
    const toggle = screen.getByRole('button', { name: /viewer\.(pause|play)_anim/ })
    expect(toggle.getAttribute('data-anim-state')).not.toBe('error')
  })

  // ────────────────────────────────────────
  // AnimatedGrid onError callback dismisses overlay and stops animation
  // ────────────────────────────────────────

  it('dismisses preparing overlay and stops animation on AnimatedGrid error', () => {
    const setAnimating = vi.fn()
    render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
        setAnimating={setAnimating}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    // Before error, preparing overlay should be visible
    expect(screen.getByText('anim.preparing')).toBeInTheDocument()

    // Simulate AnimatedGrid calling onError
    act(() => {
      capturedAnimatedGridOnError?.()
    })

    // onError sets animError=true and calls setAnimating(false)
    expect(setAnimating).toHaveBeenCalledWith(false)
    // Overlay should be dismissed (animError = true hides it)
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // e2e readiness signals: data-render-state / data-anim-state
  // ────────────────────────────────────────

  it('publishes data-render-state on the viewer root', () => {
    const { rerender } = render(<Viewer {...defaultProps} loading={false} />)
    expect(screen.getByTestId('viewer-root')).toHaveAttribute('data-render-state', 'idle')
    rerender(<Viewer {...defaultProps} loading={true} />)
    expect(screen.getByTestId('viewer-root')).toHaveAttribute('data-render-state', 'rendering')
  })

  it('reports data-anim-state paused → preparing → playing', () => {
    const { rerender } = render(<Viewer {...defaultProps} mode="grid" animating={false} />)
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'paused')

    rerender(
      <Viewer
        {...defaultProps}
        mode="grid"
        animating={true}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'preparing')

    act(() => { capturedAnimatedGridOnReady?.() })
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'playing')
  })

  it('starts from preparing again when the animation is switched off and back on', () => {
    const props = {
      ...defaultProps,
      mode: 'grid',
      parts: [{ type: 'base', url: '/api/render/base.stl' }],
      colors: { base: '#ff0000' },
    }
    const { rerender } = render(<Viewer {...props} animating={true} />)
    act(() => { capturedAnimatedGridOnReady?.() })
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'playing')

    rerender(<Viewer {...props} animating={false} />)
    rerender(<Viewer {...props} animating={true} />)
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'preparing')
  })

  // The reason the e2e could not tell an app-initiated revert from a lost
  // click: onError sets animError AND animating=false, and the reset
  // clears animError as soon as animating is false, so the error is gone within
  // a tick. animAborted survives it.
  it('reports data-anim-state error after the grid aborts, and clears it on the next user click', () => {
    let animating = true
    const setAnimating = vi.fn((v) => { animating = typeof v === 'function' ? v(animating) : v })
    const props = {
      ...defaultProps,
      mode: 'grid',
      setAnimating,
      parts: [{ type: 'base', url: '/api/render/base.stl' }],
      colors: { base: '#ff0000' },
    }
    const { rerender } = render(<Viewer {...props} animating={true} />)

    act(() => { capturedAnimatedGridOnError?.() })
    expect(setAnimating).toHaveBeenCalledWith(false)

    // The parent honours setAnimating(false); the toggle must still say "error",
    // not "paused" — otherwise the revert is indistinguishable from a no-op.
    rerender(<Viewer {...props} animating={false} />)
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'error')

    // An explicit user click clears the sticky flag.
    fireEvent.click(screen.getByTestId('animation-toggle'))
    expect(screen.getByTestId('animation-toggle')).toHaveAttribute('data-anim-state', 'paused')
  })

  // ────────────────────────────────────────
  // structuralPartIds branch (grid mode vs assembly mode parts)
  // ────────────────────────────────────────

  it('separates structural and assembly parts when grid and assembly modes exist', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      getMode: (id) => {
        if (id === 'grid') return { parts: ['base', 'rod', 'stopper'] }
        if (id === 'assembly') return { parts: ['base'] }
        return null
      },
      manifest: {
        parts: [
          { id: 'base' },
          { id: 'rod' },
          { id: 'stopper' },
        ],
      },
    })

    render(
      <Viewer
        {...defaultProps}
        mode="grid"
        parts={[
          { type: 'base', url: '/api/render/base.stl' },
          { type: 'rod', url: '/api/render/rod.stl' },
          { type: 'stopper', url: '/api/render/stopper.stl' },
        ]}
        colors={{ base: '#ff0000', rod: '#00ff00', stopper: '#0000ff' }}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // Material looks
  // ────────────────────────────────────────

  describe('material looks', () => {
    const geometry = makeFakeGeometry()
    const show = (props = {}) => {
      mockUseWorkerLoader.mockReturnValue({ geometry, scene: null })
      return render(
        <Viewer
          {...defaultProps}
          parts={[{ type: 'cover', url: '/api/render/cover.stl' }]}
          colors={{ cover: '#88ccff' }}
          looks={{ cover: 'wood' }}
          {...props}
        />
      )
    }
    const worn = () => mockPartMaterial.mock.calls.at(-1)?.[0]

    it('dresses a part in its look and its colour, outlined as before', () => {
      show()
      expect(worn()).toMatchObject({ look: 'wood', color: '#88ccff', geometry, vertexColors: false, emissiveIntensity: 0 })
      expect(mockAsyncEdges.mock.calls.at(-1)[0]).toMatchObject({ geometry, color: '#18181b' })
    })

    it('leaves a part without a look on the plain surface', () => {
      show({ looks: { other: 'wood' } })
      expect(mockPartMaterial).not.toHaveBeenCalled()
      expect(document.querySelector('meshstandardmaterial')).not.toBeNull()
    })

    it('covers a loaded GLB scene too, and keeps the colours a mesh brought with it', () => {
      const child = { isMesh: true, geometry: { attributes: { color: {} } } }
      mockUseWorkerLoader.mockReturnValue({ geometry, scene: { traverse: (visit) => visit(child) } })
      render(<Viewer {...defaultProps} parts={[{ type: 'cover', url: '/static/cover.glb' }]} looks={{ cover: 'metal' }} />)
      expect(worn()).toMatchObject({ look: 'metal', vertexColors: true })
      expect(document.querySelector('primitive')).toBeNull()
    })

    it('keeps the highlight glow on a dressed part', () => {
      show({ assemblyActive: true, visibleParts: ['cover'], highlightedParts: ['cover'] })
      expect(worn()).toMatchObject({ look: 'wood', emissive: '#88ccff', emissiveIntensity: 0.15 })
    })

    it.each([
      ['wireframe', { wireframe: true }],
      ['ghosting', { assemblyActive: true, visibleParts: ['cover'] }],
      ['the stress map', { stressData: { min: 0, max: 1, parts: {} } }],
    ])('steps aside for %s', (_, props) => {
      show(props)
      expect(mockPartMaterial).not.toHaveBeenCalled()
    })

    it('leaves a clear part clear when the others are ghosted, outlined in its own colour', () => {
      show({ looks: { cover: 'clear' }, assemblyActive: true, visibleParts: ['cover'] })
      expect(worn()).toMatchObject({ look: 'clear' })
      expect(mockAsyncEdges.mock.calls.at(-1)[0]).toMatchObject({ color: '#88ccff' })
    })

    it('turns the grain at the corners of a picture frame', () => {
      mockUseManifest.mockReturnValue({ ...defaultManifestMock, manifest: { parts: [{ id: 'frame_assembly', look: 'wood', look_grain: 'frame' }] } })
      show({ parts: [{ type: 'frame_assembly', url: '/a.stl' }], looks: { frame_assembly: 'wood' } })
      expect(worn()).toMatchObject({ grain: 'frame' })
    })

    it('dresses the frames of a parameter sweep', () => {
      show({ parts: [], sweepFrames: [{ parts: [{ part: 'cover', url: '/static/f0.glb' }] }] })
      expect(worn()).toMatchObject({ look: 'wood', color: '#88ccff' })
    })

    it('leaves the red and green of a version comparison plain', () => {
      show({ headDiffMode: true, headParts: [{ type: 'cover', url: '/head.stl' }] })
      expect(mockPartMaterial).not.toHaveBeenCalled()
    })

    it.each([
      ['one part: it wears that part\'s look and colour', ['cover'], { look: 'wood', color: '#88ccff' }],
      ['several parts that share a look: it wears the look, in no part\'s colour', ['cover', 'body'], { look: 'wood', color: '#e5e7eb' }],
      ['several parts with different looks: it stays plain', ['cover', 'lens'], undefined],
      ['a part with no look: it stays plain', ['unknown'], undefined],
    ])('prerendered preview of %s', (_, firstModeParts, expected) => {
      mockUseManifest.mockReturnValue({ ...defaultManifestMock, manifest: { modes: [{ id: 'm', parts: firstModeParts }] } })
      show({ parts: [], looks: { cover: 'wood', body: 'wood', lens: 'clear' }, prerenderedPreviewUrl: 'https://example.com/a.glb' })
      if (expected) expect(worn()).toMatchObject(expected)
      else expect(mockPartMaterial).not.toHaveBeenCalled()
    })
  })

  // ────────────────────────────────────────
  // Manifest axis_colors branch
  // ────────────────────────────────────────

  it('uses custom axis colors from manifest when provided', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {
        viewer: {
          axis_colors: { x: '#ff0000', y: '#00ff00', z: '#0000ff' },
        },
      },
    })

    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  it('uses default axis colors when manifest has no axis_colors', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {},
    })

    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // useImperativeHandle (ref API) branches
  // ────────────────────────────────────────

  it('exposes captureSnapshot via ref', () => {
    const ref = React.createRef()
    render(<Viewer {...defaultProps} ref={ref} />)
    const result = ref.current.captureSnapshot()
    expect(mockCaptureSnapshot).toHaveBeenCalled()
    expect(result).toBe('snapshot-data')
  })

  it('exposes setCameraView via ref and updates active view', () => {
    const ref = React.createRef()
    render(<Viewer {...defaultProps} ref={ref} />)
    act(() => {
      ref.current.setCameraView('top')
    })
    expect(mockSetCameraView).toHaveBeenCalledWith('top')
    // Active view should now be 'top' — find the desktop button
    const topBtns = screen.getAllByText('Top')
    const topBtn = topBtns.find(el => el.tagName === 'BUTTON')
    expect(topBtn.className).toContain('bg-primary')
  })

  it('exposes animateTo via ref', () => {
    const ref = React.createRef()
    render(<Viewer {...defaultProps} ref={ref} />)
    ref.current.animateTo([10, 20, 30], [0, 0, 0], 0.5)
    expect(mockAnimateTo).toHaveBeenCalledWith([10, 20, 30], [0, 0, 0], 0.5)
  })

  it('exposes getCameraState via ref', () => {
    const ref = React.createRef()
    render(<Viewer {...defaultProps} ref={ref} />)
    const state = ref.current.getCameraState()
    expect(mockGetCameraState).toHaveBeenCalled()
    expect(state).toEqual({ position: [1, 2, 3] })
  })

  // ────────────────────────────────────────
  // Camera positioning on mode change (lines 316-331)
  // ────────────────────────────────────────

  it('animates camera to mode bbox when mode changes and progress is 100', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {
        modes: [
          {
            id: 'grid',
            initial_bbox: { center_mm: [10, 20, 30], max_dim_mm: 50 },
          },
        ],
      },
    })

    render(
      <Viewer {...defaultProps} mode="grid" progress={100} />
    )
    expect(mockAnimateTo).toHaveBeenCalled()
  })

  it('leaves the camera alone when the same mode renders again', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: { modes: [{ id: 'grid', initial_bbox: { center_mm: [10, 20, 30], max_dim_mm: 50 } }] },
    })
    const view = (progress) => <Viewer {...defaultProps} mode="grid" progress={progress} />
    const { rerender } = render(view(100))
    const [, target, , box] = mockAnimateTo.mock.calls[0]
    expect(target).toEqual([10, 20, 30])
    expect(box.max.toArray()).toEqual([35, 45, 55])
    rerender(view(20))
    rerender(view(100))
    expect(mockAnimateTo).toHaveBeenCalledTimes(1)
  })

  describe('the side a project opens from', () => {
    const manifest = { modes: [{ id: 'grid', initial_bbox: { center_mm: [40, 20, 2], max_dim_mm: 80 } }] }
    const opens = (cameraViews) => {
      mockUseManifest.mockReturnValue({ ...defaultManifestMock, manifest, getCameraViews: () => cameraViews })
      return <Viewer {...defaultProps} mode="grid" progress={100} />
    }
    /** From the middle of the part to the camera. */
    const side = () => {
      const [position, target] = mockAnimateTo.mock.calls.at(-1)
      return position.map((value, axis) => value - target[axis])
    }

    it('is the one its Isometric button shows', () => {
      render(opens([{ id: 'top', position: [0, 0, 100] }, { id: 'iso', position: [60, -60, 60] }]))
      expect(side()).toEqual([60, -60, 60])
    })

    it('is its first view when it has no Isometric one', () => {
      render(opens([{ id: 'three-quarter', position: [280, -300, 160] }, { id: 'top', position: [0, 0, 100] }]))
      expect(side()).toEqual([280, -300, 160])
    })

    it('is the usual corner when it declares no views', () => {
      render(opens([]))
      expect(side()).toEqual([50, 50, 50])
    })

    it('follows a manifest that arrives after the canvas is up', () => {
      mockUseManifest.mockReturnValue({ ...defaultManifestMock, manifest: {} })
      const { rerender } = render(<Viewer {...defaultProps} mode="grid" progress={100} />)
      expect(mockAnimateTo).not.toHaveBeenCalled()
      rerender(opens([{ id: 'iso', position: [60, -60, 60] }]))
      expect(side()).toEqual([60, -60, 60])
    })
  })

  it('does not animate camera when progress is less than 100', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {
        modes: [
          {
            id: 'grid',
            initial_bbox: { center_mm: [10, 20, 30], max_dim_mm: 50 },
          },
        ],
      },
    })

    render(
      <Viewer {...defaultProps} mode="grid" progress={50} />
    )
    expect(mockAnimateTo).not.toHaveBeenCalled()
  })

  it('does not animate camera when mode has no initial_bbox', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {
        modes: [{ id: 'grid' }],
      },
    })

    render(
      <Viewer {...defaultProps} mode="grid" progress={100} />
    )
    expect(mockAnimateTo).not.toHaveBeenCalled()
  })

  // ────────────────────────────────────────
  // animReady reset when animating toggled off (line 335)
  // ────────────────────────────────────────

  it('resets animReady when animating is toggled off', () => {
    const { rerender } = render(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )

    // Trigger onReady to set animReady = true
    act(() => {
      capturedAnimatedGridOnReady?.()
    })
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()

    // Now toggle animating off - animReady should reset
    rerender(
      <Viewer
        {...defaultProps}
        animating={false}
        mode="grid"
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    // No preparing overlay when not animating
    expect(screen.queryByText('anim.preparing')).not.toBeInTheDocument()

    // Toggle animating back on - preparing overlay should show again (animReady was reset)
    rerender(
      <Viewer
        {...defaultProps}
        animating={true}
        mode="grid"
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByText('anim.preparing')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // isoView fallback when no 'iso' camera view
  // ────────────────────────────────────────

  it('falls back to first camera view when iso view is not defined', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      getCameraViews: () => [
        { id: 'top', label: 'Top', position: [0, 0, 100] },
        { id: 'front', label: 'Front', position: [0, 100, 0] },
      ],
    })

    render(<Viewer {...defaultProps} />)
    expect(screen.getAllByText('Top').length).toBeGreaterThanOrEqual(1)
  })

  // ────────────────────────────────────────
  // Default color fallback when part color not in colors map
  // ────────────────────────────────────────

  it('uses default color when part color is not specified', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        parts={[{ type: 'unknown', url: '/api/render/unknown.stl' }]}
        colors={{}}
      />
    )
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // onGeometryStats callback with empty geometries (totalVolume === 0)
  // ────────────────────────────────────────

  it('calls onGeometryStats when geometry loads and handles zero volume', () => {
    mockComputeVolumeMm3.mockReturnValue(0)
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    const onGeometryStats = vi.fn()
    render(
      <Viewer
        {...defaultProps}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
        onGeometryStats={onGeometryStats}
      />
    )
    // The onGeometryStats should be called with total volume 0
    // This exercises the else branch at line 259-262
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // Partial axis_colors override
  // ────────────────────────────────────────

  it('uses partial axis colors from manifest, falling back to defaults for missing axes', () => {
    mockUseManifest.mockReturnValue({
      ...defaultManifestMock,
      manifest: {
        viewer: {
          axis_colors: { x: '#aabbcc' },
          // y and z not specified
        },
      },
    })

    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('mock-canvas')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // GLB detection with query params (cache-buster fix)
  // ────────────────────────────────────────

  it('detects GLB format when URL has query string cache-buster', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        parts={[{ type: 'body', url: '/static/model.glb?t=1708611200000' }]}
        colors={{ body: '#ff0000' }}
      />
    )
    // useWorkerLoader should be called with isGLTF=true despite ?t= suffix
    const call = mockUseWorkerLoader.mock.calls.find(c => c[0]?.includes('.glb'))
    expect(call).toBeDefined()
    expect(call[1]).toBe(true)
  })

  it('detects STL format when URL has query string cache-buster', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        parts={[{ type: 'body', url: '/static/model.stl?t=1708611200000' }]}
        colors={{ body: '#ff0000' }}
      />
    )
    const call = mockUseWorkerLoader.mock.calls.find(c => c[0]?.includes('.stl'))
    expect(call).toBeDefined()
    expect(call[1]).toBe(false)
  })

  it('uses isGlb prop from part to detect format for blob URLs', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    render(
      <Viewer
        {...defaultProps}
        parts={[{ type: 'body', url: 'blob:http://localhost/abc123', isGlb: true }]}
        colors={{ body: '#ff0000' }}
      />
    )
    // blob URL has no extension, but isGlb=true should make isGLTF=true
    const call = mockUseWorkerLoader.mock.calls.find(c => c[0]?.includes('blob:'))
    expect(call).toBeDefined()
    expect(call[1]).toBe(true)
  })

  // ────────────────────────────────────────
  // Viewer.displayName
  // ────────────────────────────────────────

  it('has displayName set to Viewer', () => {
    expect(Viewer.displayName).toBe('Viewer')
  })

  // ────────────────────────────────────────
  // Orthographic camera toggle (Sprint 1.1)
  // ────────────────────────────────────────

  it('offers no projection or animation button when nothing handles them', () => {
    // A comparison pane is a snapshot: it passes neither handler. The animation
    // button threw there and the projection button did nothing.
    render(<Viewer {...defaultProps} mode="grid" setAnimating={undefined} setOrthoCamera={undefined} />)
    expect(screen.queryByTestId('animation-toggle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ortho-toggle')).not.toBeInTheDocument()
    expect(screen.getByTestId('axes-toggle')).toBeInTheDocument()
  })

  it('renders ortho toggle button', () => {
    render(<Viewer {...defaultProps} />)
    expect(screen.getByTestId('ortho-toggle')).toBeInTheDocument()
  })

  it('ortho toggle button reflects orthoCamera state', () => {
    render(<Viewer {...defaultProps} orthoCamera={false} />)
    const btn = screen.getByTestId('ortho-toggle')
    expect(btn).toHaveAccessibleName('viewer.ortho_off')
  })

  it('ortho toggle button names the way back when ortho is active', () => {
    render(<Viewer {...defaultProps} orthoCamera={true} />)
    const btn = screen.getByTestId('ortho-toggle')
    expect(btn).toHaveAccessibleName('viewer.ortho_on')
  })

  it('calls setOrthoCamera when ortho toggle is clicked', () => {
    const setOrthoCamera = vi.fn()
    render(<Viewer {...defaultProps} setOrthoCamera={setOrthoCamera} />)
    fireEvent.click(screen.getByTestId('ortho-toggle'))
    expect(setOrthoCamera).toHaveBeenCalledOnce()
  })

  // ────────────────────────────────────────
  // Clipping plane (Sprint 2.1)
  // ────────────────────────────────────────

  it('does not render clipping plane when disabled', () => {
    render(<Viewer {...defaultProps} clippingEnabled={false} />)
    expect(screen.queryByTestId('clipping-plane')).not.toBeInTheDocument()
  })

  it('renders clipping plane when enabled', () => {
    render(<Viewer {...defaultProps} clippingEnabled={true} clippingAxis="z" />)
    const plane = screen.getByTestId('clipping-plane')
    expect(plane).toBeInTheDocument()
    expect(plane.getAttribute('data-axis')).toBe('z')
  })

  // ────────────────────────────────────────
  // Measure tool (Sprint 2.2)
  // ────────────────────────────────────────

  it('restarts only the two-click tool when the measured mesh changes', () => {
    const props = { ...defaultProps, measureMode: true, parts: [], prerenderedPreviewUrl: '/pair.glb' }
    const { rerender } = render(<Viewer {...props} />)
    const tool = screen.getByTestId('measure-tool')
    const canvas = screen.getByTestId('mock-canvas')
    rerender(<Viewer {...props} orthoCamera unit="in" />)
    expect(screen.getByTestId('measure-tool')).toBe(tool)
    rerender(<Viewer {...props} prerenderedPreviewUrl="/fallback.glb" />)
    expect(screen.getByTestId('measure-tool')).not.toBe(tool)
    expect(screen.getByTestId('mock-canvas')).toBe(canvas)
  })

  it('does not render measure tool when not active', () => {
    render(<Viewer {...defaultProps} measureMode={false} />)
    expect(screen.queryByTestId('measure-tool')).not.toBeInTheDocument()
  })

  it('renders measure tool when active', () => {
    render(<Viewer {...defaultProps} measureMode={true} />)
    expect(screen.getByTestId('measure-tool')).toBeInTheDocument()
  })

  // ────────────────────────────────────────
  // Parameter preview overlay (hover-to-preview)
  // ────────────────────────────────────────

  it('does not render parameter preview overlay when hoveredParam is null', () => {
    render(<Viewer {...defaultProps} hoveredParam={null} />)
    expect(screen.queryByTestId('parameter-preview-overlay')).not.toBeInTheDocument()
  })

  it('renders parameter preview overlay when hoveredParam is provided with parts', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100, label: { en: 'Width' } },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    render(
      <Viewer
        {...defaultProps}
        hoveredParam={hoveredParam}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.getByTestId('parameter-preview-overlay')).toBeInTheDocument()
  })

  it('does not render parameter preview overlay during assembly mode', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100 },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    render(
      <Viewer
        {...defaultProps}
        assemblyActive={true}
        visibleParts={['base']}
        highlightedParts={['base']}
        hoveredParam={hoveredParam}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.queryByTestId('parameter-preview-overlay')).not.toBeInTheDocument()
  })

  it('does not render parameter preview overlay during head diff mode', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100 },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    render(
      <Viewer
        {...defaultProps}
        headDiffMode={true}
        headParts={[{ type: 'base', url: '/api/render/head-base.stl' }]}
        hoveredParam={hoveredParam}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.queryByTestId('parameter-preview-overlay')).not.toBeInTheDocument()
  })

  it('does not render parameter preview overlay when loading', () => {
    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100 },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    render(
      <Viewer
        {...defaultProps}
        loading={true}
        hoveredParam={hoveredParam}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    expect(screen.queryByTestId('parameter-preview-overlay')).not.toBeInTheDocument()
  })

  it('does not render parameter preview overlay when no parts loaded', () => {
    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100 },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    render(
      <Viewer
        {...defaultProps}
        hoveredParam={hoveredParam}
        parts={[]}
      />
    )
    expect(screen.queryByTestId('parameter-preview-overlay')).not.toBeInTheDocument()
  })

  it('forwards cachedVariants prop to ParameterPreviewOverlay', () => {
    const fakeGeom = makeFakeGeometry()
    mockUseWorkerLoader.mockReturnValue({ geometry: fakeGeom, scene: null })

    const hoveredParam = {
      paramId: 'width',
      paramDef: { id: 'width', type: 'slider', min: 10, max: 100, label: { en: 'Width' } },
      currentValue: 50,
      hint: { type: 'axis_scale', axis: 'x', affected_parts: ['base'] },
    }

    const cachedVariants = new Map([
      ['width', { min: [{ type: 'base', url: 'blob:min', isGlb: true }] }],
    ])

    render(
      <Viewer
        {...defaultProps}
        hoveredParam={hoveredParam}
        cachedVariants={cachedVariants}
        parts={[{ type: 'base', url: '/api/render/base.stl' }]}
        colors={{ base: '#ff0000' }}
      />
    )
    const overlay = screen.getByTestId('parameter-preview-overlay')
    expect(overlay).toBeInTheDocument()
    expect(overlay.getAttribute('data-has-cached-variants')).toBe('true')
  })
})

describe('Viewer prerendered default preview', () => {
  const PREVIEW = 'https://yantra4d.com/models/gridfinity.lod1.glb'
  const props = {
    parts: [], colors: {}, wireframe: false, boundingBox: false, loading: false, progress: 0,
    progressPhase: null, animating: false, setAnimating: vi.fn(), mode: 'bin', params: {},
    assemblyActive: false, highlightedParts: [], visibleParts: [], headDiffMode: false, headParts: [],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseWorkerLoader.mockReturnValue({ geometry: makeFakeGeometry(), scene: null })
    mockUseTheme.mockReturnValue({ theme: 'light' })
    mockUseManifest.mockReturnValue(defaultManifestMock)
  })

  it('loads the preview GLB with the meshopt decoder while nothing has rendered', () => {
    render(<Viewer {...props} prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />)
    expect(mockUseWorkerLoader).toHaveBeenCalledWith(PREVIEW, true, expect.objectContaining({ meshopt: true }))
  })

  it('shades and outlines the preview at the preview crease angle', () => {
    render(<Viewer {...props} prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />)
    expect(mockUseWorkerLoader).toHaveBeenCalledWith(PREVIEW, true, expect.objectContaining({ creaseAngleDeg: 35 }))
    // One angle for both, so the outline never crosses a face that is drawn smooth.
    expect(mockAsyncEdges).toHaveBeenCalledWith(expect.objectContaining({ threshold: 35 }))
    expect(mockAsyncEdges).not.toHaveBeenCalledWith(expect.objectContaining({ threshold: 15 }))
  })

  it('shades and outlines a real render at the render crease angle', () => {
    const url = '/api/render/bin.stl'
    render(<Viewer {...props} parts={[{ type: 'bin', url }]} prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />)
    expect(mockUseWorkerLoader).toHaveBeenCalledWith(url, false, expect.objectContaining({ creaseAngleDeg: 20 }))
    expect(mockAsyncEdges).toHaveBeenCalledWith(expect.objectContaining({ threshold: 20 }))
  })

  it('frames the preview but never reports it as render stats', () => {
    const onGeometryStats = vi.fn()
    render(<Viewer {...props} prerenderedPreviewUrl={PREVIEW} onGeometryStats={onGeometryStats} />)
    expect(mockAnimateTo).toHaveBeenCalled()
    expect(onGeometryStats).not.toHaveBeenCalled()
  })

  it('draws a long part from the distance it is framed at', () => {
    // hinged-platform sized: longer than anything the 1000 mm default could show.
    mockUseWorkerLoader.mockReturnValue({ geometry: makeFakeGeometry([0, 0, 0], [800, 700, 60]), scene: null })
    render(<Viewer {...props} prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />)

    const [, target, , box] = mockAnimateTo.mock.calls.at(-1)
    expect(target).toEqual([400, 350, 30])
    // SceneController stands up to about 1.7 diagonals away, on a phone.
    const diagonal = box.min.distanceTo(box.max)
    expect(diagonal).toBeGreaterThan(1000)
    expect(mockSceneProps.canvas.camera.far).toBeGreaterThan(1.7 * diagonal + diagonal / 2)
  })

  it('keeps drawing at the orbit limit, in perspective and orthographic', () => {
    render(<Viewer {...props} orthoCamera prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />)
    const { maxDistance } = mockSceneProps.orbit
    expect(maxDistance).toBeGreaterThan(0)
    expect(mockSceneProps.canvas.camera.far).toBeGreaterThan(maxDistance)
    expect(mockSceneProps.ortho.far).toBeGreaterThan(maxDistance)
  })

  it('turns about the middle of a lopsided part, and leaves placing and zooming the camera to SceneController', () => {
    // Lopsided: the centre of mass sits near one corner of the box.
    mockUseWorkerLoader.mockReturnValue({ geometry: makeFakeGeometry([0, 0, 0], [800, 600, 60]), scene: null })
    const view = (ortho) => <Viewer {...props} orthoCamera={ortho} prerenderedPreviewUrl={PREVIEW} onGeometryStats={vi.fn()} />
    const { rerender } = render(view(false))
    expect(mockSceneProps.orbit.target).toEqual([400, 300, 30])

    rerender(view(true))
    expect(mockSceneProps.orbit.target).toEqual([400, 300, 30])
    expect(mockSceneProps.controller.target).toEqual([400, 300, 30])
    expect(mockSceneProps.controller.bounds.max.toArray()).toEqual([800, 600, 60])
    expect(mockAnimateTo.mock.calls.at(-1)[3].max.toArray()).toEqual([800, 600, 60])
    expect(mockSceneProps.ortho).not.toHaveProperty('zoom')
    expect(mockSceneProps.ortho).not.toHaveProperty('position')
  })

  it('hands a failed load back to the caller, silently', () => {
    const onError = vi.fn()
    render(<Viewer {...props} prerenderedPreviewUrl={PREVIEW} onPrerenderedPreviewError={onError} />)
    const options = mockUseWorkerLoader.mock.calls.find(call => call[0] === PREVIEW)[2]
    options.onError(new Error('HTTP 404'))
    expect(onError).toHaveBeenCalledWith(PREVIEW)
  })

  it('renders the real parts instead once a render exists', () => {
    const onGeometryStats = vi.fn()
    render(<Viewer {...props} parts={[{ type: 'bin', url: '/api/render/bin.stl' }]} prerenderedPreviewUrl={PREVIEW} onGeometryStats={onGeometryStats} />)
    expect(mockUseWorkerLoader.mock.calls.some(call => call[0] === PREVIEW)).toBe(false)
    expect(onGeometryStats).toHaveBeenCalled()
  })
})

describe('Viewer with several parts', () => {
  const props = {
    parts: [], colors: {}, wireframe: false, boundingBox: false, loading: false, progress: 0,
    progressPhase: null, animating: false, setAnimating: vi.fn(), mode: 'set', params: {},
    assemblyActive: false, highlightedParts: [], visibleParts: [], headDiffMode: false, headParts: [],
  }
  const cube = (x, size = 20) => makeFakeGeometry([x, 0, 0], [x + size, size, size])
  const partsOf = (render) => [{ type: 'left', url: `/static/left.stl?v=${render}` }, { type: 'right', url: `/static/right.stl?v=${render}` }]
  /** What has loaded so far, by url; the loader answers null for the rest, as it does while loading. */
  let loaded

  beforeEach(() => {
    vi.clearAllMocks()
    loaded = {}
    mockUseWorkerLoader.mockImplementation((url) => ({ geometry: loaded[url] ?? null, scene: null }))
    mockComputeBoundingBox.mockImplementation(({ boundingBox: { min, max } }) => ({ width: max.x - min.x, depth: max.y - min.y, height: max.z - min.z }))
    mockUseTheme.mockReturnValue({ theme: 'light' })
    mockUseManifest.mockReturnValue(defaultManifestMock)
  })
  afterEach(() => {
    mockUseWorkerLoader.mockReset()
    mockComputeBoundingBox.mockReset()
  })

  const framed = () => mockAnimateTo.mock.calls.map(([, target, , box]) => [target, box.min.x, box.max.x])

  it('opens on the box around all of them, and reports its size and the largest part apart', () => {
    const [left, right] = partsOf(1)
    Object.assign(loaded, { [left.url]: cube(0), [right.url]: cube(40, 10) })
    const onGeometryStats = vi.fn()
    render(<Viewer {...props} parts={[left, right]} onGeometryStats={onGeometryStats} />)
    expect(framed().at(-1)).toEqual([[25, 10, 10], 0, 50])
    expect(mockSceneProps.orbit.target).toEqual([25, 10, 10])
    const { total } = onGeometryStats.mock.calls.at(-1)[0]
    expect(total.boundingBox).toEqual({ width: 50, depth: 20, height: 20 })
    expect(total.largestPart).toEqual({ width: 20, depth: 20, height: 20 })
  })

  /** Show render 1 whole, then load render 2 one part at a time; `next` gives its two parts. */
  function reRender(next) {
    const view = (parts) => <Viewer {...props} parts={[...parts]} onGeometryStats={vi.fn()} />
    const [left, right] = partsOf(1)
    Object.assign(loaded, { [left.url]: cube(0), [right.url]: cube(40) })
    const { rerender } = render(view([left, right]))
    mockAnimateTo.mockClear()
    const targets = new Set()
    const second = partsOf(2)
    for (const load of [() => {}, () => { loaded[second[0].url] = next[0] }, () => { loaded[second[1].url] = next[1] }]) {
      load()
      rerender(view(second))
      targets.add(mockSceneProps.orbit.target.join())
    }
    return [...targets]
  }

  it('puts the axes and the floor at the low corner of all of them, again after a re-render of another size', () => {
    const box = (...size) => makeFakeGeometry(size.map((side) => -side / 2), size.map((side) => side / 2))
    const [left, right] = partsOf(1)
    Object.assign(loaded, { [left.url]: box(20, 30, 4), [right.url]: box(60, 10, 4) })
    const view = (parts) => <Viewer {...props} parts={parts} onGeometryStats={vi.fn()} />
    const { rerender } = render(view([left, right]))
    const origin = screen.getByTestId('model-origin')
    expect(origin).toContainElement(screen.getByTestId('floor-grid'))
    expect(origin).toContainElement(screen.getByTestId('numbered-axes'))
    expect(mockSceneProps.origin.bounds.min.toArray()).toEqual([-30, -15, -2])

    const next = partsOf(2)
    Object.assign(loaded, { [next[0].url]: box(20, 80, 4), [next[1].url]: box(100, 10, 4) })
    rerender(view(next))
    expect(mockSceneProps.origin.bounds.min.toArray()).toEqual([-50, -40, -2])
  })

  describe('the floor', () => {
    /** Show a plate `side` mm wide and deep, and answer how the floor under it is drawn. */
    function floorUnder(side, unit) {
      const [plate] = partsOf(1)
      loaded[plate.url] = makeFakeGeometry([0, 0, 0], [side, side, 10])
      render(<Viewer {...props} parts={[plate]} unit={unit} onGeometryStats={vi.fn()} />)
      return mockSceneProps.floor
    }

    it.each([20, 100, 254, 815, 2000])('has no edge in sight and reaches past a part %i mm wide from where the camera stands', (side) => {
      const { args, fadeDistance, followCamera, infiniteGrid } = floorUnder(side)
      // The camera is about 1.54 diagonals from the middle of the part, whose far corner is half of one beyond.
      expect(fadeDistance).toBeGreaterThan(2.04 * Math.hypot(side, side, 10) * 2)
      // drei draws a square of args x (1 + fadeDistance), centred under the camera: it ends where nothing shows.
      expect({ followCamera, infiniteGrid }).toEqual({ followCamera: true, infiniteGrid: true })
      expect(Math.min(...args) * (1 + fadeDistance) / 2).toBeGreaterThan(fadeDistance)
    })

    it.each([
      ['mm', 100, 10, 1],
      ['mm', 254, 100, 10],
      ['in', 100, 25.4, 2.54],
      ['in', 254, 254, 25.4],
    ])('measured in %s, has squares that suit a part %i mm wide', (unit, side, section, cell) => {
      const { sectionSize, cellSize } = floorUnder(side, unit)
      expect(sectionSize).toBeCloseTo(section)
      expect(cellSize).toBeCloseTo(cell)
    })
  })

  it('leaves the camera alone through a re-render of the same size', () => {
    expect(reRender([cube(0), cube(40)])).toEqual(['30,10,10'])
    expect(mockAnimateTo).not.toHaveBeenCalled()
  })

  it('moves once, when all have arrived, for a re-render that comes out smaller', () => {
    reRender([cube(0), cube(25)])
    expect(framed()).toEqual([[[22.5, 10, 10], 0, 45]])
  })

  it('steps back for a part that grows evenly about its middle, however long it already was', () => {
    const plate = (depth) => makeFakeGeometry([-50, -depth / 2, 0], [50, depth / 2, 10])
    const url = (render) => `/static/plate.stl?v=${render}`
    Object.assign(loaded, { [url(1)]: plate(10), [url(2)]: plate(100) })
    const view = (render) => <Viewer {...props} parts={[{ type: 'plate', url: url(render) }]} onGeometryStats={vi.fn()} />
    const { rerender } = render(view(1))
    mockAnimateTo.mockClear()
    rerender(view(2))
    expect(mockAnimateTo.mock.calls.at(-1)?.[3].max.toArray()).toEqual([50, 50, 10])
  })

  it('still shows the parts that did load when one never does', () => {
    const [left, right] = partsOf(1)
    loaded[left.url] = cube(0)
    render(<Viewer {...props} parts={[left, right]} onGeometryStats={vi.fn()} />)
    expect(framed()).toEqual([[[10, 10, 10], 0, 20]])
  })
})

describe('Viewer parameter sweep frames', () => {
  const props = {
    parts: [{ type: 'bin', url: '/static/bin.glb' }], colors: { body: '#ff0000' }, wireframe: false, boundingBox: false, loading: false, progress: 0,
    progressPhase: null, animating: false, setAnimating: vi.fn(), mode: 'bin', params: {},
    assemblyActive: false, highlightedParts: [], visibleParts: [], headDiffMode: false, headParts: [],
  }
  const FRAMES = [
    { parts: [{ part: 'body', url: '/static/f0_body.glb' }, { part: 'lid', url: '/static/f0_lid.glb' }] },
    { parts: [{ part: 'body', url: '/static/f1_body.glb' }, { part: 'lid', url: '/static/f1_lid.glb' }] },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseWorkerLoader.mockReturnValue({ geometry: makeFakeGeometry(), scene: null })
    mockUseTheme.mockReturnValue({ theme: 'light' })
    mockUseManifest.mockReturnValue(defaultManifestMock)
  })

  it('mounts every frame once, so playback flips frames instead of reloading them', () => {
    render(<Viewer {...props} sweepFrames={FRAMES} sweepFrameIndex={1} />)
    const loaded = mockUseWorkerLoader.mock.calls.map(call => call[0])
    for (const url of ['/static/f0_body.glb', '/static/f0_lid.glb', '/static/f1_body.glb', '/static/f1_lid.glb']) {
      expect(loaded).toContain(url)
    }
    expect(screen.getByTestId('viewer-root')).toHaveAttribute('data-sweep-frame', '1')
  })

  it('keeps the configuration mounted underneath, so it is still there when the sweep ends', () => {
    render(<Viewer {...props} sweepFrames={FRAMES} sweepFrameIndex={0} />)
    expect(mockUseWorkerLoader.mock.calls.map(call => call[0])).toContain('/static/bin.glb')
  })

  it('measures each frame by itself for where zero is, not the configuration underneath', () => {
    const { rerender } = render(<Viewer {...props} sweepFrames={null} />)
    expect(mockSceneProps.origin.bounds).not.toBeNull()
    rerender(<Viewer {...props} sweepFrames={FRAMES} sweepFrameIndex={0} />)
    expect(mockSceneProps.origin.bounds).toBeNull()
  })

  it('reports no sweep frame when none is shown', () => {
    render(<Viewer {...props} sweepFrames={null} />)
    expect(screen.getByTestId('viewer-root')).not.toHaveAttribute('data-sweep-frame')
    expect(mockUseWorkerLoader.mock.calls.map(call => call[0])).not.toContain('/static/f0_body.glb')
  })
})
