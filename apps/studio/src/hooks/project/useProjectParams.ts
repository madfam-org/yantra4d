import { useState, useEffect, useCallback, useRef, useMemo, RefObject, Dispatch, SetStateAction } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { GeometryStats, OverhangData, ThicknessData } from '../../components/viewer/Viewer'
import type { Measurement } from '../../components/viewer/MeasureTool'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useUndoRedo } from '../editor/useUndoRedo'
import { useLocalStoragePersistence } from '../system/useLocalStoragePersistence'
import { useSample } from './useSample'
import { fittingStudy } from '../../lib/sampleDimensions'
import { useShareableUrl, getSharedParams } from './useShareableUrl'
import { useConstraints } from '../editor/useConstraints'
import { useHashNavigation, parseHash, buildHash } from '../system/useHashNavigation'
import { apiFetch } from '../../services/core/apiClient'
import { useImageExport } from '../render/useImageExport'
import { useRender } from '../render/useRender'
import { useKeyboardShortcuts } from '../editor/useKeyboardShortcuts'
import { inferPreviewHint } from '../../lib/previewHintInference'
import { isParameterInMode, parameterModes } from '../../lib/parameterModes'
import { useParameterPreviewCache } from '../render/useParameterPreviewCache'
import { backgroundRendersAllowed } from '../../lib/serverRenderBudget'
import { useTier } from '../system/useTier'
import { sourceRevision } from '../../services/cache/sourceRevision'
import { defaultLooks, parseSavedLooks, type MaterialLook } from '../../lib/materialLooks'

const RENDER_DEBOUNCE_MS = 500

interface ModeConfig {
  id: string
  parts: string[]
  estimate?: {
    formula?: string
    formula_vars?: string[]
    base_units?: number
  }
  [key: string]: unknown
}

interface ParamDef {
  id: string
  type: string
  default?: unknown
  group?: string
  visible_in_modes?: string[]
  label?: Record<string, string>
  min?: number
  max?: number
  preview_hint?: { type: string; axis?: string; affected_parts?: string[] }
  [key: string]: unknown
}

interface Preset {
  id: string
  values: Record<string, unknown>
  mode?: string
  visible_in_modes?: string[]
  [key: string]: unknown
}

interface Manifest {
  modes: ModeConfig[]
  parts: Array<{ id: string; render_mode: number; [key: string]: unknown }>
  parameters: ParamDef[]
  constraints?: Array<{ rule: string; message: string; severity: string; applies_to?: string[] }>
  grid_presets?: Record<string, { values?: Record<string, unknown>; default?: string; [key: string]: unknown }>
  estimate_constants?: {
    base_time: number
    per_unit: number
    per_part: number
    wasm_multiplier?: number
    warning_threshold_seconds?: number
  }
  project?: { force_backend?: boolean; hard_reload?: boolean; [key: string]: unknown }
  [key: string]: unknown
}

interface RenderPart {
  type: string
  url?: string
  download_url?: string
  blob?: Blob
  isGlb?: boolean
  [key: string]: unknown
}

interface CameraView {
  id: string
  [key: string]: unknown
}

interface ViewerRef {
  setCameraView: (view: string) => void
  captureSnapshot: () => string
}

interface HoveredParamInfo {
  paramId: string
  paramDef: ParamDef
  currentValue: unknown
  hint: { type: string; axis?: string; affected_parts?: string[] }
}

interface Violation {
  rule: string
  message: string | Record<string, string>
  severity: string
  appliesTo: string[]
}

interface CachedVariantParts {
  min?: RenderPart[]
  max?: RenderPart[]
}

interface UseProjectParamsOptions {
  viewerRef: RefObject<ViewerRef | null>
}

function safeParse<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/**
 * Core parametric state: mode, params, colors, wireframe, animation,
 * presets, undo/redo, constraints, persistence, hash navigation,
 * render orchestration, keyboard shortcuts, and image export.
 */
