import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Controls from '../controls/Controls'
import ExportPanel from '../export/ExportPanel'
import BomPanel from '../bom/BomPanel'
import AppearancePanel from '../controls/AppearancePanel'
import AssemblyView from '../bom/AssemblyView'
import AssemblyEditorPanel from '../assembly-editor/AssemblyEditorPanel'
import { assemblySteps, guideAppliesTo } from '../../lib/assemblySteps'
import WorksWithPanel from './WorksWithPanel'
import RenderPlacementControl from './RenderPlacementControl'
import PrintPanel from './PrintPanel'
import AnimationPanel from './AnimationPanel'
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Sheet, SheetClose, SheetContent, SheetTrigger, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import { Square, RotateCcw, Menu, Wrench, Settings2, AreaChart, Download, Sparkles, CheckCircle2, Copy, PanelLeftClose, X } from 'lucide-react'
import { useProject } from '../../contexts/project/ProjectProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useTier } from '../../hooks/system/useTier'
import { useUpgradePrompt } from '../../hooks/system/useUpgradePrompt'
import { isAuthEnabled } from '../../contexts/auth/AuthProvider'
import { manifestSweeps, type SweepDefinition } from '../../lib/sweeps'
import { canWriteCartridge, useProjectMeta } from '../../hooks/project/useProjectMeta'

interface ActionDockProps {
  compareMode?: boolean
  onToggleCompare?: () => void
}

function ActionDock({ compareMode, onToggleCompare }: ActionDockProps) {
  const { loading, constraintErrors, parts, handleGenerate, handleCancelGenerate, handleVerify, handleReset } = useProject()
  const { t } = useLanguage()

  return (
    <div className="p-4 bg-background/85 backdrop-blur-xl border-t border-border flex flex-col gap-2 z-20 shadow-[0_-4px_24px_rgba(0,0,0,0.05)] dark:shadow-[0_-4px_24px_rgba(0,0,0,0.2)] shrink-0">
      {onToggleCompare && (
        <Button
          variant={compareMode ? "default" : "outline"}
          size="sm"
          onClick={onToggleCompare}
          className="w-full gap-1.5 min-h-[44px] lg:min-h-9 lg:h-9 text-xs"
        >
          <Copy className="h-3.5 w-3.5" />
          {compareMode ? t('btn.exit_compare') : t('btn.compare')}
        </Button>
      )}
      <RenderPlacementControl />
      <Button
        type="button"
        onClick={() => handleGenerate()}
        disabled={loading || constraintErrors as unknown as boolean}
        className="w-full h-11 shadow-sm font-medium transition-all"
        title={t("tooltip.gen")}
      >
        {loading ? (
          <span className="flex items-center gap-2">
            <span className="animate-spin h-4 w-4 border-2 border-current border-t-transparent rounded-full" />
            {t("btn.proc")}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            {t("btn.gen")}
          </span>
        )}
      </Button>

      {/* Two rows of whole labels: three controls on one row clipped "Run
          Verification Suite" at every sidebar width. */}
      <div className="flex flex-wrap gap-2 text-xs">
        {loading ? (
          <Button variant="destructive" onClick={handleCancelGenerate} className="w-full gap-1.5 min-h-[44px] lg:min-h-9 lg:h-9 text-xs">
            <Square className="h-3.5 w-3.5" />
            {t("btn.cancel")}
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => handleGenerate(true)}
            disabled={constraintErrors as unknown as boolean}
            className="flex-1 basis-32 min-h-[44px] lg:min-h-9 h-auto whitespace-normal px-2 py-1.5 leading-tight text-xs"
            title={t("tooltip.force_gen")}
          >
            {t("btn.force_gen")}
          </Button>
        )}

        <Button
            variant="secondary"
            onClick={handleVerify}
            disabled={loading || parts.length === 0}
            className="flex-1 basis-32 min-h-[44px] lg:min-h-9 h-auto whitespace-normal px-2 py-1.5 leading-tight text-xs gap-1.5"
            title={t("tooltip.verify")}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t("btn.verify")}</span>
        </Button>
        <Button variant="outline" size="icon" onClick={handleReset} className="h-11 w-11 lg:h-9 lg:w-9 shrink-0" title={t("btn.reset")}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">{t("btn.reset")}</span>
        </Button>
      </div>
    </div>
  )
}

