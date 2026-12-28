import React, { useState, useMemo, useCallback } from 'react'
import Viewer from '../viewer/Viewer'
import { measurementKeyFor } from '../../lib/measurementKey'
import ComparisonView, { type ComparisonSlot } from '../project/ComparisonView'
import PrintEstimateOverlay from '../export/PrintEstimateOverlay'
import WelcomeOverlay from '../feedback/WelcomeOverlay'
import ShortcutHelpDialog from './ShortcutHelpDialog'
import ModelInfoPanel from './ModelInfoPanel'
import SweepStatusChip from './SweepStatusChip'
import EstimateTools from './EstimateTools'
import GraphViewFrame from './GraphViewFrame'
import { modeDeclaresGraph } from '../../services/domain/graphViewService'
import type { ManifestParameterLike } from '../../lib/graph/graphExpressions'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable"
import { useSample } from '../../hooks/project/useSample'
import { useProject } from '../../contexts/project/ProjectProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useUnitSystem } from '../../hooks/system/useUnitSystem'
import { useIsDesktop } from '../../hooks/system/useMediaQuery'
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react'
import { evaluateSafeFormula } from '../../lib/safeFormula'
import { usePrerenderedPreview } from '../../hooks/render/usePrerenderedPreview'
import { differsFromPrerenderedDefault } from '../../lib/prerenderedPreview'

interface RenderStatusChipProps {
  loading: boolean
  progress: number
  progressPhase: string
  parts: unknown[]
  /** The viewer shows its play button, where this label starts on a phone. */
  besidePlayButton: boolean
  t: (key: string) => string
}

function RenderStatusChip({ loading, progress, progressPhase, parts, besidePlayButton, t }: RenderStatusChipProps) {
  const left = besidePlayButton ? 'left-14' : 'left-2'
  if (loading) {
    const percent = progress > 0 ? `${Math.round(progress)}%` : ''
    const phase = progressPhase || ''
    return (
      <div className={`absolute top-14 ${left} sm:top-2 sm:left-28 z-10 px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium flex items-center gap-2 pointer-events-none`}>
        <span className="h-2 w-2 rounded-full bg-warning motion-safe:animate-pulse" />
        {t('status.rendering')}{percent ? ` (${percent})` : ''}{phase ? ` — ${phase}` : ''}
      </div>
    )
  }

  if (parts.length > 0) {
    return (
      <div className={`absolute top-14 ${left} sm:top-2 sm:left-28 z-10 px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium flex items-center gap-2 pointer-events-none`}>
        <span className="h-2 w-2 rounded-full bg-success" />
        {t('status.ready')}
      </div>
    )
  }

  return null
}

interface PrerenderedPreviewBadgeProps {
  notice?: string
  commonsPin: string | null
  changed: boolean
  /** The viewer shows its play button, which sits on this row at the left edge. */
  belowPlayButton: boolean
  t: (key: string, params?: Record<string, string | number>) => string
}

/**
 * Labels an illustration or the catalogue default while no render is on the stage.
 *
 * It has a row of its own under the viewer's top controls. On their row it
 * covered the camera buttons, whose width depends on the project's own labels
 * and the language. On a phone it spans the stage, so there it also goes below
 * the play button.
 */
