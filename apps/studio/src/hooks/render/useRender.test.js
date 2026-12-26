import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useRender } from './useRender'

vi.mock('../../services/engine/renderService', () => ({
  renderParts: vi.fn(() => Promise.resolve([{ type: 'main', url: 'blob:mock' }])),
  cancelRender: vi.fn(() => Promise.resolve()),
  cancelRenderOnUnload: vi.fn(() => true),
  cancelSupersededRender: vi.fn(() => false),
  estimateRenderTime: vi.fn(() => 10),
}))

vi.mock('../system/useUpgradePrompt', () => ({
  useUpgradePrompt: () => ({ triggerUpgradePrompt: vi.fn() }),
}))

vi.mock('../../services/cache/renderCache', () => ({
  makeCacheKey: vi.fn(async (...args) => JSON.stringify(args)),
  get: vi.fn(async () => null),
  put: vi.fn(async () => {}),
}))

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
}))

const mockManifest = {
  parameters: [{ id: 'size' }],
  estimate_constants: { warning_threshold_seconds: 60 },
}

// Stands in for LanguageProvider's t. Real locale strings are not loaded here,
// so the interpolation params are appended to the key instead of substituted
// into it — that keeps them assertable without pinning English wording.
const mockT = (key, params) =>
  params ? `${key} ${Object.values(params).join(' ')}` : key
const mockGetCacheKey = (m, p) => JSON.stringify({ mode: m, ...p })

