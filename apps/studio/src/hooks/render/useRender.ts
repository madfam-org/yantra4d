import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { toast } from 'sonner'
import {
  renderParts,
  cancelRender,
  cancelRenderOnUnload,
  cancelSupersededRender,
  estimateRenderTime,
} from '../../services/engine/renderService'
import type { RenderCancelTarget } from '../../services/engine/renderService'
import { useUpgradePrompt } from '../system/useUpgradePrompt'
import { useTier } from '../system/useTier'
import { engineGateFor, modesAllowedForTier } from '../../lib/engineGate'
import { COMMONS_QUOTA_EXHAUSTED, describeReset, isCommonsLimitError } from '../../lib/commonsQuota'
import { peekPrerenderedPreview } from '../../lib/prerenderedPreview'
import { effectiveModeEngine, type ModeEngineManifest } from '../../services/engine/renderPlacement'
import * as idbCache from '../../services/cache/renderCache'

const INITIAL_PROGRESS = 5
const LOADING_RESET_DELAY_MS = 500
const SKIPPED_TOAST_DURATION_MS = 6000
/** One id, so a run of param edits replaces the notice instead of stacking it. */
const SKIPPED_TOAST_ID = 'auto-render-over-threshold'
/** One id for the "press Generate" notice of a metered engine, for the same reason. */
const METERED_TOAST_ID = 'auto-render-metered-engine'

interface Manifest {
  modes: Array<{ id: string; parts: string[]; [key: string]: unknown }>
  parts: Array<{ id: string; render_mode: number; [key: string]: unknown }>
  parameters: Array<{ id: string; [key: string]: unknown }>
  estimate_constants?: {
    base_time: number
    per_unit: number
    per_part: number
    wasm_multiplier?: number
    warning_threshold_seconds?: number
  }
  [key: string]: unknown
}

interface RenderPart {
  type: string
  url?: string
  blob?: Blob
  download_url?: string
  isGlb?: boolean
  /** The format `url` holds, when the URL cannot say so (a `blob:` URL). */
  format?: string
  /** The format `download_url` holds, when the URL cannot say so. */
  download_format?: string
  [key: string]: unknown
}

interface UseRenderOptions {
  mode: string
  params: Record<string, unknown>
  manifest: Manifest
  /** LanguageProvider's t; `params` fills {placeholders} in the translation. */
  t: (key: string, params?: Record<string, string | number>) => string
  getCacheKey: (mode: string, params: Record<string, unknown>) => string
  project?: string
  exportFormat?: string
  renderRevision?: string
  /** No automatic work or previous results while waiting for Generate. */
  manualOnly?: boolean
}

/** How a render was asked for. */
export interface GenerateOptions {
  /**
   * True when nothing the user did asked for THIS render — the debounced
   * on-load / param-change effect in useProjectParams. An automatic render that
   * is estimated over the cartridge's warning threshold is skipped with a
   * toast rather than confirmed with a modal; see handleGenerate. It also never
   * goes out for a tier-gated engine while the tier's limits are unknown: it
   * could spend one of a free tier's few daily renders.
   */
  automatic?: boolean
  /**
   * True when the visitor has just confirmed the long-render estimate dialog.
   * It skips the estimate, and ONLY the estimate: the render still uses the
   * caches. Confirming used to call handleGenerate(true), which also sent
   * `ignore_cache: true` — a fresh server render (and, for a free tier, one of
   * its daily Commons re-renders) for a result the cache already held.
   * `forceRender` stays the explicit "Force regenerate".
   */
  confirmed?: boolean
  /**
   * True when the caller waits for the result: a render of these settings that
   * is already running is waited for. Without it a second one starts and stops
   * the first, which costs a free tier another of its renders.
   */
  join?: boolean
}

/**
 * How a render ended, for a caller that needs the result. `parts` on success;
 * without them it failed, and `notice` says why when that is known. A render
 * that was skipped, stopped or answered with the upgrade prompt has no outcome.
 */
export interface GenerateOutcome {
  parts?: RenderPart[]
  notice?: string
}