function PrerenderedPreviewBadge({ notice, commonsPin, changed, belowPlayButton, t }: PrerenderedPreviewBadgeProps) {
  return (
    <div
      data-testid="prerendered-preview-badge"
      role="status"
      className={notice
        ? 'border-t border-border bg-card px-1 text-center text-xs'
        : `absolute ${belowPlayButton ? 'top-28' : 'top-14'} sm:top-16 left-1/2 -translate-x-1/2 z-10 w-max max-w-[calc(100%-1rem)] px-3 py-1.5 bg-card/95 border border-border rounded-lg text-xs text-center pointer-events-none`}
    >
      {notice ? (
        <a data-testid="sample-source" href={notice} download="Yantra4D-sources.md" rel="noreferrer" referrerPolicy="no-referrer"
          className="mx-auto flex min-h-11 w-fit max-w-full flex-col justify-center rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2">
          <span className="font-medium">{t('sample.preview')}</span>
          <span>
            <span className="underline underline-offset-2">{t('sample.sources')} ↓</span>
            {commonsPin && <span className="ml-2 text-muted-foreground">{t('preview.prerendered_pin', { pin: commonsPin.slice(0, 7) })}</span>}
          </span>
        </a>
      ) : <div className="font-medium">{t('preview.prerendered_label')}</div>}
      {!notice && commonsPin && (
        <div className="text-xs text-muted-foreground">
          {t('preview.prerendered_pin', { pin: commonsPin.slice(0, 7) })}
        </div>
      )}
      {changed && (
        <div data-testid="prerendered-preview-changed" className="mt-0.5 text-warning">
          {t('preview.params_changed')}
        </div>
      )}
    </div>
  )
}

interface StudioMainViewProps {
  compareMode?: boolean
  comparisonSlots?: ComparisonSlot[]
  onAddComparisonSlot?: () => void
  onRemoveComparisonSlot?: (slotId: string) => void
  consoleSize?: number
  consoleCollapsed?: boolean
  onConsoleResize?: (size: number) => void
  onToggleConsole?: () => void
}