function renderUseRender(overrides = {}) {
  return renderHook(() =>
    useRender({
      mode: 'unit',
      params: { size: 20 },
      manifest: mockManifest,
      t: mockT,
      getCacheKey: mockGetCacheKey,
      project: 'test',
      ...overrides,
    })
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useRender', () => {
  it('returns initial state', () => {
    const { result } = renderUseRender()
    expect(result.current.parts).toEqual([])
    expect(result.current.loading).toBe(false)
    expect(result.current.progress).toBe(0)
  })

  it('handleGenerate calls renderParts and sets parts', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    expect(renderParts).toHaveBeenCalled()
    expect(result.current.parts).toHaveLength(1)
  })

  it('cache hit returns cached parts without calling renderParts', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    // First call populates cache
    await act(async () => {
      await result.current.handleGenerate(true)
    })
    renderParts.mockClear()

    // Second call should hit cache
    await act(async () => {
      await result.current.handleGenerate()
    })
    expect(renderParts).not.toHaveBeenCalled()
  })

  // --- Automatic vs user-initiated generation ------------------------------
  // The studio auto-generates on load and on every param change (the debounced
  // effect in useProjectParams). Handing that path the same confirm modal meant
  // a cartridge whose default estimates over threshold — gridfinity's cadquery
  // `bin` is ~2 min — opened a pointer-blocking Radix alertdialog on every
  // single page load, before the visitor had asked for anything at all.

  it('an automatic render over the threshold renders nothing and opens no modal', async () => {
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    const { toast } = await import('sonner')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(false, null, { automatic: true })
    })

    expect(result.current.showConfirmDialog).toBe(false)
    expect(renderParts).not.toHaveBeenCalled()
    // The visitor is told, without being blocked.
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(toast.info.mock.calls[0][0]).toContain('toast.auto_render_skipped')
    // ~2 min, from the 120s estimate.
    expect(toast.info.mock.calls[0][0]).toContain('2')
    // The estimate is still recorded, so a later surface can show it.
    expect(result.current.pendingEstimate).toBe(120)
  })

  it('an automatic render under the threshold renders without a notice', async () => {
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    const { toast } = await import('sonner')
    estimateRenderTime.mockReturnValue(10)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(false, null, { automatic: true })
    })

    expect(renderParts).toHaveBeenCalled()
    expect(result.current.parts).toHaveLength(1)
    expect(result.current.showConfirmDialog).toBe(false)
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('a user-initiated render over the threshold still opens the confirm modal', async () => {
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    const { toast } = await import('sonner')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate()
    })

    expect(result.current.showConfirmDialog).toBe(true)
    expect(result.current.pendingEstimate).toBe(120)
    expect(renderParts).not.toHaveBeenCalled()
    // The modal is the notice here; a toast on top of it would be noise.
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('confirming after an automatic skip renders', async () => {
    // The skip leaves no pendingPayload, so Generate — not the skipped
    // automatic attempt — is what starts the render.
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(false, null, { automatic: true })
    })
    expect(renderParts).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.handleGenerate()
    })
    expect(result.current.showConfirmDialog).toBe(true)

    await act(async () => {
      result.current.handleConfirmRender()
    })
    expect(renderParts).toHaveBeenCalled()
  })

  it('estimate above threshold opens confirm dialog', async () => {
    const { estimateRenderTime } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate()
    })

    expect(result.current.showConfirmDialog).toBe(true)
    expect(result.current.pendingEstimate).toBe(120)
  })

  it('handleCancelRender closes dialog', async () => {
    const { estimateRenderTime } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate()
    })

    act(() => {
      result.current.handleCancelRender()
    })

    expect(result.current.showConfirmDialog).toBe(false)
  })

  it('handleCancelGenerate aborts and calls cancelRender', async () => {
    const { cancelRender } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    await act(async () => {
      result.current.handleCancelGenerate()
    })

    expect(cancelRender).toHaveBeenCalled()
  })

  it('handleConfirmRender closes dialog and renders without re-asking for the estimate', async () => {
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(120)

    const { result } = renderUseRender()

    // Trigger confirm dialog
    await act(async () => {
      await result.current.handleGenerate()
    })
    expect(result.current.showConfirmDialog).toBe(true)

    // Confirm render
    await act(async () => {
      result.current.handleConfirmRender()
    })

    // Dialog should close
    expect(result.current.showConfirmDialog).toBe(false)
    // renderParts should have been called (the confirmation skips the estimate)
    expect(renderParts).toHaveBeenCalled()
    // ...but it is NOT a force regenerate: confirming a long render must not
    // send ignore_cache, or the server re-renders (and charges a free tier's
    // Commons quota for) a result its cache already holds.
    expect(renderParts.mock.calls.at(-1)[3].ignoreCache).toBe(false)
  })

  it('Force regenerate still ignores the cache', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    expect(renderParts.mock.calls.at(-1)[3].ignoreCache).toBe(true)
  })

  it('render error with HTTP 403 triggers upgrade prompt', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockRejectedValueOnce(new Error('HTTP 403 Forbidden'))

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    // After the timeout clears loading
    await act(async () => {
      await new Promise(r => setTimeout(r, 600))
    })

    // The upsell copy is i18n'd (tier.upgrade_cloud_render); the test harness's
    // t() echoes the key back.
    expect(result.current.logs).toContain('tier.upgrade_cloud_render')
    expect(result.current.loading).toBe(false)
  })

  it('render error with Pro tier required triggers upgrade prompt', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockRejectedValueOnce(new Error('Pro tier required'))

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    await act(async () => {
      await new Promise(r => setTimeout(r, 600))
    })

    // The upsell copy is i18n'd (tier.upgrade_cloud_render); the test harness's
    // t() echoes the key back.
    expect(result.current.logs).toContain('tier.upgrade_cloud_render')
  })

  it('render error with generic message does not trigger upgrade prompt', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockRejectedValueOnce(new Error('OpenSCAD compilation error'))

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    await act(async () => {
      await new Promise(r => setTimeout(r, 600))
    })

    expect(result.current.logs).toContain('OpenSCAD compilation error')
    expect(result.current.logs).not.toContain('Unlock cloud rendering')
  })

  it('abort error logs cancelled message', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const abortErr = new Error('Aborted')
    abortErr.name = 'AbortError'
    renderParts.mockRejectedValueOnce(abortErr)

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    expect(result.current.logs).toContain('log.cancelled')
  })

  it('checkCache returns cached parts or undefined', async () => {
    const { result } = renderUseRender()

    // Before render, cache is empty
    expect(result.current.checkCache('anything')).toBeUndefined()

    // After render, cache is populated
    await act(async () => {
      await result.current.handleGenerate(true)
    })

    const key = JSON.stringify({ mode: 'unit', size: 20 })
    expect(result.current.checkCache(key)).toHaveLength(1)
  })

  it('evictCache removes an entry from the L1 in-memory cache', async () => {
    const { result } = renderUseRender()

    // Populate cache via a force render
    await act(async () => {
      await result.current.handleGenerate(true)
    })

    const key = JSON.stringify({ mode: 'unit', size: 20 })
    expect(result.current.checkCache(key)).toHaveLength(1)

    // Evict the entry
    act(() => {
      result.current.evictCache(key)
    })

    // Cache should now be empty for that key
    expect(result.current.checkCache(key)).toBeUndefined()
  })

  it('evictCache after blob revocation causes next forced render to call backend', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    // First render populates L1 cache
    await act(async () => {
      await result.current.handleGenerate(true)
    })
    expect(renderParts).toHaveBeenCalledTimes(1)
    renderParts.mockClear()

    const key = JSON.stringify({ mode: 'unit', size: 20 })

    // Confirm cache is populated
    expect(result.current.checkCache(key)).toHaveLength(1)

    // Simulate blob revocation by evicting the cache key (as done in useProjectParams cleanup)
    act(() => {
      result.current.evictCache(key)
    })

    // L1 cache entry must now be gone
    expect(result.current.checkCache(key)).toBeUndefined()

    // A forced render (bypassing L2 as well) must call the backend
    await act(async () => {
      await result.current.handleGenerate(true)
    })
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it('onProgress updates progress and phase', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockImplementationOnce((_mode, _params, _manifest, opts) => {
      opts.onProgress({ percent: 50, phase: 'compiling', log: 'Step 1 done' })
      opts.onProgress({ percent: 75 })
      opts.onProgress({ phase: 'rendering' })
      return Promise.resolve([{ type: 'main', url: 'blob:x' }])
    })

    const { result } = renderUseRender()

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    expect(result.current.logs).toContain('Step 1 done')
  })

  it('handleCancelGenerate with active abort controller calls abort', async () => {
    const { renderParts, cancelRender } = await import('../../services/engine/renderService')
    // Make renderParts hang to keep the controller alive
    let resolveRender
    renderParts.mockImplementationOnce(() => new Promise(r => { resolveRender = r }))

    const { result } = renderUseRender()

    // Start render (don't await)
    act(() => {
      result.current.handleGenerate(true)
    })

    // Cancel while render is in progress
    await act(async () => {
      await result.current.handleCancelGenerate()
    })

    expect(cancelRender).toHaveBeenCalled()
    // Resolve to clean up
    resolveRender([])
  })

  it('passes exportFormat to renderParts', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { result } = renderUseRender({ exportFormat: 'step' })

    await act(async () => {
      await result.current.handleGenerate(true)
    })

    expect(renderParts).toHaveBeenCalledWith(
      'unit',
      { size: 20 },
      mockManifest,
      expect.objectContaining({ exportFormat: 'step' })
    )
  })

  // --- Cancelling an abandoned render --------------------------------------
  // Nightly run #171 made ~95 navigations in 40 minutes and produced ZERO
  // `render-cancel` calls: nothing cancelled on the way out, so every abandoned
  // render ran to completion against the single render worker while a live
  // user's render queued behind it. Starvation, not waste.

  /** Start a render, let its `job` event land, and leave it in flight. */
  async function startRenderAndPublishJob(result, target = { request_id: 'req-1', job_ids: ['job-1'] }) {
    const { renderParts } = await import('../../services/engine/renderService')
    let resolveRender
    renderParts.mockImplementationOnce((mode, params, manifest, opts) => {
      opts.onJob?.(target)
      return new Promise(resolve => { resolveRender = resolve })
    })
    act(() => { result.current.handleGenerate(true) })
    return () => resolveRender?.([])
  }

  it('cancels on pagehide while a render is in flight', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()
    const finish = await startRenderAndPublishJob(result)

    act(() => { window.dispatchEvent(new Event('pagehide')) })

    expect(cancelRenderOnUnload).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
  })

  it('cancels on unmount while a render is in flight', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { result, unmount } = renderUseRender()
    const finish = await startRenderAndPublishJob(result)

    act(() => { unmount() })

    expect(cancelRenderOnUnload).toHaveBeenCalledTimes(1)
    finish()
  })

  it('sends nothing on pagehide when no render is in flight', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    renderUseRender()

    act(() => { window.dispatchEvent(new Event('pagehide')) })

    expect(cancelRenderOnUnload).not.toHaveBeenCalled()
  })

  it('sends nothing on unmount after the render has finished', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { result, unmount } = renderUseRender()

    await act(async () => { await result.current.handleGenerate(true) })
    act(() => { unmount() })

    // The stream is over: holding its ids would fire a cancel at a finished render.
    expect(cancelRenderOnUnload).not.toHaveBeenCalled()
  })

  it('cancels only once when pagehide is followed by unmount', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { result, unmount } = renderUseRender()
    const finish = await startRenderAndPublishJob(result)

    act(() => { window.dispatchEvent(new Event('pagehide')) })
    act(() => { unmount() })

    expect(cancelRenderOnUnload).toHaveBeenCalledTimes(1)
    finish()
  })

  it('stops listening for pagehide after unmount', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { unmount } = renderUseRender()

    act(() => { unmount() })
    act(() => { window.dispatchEvent(new Event('pagehide')) })

    expect(cancelRenderOnUnload).not.toHaveBeenCalled()
  })

  it('ignores a late completion and progress after the replacement has finished', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    let finish, progress
    renderParts.mockImplementationOnce((_, __, ___, opts) => {
      progress = opts.onProgress
      return new Promise(resolve => { finish = resolve })
    }).mockResolvedValueOnce([{ type: 'new', url: '/new.glb' }])
    const { result } = renderUseRender()
    let old
    act(() => { old = result.current.handleGenerate(true) })
    await act(async () => { await result.current.handleGenerate(true) })
    await act(async () => {
      progress({ percent: 7, log: 'old-progress' })
      finish([{ type: 'old', url: '/old.glb' }])
      await old
    })
    expect(result.current.parts[0].type).toBe('new')
    expect(result.current.checkCache(mockGetCacheKey('unit', { size: 20 }))[0].type).toBe('new')
    expect(result.current.logs).not.toContain('old-progress')
  })

  it('drops a late persistent cache miss instead of cancelling a newer render', async () => {
    const cache = await import('../../services/cache/renderCache')
    const { renderParts } = await import('../../services/engine/renderService')
    const { estimateRenderTime } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(10)
    let finish, old
    cache.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { result } = renderUseRender({ renderRevision: 'rev' })
    await act(async () => { old = result.current.handleGenerate() })
    await act(async () => { await result.current.handleGenerate(true) })
    await act(async () => { finish(null); await old })
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it('keeps the active cancellation target after a superseded stream settles', async () => {
    const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()
    const first = await startRenderAndPublishJob(result)
    const second = await startRenderAndPublishJob(result, { request_id: 'req-2' })
    await act(async () => { first() })
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(cancelRenderOnUnload).toHaveBeenCalledTimes(1)
    await act(async () => { second() })
  })

  it.each(['hit', 'miss', 'error'])('drops a late cache %s after an input change before Generate', async outcome => {
    const cache = await import('../../services/cache/renderCache')
    const { renderParts } = await import('../../services/engine/renderService')
    let finish, old
    cache.get.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finish = () => {
        if (outcome === 'error') reject(new Error('IndexedDB unavailable'))
        else resolve(outcome === 'miss' ? null : [{ type: 'old', blob: new Blob(['old']) }])
      }
    }))
    const { result, rerender } = renderHook(size => useRender({
      mode: 'unit', params: { size }, manifest: mockManifest, t: mockT, getCacheKey: mockGetCacheKey,
      renderRevision: 'rev',
    }), { initialProps: 20 })
    await act(async () => { old = result.current.handleGenerate() })
    act(() => { rerender(30) })
    await act(async () => { finish(); await old })
    expect(renderParts).not.toHaveBeenCalled()
    expect(result.current.parts).toEqual([])
    expect(result.current.loading).toBe(false)
  })

  it('an automatic request cannot displace a caller waiting on the cache', async () => {
    const cache = await import('../../services/cache/renderCache')
    const { renderParts } = await import('../../services/engine/renderService')
    let finish, asked
    cache.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { result } = renderUseRender({ renderRevision: 'rev' })
    await act(async () => { asked = result.current.handleGenerate(false, null, { confirmed: true, join: true }) })
    await act(async () => { await result.current.handleGenerate(false, null, { automatic: true }) })
    expect(cache.get).toHaveBeenCalledTimes(1)
    await act(async () => { finish(null); await asked })
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect((await asked).parts).toHaveLength(1)
  })

  it('does not reset the new progress from an older completion timer', async () => {
    vi.useFakeTimers()
    try {
      const { result } = renderUseRender()
      await act(async () => { await result.current.handleGenerate(true) })
      const finish = await startRenderAndPublishJob(result)
      act(() => { vi.advanceTimersByTime(600) })
      expect(result.current.loading).toBe(true)
      expect(result.current.progress).toBeGreaterThan(0)
      await act(async () => { finish() })
    } finally {
      vi.useRealTimers()
    }
  })

  // --- Superseding renders --------------------------------------------------

  it('a new render cancels the one it supersedes, server-side as well as locally', async () => {
    const { cancelSupersededRender } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()
    const finish = await startRenderAndPublishJob(result)

    // Aborting the fetch only stops THIS page reading the stream; the server
    // keeps rendering unless it is told to stop.
    await act(async () => { await result.current.handleGenerate(true) })

    expect(cancelSupersededRender).toHaveBeenCalled()
    finish()
  })

  it('the first render of a session supersedes nothing', async () => {
    const { cancelSupersededRender } = await import('../../services/engine/renderService')
    const { result } = renderUseRender()

    await act(async () => { await result.current.handleGenerate(true) })

    // It is still called — the service is the one that knows whether anything
    // is in flight — but it must report that there was nothing to cancel.
    expect(cancelSupersededRender).toHaveReturnedWith(false)
  })

  // A replaced render settles after its successor has started. Its cleanup used
  // to run on the successor's state: half a second later the page looked idle
  // and Cancel was gone, with the new render still running.
  describe('while the render that replaced another is still running', () => {
    /** Holds every render until told otherwise; rejects on abort, as the service does. */
    async function holdRenders() {
      const { renderParts } = await import('../../services/engine/renderService')
      const calls = []
      const hold = (mode, params, manifest, opts) => new Promise((resolve, reject) => {
        calls.push({ opts, resolve })
        opts.abortSignal.addEventListener('abort', () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
        })
      })
      renderParts.mockImplementationOnce(hold).mockImplementationOnce(hold)
      return calls
    }

    async function replaceOneRender() {
      const calls = await holdRenders()
      const { result } = renderUseRender()
      await act(async () => { result.current.handleGenerate(true) })
      await act(async () => { result.current.handleGenerate(true) })
      expect(calls).toHaveLength(2)
      return { calls, result }
    }

    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('stays busy, and keeps the progress the new render reports', async () => {
      const { calls, result } = await replaceOneRender()
      expect(calls[0].opts.abortSignal.aborted).toBe(true)
      act(() => { calls[1].opts.onProgress({ percent: 40 }) })

      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })

      expect(result.current.loading).toBe(true)
      expect(result.current.progress).toBe(40)
      expect(result.current.progressPhase).toBe('phase.compiling')
    })

    it('Cancel stops the new render', async () => {
      const { calls, result } = await replaceOneRender()
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(calls[1].opts.abortSignal.aborted).toBe(false)

      await act(async () => { await result.current.handleCancelGenerate() })
      expect(calls[1].opts.abortSignal.aborted).toBe(true)

      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(result.current.loading).toBe(false)
      expect(result.current.logs.match(/log\.cancelled/g)).toHaveLength(1)
    })

    it('does not log the replaced render as cancelled under the new one', async () => {
      const { result } = await replaceOneRender()
      expect(result.current.logs).not.toContain('log.cancelled')
    })

    it('ignores what the replaced render still reports', async () => {
      const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
      const { calls, result } = await replaceOneRender()
      act(() => {
        calls[1].opts.onProgress({ percent: 40 })
        calls[0].opts.onProgress({ percent: 90, log: 'late line' })
        calls[0].opts.onJob({ request_id: 'old', job_ids: ['old'] })
      })
      expect(result.current.progress).toBe(40)
      expect(result.current.logs).not.toContain('late line')
      act(() => { window.dispatchEvent(new Event('pagehide')) })
      expect(cancelRenderOnUnload).not.toHaveBeenCalled()
    })

    it('still tells the server to stop the new render when the page goes away', async () => {
      const { cancelRenderOnUnload } = await import('../../services/engine/renderService')
      const calls = await holdRenders()
      const { result } = renderUseRender()
      await act(async () => { result.current.handleGenerate(true) })
      await act(async () => {
        result.current.handleGenerate(true)
        calls[1].opts.onJob({ request_id: 'new', job_ids: ['new'] })
      })
      act(() => { window.dispatchEvent(new Event('pagehide')) })
      expect(cancelRenderOnUnload).toHaveBeenCalledTimes(1)
    })

    it('goes idle with its parts when the new render finishes', async () => {
      const { calls, result } = await replaceOneRender()
      await act(async () => { calls[1].resolve([{ type: 'new', url: 'new.glb' }]) })
      expect(result.current.parts).toEqual([{ type: 'new', url: 'new.glb' }])

      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(result.current.loading).toBe(false)
      expect(result.current.progress).toBe(0)
    })
  })

  it('a render started right after another finished is not marked idle by it', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    vi.useFakeTimers()
    try {
      const { result } = renderUseRender()
      await act(async () => { await result.current.handleGenerate(true) })

      let finish
      renderParts.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      await act(async () => { result.current.handleGenerate(true) })
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(result.current.loading).toBe(true)

      await act(async () => { finish([{ type: 'main', url: 'x.glb' }]) })
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(result.current.loading).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})


