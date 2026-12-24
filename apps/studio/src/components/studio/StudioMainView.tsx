import React, { useState, useMemo, useCallback } from 'react'
import Viewer from '../viewer/Viewer'
import ComparisonView from '../project/ComparisonView'
import PrintEstimateOverlay from '../export/PrintEstimateOverlay'
import WelcomeOverlay from '../feedback/WelcomeOverlay'
import ShortcutHelpDialog from './ShortcutHelpDialog'
import ModelInfoPanel from './ModelInfoPanel'
import SweepStatusChip from './SweepStatusChip'
import GraphViewFrame from './GraphViewFrame'
import { modeDeclaresGraph } from '../../services/domain/graphViewService'
import type { ManifestParameterLike } from '../../lib/graph/graphExpressions'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable"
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
  t: (key: string) => string
}

function RenderStatusChip({ loading, progress, progressPhase, parts, t }: RenderStatusChipProps) {
  if (loading) {
    const elapsed = progress > 0 ? `${Math.round(progress)}s` : ''
    const phase = progressPhase || ''
    return (
      <div className="absolute top-14 left-2 sm:top-2 sm:left-28 z-10 px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium flex items-center gap-2 pointer-events-none">
        <span className="h-2 w-2 rounded-full bg-warning motion-safe:animate-pulse" />
        {t('status.rendering')}{elapsed ? ` (${elapsed})` : ''}{phase ? ` — ${phase}` : ''}
      </div>
    )
  }

  if (parts.length > 0) {
    return (
      <div className="absolute top-14 left-2 sm:top-2 sm:left-28 z-10 px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-medium flex items-center gap-2 pointer-events-none">
        <span className="h-2 w-2 rounded-full bg-success" />
        {t('status.ready')}
      </div>
    )
  }

  return null
}

interface PrerenderedPreviewBadgeProps {
  commonsPin: string | null
  changed: boolean
  t: (key: string, params?: Record<string, string | number>) => string
}

