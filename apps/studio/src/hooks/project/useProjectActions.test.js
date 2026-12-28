import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const sample = vi.hoisted(() => ({ current: null }))
vi.mock('./useSample', () => ({ useSample: () => sample.current }))
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('../../lib/downloadUtils', () => ({
  downloadFile: vi.fn().mockResolvedValue(),
  downloadZip: vi.fn().mockResolvedValue(),
}))
vi.mock('../../services/engine/verifyService', () => ({
  verify: vi.fn(),
}))
vi.mock('../../services/engine/renderService', () => ({
  renderParts: vi.fn(),
}))

import previews from '../../assets/installation-previews/manifest.json'
import { useProjectActions } from './useProjectActions'
import { toast } from 'sonner'
import { downloadFile, downloadZip } from '../../lib/downloadUtils'
import { verify } from '../../services/engine/verifyService'
import { renderParts } from '../../services/engine/renderService'

const t = (key, values) => values?.format ? `${key} ${values.format}` : key

function renderActions(overrides = {}) {
  const defaults = {
    parts: [],
    mode: 'basic',
    projectSlug: 'test-project',
    t,
    setLogs: vi.fn(),
    getDefaultParams: vi.fn(() => ({ x: 1 })),
    getDefaultColors: vi.fn(() => ['#fff']),
    setParams: vi.fn(),
    setColors: vi.fn(),
    setLooks: vi.fn(),
    setWireframe: vi.fn(),
    copyShareUrl: vi.fn().mockResolvedValue(true),
    handleGenerate: vi.fn(),
    handleExportImage: vi.fn(),
    handleExportAllViews: vi.fn(),
    params: { x: 1 },
    manifest: { modes: [{ id: 'basic', parts: ['body'] }], parameters: [] },
  }
  const opts = { ...defaults, ...overrides }
  return { ...renderHook(() => useProjectActions(opts)), opts }
}