export function useProjectParams({ viewerRef }: UseProjectParamsOptions) {
  const { t } = useLanguage()
  const { manifest, getDefaultParams, getDefaultColors, getLabel, getCameraViews, projectSlug, presets, renderRevision } = useManifest()

  const location = useLocation()
  const navigate = useNavigate()

  const defaultParams = getDefaultParams()
  const defaultColors = getDefaultColors()
  const modes = manifest.modes

  const sample = useSample()
  const temporary = sample !== null
  const skipDraft = temporary || manifest.project?.hard_reload === true

  const storedModeId = !skipDraft ? safeParse<string | null>(`${projectSlug}-mode`, null) : null
  const storedPresetId = !skipDraft ? safeParse<string | null>(`${projectSlug}-preset`, null) : null

  const study = temporary ? fittingStudy(projectSlug) : undefined
  const initialHash = parseHash(location.pathname, presets, modes, study?.mode ?? storedModeId, study?.preset ?? storedPresetId)
  const initialPresetValues = (initialHash.preset as Preset)?.values || {}

  const [mode, setModeState] = useState<string>(() => initialHash.mode?.id || (modes.length > 0 ? modes[0].id : ''))

  const sharedParams = temporary ? null : getSharedParams()

  const [params, setParams, { undo: undoParams, redo: redoParams, canUndo, canRedo }] = useUndoRedo(() => {
    if (sample) return { ...sample }
    let stored: Record<string, unknown> = {}
    if (!skipDraft && storedPresetId === (initialHash.preset as Preset)?.id) {
       // Only apply localStorage parameter tweaks if we're loading the exact same preset
       // that was active when we saved them. Otherwise start fresh.
       stored = safeParse<Record<string, unknown>>(`${projectSlug}-params`, {})
    }

    // Discard stale localStorage keys that don't exist in current manifest
    const validKeys = new Set(manifest.parameters.map((p: ParamDef) => p.id))
    const filtered: Record<string, unknown> = {}
    for (const key of Object.keys(stored)) {
      if (validKeys.has(key)) filtered[key] = stored[key]
    }
    return { ...defaultParams, ...initialPresetValues, ...filtered, ...sharedParams }
  })
  const [colors, setColors] = useState<Record<string, string>>(() => ({
    ...defaultColors,
    ...(skipDraft ? {} : safeParse<Record<string, string>>(`${projectSlug}-colors`, {}))
  }))
  // Only what the visitor chose is kept, so a cartridge that gains or changes a default
  // look later still shows it to people who have been here before.
  const [chosenLooks, setLooks] = useState<Record<string, MaterialLook>>(() =>
    skipDraft ? {} : parseSavedLooks(safeParse<unknown>(`${projectSlug}-looks`, {})))
  const looks = useMemo(
    () => ({ ...defaultLooks(manifest.parts), ...chosenLooks }),
    [manifest.parts, chosenLooks],
  )
  const [activePresetId, setActivePresetId] = useState<string | null>(() => (initialHash.preset as Preset)?.id || presets[0]?.id || null)
  const [gridPresetId, setGridPresetId] = useState<string | undefined>(
    (manifest.grid_presets?.default as string | undefined) || Object.keys(manifest.grid_presets || {}).find(k => k !== 'default')
  )
  const [wireframe, setWireframe] = useState(false)
  const [boundingBox, setBoundingBox] = useState(false)
  const [animating, setAnimating] = useState(false)
  const [orthoCamera, setOrthoCamera] = useState(false)
  const [clippingEnabled, setClippingEnabled] = useState(false)
  const [clippingAxis, setClippingAxis] = useState<'x' | 'y' | 'z'>('z')
  const [clippingPosition, setClippingPosition] = useState(0.5)
  const [measureMode, setMeasureMode] = useState(false)
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [explodeFactor, setExplodeFactor] = useState(0)
  const [lightIntensity, setLightIntensity] = useState(1.0)
  const [environmentPreset, setEnvironmentPreset] = useState('city')
  const [thicknessData, setThicknessData] = useState<ThicknessData | null>(null)
  const [overhangData, setOverhangData] = useState<OverhangData | null>(null)
  const [overhangEnabled, setOverhangEnabled] = useState(false)
  const [overhangThreshold, setOverhangThreshold] = useState(45)
  // The model's volume and sizes, as the viewer measures them. What it costs to
  // print is worked out from them, by lib/printEstimator.
  const [printEstimate, setPrintEstimate] = useState<GeometryStats | null>(null)
  const [exportFormat, setExportFormat] = useState('stl')
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)

  // 3D Git Diff Mode state
  const [headDiffMode, setHeadDiffMode] = useState(false)
  const [headParts, setHeadParts] = useState<RenderPart[]>([])
  const [loadingHeadDiff, setLoadingHeadDiff] = useState(false)

  // Parameter preview hover state
  const [hoveredParamId, setHoveredParamId] = useState<string | null>(null)
  const hoveredParam = useMemo((): HoveredParamInfo | null => {
    if (!hoveredParamId) return null
    const paramDef = manifest.parameters?.find((p: ParamDef) => p.id === hoveredParamId)
    if (!paramDef) return null
    return {
      paramId: hoveredParamId,
      paramDef,
      currentValue: params[hoveredParamId],
      hint: inferPreviewHint(paramDef, manifest as Parameters<typeof inferPreviewHint>[1], mode),
    }
  }, [hoveredParamId, manifest, params, mode])

  const consoleRef = useRef<HTMLElement | null>(null)

  // Constraints
  const { violations: constraintViolations, byParam: constraintsByParam, hasErrors: constraintErrors } = useConstraints(manifest.constraints, params)

  // Shareable URL
  const { copyShareUrl } = useShareableUrl({ params, mode, projectSlug, defaultParams, sampleManifest: temporary ? manifest : undefined })

  // Parameters that belong to other modes go back to their defaults, so they do
  // not leak into the mode the page is switching to.
  const resetForeignParams = (values: Record<string, unknown>, newMode: string): Record<string, unknown> => {
    const next = { ...values }
    manifest.parameters?.forEach((p: ParamDef) => {
      if (!isParameterInMode(p, newMode)) {
        next[p.id] = p.default !== undefined ? p.default : 0
      }
    })
    return next
  }

  // Hash navigation — only re-apply preset values when the preset actually
  // changes.  During auto-redirect (e.g. /project/test -> /project/test/small/cup),
  // the preset stays the same as the one already applied during initialisation,
  // so we skip the redundant (and destructive, for ?p= shared params) setParams.
  const handleHashChange = (parsed: { mode: { id: string } | null; preset: Preset | null }) => {
    const newMode = parsed.mode ? parsed.mode.id : mode
    const modeChanged = parsed.mode ? parsed.mode.id !== mode : false

    if (modeChanged) setModeState(newMode)

    // A preset with no `id` cannot be told from the one already applied, so it is
    // never a change: taking it for one put its values over those of a ?p= link.
    const newPresetId = parsed.preset?.id || activePresetId
    const presetChanged = newPresetId !== activePresetId

    if (presetChanged) setActivePresetId(newPresetId)

    if (modeChanged || presetChanged) {
      setParams((prev: Record<string, unknown>) => {
        const next = resetForeignParams(prev, newMode)
        if (presetChanged && parsed.preset) {
          Object.assign(next, parsed.preset.values)
        }

        return next
      })
    }
  }

  const { currentView, isDemo } = useHashNavigation({
    presets,
    modes,
    projectSlug,
    onHashChange: handleHashChange,
    temporary,
    defaultModeId: storedModeId,
    defaultPresetId: storedPresetId
  })

  const isGridMode = (modeId: string): boolean => {
    if (!modes || modes.length === 0) return false
    const m = modes.find((md: ModeConfig) => md.id === modeId)
    return m?.estimate?.formula === 'grid'
  }

  // The mode last asked for. The phone's tab bar reports one tap twice, before the
  // page has drawn the first: the second must not add another step to Back.
  const requestedMode = useRef(mode)
  useEffect(() => { requestedMode.current = mode }, [mode])

  const setMode = (newMode: string) => {
    const repeated = newMode === requestedMode.current
    requestedMode.current = newMode
    setModeState(newMode)
    setAnimating(false)
    setPrintEstimate(null)
    setParts([])

    let gridValues: Record<string, unknown> | undefined
    if (isGridMode(newMode)) {
      const defaultGridPreset = (manifest.grid_presets?.default as string | undefined) || 'rendering'
      gridValues = (manifest.grid_presets?.[defaultGridPreset] as { values?: Record<string, unknown> } | undefined)?.values
      if (gridValues) setGridPresetId(defaultGridPreset)
    }

    // Ensure active preset is valid for the new mode
    let validPresetId = activePresetId
    let fallbackPreset: Preset | undefined
    const currentPreset = presets.find((p: Preset) => p.id === activePresetId)

    if (currentPreset && currentPreset.visible_in_modes && !currentPreset.visible_in_modes.includes(newMode)) {
      // Preset is not valid for this mode, find the first one that is
      fallbackPreset = presets.find((p: Preset) => !p.visible_in_modes || p.visible_in_modes.includes(newMode))
      if (fallbackPreset) {
        validPresetId = fallbackPreset.id
        setActivePresetId(validPresetId)
      }
    }

    // One update, so one switch is one undo step.
    setParams((prev: Record<string, unknown>) => {
      const start = newMode !== mode ? resetForeignParams(prev, newMode) : prev
      const next = { ...start, ...gridValues }
      if (fallbackPreset) {
        // Build a set of system-group param ids
        const systemParamIds = new Set(
          (manifest.parameters || [])
            .filter((p: ParamDef) => p.group === 'system')
            .map((p: ParamDef) => p.id)
        )
        for (const [key, val] of Object.entries(fallbackPreset.values)) {
          const isSystem = systemParamIds.has(key)
          const isUserModified = key in defaultParams && next[key] !== defaultParams[key]
          if (isSystem || !isUserModified) {
            next[key] = val
          }
        }
      }
      return next
    })

    // The path must name the new mode even when no preset has an `id` to put
    // after it: it is what a reload, Back and a copied address go by.
    if (!temporary && !repeated) navigate(buildHash(projectSlug, newMode, validPresetId || presets[0]?.id))
  }

  // The example has its own in-memory history and no project draft.
  const enabled = !temporary
  useLocalStoragePersistence(`${projectSlug}-params`, params, { enabled })
  useLocalStoragePersistence(`${projectSlug}-colors`, colors, { enabled })
  useLocalStoragePersistence(`${projectSlug}-looks`, chosenLooks, { enabled })
  useLocalStoragePersistence(`${projectSlug}-mode`, mode, { debounce: 0, enabled })
  useLocalStoragePersistence(`${projectSlug}-preset`, activePresetId, { debounce: 0, enabled })

  // The viewer consumes STL (or its GLB derivative). Changing a file
  // selector must not enqueue a second job or feed STEP bytes to the viewer.
  const previewFormat = 'stl'
  const getCacheKey = useCallback((m: string, p: Record<string, unknown>): string => {
    const keyObj: Record<string, unknown> = {}
    for (const param of manifest.parameters) {
      if (p[param.id] !== undefined) keyObj[param.id] = p[param.id]
    }
    // The material picker sets it on projects whose manifest does not declare it,
    // and the API compensates the geometry for it.
    if (p.target_material) keyObj.target_material = p.target_material
    // `source` is read at call time: a saved source edit (sourceRevision.ts)
    // must miss this cache without re-running the auto-render effect below.
    return JSON.stringify({ project: projectSlug, revision: renderRevision, source: sourceRevision(projectSlug), format: previewFormat, mode: m, params: keyObj })
  }, [manifest, projectSlug, renderRevision, previewFormat])

  // Render hook
  const {
    parts,
    setParts,
    logs,
    setLogs,
    loading,
    progress,
    progressPhase,
    checkCache,
    evictCache,
    showConfirmDialog,
    pendingEstimate,
    handleGenerate,
    handleCancelGenerate,
    handleConfirmRender,
    handleCancelRender,
    automaticRenderHeld,
  } = useRender({ mode, params, manifest: manifest as Parameters<typeof useRender>[0]['manifest'], t, getCacheKey, project: projectSlug, exportFormat: previewFormat, renderRevision, manualOnly: temporary })

  // Auto-scroll console
  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight
    }
  }, [logs])

  // Revoke old blob URLs and evict those entries from the L1 render cache.
  useEffect(() => {
    return () => {
      const blobs = new Set<string>()
      for (const part of parts) {
        for (const url of [part.url, part.download_url]) {
          if (url?.startsWith('blob:')) blobs.add(url)
        }
      }
      for (const url of blobs) URL.revokeObjectURL(url)
      if (blobs.size) evictCache(getCacheKey(mode, params))
    }
  }, [parts]) // eslint-disable-line react-hooks/exhaustive-deps

  // Image export
  const cameraViews = getCameraViews()
  const { handleExportImage, handleExportAllViews } = useImageExport({
    viewerRef, projectSlug, mode, parts, setLogs, t, cameraViews
  })

  // Grid preset toggle
  const handleGridPresetToggle = () => {
    const presetKeys = Object.keys(manifest.grid_presets || {}).filter(k => k !== 'default')
    const currentIndex = presetKeys.indexOf(gridPresetId || '')
    const nextId = presetKeys[(currentIndex + 1) % presetKeys.length]
    setGridPresetId(nextId)
    const gp = manifest.grid_presets?.[nextId] as { values?: Record<string, unknown> } | undefined
    if (gp) {
      setParams((prev: Record<string, unknown>) => ({ ...prev, ...gp.values }))
    }
  }

  // Apply preset (auto-switch mode if preset specifies one)
  const handleApplyPreset = (preset: Preset) => {
    const targetMode = preset.mode || mode
    const defaultGridPreset = (manifest.grid_presets?.default as string | undefined) || 'rendering'
    setParams((prev: Record<string, unknown>) => {
      const gridValues = (manifest.grid_presets?.[defaultGridPreset] as { values?: Record<string, unknown> } | undefined)?.values || {}
      const start = targetMode !== mode ? resetForeignParams(prev, targetMode) : prev
      return { ...start, ...preset.values, ...gridValues }
    })
    setActivePresetId(preset.id)
    setGridPresetId(defaultGridPreset)
    if (targetMode !== mode) {
      setModeState(targetMode)
      setPrintEstimate(null)
    }
    if (!temporary) navigate(buildHash(projectSlug, targetMode, preset.id))
  }

  // The provider also wraps the catalogue, set viewers and onboarding.
  // Never render the fallback project or charge a render there.
  useEffect(() => {
    if (temporary || currentView !== 'studio') return
    if (!modes || modes.length === 0) return
    const visibilityParams = manifest.parameters.filter(
      (p: ParamDef) => p.group === 'visibility' && (parameterModes(p) || []).includes(mode)
    )
    if (visibilityParams.length > 0 && visibilityParams.every((p: ParamDef) => !params[p.id])) {
      return
    }
    if (constraintErrors) return
    const cacheKey = getCacheKey(mode, params)
    const cached = checkCache(cacheKey)
    if (cached) {
      // Already on the stage: this effect also re-runs when the tier limits
      // arrive, and nothing was loaded then.
      if (cached === parts) return
      setParts(cached)
      toast.info(t('toast.cache_hit'), { duration: 1500 })
      return
    }
    const timer = setTimeout(() => {
      // Flagged automatic: nothing the visitor did asked for this render, so an
      // over-threshold estimate must not stop the page with the confirm modal.
      // useRender turns it into a toast and waits for an explicit Generate.
      handleGenerate(false, null, { automatic: true })
    }, RENDER_DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // automaticRenderHeld: this timer's handleGenerate knows only the tier limits
    // of the render it was set in, so ask again once they are known.
  }, [currentView, params, mode, getCacheKey, manifest, automaticRenderHeld, temporary]) // eslint-disable-line react-hooks/exhaustive-deps

  // Wrapper that clears data when disabling overhang
  const handleSetOverhangEnabled = useCallback((val: boolean) => {
    setOverhangEnabled(val)
    if (!val) setOverhangData(null)
  }, [])

  // Overhang analysis — fetch when enabled
  useEffect(() => {
    if (!overhangEnabled || !projectSlug || parts.length === 0) return
    let cancelled = false
    const apiBase = import.meta.env.VITE_API_BASE || ''
    apiFetch(`${apiBase}/api/projects/${projectSlug}/analyze/overhang`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threshold_deg: overhangThreshold }),
    })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('Overhang analysis failed')))
      .then((data: { analysis: OverhangData }) => {
        if (!cancelled) setOverhangData(data.analysis)
      })
      .catch((err: Error) => {
        if (!cancelled) {
          console.warn('[Overhang]', err.message)
          setOverhangData(null)
        }
      })
    return () => { cancelled = true }
  }, [overhangEnabled, overhangThreshold, projectSlug, parts.length])

  // Keyboard shortcuts
  useKeyboardShortcuts({
    onUndo: undoParams,
    onRedo: redoParams,
    onRender: handleGenerate,
    onCancelRender: handleCancelGenerate,
    onSwitchMode: setMode,
    onToggleOrtho: () => setOrthoCamera(v => !v),
    onToggleClipping: () => setClippingEnabled(v => !v),
    onToggleMeasure: () => setMeasureMode(v => !v),
    onToggleShortcutHelp: () => setShortcutHelpOpen(v => !v),
    loading,
    modes,
  })

  // Cached geometry variants for parameter preview ghost overlay. Missing
  // variants are rendered in the background only on an unlimited server-render
  // budget: each one spends the visitor's hourly quota.
  const { limits: tierLimits } = useTier()
  const { cachedVariants, preRenderStatus } = useParameterPreviewCache({
    manifest: manifest as Parameters<typeof useParameterPreviewCache>[0]['manifest'],
    mode, params, parts, loading, project: projectSlug,
    backgroundRenders: currentView === 'studio' && !temporary && backgroundRendersAllowed(tierLimits),
  })

  return {
    // Navigation
    currentView, isDemo,
    // Manifest
    manifest, getLabel, projectSlug, presets, cameraViews,
    getDefaultParams, getDefaultColors,
    // Mode & params
    mode, setMode, params, setParams,
    colors, setColors, looks, setLooks,
    wireframe, setWireframe,
    boundingBox, setBoundingBox,
    animating, setAnimating,
    orthoCamera, setOrthoCamera,
    clippingEnabled, setClippingEnabled,
    clippingAxis, setClippingAxis,
    clippingPosition, setClippingPosition,
    measureMode, setMeasureMode,
    measurements, setMeasurements,
    explodeFactor, setExplodeFactor,
    lightIntensity, setLightIntensity,
    environmentPreset, setEnvironmentPreset,
    thicknessData, setThicknessData,
    overhangData, setOverhangData,
    overhangEnabled, setOverhangEnabled: handleSetOverhangEnabled,
    overhangThreshold, setOverhangThreshold,
    // Undo/redo
    undoParams, redoParams, canUndo, canRedo,
    // Render
    parts, logs, setLogs, loading, progress, progressPhase,
    showConfirmDialog, pendingEstimate,
    handleGenerate, handleCancelGenerate, handleConfirmRender, handleCancelRender,
    // Presets
    handleApplyPreset, handleGridPresetToggle,
    // Constraints
    constraintViolations, constraintsByParam, constraintErrors,
    // Export
    exportFormat, setExportFormat,
    handleExportImage, handleExportAllViews,
    // Print estimate
    printEstimate: temporary && !parts.length ? null : printEstimate, setPrintEstimate,
    // 3D Diff state
    headDiffMode, setHeadDiffMode,
    headParts, setHeadParts,
    loadingHeadDiff, setLoadingHeadDiff,
    // Parameter preview
    hoveredParam, setHoveredParamId,
    cachedVariants, preRenderStatus,
    // Share
    copyShareUrl,
    // Shortcut help
    shortcutHelpOpen, setShortcutHelpOpen,
    // Refs
    consoleRef,
  }
}