/** Says what the stage shows while nothing has rendered: the defaults, prerendered. */
function PrerenderedPreviewBadge({ commonsPin, changed, t }: PrerenderedPreviewBadgeProps) {
  return (
    <div
      data-testid="prerendered-preview-badge"
      role="status"
      className="absolute top-14 sm:top-2 left-1/2 -translate-x-1/2 z-10 w-max sm:w-auto max-w-[calc(100%-1rem)] sm:max-w-[calc(100%-2rem)] px-3 py-1.5 bg-card/95 border border-border rounded-lg text-xs text-center pointer-events-none"
    >
      <div className="font-medium">{t('preview.prerendered_label')}</div>
      {commonsPin && (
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

interface ComparisonSlot {
  id: string
  [key: string]: unknown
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
    stressData, stressSimulationActive, handleRunFEA,
    physicsOffered, physicsJobId, physicsProgress, physicsFrames, physicsUnavailable, handleRunPhysics,
    optimizationJobId, optimizationProgress, optimizationLogs, handleOptimizeTopology,
    sweep,
  } = useProject()

  const { t, language } = useLanguage()
  // A parameter sweep's frames replace the configuration on the stage while
  // one is shown (hooks/render/useSweepPlayer, held by ProjectProvider).
  const sweepShowing = !!sweep && (sweep.status === 'playing' || sweep.status === 'paused') && sweep.frames.length > 0
  const sweepLabel = sweep?.sweep ? (getLabel(sweep.sweep as never, 'label', language) || sweep.sweep.id) : ''
  // Prerendered default mesh from the landing (lib/prerenderedPreview.ts): shown
  // until the first real render arrives, for every tier.
  const prerendered = usePrerenderedPreview(projectSlug)
  const previewUrl = parts.length === 0 ? prerendered.current?.url ?? null : null
  const previewChanged = useMemo(() => {
    if (!previewUrl) return false
    const m = manifest as { modes?: Array<{ id?: string }>; parameters?: Array<{ id?: string; default?: unknown }> } | null
    // The same defaults ManifestProvider.getDefaultParams builds, and what the
    // prerender pipeline renders: the first mode with an empty parameter set.
    const defaults: Record<string, unknown> = {}
    for (const p of m?.parameters ?? []) if (p?.id) defaults[p.id] = p.default
    return differsFromPrerenderedDefault(mode, m?.modes?.[0]?.id, params ?? {}, defaults)
  }, [previewUrl, manifest, mode, params])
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
  const pe = printEstimate as Record<string, unknown>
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
    && ((pe?.total?.volumeMm3 ?? pe?.volumeMm3 ?? 0) > 0)

  // Last log line for collapsed console preview
  const lastLogLine = typeof logs === 'string'
    ? logs.trim().split('\n').pop() || ''
    : ''

  // Compare mode always shows the comparison layout, empty or not: its empty
  // state is where the first variation is added. It used to mount only once a
  // slot existed, while the only control that adds one lives inside it.
  const comparing = Boolean(compareMode)
  const stageContent = comparing ? (
    <div className="relative h-full">
      <ComparisonView
        slots={(comparisonSlots ?? []) as never}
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
    <div className="relative h-full" aria-busy={loading}>
      <Viewer
        ref={viewerRef}
        parts={parts}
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
        headDiffMode={headDiffMode}
        headParts={headParts}
        hoveredParam={hoveredParam}
        cachedVariants={cachedVariants}
        orthoCamera={orthoCamera}
        setOrthoCamera={setOrthoCamera}
        clippingEnabled={clippingEnabled}
        clippingAxis={clippingAxis}
        clippingPosition={clippingPosition}
        measureMode={measureMode}
        onMeasure={(m: unknown) => setMeasurements((prev: unknown[]) => [...prev, m])}
        measurements={measurements}
        explodeFactor={explodeFactor}
        lightIntensity={lightIntensity}
        environmentPreset={environmentPreset}
        thicknessData={thicknessData}
        overhangData={overhangData}
        stressData={stressData}
        physicsFrames={physicsFrames}
        formatDimension={formatDim}
        unit={unit}
        prerenderedPreviewUrl={previewUrl}
        onPrerenderedPreviewError={prerendered.reportFailure}
        sweepFrames={sweepShowing ? sweep!.frames : null}
        sweepFrameIndex={sweep?.index ?? 0}
      />
      {previewUrl && !loading && !(sweep && sweep.status !== 'idle') && (
        <PrerenderedPreviewBadge commonsPin={prerendered.current?.commonsPin ?? null} changed={previewChanged} t={t} />
      )}
      {sweep && <SweepStatusChip player={sweep} label={sweepLabel} />}
      <RenderStatusChip loading={loading} progress={progress} progressPhase={progressPhase} parts={parts} t={t} />
      {/* Simulation tools. The stress map and the parameter search are
          estimates; physics is offered once the server has a solver. */}
      {mode && parts.length > 0 && !loading && (
        <div className="absolute bottom-4 left-28 sm:left-32 z-20 flex flex-col gap-2 max-w-[200px]">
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

          <button
            type="button"
            onClick={handleRunFEA}
            disabled={stressSimulationActive}
            title={t('sim.stress_note')}
            className={`min-h-[44px] lg:min-h-9 px-3 py-1.5 text-left text-xs font-medium rounded-md transition-colors ${stressSimulationActive ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-muted border border-border'}`}
          >
            {stressSimulationActive ? t('sim.stress_active') : t('sim.stress_run')}
          </button>

          {/* Heuristic parameter estimate */}
          {optimizationJobId ? (
            <div className="px-3 py-1.5 text-xs font-medium rounded-md bg-card border border-border flex flex-col gap-1 max-w-[200px]">
              <div>{t('sim.optimize_running', { progress: Math.round(optimizationProgress) })}</div>
              {optimizationLogs.length > 0 && (
                <div className="text-xs text-muted-foreground truncate">
                  {optimizationLogs[optimizationLogs.length - 1]}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={handleOptimizeTopology}
              title={t('sim.optimize_note')}
              className="min-h-[44px] lg:min-h-9 px-3 py-1.5 text-left text-xs font-medium rounded-md bg-card text-foreground hover:bg-muted border border-border transition-colors"
            >
              {t('sim.optimize_run')}
            </button>
          )}
        </div>
      )}
      {/* The figures describe the configuration; while a sweep frame is on
          screen they would describe something not shown, so they step aside. */}
      {!loading && parts.length > 0 && !sweepShowing && (
        <ModelInfoPanel printEstimate={printEstimate as never} partCount={parts.length} totalPieceCount={totalPieceCount} />
      )}
      {/* Accessible live region for render status and model summary */}
      <div aria-live="polite" className="sr-only" role="status">
        {loading ? t('a11y.rendering') : parts.length > 0 ? (
          <>
            {t('a11y.render_complete')}
            {printEstimate && (() => {
              const pe = printEstimate as Record<string, unknown>
              const total = pe.total as Record<string, unknown> | undefined
              const bbox = (total?.boundingBox ?? pe.boundingBox) as Record<string, number> | undefined
              const vol = (total?.volumeMm3 ?? pe.volumeMm3 ?? 0) as number
              return bbox ? ` ${t('a11y.model_summary', {
                parts: parts.length,
                width: formatDim(bbox.width ?? 0),
                height: formatDim(bbox.height ?? 0),
                depth: formatDim(bbox.depth ?? 0),
                volume: formatVolume(vol),
              } as never)}` : ''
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
            volumeMm3={((printEstimate as Record<string, unknown>)?.total as Record<string, unknown> | undefined)?.volumeMm3 as number ?? (printEstimate as Record<string, unknown>)?.volumeMm3 as number}
            boundingBox={((printEstimate as Record<string, unknown>)?.total as Record<string, unknown> | undefined)?.largestPart as never ?? (printEstimate as Record<string, unknown>)?.boundingBox as never}
            perPartData={(printEstimate as Record<string, unknown>)?.parts as never}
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
                    volumeMm3={((printEstimate as Record<string, unknown>)?.total as Record<string, unknown> | undefined)?.volumeMm3 as number ?? (printEstimate as Record<string, unknown>)?.volumeMm3 as number}
                    boundingBox={((printEstimate as Record<string, unknown>)?.total as Record<string, unknown> | undefined)?.largestPart as never ?? (printEstimate as Record<string, unknown>)?.boundingBox as never}
                    perPartData={(printEstimate as Record<string, unknown>)?.parts as never}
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