/**
 * The cartridge's parameter sweeps (manifest `animations[]`), with playback
 * gated the way the API gates it: the tier's `animation` feature. Limits the
 * Studio has not loaded fail closed, except with auth off, where the API
 * decides (local dev seats the developer at the top tier).
 */
function SweepSection() {
  const { manifest, mode, getLabel, sweep } = useProject()
  const { limits } = useTier()
  const { triggerUpgradePrompt } = useUpgradePrompt()
  const { language, t } = useLanguage()

  const sweeps = manifestSweeps(manifest)
  if (!sweep || sweeps.length === 0) return null

  const canPlay = limits ? (limits as Record<string, unknown>).animation === true : !isAuthEnabled
  const modes = (manifest as { modes?: Array<Record<string, unknown>> }).modes ?? []
  const modeLabelOf = (modeId: string) => {
    const m = modes.find(x => x.id === modeId)
    return m ? getLabel(m as never, 'label', language) : modeId
  }

  return (
    <div className="border-t border-border pt-4">
      <AnimationPanel
        sweeps={sweeps}
        player={sweep}
        canPlay={canPlay}
        onLocked={() => triggerUpgradePrompt(t('sweep.feature_name'), { alternatives: [t('sweep.free_alt_sliders')] })}
        labelOf={(s: SweepDefinition) => getLabel(s as never, 'label', language)}
        currentMode={mode}
        modeLabelOf={modeLabelOf}
      />
    </div>
  )
}

interface ModeTabsProps {
  className?: string
}