describe('a caller that waits for the result', () => {
  const held = () => {
    const jobs = []
    return { jobs, impl: (mode, params, manifest, options) => new Promise((resolve, reject) => {
      jobs.push({ resolve, reject, options })
      options.abortSignal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }) }
  }
  const PARTS = [{ type: 'main', url: 'http://main.stl' }]

  afterEach(async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockImplementation(() => Promise.resolve([{ type: 'main', url: 'blob:mock' }]))
  })

  it('joins the render that is already running, and gets its parts', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const { jobs, impl } = held()
    renderParts.mockImplementation(impl)
    const { result } = renderUseRender()
    let joined
    await act(async () => { result.current.handleGenerate(false, null, { automatic: true }) })
    await act(async () => { joined = result.current.handleGenerate(false, null, { confirmed: true, join: true }) })
    expect(renderParts).toHaveBeenCalledTimes(1)
    expect(jobs[0].options.abortSignal.aborted).toBe(false)
    await act(async () => { jobs[0].resolve(PARTS) })
    expect(await joined).toEqual({ parts: PARTS })
  })

  it('is not stopped by an automatic render that read the cache meanwhile', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    const cache = await import('../../services/cache/renderCache')
    const { jobs, impl } = held()
    renderParts.mockImplementation(impl)
    let cacheRead
    cache.get.mockImplementationOnce(() => new Promise(resolve => { cacheRead = resolve }))
    const { result } = renderUseRender({ renderRevision: 'r1' })
    let asked
    await act(async () => { result.current.handleGenerate(false, null, { automatic: true }) })
    await act(async () => { asked = result.current.handleGenerate(false, null, { confirmed: true, join: true }) })
    await act(async () => { cacheRead(null) })
    expect(renderParts).toHaveBeenCalledTimes(1)
    await act(async () => { jobs[0].resolve(PARTS) })
    expect(await asked).toEqual({ parts: PARTS })
  })

  it('gets the parts the page already holds', async () => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockResolvedValue(PARTS)
    const { result } = renderUseRender()
    let first, second
    await act(async () => { first = await result.current.handleGenerate(false, null, { confirmed: true }) })
    await act(async () => { second = await result.current.handleGenerate(false, null, { join: true }) })
    expect(first).toEqual({ parts: PARTS })
    expect(second).toEqual({ parts: PARTS })
    expect(renderParts).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a failure without parts', new Error('Render failed'), {}],
    ['nothing after the upgrade prompt', new Error('HTTP 403'), undefined],
    ['nothing after a stop', Object.assign(new Error('x'), { name: 'AbortError' }), undefined],
  ])('gets %s', async (_, error, expected) => {
    const { renderParts } = await import('../../services/engine/renderService')
    renderParts.mockRejectedValue(error)
    const { result } = renderUseRender()
    let outcome = 'unset'
    await act(async () => { outcome = await result.current.handleGenerate(false, null, { confirmed: true, join: true }) })
    expect(outcome).toEqual(expected)
  })
})

describe('persistent render revision', () => {
  beforeEach(async () => {
    const { estimateRenderTime, renderParts } = await import('../../services/engine/renderService')
    estimateRenderTime.mockReturnValue(10)
    renderParts.mockResolvedValue([{ type: 'main', url: 'blob:mock' }])
  })
  it('bypasses persistent geometry when the server identifies no release', async () => {
    const cache = await import('../../services/cache/renderCache')
    const { result } = renderUseRender()
    await act(async () => { await result.current.handleGenerate() })
    expect(cache.get).not.toHaveBeenCalled()
    expect(cache.put).not.toHaveBeenCalled()
  })

  it('namespaces persistent reads and writes by the identified release', async () => {
    const cache = await import('../../services/cache/renderCache')
    const { result } = renderUseRender({ renderRevision: 'release-two' })
    await act(async () => { await result.current.handleGenerate() })
    expect(cache.makeCacheKey).toHaveBeenCalledWith('test', 'unit', { size: 20 }, 'glb', 'release-two')
    expect(cache.get).toHaveBeenCalled()
    expect(cache.put).toHaveBeenCalled()
  })
})