describe('useProjectActions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sample.current = null
  })

  // ---------- handleShare ----------
  describe('handleShare', () => {
    it('explains why edited fitting studies cannot copy the original link', async () => {
      const study = previews.samples.plate
      sample.current = study.params
      const { result, opts } = renderActions({
        projectSlug: study.slug, mode: study.mode, params: { ...study.params, thickness: 7 },
      })
      await act(async () => result.current.handleShare())
      expect(opts.copyShareUrl).not.toHaveBeenCalled()
      expect(toast.error).toHaveBeenCalledWith('sample.share_original')
      expect(result.current.shareToast).toBe(false)
    })

    it('leaves ordinary fitting projects and the exact temporary study shareable', async () => {
      const study = previews.samples.pair
      const original = renderActions({ projectSlug: study.slug })
      await act(async () => original.result.current.handleShare())
      expect(original.opts.copyShareUrl).toHaveBeenCalledTimes(1)
      sample.current = study.params
      const exact = renderActions({ projectSlug: study.slug, mode: study.mode, params: study.params })
      await act(async () => exact.result.current.handleShare())
      expect(exact.opts.copyShareUrl).toHaveBeenCalledTimes(1)
    })

    it('copies share URL and shows success toast', async () => {
      const { result } = renderActions()
      await act(async () => {
        await result.current.handleShare()
      })
      expect(toast.success).toHaveBeenCalledWith('act.share_copied', { duration: 2000 })
    })

    it('sets shareToast temporarily on success', async () => {
      vi.useFakeTimers()
      const { result } = renderActions()
      await act(async () => {
        await result.current.handleShare()
      })
      expect(result.current.shareToast).toBe(true)
      act(() => { vi.advanceTimersByTime(2500) })
      expect(result.current.shareToast).toBe(false)
      vi.useRealTimers()
    })

    it('shows error toast when copy fails', async () => {
      const { result } = renderActions({
        copyShareUrl: vi.fn().mockResolvedValue(false),
      })
      await act(async () => {
        await result.current.handleShare()
      })
      expect(toast.error).toHaveBeenCalledWith('toast.share_failed')
    })
  })

  // ---------- handleVerify ----------
  describe('handleVerify', () => {
    it('calls verify and appends passed log', async () => {
      verify.mockResolvedValue({ passed: true, output: 'all good' })
      const setLogs = vi.fn()
      const parts = [{ url: 'u1', type: 'a' }]
      const { result } = renderActions({ parts, setLogs })
      await act(async () => {
        await result.current.handleVerify()
      })
      expect(verify).toHaveBeenCalledWith(parts, 'basic', 'test-project')
      // setLogs called multiple times (start, report, result)
      expect(setLogs).toHaveBeenCalled()
    })

    it('appends fail log when verify fails', async () => {
      verify.mockResolvedValue({ passed: false, output: 'failure' })
      const setLogs = vi.fn()
      const { result } = renderActions({ setLogs })
      await act(async () => {
        await result.current.handleVerify()
      })
      // last setLogs call should include fail key
      const lastCall = setLogs.mock.calls[setLogs.mock.calls.length - 1]
      const updater = lastCall[0]
      expect(typeof updater).toBe('function')
      expect(updater('')).toContain('log.fail')
    })

    it('logs client-side fallback note when verify returns source=client', async () => {
      verify.mockResolvedValue({ passed: true, output: 'manifold ok', source: 'client' })
      const setLogs = vi.fn()
      const parts = [{ url: 'u1', type: 'a' }]
      const { result } = renderActions({ parts, setLogs })
      await act(async () => {
        await result.current.handleVerify()
      })
      const allLogUpdates = setLogs.mock.calls.map(c => c[0])
      const fallbackUpdater = allLogUpdates.find(
        fn => typeof fn === 'function' && fn('').includes('upgrade to Pro')
      )
      expect(fallbackUpdater).toBeDefined()
      expect(fallbackUpdater('')).toContain('Verified in browser')
    })

    it('handles verify error gracefully', async () => {
      verify.mockRejectedValue(new Error('network'))
      const setLogs = vi.fn()
      const { result } = renderActions({ setLogs })
      await act(async () => {
        await result.current.handleVerify()
      })
      const lastCall = setLogs.mock.calls[setLogs.mock.calls.length - 1]
      const updater = lastCall[0]
      expect(updater('')).toContain('network')
    })
  })

  // ---------- handleRenderAndDownloadStl ----------
  describe('handleRenderAndDownloadStl', () => {
    const press = async (overrides) => {
      const { result } = renderActions(overrides)
      let said
      await act(async () => { said = await result.current.handleRenderAndDownloadStl() })
      return said
    }

    it('saves the render it asked for, not the parts still on the page', async () => {
      const handleGenerate = vi.fn().mockResolvedValue({ parts: [{ type: 'body', url: 'http://new.glb', download_url: 'http://new.stl' }] })
      const said = await press({ parts: [{ type: 'body', url: 'http://old.stl' }], handleGenerate })
      expect(handleGenerate).toHaveBeenCalledWith(false, null, { confirmed: true, join: true })
      expect(downloadFile).toHaveBeenCalledExactlyOnceWith('http://new.stl', 'test-project_basic_body.stl')
      expect(renderParts).not.toHaveBeenCalled()
      expect(said).toBeNull()
    })

    it('is an STL whatever format the Export tab was left on', async () => {
      const handleGenerate = vi.fn().mockResolvedValue({ parts: [{ type: 'body', url: 'http://new.step' }] })
      renderParts.mockResolvedValue([{ type: 'body', url: 'http://new.stl' }])
      await press({ exportFormat: 'step', handleGenerate })
      expect(renderParts.mock.calls[0][3]).toMatchObject({ exportFormat: 'stl' })
      expect(downloadFile).toHaveBeenCalledWith('http://new.stl', 'test-project_basic_body.stl')
    })

    it.each([
      ['the render failed', {}, 'storefront.download_failed'],
      ['the render left nothing', { parts: [] }, 'storefront.download_failed'],
      ['the server is busy, with its own words', { notice: 'Busy until 15:00' }, 'Busy until 15:00'],
      ['the render was replaced or the upgrade prompt is up', undefined, null],
    ])('saves nothing and answers for it when %s', async (_, outcome, expected) => {
      const said = await press({ handleGenerate: vi.fn().mockResolvedValue(outcome) })
      expect(said).toBe(expected)
      expect(downloadFile).not.toHaveBeenCalled()
      expect(downloadZip).not.toHaveBeenCalled()
    })

    it.each([
      ['one file', [{ type: 'a', url: 'http://a.stl' }], downloadFile],
      ['a ZIP', [{ type: 'a', url: 'http://a.stl' }, { type: 'b', url: 'http://b.stl' }], downloadZip],
    ])('says so when saving %s fails', async (_, parts, save) => {
      save.mockRejectedValueOnce(new Error('Download failed (HTTP 404)'))
      expect(await press({ handleGenerate: vi.fn().mockResolvedValue({ parts }) })).toBe('storefront.download_failed')
    })
  })

  // ---------- handleDownloadStl ----------
  describe('handleDownloadStl', () => {
    it('is a no-op when parts is empty', async () => {
      const { result } = renderActions({ parts: [] })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(downloadFile).not.toHaveBeenCalled()
      expect(downloadZip).not.toHaveBeenCalled()
    })

    it('downloads single GLB part directly without re-render', async () => {
      const parts = [{ url: 'http://file.glb', type: 'body' }]
      const { result } = renderActions({ parts, exportFormat: 'glb' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'http://file.glb',
        'test-project_basic_body.glb'
      )
    })

    it('triggers render for non-GLB single part download', async () => {
      const parts = [{ url: 'http://file.glb', type: 'body' }]
      renderParts.mockResolvedValue([{ url: 'http://file.stl', type: 'body' }])
      const { result } = renderActions({ parts })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'http://file.stl',
        'test-project_basic_body.stl'
      )
    })

    it('downloads multiple parts as zip via re-render', async () => {
      const parts = [
        { url: 'http://a.glb', type: 'top' },
        { url: 'http://b.glb', type: 'bottom' },
      ]
      renderParts.mockResolvedValue([
        { url: 'http://a.stl', type: 'top' },
        { url: 'http://b.stl', type: 'bottom' },
      ])
      const setLogs = vi.fn()
      const { result } = renderActions({ parts, setLogs })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(downloadZip).toHaveBeenCalled()
      const zipCall = downloadZip.mock.calls[0]
      expect(zipCall[0]).toHaveLength(2)
      expect(zipCall[1]).toBe('test-project_basic_all_parts.zip')
    })

    it('handles zip download error', async () => {
      downloadZip.mockRejectedValue(new Error('zip fail'))
      const parts = [
        { url: 'http://a.glb', type: 'top' },
        { url: 'http://b.glb', type: 'bottom' },
      ]
      renderParts.mockResolvedValue([
        { url: 'http://a.stl', type: 'top' },
        { url: 'http://b.stl', type: 'bottom' },
      ])
      const setLogs = vi.fn()
      const { result } = renderActions({ parts, setLogs })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      const lastCall = setLogs.mock.calls[setLogs.mock.calls.length - 1]
      const updater = lastCall[0]
      expect(updater('')).toContain('zip fail')
    })

    it.each([
      ['STL only', [{ type: 'body', url: 'http://x/part.stl' }]],
      ['a declared STL blob', [{ type: 'body', url: 'blob:abc', format: 'stl' }]],
      ['a mixed archive', [{ type: 'a', url: 'a.step' }, { type: 'b', url: 'b.stl' }]],
      ['no files', []],
    ])('fails a STEP download closed when the rerender returns %s', async (_, response) => {
      renderParts.mockResolvedValue(response)
      const { result } = renderActions({ parts: [{ type: 'body', url: 'a.glb' }], exportFormat: 'step' })
      await act(async () => { await result.current.handleDownloadStl() })
      expect(downloadFile).not.toHaveBeenCalled()
      expect(downloadZip).not.toHaveBeenCalled()
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('STEP'))
    })

    it('selects a matching upper-case extension even when the other URL comes first', async () => {
      const parts = [{ type: 'body', url: 'http://x/a.GLB?t=1', download_url: 'http://x/a.stl' }]
      const { result } = renderActions({ parts, exportFormat: 'glb' })
      await act(async () => { await result.current.handleDownloadStl() })
      expect(downloadFile).toHaveBeenCalledWith(parts[0].url, 'test-project_basic_body.glb')
      expect(renderParts).not.toHaveBeenCalled()
    })

    it('renders in STEP format for export', async () => {
      const parts = [{ url: 'http://file.glb', type: 'body' }]
      renderParts.mockResolvedValue([{ url: 'http://file.step', type: 'body' }])
      const { result } = renderActions({ parts, exportFormat: 'step' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).toHaveBeenCalledWith(
        'basic',
        { x: 1 },
        expect.any(Object),
        expect.objectContaining({ exportFormat: 'step', purpose: 'download' })
      )
      expect(downloadFile).toHaveBeenCalledWith(
        'http://file.step',
        'test-project_basic_body.step'
      )
    })

    it('handles render error during export', async () => {
      const parts = [{ url: 'http://file.glb', type: 'body' }]
      renderParts.mockRejectedValue(new Error('render failed'))
      const setLogs = vi.fn()
      const { result } = renderActions({ parts, setLogs, exportFormat: 'step' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(downloadFile).not.toHaveBeenCalled()
      const lastCall = setLogs.mock.calls[setLogs.mock.calls.length - 1]
      const updater = lastCall[0]
      expect(updater('')).toContain('render failed')
    })

    it('prefers download_url over url when backend returns both (STL fix)', async () => {
      // The backend now returns url=GLB (for viewer) and download_url=STL (for download).
      // handleDownloadStl must use download_url so the user receives a real STL file.
      const parts = [{ url: 'http://file.glb', type: 'body' }]
      renderParts.mockResolvedValue([{
        url: 'http://file.glb',         // viewer_url mapped to url by renderService
        download_url: 'http://file.stl', // actual requested format
        type: 'body',
      }])
      const { result } = renderActions({ parts })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(downloadFile).toHaveBeenCalledWith(
        'http://file.stl',
        'test-project_basic_body.stl'
      )
    })

    it('uses download_url for each part in multi-part zip (STL fix)', async () => {
      const parts = [
        { url: 'http://a.glb', type: 'top' },
        { url: 'http://b.glb', type: 'bottom' },
      ]
      renderParts.mockResolvedValue([
        { url: 'http://a.glb', download_url: 'http://a.stl', type: 'top' },
        { url: 'http://b.glb', download_url: 'http://b.stl', type: 'bottom' },
      ])
      const { result } = renderActions({ parts })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(downloadZip).toHaveBeenCalled()
      const [items] = downloadZip.mock.calls[0]
      expect(items[0].url).toBe('http://a.stl')
      expect(items[1].url).toBe('http://b.stl')
    })

    // ---------- viewport-match: skip re-render when viewer already has format ----------
    it('skips re-render when viewer parts have matching download_url extension', async () => {
      // Viewer rendered STL — download_url already points to the exact geometry displayed
      const parts = [{
        url: 'http://backend/rack.glb?t=123',
        download_url: 'http://backend/rack.stl?t=123',
        type: 'body',
      }]
      const { result } = renderActions({ parts, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'http://backend/rack.stl?t=123',
        'test-project_basic_body.stl'
      )
    })

    it('skips re-render for multi-part when all parts have matching download_url', async () => {
      const parts = [
        { url: 'http://a.glb?t=1', download_url: 'http://a.stl?t=1', type: 'top' },
        { url: 'http://b.glb?t=1', download_url: 'http://b.stl?t=1', type: 'bottom' },
      ]
      const setLogs = vi.fn()
      const { result } = renderActions({ parts, setLogs, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadZip).toHaveBeenCalled()
      const [items] = downloadZip.mock.calls[0]
      expect(items[0].url).toBe('http://a.stl?t=1')
      expect(items[1].url).toBe('http://b.stl?t=1')
    })

    // ---------- browser (WASM) renders: the format is on the part, not the URL ----------
    //
    // `renderWasm` pushes `{ type, blob, url, format: 'stl' }`. The URL is a
    // `blob:<origin>/<uuid>` — it never carries an extension — so before
    // `format` existed these parts read as "not STL" and pressing Download STL
    // re-rendered geometry the page was already displaying. Because
    // `canBrowserEmitFormat('stl')` is true, placement rule 4 does not pin that
    // re-render to the browser, so it could land on the server queue: the
    // nightly browser audit's `downloads STL for holder mode` (custom-msh, an
    // OpenSCAD/browser-placed cartridge) timed out waiting 60 s for a `download`
    // event behind a queue four jobs deep, three nights running (#79).
    it('downloads a browser-rendered part without re-rendering (issue #79)', async () => {
      const parts = [{
        type: 'holder_body',
        url: 'blob:http://localhost:5173/2b1f-4c',
        format: 'stl',
      }]
      const { result } = renderActions({ parts, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'blob:http://localhost:5173/2b1f-4c',
        'test-project_basic_holder_body.stl'
      )
    })

    it('zips browser-rendered multi-part without re-rendering', async () => {
      const parts = [
        { type: 'top', url: 'blob:http://localhost:5173/aaa', format: 'stl' },
        { type: 'bottom', url: 'blob:http://localhost:5173/bbb', format: 'stl' },
      ]
      const { result } = renderActions({ parts, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      const [items] = downloadZip.mock.calls[0]
      expect(items.map(i => i.url))
        .toEqual(['blob:http://localhost:5173/aaa', 'blob:http://localhost:5173/bbb'])
    })

    it('still re-renders a browser part when another format is asked for', async () => {
      // The browser kernel emits STL and nothing else, so GLB genuinely needs a
      // render — `format` must not short-circuit a format the part does not hold.
      const parts = [{ type: 'body', url: 'blob:http://localhost:5173/ccc', format: 'stl' }]
      renderParts.mockResolvedValue([{ type: 'body', url: 'http://backend/body.glb' }])
      const { result } = renderActions({ parts, exportFormat: 'glb' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'http://backend/body.glb',
        'test-project_basic_body.glb'
      )
    })

    // An L2 (IndexedDB) cache hit rebuilds both blobs, so both URLs are
    // extension-less and each states its own format.
    it('downloads an L2-restored part via download_format without re-rendering', async () => {
      const parts = [{
        type: 'body',
        url: 'blob:http://localhost:5173/viewer',
        isGlb: true,
        download_url: 'blob:http://localhost:5173/download',
        download_format: 'stl',
      }]
      const { result } = renderActions({ parts, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'blob:http://localhost:5173/download',
        'test-project_basic_body.stl'
      )
    })

    it('re-renders when export format differs from viewer parts', async () => {
      // Viewer has STL, but user wants STEP — must re-render
      const parts = [{
        url: 'http://backend/rack.glb?t=123',
        download_url: 'http://backend/rack.stl?t=123',
        type: 'body',
      }]
      renderParts.mockResolvedValue([{
        url: 'http://backend/rack.step',
        type: 'body',
      }])
      const { result } = renderActions({ parts, exportFormat: 'step' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).toHaveBeenCalledWith(
        'basic',
        { x: 1 },
        expect.any(Object),
        expect.objectContaining({ exportFormat: 'step', purpose: 'download' })
      )
      expect(downloadFile).toHaveBeenCalledWith(
        'http://backend/rack.step',
        'test-project_basic_body.step'
      )
    })

    it('uses viewer url for GLB download when viewer has GLB', async () => {
      // Viewer always has GLB at part.url — should use it directly
      const parts = [{
        url: 'http://backend/rack.glb?t=123',
        download_url: 'http://backend/rack.stl?t=123',
        type: 'body',
      }]
      const { result } = renderActions({ parts, exportFormat: 'glb' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'http://backend/rack.glb?t=123',
        'test-project_basic_body.glb'
      )
    })

    it('skips re-render for L2 cache blob URLs with #.stl fragment hint', async () => {
      // L2 (IndexedDB) restore creates blob URLs tagged with #.stl
      const parts = [{
        url: 'blob:https://example.com/viewer-uuid',
        download_url: 'blob:https://example.com/download-uuid#.stl',
        type: 'body',
        isGlb: true,
      }]
      const { result } = renderActions({ parts, exportFormat: 'stl' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'blob:https://example.com/download-uuid#.stl',
        'test-project_basic_body.stl'
      )
    })

    it('uses viewer blob URL for GLB download via isGlb fallback', async () => {
      // L2 cache: blob URLs have no extension, but isGlb flag is set
      const parts = [{
        url: 'blob:https://example.com/viewer-uuid',
        download_url: 'blob:https://example.com/download-uuid#.stl',
        type: 'body',
        isGlb: true,
      }]
      const { result } = renderActions({ parts, exportFormat: 'glb' })
      await act(async () => {
        await result.current.handleDownloadStl()
      })
      expect(renderParts).not.toHaveBeenCalled()
      expect(downloadFile).toHaveBeenCalledWith(
        'blob:https://example.com/viewer-uuid',
        'test-project_basic_body.glb'
      )
    })
  })

  // ---------- handleReset ----------
  describe('handleReset', () => {
    it('resets params, colors, looks, and wireframe', () => {
      const { result, opts } = renderActions()
      act(() => {
        result.current.handleReset()
      })
      expect(opts.setParams).toHaveBeenCalledWith({ x: 1 })
      expect(opts.setColors).toHaveBeenCalledWith(['#fff'])
      expect(opts.setLooks).toHaveBeenCalledWith({})
      expect(opts.setWireframe).toHaveBeenCalledWith(false)
    })
  })

  // ---------- passthrough exports ----------
  it('passes through handleExportImage', () => {
    const exportImage = vi.fn()
    const { result } = renderActions({ handleExportImage: exportImage })
    expect(result.current.handleExportImage).toBe(exportImage)
  })

  it('passes through handleExportAllViews', () => {
    const exportAll = vi.fn()
    const { result } = renderActions({ handleExportAllViews: exportAll })
    expect(result.current.handleExportAllViews).toBe(exportAll)
  })

  it('shareToast initializes to false', () => {
    const { result } = renderActions()
    expect(result.current.shareToast).toBe(false)
  })
})