function ModeTabs({ className }: ModeTabsProps) {
  const { manifest, mode, setMode, getLabel } = useProject()
  const { language, t } = useLanguage()

  if (!manifest.modes || manifest.modes.length <= 1) return null

  // The keyboard contract of role="tablist": one tab stop, arrows move and select.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const ids = manifest.modes.map((m: Record<string, unknown>) => m.id as string)
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? ids.length - 1
      : step ? (ids.indexOf(mode as string) + step + ids.length) % ids.length : -1
    if (next < 0) return
    e.preventDefault()
    setMode(ids[next])
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }

  return (
    <div className={`w-full mt-2 ${className || ''}`} role="tablist" aria-label={t('sidebar.modes')} data-testid="mode-tabs" onKeyDown={onKeyDown}>
      <div
        className="grid w-full h-auto min-h-10 bg-transparent gap-1 rounded-md p-1"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 7rem), 1fr))' }}
      >
        {manifest.modes.map((m: Record<string, unknown>) => (
          <button
            key={m.id as string}
            role="tab"
            type="button"
            aria-selected={mode === m.id}
            tabIndex={mode === m.id ? 0 : -1}
            onClick={() => setMode(m.id as string)}
            className={`min-w-0 min-h-[40px] whitespace-normal [overflow-wrap:anywhere] leading-tight flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs rounded-md transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              mode === m.id
                ? 'bg-primary/10 text-primary-readable border-primary/20'
                : 'border-transparent text-muted-foreground hover:bg-muted/50'
            }`}
          >
            {m.svg ? (
              <>
                <span className="flex items-center justify-center opacity-70" dangerouslySetInnerHTML={{ __html: m.svg as string }} />
                <span className="min-w-0 font-medium">{getLabel(m as never, 'label', language)}</span>
              </>
            ) : (
              <span className="min-w-0 font-medium">{getLabel(m as never, 'label', language)}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

interface SidebarContentProps {
  compareMode?: boolean
  onToggleCompare?: () => void
}

function SidebarContent({ compareMode, onToggleCompare }: SidebarContentProps) {
  const {
    manifest, mode,
    params, setParams, colors, setColors, looks, setLooks,
    wireframe, setWireframe, boundingBox, setBoundingBox,
    presets, handleApplyPreset, handleGridPresetToggle,
    parts,
    exportFormat, setExportFormat,
    handleDownloadStl, handleExportImage, handleExportAllViews,
    constraintsByParam,
    handleAssemblyStepChange,
    assemblyEditorOpen, setAssemblyEditorOpen,
    viewerRef, projectSlug,
    clippingEnabled, setClippingEnabled,
    clippingAxis, setClippingAxis,
    clippingPosition, setClippingPosition,
    measureMode, setMeasureMode,
    measurements, setMeasurements,
    explodeFactor, setExplodeFactor,
    lightIntensity, setLightIntensity,
    environmentPreset, setEnvironmentPreset,
    overhangEnabled, setOverhangEnabled,
    overhangThreshold, setOverhangThreshold,
    setHoveredParamId,
  } = useProject()
  const { tier } = useTier()
  // Assembly editing writes the cartridge: offer it only where this caller may.
  const canWrite = canWriteCartridge(useProjectMeta(projectSlug ?? null))

  const { t } = useLanguage()

  // Slug driving the "Works with" companion lookup. Prefer the manifest's own
  // project slug, falling back to the (strongly-typed) context projectSlug.
  const manifestSlug = manifest.project?.slug
  const worksWithSlug = typeof manifestSlug === 'string' && manifestSlug ? manifestSlug : projectSlug

  // Show editor panel instead of normal sidebar
  if (assemblyEditorOpen) {
    return (
      <AssemblyEditorPanel
        onStepChange={handleAssemblyStepChange}
        onClose={() => setAssemblyEditorOpen(false)}
        viewerRef={viewerRef}
        projectSlug={projectSlug}
      />
    )
  }

  const steps = assemblySteps(manifest)
  const hasAssemblySteps = steps.length > 0
  const currentModeParts = manifest.modes?.find((m: Record<string, unknown>) => m.id === mode)?.parts || []
  const showAssemblyGuide = guideAppliesTo(steps, currentModeParts as string[])

  return (
    // In a short landscape drawer a fixed action dock would consume the
    // controls' scroll area. Let the tabs, fields and dock scroll together.
    <Tabs defaultValue="config" className="w-full flex-1 flex flex-col min-h-0 overflow-hidden relative phone-landscape:[@media(max-height:480px)]:overflow-y-auto phone-landscape:[@media(max-height:480px)]:scroll-py-1">
      <div className="px-4 pt-1 lg:pt-4 pb-2 bg-background/95 backdrop-blur z-20">
        {/* On desktop the collapse button sits at the end of this row. */}
        <TabsList className="grid w-full lg:w-[calc(100%-2.25rem)] grid-cols-4 h-auto min-h-[52px] bg-muted/60">
          <TabsTrigger value="config" className="flex flex-col gap-0.5 px-1 text-xs">
            <Settings2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 max-w-full truncate leading-tight">{t('sidebar.tab.design')}</span>
          </TabsTrigger>
          <TabsTrigger value="view" className="flex flex-col gap-0.5 px-1 text-xs">
            <AreaChart className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 max-w-full truncate leading-tight">{t('sidebar.tab.view')}</span>
          </TabsTrigger>
          <TabsTrigger value="analysis" className="flex flex-col gap-0.5 px-1 text-xs">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 max-w-full truncate leading-tight">{t('sidebar.tab.bom')}</span>
          </TabsTrigger>
          <TabsTrigger value="export" className="flex flex-col gap-0.5 px-1 text-xs">
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 max-w-full truncate leading-tight">{t('sidebar.tab.export')}</span>
          </TabsTrigger>
        </TabsList>
        <ModeTabs className="hidden lg:block" />
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 pb-6 min-h-0 phone-landscape:[@media(max-height:480px)]:flex-none phone-landscape:[@media(max-height:480px)]:overflow-visible">
        <TabsContent value="config" className="m-0 space-y-5 animate-in fade-in-50 duration-300">
          {worksWithSlug === 'fold-flat-panel' && (
            <Button asChild className="w-full min-h-11" variant="outline">
              <Link to="/projects?set=nesting-vessel&plates=a1">{t('nest.kit')}</Link>
            </Button>
          )}
          {worksWithSlug === 'nesting-vessel' && (
            <Button asChild className="w-full min-h-11" variant="outline">
              <Link to="/projects?set=nesting-vessel">{t('nest.title')}</Link>
            </Button>
          )}
          <div className="pb-4">
            <Controls
              params={params}
              setParams={setParams}
              mode={mode}
              presets={presets}
              onApplyPreset={handleApplyPreset}
              onToggleGridPreset={handleGridPresetToggle}
              constraintsByParam={constraintsByParam}
              onParamHover={setHoveredParamId}
              onParamLeave={() => setHoveredParamId(null)}
            />
          </div>

          <SweepSection />

          {worksWithSlug && (
            <div className="border-t border-border pt-4">
              <WorksWithPanel slug={worksWithSlug} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="view" className="m-0 space-y-4 animate-in fade-in-50 duration-300">
          <AppearancePanel
            mode={mode}
            colors={colors}
            setColors={setColors}
            looks={looks}
            setLooks={setLooks}
            wireframe={wireframe}
            setWireframe={setWireframe}
            boundingBox={boundingBox}
            setBoundingBox={setBoundingBox}
            clippingEnabled={clippingEnabled}
            setClippingEnabled={setClippingEnabled}
            clippingAxis={clippingAxis}
            setClippingAxis={setClippingAxis}
            clippingPosition={clippingPosition}
            setClippingPosition={setClippingPosition}
            measureMode={measureMode}
            setMeasureMode={setMeasureMode}
            measurements={measurements}
            setMeasurements={setMeasurements}
            explodeFactor={explodeFactor}
            setExplodeFactor={setExplodeFactor}
            lightIntensity={lightIntensity}
            setLightIntensity={setLightIntensity}
            environmentPreset={environmentPreset}
            setEnvironmentPreset={setEnvironmentPreset}
            partsCount={parts.length}
            overhangEnabled={overhangEnabled}
            setOverhangEnabled={setOverhangEnabled}
            overhangThreshold={overhangThreshold}
            setOverhangThreshold={setOverhangThreshold}
          />
        </TabsContent>

        <TabsContent value="analysis" className="m-0 space-y-4 animate-in fade-in-50 duration-300">
          <BomPanel params={params} mode={mode} />
          {showAssemblyGuide && <AssemblyView onStepChange={handleAssemblyStepChange} />}

          {/* Assembly editor toggle */}
          {canWrite && (hasAssemblySteps || mode === 'assembly') && (
            <Button
              variant="outline"
              size="sm"
              className="w-full gap-2 text-xs mt-4"
              onClick={() => setAssemblyEditorOpen(true)}
            >
              <Wrench className="h-3.5 w-3.5" />
              {t('btn.edit_assembly')}
            </Button>
          )}
        </TabsContent>

        <TabsContent value="export" className="m-0 space-y-5 animate-in fade-in-50 duration-300">
          <ExportPanel
            parts={parts}
            mode={mode}
            onDownloadStl={handleDownloadStl}
            onExportImage={handleExportImage}
            onExportAllViews={handleExportAllViews}
            exportFormat={exportFormat}
            onExportFormatChange={setExportFormat}
          />
          {/* Send-to-printer (OctoPrint/Moonraker). Self-gates on tier; only renders its
              controls when a printer is configured. Grouped with export as an output action. */}
          <PrintPanel tier={tier} projectSlug={projectSlug ?? undefined} />
        </TabsContent>
      </div>

      <ActionDock compareMode={compareMode} onToggleCompare={onToggleCompare} />
    </Tabs>
  )
}

interface StudioSidebarProps {
  compareMode?: boolean
  onToggleCompare?: () => void
  variant?: 'desktop' | 'mobile'
  onCollapse?: () => void
  /** Told when the phone's settings sheet opens and closes, also when it goes away with this component. */
  onSheetOpenChange?: (open: boolean) => void
}

export default function StudioSidebar({ compareMode, onToggleCompare, variant, onCollapse, onSheetOpenChange }: StudioSidebarProps) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open || !onSheetOpenChange) return
    onSheetOpenChange(true)
    return () => onSheetOpenChange(false)
  }, [open, onSheetOpenChange])
  const { manifest, mode, setMode, getLabel, loading } = useProject()
  const { language, t } = useLanguage()

  return (
    <>
      {/* Desktop sidebar — render when variant is 'desktop' or undefined */}
      {/*
        `relative` on the wrapper below is load-bearing. The collapse button is
        positioned absolutely, and with no positioned ancestor here it resolved
        against one further up the tree — landing at the top-right of the viewer
        instead of the sidebar. At z-30 it sat on top of the "Right" camera view
        button, so that button could not be clicked at all, and the collapse
        control itself appeared nowhere near the sidebar it collapses. The inner
        div's `relative` does not help: the button is its sibling, not its child.
      */}
      {variant !== 'mobile' && (
        <div className={`${variant === 'desktop' ? 'flex' : 'hidden lg:flex'} relative flex-col flex-1 min-w-0 bg-card border-r border-border overflow-y-auto overflow-x-hidden min-h-0`}>
          {onCollapse && (
            <button
              onClick={onCollapse}
              className="absolute top-6 right-2 z-30 flex h-9 w-9 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
              title={t('sidebar.collapse')}
              aria-label={t('sidebar.collapse')}
              aria-expanded={true}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
          {/*
            The render state the ActionDock swaps its controls on, published as an
            attribute so a test can wait for the app to REPORT itself idle instead
            of inferring it from whichever button happens to be mounted. "Generate
            is visible" is that same fact read through a control that is absent for
            the whole of a render, so a wait on it can only ever report "element(s)
            not found" when a cancel does not settle — never whether the render is
            still running. Derived from the `loading` flag that already renders
            Processing.../Cancel; it introduces no state of its own.
          */}
          <div
            data-testid="studio-sidebar"
            data-render-state={loading ? 'rendering' : 'idle'}
            className="w-full h-full min-w-0 flex flex-col relative"
          >
            <SidebarContent compareMode={compareMode} onToggleCompare={onToggleCompare} />
          </div>
        </div>
      )}

      {/* Mobile bottom bar with sheet trigger + mode tabs — render when variant is 'mobile' or undefined */}
      {variant !== 'desktop' && (
        <div className={`${variant === 'mobile' ? 'flex' : 'lg:hidden flex'} items-center gap-2 border-b border-border bg-card px-4 py-2 phone-landscape:py-1 shrink-0`}>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="min-h-[44px] min-w-[44px]">
                <Menu className="h-5 w-5" />
                <span className="sr-only">{t('btn.open_controls')}</span>
              </Button>
            </SheetTrigger>
            {/* The sheet's own 16 px close button lay under the tab bar and is English only: hidden, with a full-size one in a row of its own. */}
            <SheetContent side="bottom" className="max-h-[90dvh] phone-landscape:max-h-[75dvh] phone-landscape:[@media(max-height:480px)]:max-h-[90dvh] p-0 flex flex-col gap-0 pb-safe [&>button]:hidden">
              <div className="relative flex shrink-0 items-center justify-between pl-4 pr-1 pt-2 phone-landscape:pt-0">
                <div className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-muted-foreground/30" aria-hidden="true" />
                <SheetTitle className="text-sm">{t('sidebar.controls')}</SheetTitle>
                <SheetClose asChild>
                  <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]">
                    <X className="h-5 w-5" aria-hidden="true" />
                    <span className="sr-only">{t('btn.close_controls')}</span>
                  </Button>
                </SheetClose>
              </div>
              <SheetDescription className="sr-only">
                {t('a11y.controls_description')}
              </SheetDescription>
              <div className="flex-1 min-h-0 relative flex flex-col">
                {/* The same Compare control as the desktop dock: without these
                    props a phone had no way into compare at all. */}
                <SidebarContent compareMode={compareMode} onToggleCompare={onToggleCompare} />
              </div>
            </SheetContent>
          </Sheet>
          {/* Quick mode tabs visible on mobile bar */}
          <Tabs value={mode} onValueChange={setMode} className="flex-1">
            <TabsList aria-label={t('sidebar.modes')} className="grid h-auto w-full" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 7rem), 1fr))' }}>
              {manifest.modes.map((m: Record<string, unknown>) => (
                // Radix points aria-controls at a TabsContent; here the panel is the
                // 3D stage, so there is no such id to name.
                <TabsTrigger key={m.id as string} value={m.id as string} aria-controls={undefined} className="min-w-0 min-h-[44px] whitespace-normal [overflow-wrap:anywhere] text-xs" title={getLabel(m as never, 'label', language)}>
                  {getLabel(m as never, 'label', language)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}
    </>
  )
}
