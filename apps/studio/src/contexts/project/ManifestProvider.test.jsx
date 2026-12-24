// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { ManifestProvider, useManifest } from './ManifestProvider'
import fallbackManifest from '../../config/fallback-manifest'

const route = vi.hoisted(() => ({ pathname: '/project/gridfinity', hash: '' }))
vi.mock('react-router-dom', () => ({
  useLocation: () => route,
  useNavigate: () => vi.fn()
}))

// Mock fetch so the provider doesn't hit the network
beforeEach(() => {
  route.pathname = '/project/gridfinity'
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no backend'))))
})

function TestConsumer() {
  const {
    loading, manifest, getMode, getParametersForMode, getDefaultParams, getDefaultColors, getLabel,
    getCameraViews, getGroupLabel, getViewerConfig, getEstimateConstants, projectSlug,
    projects, switchProject, ready, manifestError, renderRevision,
  } = useManifest()
  if (loading) return <div data-testid="loading">loading</div>

  const binMode = getMode('bin')
  // The fallback manifest is synced from projects/gridfinity/project.json:
  // CadQuery modes `bin`/`baseplate` scope their params with `modes`, the
  // OpenSCAD modes with `visible_in_modes`.
  const baseplateParams = getParametersForMode('baseplate')
  const defaults = getDefaultParams()
  const colors = getDefaultColors()
  const label = getLabel({ name: { en: 'Hello', es: 'Hola' } }, 'name', 'en')
  const stringLabel = getLabel({ name: 'Plain' }, 'name', 'en')
  const missingMode = getMode('nonexistent')
  const cameraViews = getCameraViews()
  const dimLabel = getGroupLabel('dimensions', 'en')
  const mountLabel = getGroupLabel('mounting', 'es')
  const missingGroup = getGroupLabel('nonexistent', 'en')
  const viewerConfig = getViewerConfig()
  const estimateConstants = getEstimateConstants()

  return (
    <div>
      <span data-testid="render-revision">{renderRevision}</span>
      <span data-testid="ready">{String(ready)}</span>
      <span data-testid="manifest-error">{manifestError}</span>
      <span data-testid="bin-id">{binMode?.id}</span>
      <span data-testid="baseplate-params">{baseplateParams.map(p => p.id).join(',')}</span>
      <span data-testid="default-grid-x">{defaults.grid_x}</span>
      <span data-testid="default-color-bin">{colors.bin}</span>
      <span data-testid="label">{label}</span>
      <span data-testid="string-label">{stringLabel}</span>
      <span data-testid="missing-mode">{missingMode === undefined ? 'undefined' : 'found'}</span>
      <span data-testid="camera-views">{cameraViews.map(v => v.id).join(',')}</span>
      <span data-testid="dim-label">{dimLabel}</span>
      <span data-testid="mount-label">{mountLabel}</span>
      <span data-testid="missing-group">{missingGroup}</span>
      <span data-testid="viewer-config">{JSON.stringify(viewerConfig)}</span>
      <span data-testid="wasm-multiplier">{estimateConstants.wasm_multiplier}</span>
      <span data-testid="warning-threshold">{estimateConstants.warning_threshold_seconds}</span>
      <span data-testid="project-slug">{projectSlug}</span>
      <span data-testid="projects-count">{projects.length}</span>
      <span data-testid="export-formats">{JSON.stringify(manifest?.export_formats || 'undefined')}</span>
      <span data-testid="print-estimation">{JSON.stringify(manifest?.print_estimation || 'undefined')}</span>
      <span data-testid="preset-ids">{(manifest?.presets || []).map(p => String(p.id)).join(',')}</span>
      <button data-testid="switch-btn" onClick={() => switchProject('other')}>switch</button>
    </div>
  )
}