interface UseRenderResult {
  parts: RenderPart[]
  setParts: React.Dispatch<React.SetStateAction<RenderPart[]>>
  logs: string
  setLogs: React.Dispatch<React.SetStateAction<string>>
  loading: boolean
  progress: number
  progressPhase: string
  checkCache: (key: string) => RenderPart[] | undefined
  evictCache: (key: string) => void
  showConfirmDialog: boolean
  pendingEstimate: number
  handleGenerate: (forceRender?: boolean, overridePayload?: Record<string, unknown> | null, options?: GenerateOptions) => Promise<GenerateOutcome | undefined>
  handleCancelGenerate: () => Promise<void>
  handleConfirmRender: () => void
  handleCancelRender: () => void
  /**
   * True while automatic renders of this mode wait for the tier's limits. The
   * auto-render effect re-runs when it turns false, and asks again then.
   */
  automaticRenderHeld: boolean
}

/**
 * Hook encapsulating render orchestration: generate, cancel, confirm dialog, cache.
 */
export function useRender({ mode, params, manifest, t, getCacheKey, project, exportFormat, renderRevision, manualOnly = false }: UseRenderOptions): UseRenderResult {
  const [parts, setParts] = useState<RenderPart[]>([])
  const [logs, setLogs] = useState(t("log.ready"))
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressPhase, setProgressPhase] = useState('')
  const { triggerUpgradePrompt } = useUpgradePrompt()
  const { tier, limits, limitsState } = useTier()

  const [showConfirmDialog, setShowConfirmDialog] = useState(false)
  const [pendingEstimate, setPendingEstimate] = useState(0)
  const [pendingPayload, setPendingPayload] = useState<Record<string, unknown> | null>(null)

  const partsCacheRef = useRef<Record<string, RenderPart[]>>({})

  const abortControllerRef = useRef<AbortController | null>(null)

  /** Cache key of the render in flight, null when there is none. */
  const activeKeyRef = useRef<string | null>(null)

  /** How the render in flight will end, for a caller that joins it. */
  const activeOutcomeRef = useRef<Promise<GenerateOutcome | undefined> | null>(null)

  /**
   * The cancellable identity of the backend render this hook has in flight,
   * as `/api/render-stream` published it on its `job` event. Null whenever
   * nothing is running, or when the render is a browser (WASM) one — those have
   * nothing server-side to cancel.
   *
   * A ref, not state: it is read from an unload handler and from the effect
   * cleanup, neither of which may depend on a re-render having happened, and
   * nothing in the UI displays it.
   */
  const activeTargetRef = useRef<RenderCancelTarget | null>(null)

  /** The settings selected now. A render's own are the ones it started with. */
  const selectedKey = getCacheKey(mode, params)
  // A temporary selection never queues a replacement. Retire its old parts
  // synchronously so they cannot be downloaded under the new dimensions.
  const [manualKey, setManualKey] = useState(selectedKey)
  if (manualOnly && manualKey !== selectedKey) {
    setManualKey(selectedKey)
    if (parts.length) setParts([])
  }
  const selectedRef = useRef({ mode, key: selectedKey })

  // An IndexedDB lookup can outlive its settings, or finish after a forced
  // render. Retire it before it can publish stale parts or spend a render.
  // A job already running keeps its result for the original settings.
  const lookupRef = useRef<{ key: string } | null>(null)
  useLayoutEffect(() => {
    selectedRef.current = { mode, key: selectedKey }
    return () => { lookupRef.current = null }
  }, [mode, selectedKey])

  /** Evict a specific key from the L1 in-memory cache. Called externally when blobs are revoked. */
  const evictCache = useCallback((key: string) => {
    delete partsCacheRef.current[key]
  }, [])

  const handleGenerate = useCallback(async (forceRender: boolean = false, overridePayload: Record<string, unknown> | null = null, { automatic = false, confirmed = false, join = false }: GenerateOptions = {}): Promise<GenerateOutcome | undefined> => {
    const payload = overridePayload || { ...params, mode }
    if (manualOnly && automatic) return
    const cacheKey = getCacheKey(mode, params)

    // Already on its way: the visitor pressed Generate while the automatic
    // render waited for the tier limits. Starting over would abort their render.
    if (automatic && (activeKeyRef.current === cacheKey || lookupRef.current?.key === cacheKey)) return
    if (join && activeKeyRef.current === cacheKey && activeOutcomeRef.current) return activeOutcomeRef.current
    lookupRef.current = null

    // L1: In-memory cache (instant)
    if (!forceRender && partsCacheRef.current[cacheKey]) {
      setParts(partsCacheRef.current[cacheKey])
      setLogs(prev => prev + `\n⚡ ${t("log.cache_hit")}`)
      return { parts: partsCacheRef.current[cacheKey] }
    }

    // Persistent geometry is reusable only when the API identifies its release.
    // Older servers and offline fallbacks have no trusted revision: render anew.
    if (!forceRender && renderRevision) {
      const lookup = { key: cacheKey }
      lookupRef.current = lookup
      try {
        const idbKey = await idbCache.makeCacheKey(project || '', mode, params, exportFormat || 'glb', renderRevision)
        if (lookupRef.current !== lookup) return
        const cached = await idbCache.get(idbKey)
        if (lookupRef.current !== lookup) return
        if (cached?.length) {
          const restoredParts: RenderPart[] = cached.map(p => {
            const isGlb = p.blob.type === 'model/gltf-binary'
            const part: RenderPart = {
              type: p.type,
              url: URL.createObjectURL(p.blob),
              isGlb,
              // Blob URLs have no extension. The viewer and optional
              // STL download keep separate, explicit formats after restore.
              format: isGlb ? 'glb' : 'stl',
            }
            if (p.downloadBlob) {
              part.download_url = URL.createObjectURL(p.downloadBlob)
              part.download_format = 'stl'
            }
            return part
          })
          setParts(restoredParts)
          partsCacheRef.current[cacheKey] = restoredParts
          setLogs(prev => prev + `\n⚡ ${t("log.cache_hit")}`)
          return { parts: restoredParts }
        }
      } catch {
        // IndexedDB unavailable — fall through only for the current lookup.
        if (lookupRef.current !== lookup) return
      } finally {
        if (lookupRef.current === lookup) lookupRef.current = null
      }
    }

    // Tier gate, BEFORE the estimate: a tier without this mode's engine (guest
    // and essentials have no CadQuery) used to confirm a "~2 minutes" warning
    // and then get an HTTP 403 with an empty stage. Ask first, from the limits
    // /api/me already returned; unknown limits fall through to the server.
    const gate = engineGateFor(manifest as unknown as ModeEngineManifest, mode, limits)
    // Unknown limits are "allowed" to the gate, which is right for a render the
    // visitor asked for (the server decides) and wrong for one nobody asked for:
    // it could spend a free tier's daily quota. While they are pending, the
    // auto-render effect asks again when they arrive (automaticRenderHeld); when
    // neither request gave them, the render waits for Generate. Checked after
    // the caches, which cost nothing.
    if (automatic && gate.feature && limitsState !== 'ready') return
    // A free tier may re-render a Commons cartridge with this engine only a
    // few times a day. Never spend that on a render the visitor did not ask
    // for: the debounced on-load / param-change render waits for Generate.
    if (gate.allowed && gate.metered && automatic) {
      const quota = limits?.commons_brep_renders_per_day
      toast.info(
        t('tier.commons_auto_skipped', { engine: t(`tier.engine_${gate.engine}`), limit: typeof quota === 'number' ? quota : '' }),
        { id: METERED_TOAST_ID, duration: SKIPPED_TOAST_DURATION_MS },
      )
      return
    }
    if (!gate.allowed) {
      // Nobody asked for an automatic render: no prompt, no log line per edit.
      if (automatic) return
      const engineName = t(`tier.engine_${gate.engine}`)
      setLogs(prev => prev + `\n${t('tier.engine_gated_log', { engine: engineName })}`)
      const alternatives: string[] = []
      if (peekPrerenderedPreview(project)) alternatives.push(t('tier.free_alt_preview'))
      const engineManifest = manifest as unknown as ModeEngineManifest
      const openscadModes = modesAllowedForTier(engineManifest, limits)
        .filter(id => effectiveModeEngine(engineManifest, id) === 'openscad')
      const renders = limits?.backend_renders_per_hour
      if (openscadModes.length > 0 && typeof renders === 'number' && renders > 0) {
        alternatives.push(t(tier === 'guest' ? 'tier.free_alt_openscad_guest' : 'tier.free_alt_openscad', { renders }))
      }
      triggerUpgradePrompt(engineName, { alternatives })
      return
    }

    if (!forceRender && !confirmed) {
      const estimate = estimateRenderTime(mode, params, manifest as unknown as Parameters<typeof estimateRenderTime>[2])
      const threshold = manifest.estimate_constants?.warning_threshold_seconds || 60
      if (estimate > threshold) {
        setPendingEstimate(estimate)
        // An AUTOMATIC render — the debounced on-load / param-change effect —
        // is one the visitor never asked for, so it must not seize the page.
        // The confirm dialog is a Radix alertdialog over a pointer-blocking
        // overlay, and for a cartridge whose default estimates over threshold
        // (gridfinity's cadquery `bin` is ~2 min) that meant every single load
        // of /project/<slug> opened a modal the visitor had to answer before
        // the UI would respond to anything. Say so without blocking and leave
        // the render to an explicit Generate, which still confirms below.
        if (automatic) {
          toast.info(
            t('toast.auto_render_skipped', { minutes: Math.max(1, Math.round(estimate / 60)) }),
            { id: SKIPPED_TOAST_ID, duration: SKIPPED_TOAST_DURATION_MS },
          )
          return
        }
        setPendingPayload(payload)
        setShowConfirmDialog(true)
        return
      }
    }

    // Asked again here: the other render may have started while this one read
    // the cache, and starting now would stop it under whoever waits for it.
    if (activeKeyRef.current === cacheKey) {
      if (join && activeOutcomeRef.current) return activeOutcomeRef.current
      if (automatic) return
    }

    setLoading(true)
    setProgress(INITIAL_PROGRESS)
    setProgressPhase(t("phase.compiling"))
    setLogs(prev => prev + `\n${t("log.generating")} (${mode})...`)

    // A new render supersedes whatever is still running. Aborting the fetch
    // only stops THIS page reading the stream — the server keeps rendering,
    // and against a single worker that abandoned job sits in front of the one
    // the user is now waiting for. Both halves are needed: abort the read, and
    // tell the server to stop. Taken synchronously, before the new stream can
    // publish its own identity into the same slot.
    abortControllerRef.current?.abort()
    cancelSupersededRender()
    activeTargetRef.current = null

    const controller = new AbortController()
    abortControllerRef.current = controller
    activeKeyRef.current = cacheKey
    // A replaced render still settles, after the new one has started. From then
    // on the stage, the log and the refs are the new render's: writing to them
    // here showed an idle page, without Cancel, over a render still running.
    const isCurrent = () => abortControllerRef.current === controller
    let outcome: GenerateOutcome | undefined
    let settle: (value: GenerateOutcome | undefined) => void = () => {}
    activeOutcomeRef.current = new Promise(resolve => { settle = resolve })

    try {
      const result = await renderParts(mode, params, manifest as unknown as Parameters<typeof renderParts>[2], {
        onProgress: ({ percent, phase, log }) => {
          if (!isCurrent()) return
          if (percent !== undefined) setProgress(percent)
          if (phase) {
            const phaseKey = `phase.${phase}`
            const translated = t(phaseKey)
            if (translated !== phaseKey) setProgressPhase(translated)
          }
          if (log) setLogs(prev => prev + `\n${log}`)
        },
        abortSignal: controller.signal,
        project,
        ignoreCache: forceRender,
        exportFormat,
        onJob: target => { if (isCurrent()) activeTargetRef.current = target },
      })
      if (!isCurrent()) return

      partsCacheRef.current[cacheKey] = result as unknown as RenderPart[]
      // The settings may have moved on without starting a render: back to a
      // model the page still holds, or to a mode that waits for Generate. This
      // result would then stand under settings it was not made for, so it only
      // stays in the cache, ready for when its own are selected again. It is not
      // stopped earlier: a free tier's daily render is spent either way.
      const selected = selectedRef.current
      const belongsOnStage = selected.key === cacheKey
        || (!manualOnly && selected.mode === mode && !partsCacheRef.current[selected.key])
      if (belongsOnStage) setParts(result as unknown as RenderPart[])
      setProgress(100)
      setLogs(prev => prev + `\n${t("log.gen_stl")}`)
      outcome = { parts: result as unknown as RenderPart[] }

      // Populate IndexedDB cache in the background
      if (renderRevision) idbCache.makeCacheKey(project || '', mode, params, exportFormat || 'glb', renderRevision)
        .then(idbKey => idbCache.put(idbKey, result))
        .catch(() => {})
    } catch (e) {
      if (!isCurrent()) return
      if ((e as Error).name === 'AbortError') {
        setLogs(prev => prev + `\n${t("log.cancelled")}`)
      } else if (isCommonsLimitError(e)) {
        // A free Commons re-render the server would not run now. Say what
        // happened and when it changes; only a spent quota is an upsell.
        const engineName = t(`tier.engine_${e.engine || gate.engine}`)
        const reset = describeReset(e)
        const when = reset
          ? (reset.hours > 1
            ? t('tier.commons_reset_hours', { time: reset.time, hours: reset.hours })
            : t('tier.commons_reset_minutes', { time: reset.time, minutes: reset.minutes }))
          : ''
        if (e.code === COMMONS_QUOTA_EXHAUSTED) {
          const notice = t('tier.commons_quota_exhausted', { limit: e.limit ?? '', engine: engineName, when })
          setLogs(prev => prev + `\n${notice}`)
          const alternatives: string[] = []
          if (tier === 'guest') alternatives.push(t('tier.commons_alt_account'))
          if (peekPrerenderedPreview(project)) alternatives.push(t('tier.free_alt_preview'))
          triggerUpgradePrompt(engineName, { notice, alternatives })
        } else {
          const notice = t('tier.commons_busy', { engine: engineName, when })
          setLogs(prev => prev + `\n${notice}`)
          toast.info(notice, { id: METERED_TOAST_ID, duration: SKIPPED_TOAST_DURATION_MS })
          outcome = { notice }
        }
      } else {
        const isProGate = (e as Error).message.includes('HTTP 403') || (e as Error).message.includes('Pro tier required');
        const msg = isProGate
          ? t("tier.upgrade_cloud_render")
          : (e as Error).message;
        // The paywall is not an error: say what the plan includes, without "Error:".
        setLogs(prev => prev + (isProGate ? `\n${msg}` : `\n${t("log.error")} ${msg}`))

        if (isProGate) {
          triggerUpgradePrompt('CadQuery Cloud Rendering')
        } else {
          outcome = {}
        }
      }
    } finally {
      settle(outcome)
      if (isCurrent()) {
        abortControllerRef.current = null
        activeKeyRef.current = null
        activeOutcomeRef.current = null
        // The stream is over either way, so the target is spent: holding it would
        // let a later unload fire a cancel at a render that already finished.
        activeTargetRef.current = null
        setProgressPhase('')
        setTimeout(() => {
          // Another render started within the delay: the page is not idle.
          if (abortControllerRef.current) return
          setLoading(false)
          setProgress(0)
        }, LOADING_RESET_DELAY_MS)
      }
    }
    return outcome
  }, [mode, params, manifest, t, getCacheKey, project, exportFormat, renderRevision, manualOnly, triggerUpgradePrompt, tier, limits, limitsState])

  const handleCancelGenerate = useCallback(async () => {
    lookupRef.current = null
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    activeTargetRef.current = null
    await cancelRender()
  }, [])

  /**
   * Tell the server when this page abandons a render.
   *
   * Nightly run #171 made ~95 navigations in 40 minutes and produced ZERO
   * `render-cancel` calls: nothing here ever cancelled on the way out, so every
   * abandoned render ran to completion against the single render worker while a
   * live user's render waited behind it. Starvation, not waste.
   *
   * `pagehide` rather than `beforeunload`: `beforeunload` is not fired for a
   * page entering the back/forward cache and is unreliable on mobile Safari,
   * where a backgrounded tab is simply discarded. `pagehide` fires in both
   * cases. The cleanup covers the other way a render is abandoned — the hook
   * unmounting on an in-app route change, where no page event fires at all.
   *
   * `cancelRenderOnUnload` is synchronous and returns false when nothing is in
   * flight, so this sends nothing on an ordinary navigation away from an idle
   * page. The target check keeps that decision readable at the call site.
   */
  useEffect(() => {
    const cancelIfRendering = () => {
      lookupRef.current = null
      if (!activeTargetRef.current) return
      activeTargetRef.current = null
      cancelRenderOnUnload()
    }

    window.addEventListener('pagehide', cancelIfRendering)
    return () => {
      window.removeEventListener('pagehide', cancelIfRendering)
      cancelIfRendering()
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const handleConfirmRender = useCallback(() => {
    setShowConfirmDialog(false)
    handleGenerate(false, pendingPayload, { confirmed: true })
  }, [handleGenerate, pendingPayload])

  const handleCancelRender = useCallback(() => {
    setShowConfirmDialog(false)
    setPendingEstimate(0)
    setPendingPayload(null)
  }, [])

  const automaticRenderHeld = limitsState === 'pending'
    && engineGateFor(manifest as unknown as ModeEngineManifest, mode, limits).feature !== null

  return {
    parts,
    setParts,
    logs,
    setLogs,
    loading,
    progress,
    progressPhase,
    /** Look up cached render result by cache key. Returns part array or undefined. */
    checkCache: (key: string) => partsCacheRef.current[key],
    /** Evict a cache key from L1 when its blob URLs have been revoked. */
    evictCache,
    showConfirmDialog,
    pendingEstimate,
    handleGenerate,
    handleCancelGenerate,
    handleConfirmRender,
    handleCancelRender,
    automaticRenderHeld,
  }
}