export default function StudioMainView({ compareMode, comparisonSlots, onAddComparisonSlot, onRemoveComparisonSlot, consoleSize, consoleCollapsed, onConsoleResize, onToggleConsole }: StudioMainViewProps) {
  const {
    viewerRef, consoleRef,
    parts, colors, looks, wireframe, boundingBox, loading, progress, progressPhase,
    animating, setAnimating, mode, params,
    printEstimate, setPrintEstimate,
    assemblyActive, highlightedParts, visibleParts,
    headDiffMode, headParts,
    hoveredParam,
    cachedVariants,
    logs,
    orthoCamera, setOrthoCamera,
    clippingEnabled, clippingAxis, clippingPosition,
    measureMode, measurements, setMeasurements,
    explodeFactor,
    lightIntensity, environmentPreset,
    thicknessData,
    overhangData,
    shortcutHelpOpen, setShortcutHelpOpen,
    manifest, projectSlug, getLabel,
    stressMap,
    physicsOffered, physicsJobId, physicsProgress, physicsFrames, physicsUnavailable, handleRunPhysics,
    sweep,
  } = useProject()

  const { t, language } = useLanguage()
  // A parameter sweep's frames replace the configuration on the stage while
  // one is shown (hooks/render/useSweepPlayer, held by ProjectProvider).
  const sweepActive = !!sweep && sweep.status !== 'idle'
  const sweepShowing = !!sweep && (sweep.status === 'playing' || sweep.status === 'paused') && sweep.frames.length > 0
  const sweepLabel = sweep?.sweep ? (getLabel(sweep.sweep as never, 'label', language) || sweep.sweep.id) : ''
  // These are display meshes only. A successful render always takes precedence.
  const sample = useSample()
  const prerendered = usePrerenderedPreview(projectSlug, sample ? { mode, params } : undefined)
  const notice = prerendered.current?.notice
  const previewUrl = parts.length === 0 ? prerendered.current?.url ?? null : null
  // Edits can keep the same mesh on screen until Generate completes, or
  // immediately replace a study with the default illustration. A measurement
  // belongs to the displayed mesh until the asset changes.
  const geometry = {
    parts, headDiffMode, headParts, prerenderedPreviewUrl: previewUrl,
    sweepFrames: sweepShowing ? sweep!.frames : null,
    sweepFrameIndex: sweep?.index ?? 0,
  }
  const measurementKey = measureMode || measurements?.length ? measurementKeyFor(geometry) : undefined
  const lastMesh = React.useRef(measurementKey)
  React.useLayoutEffect(() => {
    if (lastMesh.current === measurementKey) return
    lastMesh.current = measurementKey
    if (measurements?.length) setMeasurements([])
  }, [measurementKey, measurements, setMeasurements])

  const previewChanged = useMemo(() => {
    if (!previewUrl || notice) return false
    const m = manifest as { modes?: Array<{ id?: string }>; parameters?: Array<{ id?: string; default?: unknown }> } | null
    // The same defaults ManifestProvider.getDefaultParams builds, and what the
    // prerender pipeline renders: the first mode with an empty parameter set.
    const defaults: Record<string, unknown> = {}
    for (const p of m?.parameters ?? []) if (p?.id) defaults[p.id] = p.default
    return differsFromPrerenderedDefault(mode, m?.modes?.[0]?.id, params ?? {}, defaults)
  }, [previewUrl, notice, manifest, mode, params])
  // Same 1024px breakpoint as the `lg:` classes below, so the mounted tree and
  // the visible tree are always the same one. App.tsx makes the identical call.
  const isDesktop = useIsDesktop()
  // A mode that declares a graph gets the read-only "Inside" view beside the 3D.
  const manifestParameters = useMemo(
    () => ((manifest as { parameters?: ManifestParameterLike[] } | null)?.parameters ?? []),
    [manifest],
  )
  const graphMode = useMemo(() => {
    const modes = (manifest as { modes?: Array<{ id?: string; scad_file?: unknown; graph_file?: unknown }> } | null)?.modes
    return modeDeclaresGraph(modes?.find((m) => m.id === mode))
  }, [manifest, mode])
  const paramLabel = useCallback((id: string) => {
    const def = manifestParameters.find((p) => p.id === id)
    return (def && getLabel(def as unknown as Record<string, unknown>, 'label', language)) || id
  }, [manifestParameters, getLabel, language])
  const { unit, format: formatDim, formatVolume } = useUnitSystem()
  const [estimateOpen, setEstimateOpen] = useState(true)
  const [consoleExpanded, setConsoleExpanded] = useState(false)

  // Compute total individual piece count from part_quantities formulas
  const totalPieceCount = useMemo(() => {
    try {
      const modes = (manifest as Record<string, unknown>)?.modes as Array<Record<string, unknown>> | undefined
      if (!modes) return undefined
      const activeMode = modes.find(m => m.id === mode)
      if (!activeMode) return undefined
      const pqMap = activeMode.part_quantities as Record<string, string | number> | undefined
      if (!pqMap) return undefined
      const modeParts = activeMode.parts as string[] | undefined
      if (!modeParts) return undefined
      let total = 0
      for (const partId of modeParts) {
        const formula = pqMap[partId]
        if (formula == null) { total += 1; continue }
        if (typeof formula === 'number') { total += formula; continue }
        try {
          const result = evaluateSafeFormula(String(formula), params)
          total += typeof result === 'number' ? result : Number(result)
        } catch { total += 1 }
      }
      return total > 0 ? Math.round(total) : undefined
    } catch { return undefined }
  }, [manifest, mode, params])

  // Only show the estimate toggle when there's something to show and manifest allows it
  const estimateDisabled = (manifest?.print_estimation as Record<string, unknown> | undefined)?.enabled === false
  // Welcome overlay: show once per project if manifest declares welcome.enabled
  const welcomeData = React.useMemo(() => {
    try {
      const proj = (manifest as Record<string, unknown>)?.project
      if (!proj || typeof proj !== 'object') return null
      const w = (proj as Record<string, unknown>).welcome
      if (!w || typeof w !== 'object' || !(w as Record<string, unknown>).enabled) return null
      return w as Record<string, unknown>
    } catch { return null }
  }, [manifest])
  const [welcomeDismissed] = useState(() => {
    try { return !!localStorage.getItem(`yantra4d-welcome-${projectSlug}`) } catch { return true }
  })
  const showWelcome = welcomeData !== null && !welcomeDismissed

  const hasEstimate = !estimateDisabled
    && (printEstimate?.total.volumeMm3 ?? 0) > 0

  // Last log line for collapsed console preview
  const lastLogLine = typeof logs === 'string'
    ? logs.trim().split('\n').pop() || ''
    : ''

  // Compare mode always shows the comparison layout, empty or not: its empty
  // state is where the first variation is added. It used to mount only once a
  // slot existed, while the only control that adds one lives inside it.
  const comparing = Boolean(compareMode)
  const showPreviewLabel = previewUrl && !loading && !sweepActive
  // Give the source link its own row so it never hides the top of a sheet
  // or intercepts a drag over the model on a small screen.
  const stageContent = comparing ? (
    <div className="relative h-full">
      <ComparisonView
        slots={comparisonSlots ?? []}
        onRemoveSlot={onRemoveComparisonSlot!}
        onAddCurrent={onAddComparisonSlot!}
        canAddCurrent={!loading && Array.isArray(parts) && parts.length > 0}
        colors={colors}
        looks={looks}
        wireframe={wireframe}
        mode={mode}
      />
    </div>
  ) : (
    <div className={showPreviewLabel && notice ? 'relative grid h-full grid-rows-[minmax(0,1fr)_auto]' : 'relative h-full'} aria-busy={loading}>
      <Viewer
        ref={viewerRef}
        {...geometry}
        colors={colors}
        looks={looks}
        wireframe={wireframe}
        boundingBox={boundingBox}
        loading={loading}
        progress={progress}
        progressPhase={progressPhase}
        animating={animating}
        setAnimating={setAnimating}
        mode={mode}
        params={params}
        onGeometryStats={setPrintEstimate}
        assemblyActive={assemblyActive}
        highlightedParts={highlightedParts}
        visibleParts={visibleParts}
        hoveredParam={hoveredParam}
        cachedVariants={cachedVariants}
        orthoCamera={orthoCamera}
        setOrthoCamera={setOrthoCamera}
        clippingEnabled={clippingEnabled}
        clippingAxis={clippingAxis}
        clippingPosition={clippingPosition}
        measureMode={measureMode}
        onMeasure={m => setMeasurements(prev => [...prev, m])}
        measurements={measurements}
        explodeFactor={explodeFactor}
        lightIntensity={lightIntensity}
        environmentPreset={environmentPreset}
        thicknessData={thicknessData}
        overhangData={overhangData}
        stressData={stressMap}
        physicsFrames={physicsFrames}
        formatDimension={formatDim}
        unit={unit}
        onPrerenderedPreviewError={prerendered.reportFailure}
      />
      {showPreviewLabel && (
        <PrerenderedPreviewBadge
          notice={notice}
          commonsPin={prerendered.current?.commonsPin ?? null}
          changed={previewChanged}
          belowPlayButton={mode === 'grid'}
          t={t}
        />
      )}
      {sweep && <SweepStatusChip player={sweep} label={sweepLabel} belowPlayButton={mode === 'grid'} />}
      <RenderStatusChip loading={loading} progress={progress} progressPhase={progressPhase} parts={parts} besidePlayButton={mode === 'grid'} t={t} />
      {/* Simulation tools. The stress map and the parameter search are
          estimates; physics is offered once the server has a solver. */}
      {mode && parts.length > 0 && !loading && (
        <div className="absolute bottom-4 left-28 sm:left-32 z-20 flex w-[200px] flex-col gap-2">
          {physicsOffered && (
            <>
              {physicsJobId ? (
                <div className="px-3 py-1.5 text-xs font-medium rounded-md bg-card border border-border">
                  {t('sim.physics_running', { progress: Math.round(physicsProgress) })}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleRunPhysics}
                  disabled={physicsFrames !== null || physicsUnavailable}
                  aria-describedby={physicsUnavailable ? 'physics-unavailable-note' : undefined}
                  className={`min-h-[44px] lg:min-h-9 px-3 py-1.5 text-left text-xs font-medium rounded-md transition-colors disabled:cursor-not-allowed ${physicsFrames !== null ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-muted border border-border'} ${physicsUnavailable ? 'opacity-60' : ''}`}
                >
                  {physicsFrames !== null ? t('sim.physics_done') : t('sim.physics_run')}
                </button>
              )}
              {physicsUnavailable && (
                <p id="physics-unavailable-note" className="px-2 py-1 text-xs leading-snug rounded bg-card text-muted-foreground border border-border">
                  {t('sim.physics_unavailable')}
                </p>
              )}
            </>
          )}

          <EstimateTools />
        </div>
      )}
      {/* The figures describe the configuration; while a sweep frame is on
          screen they would describe something not shown, so they step aside.
          On a phone the sweep's bar takes their row from the start. */}
      {!loading && parts.length > 0 && !sweepShowing && (
        <div className={sweepActive ? 'hidden sm:block' : undefined}>
          <ModelInfoPanel printEstimate={printEstimate} partCount={parts.length} totalPieceCount={totalPieceCount} />
        </div>
      )}
      {/* Accessible live region for render status and model summary */}
      <div aria-live="polite" className="sr-only" role="status">
        {loading ? t('a11y.rendering') : parts.length > 0 ? (
          <>
            {t('a11y.render_complete')}
            {printEstimate && (() => {
              const { boundingBox: bbox, volumeMm3: vol } = printEstimate.total
              return bbox ? ` ${t('a11y.model_summary', {
                parts: parts.length,
                width: formatDim(bbox.width),
                height: formatDim(bbox.height),
                depth: formatDim(bbox.depth),
                volume: formatVolume(vol),
              })}` : ''
            })()}
          </>
        ) : ''}
      </div>
    </div>
  )

  // Always the same wrapper, so a mode switch never remounts the viewer; it
  // offers the "Inside" graph view only when the active mode declares a graph.
  const viewerContent = comparing ? stageContent : (
    <GraphViewFrame
      available={graphMode && !!projectSlug && !!mode}
      slug={projectSlug ?? ''}
      mode={mode ?? ''}
      isDesktop={isDesktop}
      parameters={manifestParameters}
      values={(params ?? {}) as Record<string, unknown>}
      hoveredParamId={hoveredParam?.paramId ?? null}
      labelOf={paramLabel}
    >
      {stageContent}
    </GraphViewFrame>
  )

  const consoleContent = (
    <div className="flex h-full border-t border-border">
      {/* Console logs — φ dominant within row (≈61.8% of row width) */}
      <div
        ref={consoleRef as React.RefObject<HTMLDivElement>}
        className="bg-muted p-4 font-mono text-xs text-foreground overflow-y-auto whitespace-pre-wrap min-w-0"
        style={{ flex: 1.618 }}
        role="log"
        aria-live="polite"
        aria-label={t('console.log')}
      >
        {logs as React.ReactNode}
      </div>

      {/* Collapse/expand toggle tab */}
      {hasEstimate && (
        <div className="flex items-stretch">
          <button
            onClick={() => setEstimateOpen(o => !o)}
            className="w-8 min-w-[44px] bg-muted hover:bg-accent border-l border-border flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-foreground transition-colors py-2"
            title={t('print.toggle')}
            aria-expanded={estimateOpen}
            aria-label={t('print.toggle')}
          >
            {estimateOpen
              ? <ChevronRight className="h-3 w-3 shrink-0" />
              : (
                <>
                  <ChevronLeft className="h-3 w-3 shrink-0" />
                  <span
                    className="text-[9px] font-medium leading-none select-none"
                    style={{ writingMode: 'vertical-rl', textOrientation: 'mixed', transform: 'rotate(180deg)' }}
                  >
                    {t('print.title')}
                  </span>
                </>
              )
            }
          </button>
        </div>
      )}

      {/* Print Estimate inline panel — φ subordinate (≈38.2% of row width) with guard */}
      {hasEstimate && estimateOpen && (
        <div className="shrink-0 bg-card border-l border-border overflow-y-auto" style={{ flex: 1, minWidth: '200px', maxWidth: '240px' }}>
          <PrintEstimateOverlay
            volumeMm3={printEstimate?.total.volumeMm3}
            boundingBox={printEstimate?.total.largestPart}
            perPartData={printEstimate?.parts}
            targetMaterial={params?.target_material as string | undefined}
            inline
          />
        </div>
      )}
    </div>
  )

  return (
    <div data-testid="studio-main-view" className="flex-1 relative flex flex-col min-h-0">
      {showWelcome && (
        <WelcomeOverlay slug={projectSlug} welcome={welcomeData as never} />
      )}
      {/*
        Only the tree that is on screen is mounted. Rendering both and hiding
        one with CSS mounted viewerContent — and therefore a <Viewer>, a
        <canvas> and a WebGL render loop — twice per StudioMainView. The `lg:`
        classes stay so the CSS still agrees with the JS at the same width.
      */}
      {isDesktop ? (
      /* Desktop: resizable vertical layout */
      <div className="hidden lg:flex flex-col flex-1 min-h-0">
        <ResizablePanelGroup
          orientation="vertical"
          onLayoutChanged={(panelLayout: Record<string, number>) => {
            if (!consoleCollapsed && panelLayout["console"] != null) {
              onConsoleResize?.(panelLayout["console"])
            }
          }}
        >
          {/* Viewer panel */}
          <ResizablePanel id="viewer" defaultSize={consoleCollapsed ? 100 : (100 - (consoleSize || 30))} minSize={40}>
            {viewerContent}
          </ResizablePanel>

          {/* Console panel */}
          {!consoleCollapsed && (
            <>
              <ResizableHandle withHandle orientation="vertical" />
              <ResizablePanel id="console" defaultSize={consoleSize || 30} minSize={10} maxSize={50}>
                {consoleContent}
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>

        {/* Collapsed console bar (desktop) */}
        {consoleCollapsed && (
          <button
            onClick={onToggleConsole}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 bg-muted text-xs font-mono text-muted-foreground hover:bg-accent border-t border-border transition-colors"
            aria-label={t('console.expand')}
          >
            <ChevronUp className="h-3 w-3 shrink-0" />
            <span className="font-medium text-foreground">{t('console.title')}</span>
            <span className="truncate max-w-xs text-left">{lastLogLine}</span>
          </button>
        )}
      </div>

      ) : (
      /* Mobile: original layout */
      <div className="lg:hidden flex flex-col flex-1 min-h-0">
        {/* 3D Viewport — φ dominant (≈61.8% of vertical space) */}
        <div className="relative min-h-0" style={{ flex: 1.618 }}>
          {viewerContent}
        </div>

        {/* Mobile: collapsed console bar (tap to expand) */}
        <div className="border-t border-border">
          <button
            onClick={() => setConsoleExpanded(e => !e)}
            className="w-full flex items-center gap-2 px-3 py-2 bg-muted text-xs font-mono text-muted-foreground hover:bg-accent transition-colors min-h-[44px]"
            aria-expanded={consoleExpanded}
            aria-label={t('console.toggle')}
            data-testid="console-toggle"
          >
            {consoleExpanded ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronUp className="h-3 w-3 shrink-0" />}
            <span className="font-medium text-foreground">{t('console.title')}</span>
            <span className="truncate flex-1 text-left">{lastLogLine}</span>
          </button>
          {consoleExpanded && (
            <div className="flex flex-col max-h-[40vh] phone-landscape:max-h-[25vh]">
              <div
                ref={consoleRef as React.RefObject<HTMLDivElement>}
                className="bg-muted px-3 py-2 font-mono text-xs text-foreground overflow-y-auto whitespace-pre-wrap max-h-[30vh] phone-landscape:max-h-[20vh]"
                role="log"
                aria-live="polite"
                aria-label={t('console.log')}
              >
                {logs as React.ReactNode}
              </div>
              {hasEstimate && (
                <div className="bg-card border-t border-border overflow-y-auto" style={{ maxHeight: '15vh' }}>
                  <PrintEstimateOverlay
                    volumeMm3={printEstimate?.total.volumeMm3}
                    boundingBox={printEstimate?.total.largestPart}
                    perPartData={printEstimate?.parts}
                    targetMaterial={params?.target_material as string | undefined}
                    inline
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      <ShortcutHelpDialog open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />
    </div>
  )
}