describe('ManifestProvider', () => {
  it('loads the requested manifest while catalogue discovery is pending', async () => {
    const fetchMock = vi.fn((url) => url.endsWith('/api/projects')
      ? new Promise(() => {})
      : Promise.resolve({ ok: true, json: async () => fallbackManifest }))
    vi.stubGlobal('fetch', fetchMock)
    const { unmount } = render(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'))
    expect(fetchMock.mock.calls.map(([url]) => url)).toContainEqual(
      expect.stringContaining('/api/projects/gridfinity/manifest'))
    expect(screen.getByTestId('projects-count')).toHaveTextContent('0')
    const catalogueSignal = fetchMock.mock.calls[0][1].signal
    unmount()
    expect(catalogueSignal.aborted).toBe(true)
  })

  it('gives a preset that has only a slug that slug as its id', async () => {
    const presets = [{ slug: 'by-slug', values: {} }, { id: 'by-id', slug: 'other', values: {} }, { values: {} }]
    vi.stubGlobal('fetch', vi.fn((url) => Promise.resolve({
      ok: true, json: async () => url.endsWith('/api/projects') ? [] : { ...fallbackManifest, presets },
    })))
    render(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => expect(screen.getByTestId('preset-ids').textContent).toBe('by-slug,by-id,undefined'))
  })

  it('keeps direct project loading independent of a failed catalogue', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => url.endsWith('/api/projects')
      ? Promise.reject(new DOMException('Timed out', 'AbortError'))
      : Promise.resolve({ ok: true, json: async () => fallbackManifest })))
    render(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'))
    expect(screen.getByTestId('manifest-error')).toBeEmptyDOMElement()
    expect(screen.getByTestId('project-slug')).toHaveTextContent('gridfinity')
  })

  it('preserves another project slug when catalogue discovery fails', async () => {
    route.pathname = '/project/other'
    vi.stubGlobal('fetch', vi.fn((url) => url.endsWith('/api/projects')
      ? Promise.reject(new Error('Catalog unavailable'))
      : Promise.resolve({ ok: true, json: async () => ({
        ...fallbackManifest, project: { ...fallbackManifest.project, slug: 'other' },
      }) })))
    render(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'))
    expect(screen.getByTestId('project-slug')).toHaveTextContent('other')
    expect(fetch.mock.calls.map(([url]) => url)).toContainEqual(
      expect.stringContaining('/api/projects/other/manifest'))
  })

  describe('ready waits for the manifest of the requested slug (fork after "Fork & Edit")', () => {
    const serve = (manifestSlug) => vi.stubGlobal('fetch', vi.fn((url) => Promise.resolve({ ok: true, json: async () =>
      url.endsWith('/api/projects') ? [] : ({
        ...fallbackManifest, project: { ...fallbackManifest.project, slug: manifestSlug },
      }) })))

    it('becomes ready when the fork manifest names the fork slug', async () => {
      route.pathname = '/project/my-gridfinity-fork'
      serve('my-gridfinity-fork')
      render(<ManifestProvider><TestConsumer /></ManifestProvider>)
      await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'))
      expect(fetch.mock.calls.map(([url]) => url)).toContainEqual(
        expect.stringContaining('/api/projects/my-gridfinity-fork/manifest'))
    })

    it("never becomes ready on a manifest that still names its source's slug", async () => {
      route.pathname = '/project/my-gridfinity-fork'
      serve('gridfinity')
      render(<ManifestProvider><TestConsumer /></ManifestProvider>)
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/projects/my-gridfinity-fork/manifest'), expect.anything()))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(screen.queryByTestId('ready')?.textContent ?? 'false').toBe('false')
    })
  })

  it('loads the new manifest after cross-project navigation', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => Promise.resolve({ ok: true, json: async () =>
      url.endsWith('/api/projects') ? [] : ({
        ...fallbackManifest, project: { ...fallbackManifest.project,
          slug: url.includes('/other/') ? 'other' : 'gridfinity' },
      }) })))
    const { rerender } = render(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'))
    route.pathname = '/project/other'
    rerender(<ManifestProvider><TestConsumer /></ManifestProvider>)
    await waitFor(() => {
      expect(screen.getByTestId('project-slug')).toHaveTextContent('other')
      expect(screen.getByTestId('ready')).toHaveTextContent('true')
    })
  })

  it('provides fallback manifest data', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('bin-id').textContent).toBe('bin')
    expect(screen.getByTestId('default-grid-x').textContent).toBe('2')
    expect(screen.getByTestId('default-color-bin').textContent).toBe('#4a90d9')
    expect(screen.getByTestId('label').textContent).toBe('Hello')
    expect(screen.getByTestId('string-label').textContent).toBe('Plain')
    expect(screen.getByTestId('missing-mode').textContent).toBe('undefined')
  })

  it('getCameraViews returns views from manifest', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    const viewIds = screen.getByTestId('camera-views').textContent.split(',')
    expect(viewIds).toEqual(['iso', 'top', 'front'])
  })

  it('getGroupLabel returns translated group label', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('dim-label').textContent).toBe('Dimensions')
    expect(screen.getByTestId('mount-label').textContent).toBe('Montaje')
  })

  it('getGroupLabel returns groupId for unknown groups', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('missing-group').textContent).toBe('nonexistent')
  })

  it('getViewerConfig returns viewer settings', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    // The dual-kernel Gridfinity fallback manifest omits the `viewer` block, so the
    // accessor falls back to an empty object (consumers apply their own defaults).
    expect(screen.getByTestId('viewer-config').textContent).toBe('{}')
  })

  it('getEstimateConstants returns extended constants', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('wasm-multiplier').textContent).toBe('4')
    expect(screen.getByTestId('warning-threshold').textContent).toBe('90')
  })

  it('projectSlug is derived from manifest', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('project-slug').textContent).toBe('gridfinity')
  })

  it('getParametersForMode filters correctly for baseplate', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    const baseplateParamIds = screen.getByTestId('baseplate-params').textContent.split(',')
    // gridfinity scopes its CadQuery params with `modes` and its OpenSCAD
    // params with `visible_in_modes`; the filter honours both. Reading only
    // `visible_in_modes` let the bin-only grid_z/wall into baseplate (and into
    // cup, live on 2026-10-18).
    expect(baseplateParamIds).toContain('bp_thickness')
    expect(baseplateParamIds).toContain('grid_x')
    expect(baseplateParamIds).not.toContain('grid_z')
    expect(baseplateParamIds).not.toContain('wall')
    expect(baseplateParamIds).not.toContain('width_units')
  })

  it('projects list is empty when fetch fails (fallback mode)', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(screen.getByTestId('projects-count').textContent).toBe('0')
  })

  it('exposes switchProject function', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    // switchProject should be callable without error
    const btn = screen.getByTestId('switch-btn')
    expect(btn).toBeInTheDocument()
  })

  it('export_formats from fallback manifest and print_estimation undefined', async () => {
    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    // Gridfinity fallback manifest includes export_formats but not print_estimation
    expect(screen.getByTestId('export-formats').textContent).toBe('["stl","3mf","step","glb","gltf","obj"]')
    expect(screen.getByTestId('print-estimation').textContent).toBe('"undefined"')
  })

  it('fetches projects list from /api/projects on mount', async () => {
    const projectsList = [
      { slug: 'gridfinity', name: 'Gridfinity Extended', version: '1.0.0' },
      { slug: 'portacosas', name: 'Portacosas', version: '1.0.0' },
      { slug: 'ultimate-box', name: 'Ultimate Box', version: '0.1.0' },
      { slug: 'keyv2', name: 'KeyV2', version: '0.1.0' },
      { slug: 'multiboard', name: 'Multiboard', version: '0.1.0' },
      { slug: 'fasteners', name: 'Fasteners', version: '0.1.0' },
      { slug: 'gears', name: 'Gears', version: '0.1.0' },
      { slug: 'yapp-box', name: 'YAPP Box', version: '0.1.0' },
      { slug: 'stemfie', name: 'STEMFIE', version: '0.1.0' },
      { slug: 'polydice', name: 'Polydice', version: '0.1.0' },
      { slug: 'julia-vase', name: 'Julia Vase', version: '0.1.0' },
      { slug: 'voronoi', name: 'Voronoi Generator', version: '0.1.0' },
      { slug: 'maze', name: 'Maze Generator', version: '0.1.0' },
      { slug: 'relief', name: 'Text Relief Generator', version: '0.1.0' },
    ]

    const fetchMock = vi.fn()
    // First call: /api/projects
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(projectsList),
    })
    // Second call: /api/projects/gridfinity/manifest
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(fallbackManifest),
    })
    vi.stubGlobal('fetch', fetchMock)

    render(
      <ManifestProvider>
        <TestConsumer />
      </ManifestProvider>
    )

    await waitFor(() => expect(screen.queryByTestId('loading')).not.toBeInTheDocument())

    expect(fetchMock.mock.calls[0][0]).toContain('/api/projects')
    expect(screen.getByTestId('projects-count').textContent).toBe('14')
    expect(screen.getByTestId('project-slug').textContent).toBe('gridfinity')
  })
})


it('carries server render identity without changing the authored manifest', async () => {
  vi.stubGlobal('fetch', vi.fn((url) => Promise.resolve({
    ok: true,
    headers: new Headers({ 'X-Render-Revision': 'release-two' }),
    json: async () => url.endsWith('/api/projects') ? [] : fallbackManifest,
  })))
  render(<ManifestProvider><TestConsumer /></ManifestProvider>)
  await waitFor(() => expect(screen.getByTestId('render-revision')).toHaveTextContent('release-two'))
})
