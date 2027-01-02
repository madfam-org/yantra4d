import { lazy, Suspense, useState, useCallback, useEffect } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Button } from "@/components/ui/button"
import { PanelLeft, Lock, SearchX, CloudOff, X } from 'lucide-react'
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable"
import { SampleNotice } from './components/studio/SampleBoundary'
import { useSample } from './hooks/project/useSample'
import { useProject } from './contexts/project/ProjectProvider'
import { useManifest } from './contexts/project/ManifestProvider'
import { useThemeAndLanguage } from './hooks/system/useThemeAndLanguage'
import { useIsMobile, useIsDesktop } from './hooks/system/useMediaQuery'
import { isTextEntry, keepEditorSheetOpen } from './lib/editorKeyboard'
import { usePanelLayout } from './hooks/system/usePanelLayout'
import StudioHeader from './components/studio/StudioHeader'
import SiteHeader from './components/studio/SiteHeader'
import StudioSidebar from './components/studio/StudioSidebar'
import StudioMainView from './components/studio/StudioMainView'
import StudioNotices from './components/studio/StudioNotices'
import type { ComparisonSlot } from './components/project/ComparisonView'
import ConfirmRenderDialog from './components/feedback/ConfirmRenderDialog'
import AuthButton from './components/auth/AuthButton'
import DemoBanner from './components/feedback/DemoBanner'
import RateLimitBanner from './components/feedback/RateLimitBanner'
import SynthesisModal from './components/studio/SynthesisModal'
import { ErrorBoundary } from './components/feedback/ErrorBoundary'
import './index.css'

const InstrumentSet = lazy(() => import('./components/instruments/InstrumentSet'))
const NestingSet = lazy(() => import('./components/nesting/NestingSet'))
const ProjectsView = lazy(() => import('./components/project/ProjectsView'))
// Admins get the upload wizard; everyone else the pull-request route (OnboardRoute).
const OnboardRoute = lazy(() => import('./components/onboarding/OnboardRoute'))
const ScadEditor = lazy(() => import('./components/editor/ScadEditor'))
const GitPanel = lazy(() => import('./components/editor/GitPanel'))
const AiChatPanel = lazy(() => import('./components/ai/AiChatPanel'))
const ForkDialog = lazy(() => import('./components/project/ForkDialog'))
const StorefrontView = lazy(() => import('./components/storefront/StorefrontView'))

function App({ signInFailed = false }: { signInFailed?: boolean }) {
  const [showSignInFailure, setShowSignInFailure] = useState(signInFailed)
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const sample = useSample()
  const isEmbed = searchParams.get('embed') === 'true'
  const isStorefront = searchParams.get('mode') === 'storefront'
  const [editorOpen, setEditorOpen] = useState(() => !sample && sessionStorage.getItem('yantra4d-editor-open') === 'true')
  const toggleEditor = () => setEditorOpen(prev => {
    const next = !prev
    if (!sample) sessionStorage.setItem('yantra4d-editor-open', String(next))
    return next
  })

  const [aiPanelOpen, setAiPanelOpen] = useState(() => !sample && sessionStorage.getItem('yantra4d-ai-panel') === 'true')
  const toggleAiPanel = () => setAiPanelOpen(prev => {
    const next = !prev
    if (!sample) sessionStorage.setItem('yantra4d-ai-panel', String(next))
    return next
  })

  const [synthesisModalOpen, setSynthesisModalOpen] = useState(false)
  const handleSynthesisComplete = useCallback((newSlug: string) => {
    navigate(`/project/${newSlug}`)
  }, [navigate])

  const isMobile = useIsMobile()
  // Matches Tailwind's `lg` (1024px) exactly — the same breakpoint the layout
  // classes below use — so the JS decision and the CSS never disagree.
  // useIsMobile is `max-width: 767px`, which would leave tablets (768–1023px)
  // on the desktop tree while the CSS hides it, so it cannot be reused here.
  const isDesktop = useIsDesktop()
  const [controlsOpen, setControlsOpen] = useState(false)
  const { layout, setSidebarSize, toggleSidebar, setConsoleSize, toggleConsole } = usePanelLayout()
  const { manifestError, manifestAuthRequired } = useManifest()

  // Get state from ProjectContext
  const {
    currentView, isDemo, manifest, projectSlug,
    handleGenerate, handleConfirmRender, handleCancelRender,
    showConfirmDialog, pendingEstimate,
    params, setParams,
    parts,
  } = useProject()

  // Comparison mode state
  const [compareMode, setCompareMode] = useState(false)
  // A slot keeps its number for life: removing "Variation 1" never renames "Variation 2".
  const [comparisonSlots, setComparisonSlots] = useState<ComparisonSlot[]>([])

  const handleAddComparisonSlot = useCallback(() => {
    if (comparisonSlots.length >= 4) return
    setComparisonSlots(prev => [...prev, {
      id: crypto.randomUUID(),
      n: prev.reduce((max, s) => Math.max(max, s.n ?? 0), 0) + 1,
      parts: [...parts],
      params: { ...params },
    }])
  }, [parts, params, comparisonSlots.length])

  const handleRemoveComparisonSlot = useCallback((slotId: string) => {
    setComparisonSlots(prev => prev.filter(s => s.id !== slotId))
  }, [])

  // Panel toggle keyboard shortcuts ([ and ])
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTextEntry(e.target)) return
      if (e.metaKey || e.ctrlKey) return
      if (e.key === '[') toggleSidebar()
      else if (e.key === ']') toggleConsole()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [toggleSidebar, toggleConsole])

  // Initialize theme/lang/auth side effects
  const { t, theme, cycleTheme } = useThemeAndLanguage({
    currentView,
    projectName: manifest?.project?.name as string,
  })


  const [forkDialogSlug, setForkDialogSlug] = useState<string | null>(null)
  const handleForkRequest = useCallback(() => setForkDialogSlug(projectSlug), [projectSlug])
  const handleForked = useCallback((newSlug: string) => {
    setForkDialogSlug(null)
    navigate(`/project/${newSlug}`)
    setEditorOpen(true)
    if (!sample) sessionStorage.setItem('yantra4d-editor-open', 'true')
  }, [navigate, sample])

  if (isStorefront) {
    return (
      <ErrorBoundary t={t}>
        <Suspense fallback={<div className="flex items-center justify-center h-dvh text-muted-foreground">{t('ui.loading')}</div>}>
          <StorefrontView
            onExitStorefront={() => {
              searchParams.delete('mode')
              setSearchParams(searchParams)
            }}
          />
        </Suspense>
      </ErrorBoundary>
    )
  }

  if (!isEmbed && currentView === 'projects') {
    const nestingSet = searchParams.get('set') === 'nesting-vessel'
    const instrumentSet = !nestingSet && searchParams.has('instrument')
    return (
      <div className="flex flex-col h-dvh w-full bg-background text-foreground">
        <SiteHeader catalog={!nestingSet && !instrumentSet} theme={theme} cycleTheme={cycleTheme} t={t} />
        {showSignInFailure && (
          <div className="flex items-center justify-between gap-2 bg-destructive/10 pl-4 pr-2 text-sm text-destructive-readable">
            <p role="alert">{t('auth.sign_in_failed')}</p>
            <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]"
              aria-label={t('a11y.dismiss_banner')} onClick={() => setShowSignInFailure(false)}>
              <X aria-hidden="true" />
            </Button>
          </div>
        )}
        {isDemo && <DemoBanner />}
        <RateLimitBanner />
        <main data-scroll-root className="flex-1 overflow-y-auto">
          <ErrorBoundary t={t}>
            <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground">{t('ui.loading')}</div>}>
              {nestingSet ? <NestingSet showKit={searchParams.get('plates') === 'a1'} />
                : instrumentSet ? <InstrumentSet /> : <ProjectsView />}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    )
  }

  if (currentView === 'onboard') {
    return (
      <ErrorBoundary t={t}>
        <Suspense fallback={<div className="flex items-center justify-center h-dvh text-muted-foreground">{t('ui.loading')}</div>}>
          <div className="flex h-dvh flex-col bg-background text-foreground">
            <SiteHeader theme={theme} cycleTheme={cycleTheme} t={t} />
            <div className="flex-1 overflow-y-auto"><OnboardRoute /></div>
          </div>
        </Suspense>
      </ErrorBoundary>
    )
  }

  // Manifest error — show a friendly error page.
  //
  // Only a 404 means the project is actually absent. ManifestProvider also
  // reports 'network_error' (fetch rejected) and 'manifest_load_failed' (non-404
  // response), and this branch used to render "The project X doesn't exist" for
  // all three. With the backend unreachable the app was therefore telling the
  // user a project was gone when it had no way to know — the server never
  // answered. Retry is offered because, unlike a 404, the condition is very
  // often transient.
  //
  // 'project_locked' is a private project (401/403 + error_code
  // "project_locked"). It is not retryable either — reloading anonymously gets
  // the same answer — so the way forward is the sign-in CTA. That is what
  // `manifestAuthRequired` distinguishes: an anonymous caller can sign in with
  // an authorized account, while an already-signed-in caller simply lacks
  // access. AuthButton renders nothing in auth-disabled builds, which leaves
  // the body text as the explanation.
  if (manifestError) {
    const notFound = manifestError === 'project_not_found'
    const locked = manifestError === 'project_locked'
    const ErrorIcon = locked ? Lock : notFound ? SearchX : CloudOff
    const titleKey = locked
      ? 'error.project_locked_title'
      : notFound ? 'error.project_not_found_title' : 'error.server_unreachable_title'
    const bodyKey = locked
      ? (manifestAuthRequired ? 'error.project_locked_body' : 'error.project_locked_signed_in_body')
      : notFound ? 'error.project_not_found_body' : 'error.server_unreachable_body'
    return (
      <div className="flex h-dvh flex-col bg-background text-foreground">
        {!isEmbed && <SiteHeader theme={theme} cycleTheme={cycleTheme} t={t} />}
        <main className="flex flex-col items-center justify-center flex-1 gap-4 px-4 text-center">
        <ErrorIcon className="h-10 w-10 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
        <h1 className="text-2xl font-bold">{t(titleKey)}</h1>
        <p className="text-muted-foreground max-w-md">
          {t(bodyKey, { slug: projectSlug })}
        </p>
        <div className="flex items-center gap-2">
          {locked && <AuthButton />}
          {!notFound && !locked && (
            <Button onClick={() => window.location.reload()} variant="default" className="min-h-[44px]">
              {t('status.retry')}
            </Button>
          )}
          <Button onClick={() => navigate('/projects')} variant={notFound ? 'default' : 'outline'} className="min-h-[44px]">
            {t('error.browse_projects')}
          </Button>
        </div>
      </main>
      </div>
    )
  }

  // Every viewport below the desktop split layout needs the editor sheet.
  const editorSheet = editorOpen && !isDesktop

  return (
    <div className={`flex flex-col h-dvh w-full bg-background text-foreground${sample ? ' overflow-y-auto' : ''}`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:top-2 focus:left-2 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:text-sm focus:font-medium">
        {t('a11y.skip_to_content')}
      </a>
      {!isEmbed && (
        <StudioHeader
          editorOpen={editorOpen}
          toggleEditor={toggleEditor}
          aiPanelOpen={aiPanelOpen}
          toggleAiPanel={toggleAiPanel}
          onForkRequest={handleForkRequest}
          setSynthesisModalOpen={setSynthesisModalOpen}
        />
      )}

      <SampleNotice />
      {!isEmbed && <RateLimitBanner />}

      {/*
        Single #main-content wrapping the one mounted layout tree.

        The id used to live on StudioMainView, which was rendered once for
        desktop and once for mobile — so it was in the DOM twice. That is
        invalid HTML, and it broke the skip link above: href="#main-content"
        resolves to the first match, the desktop tree, which is display:none
        under lg. Skipping to content on a phone landed on a hidden element.
        tabIndex={-1} lets the skip link move focus here without adding a tab
        stop of its own.
      */}
      {/* On short screens let the sample notice scroll away. Keep the
          controls in view above the canvas so a swipe can return to it. */}
      <main id="main-content" tabIndex={-1}
        className={`flex flex-1 overflow-hidden outline-none ${sample ? 'min-h-[min(28rem,100dvh)]' : 'min-h-0'}`}>

      {/*
        Only the tree that is actually on screen is mounted.

        Both trees used to be rendered at once and hidden with CSS, and each
        hands the same viewerContent to a StudioMainView that splits in two
        again — four <Viewer>s, so four <canvas> elements and four WebGL render
        loops on every page load, three of them inside display:none subtrees.
        The classes are kept so the CSS still agrees with the JS at the same
        breakpoint; they are simply no longer the thing doing the hiding.

        Crossing 1024px remounts the tree: the viewer re-creates its canvas, and
        parameters/render results live in ProjectProvider above this component,
        so nothing the user typed is lost.
      */}
      {isDesktop ? (
      /* Desktop: resizable horizontal layout */
      <div className="hidden lg:flex flex-1 overflow-hidden relative">
        <ResizablePanelGroup
          orientation="horizontal"
          onLayoutChanged={(panelLayout: Record<string, number>) => {
            if (!editorOpen && !layout.sidebarCollapsed && panelLayout["sidebar"] != null) {
              setSidebarSize(panelLayout["sidebar"])
            }
          }}
        >
          {/* Sidebar panel (conditional) */}
          {!editorOpen && !layout.sidebarCollapsed && (
            <>
              <ResizablePanel id="sidebar" defaultSize={layout.sidebarSize} minSize={15} maxSize={40}>
                <StudioSidebar
                  variant="desktop"
                  compareMode={compareMode}
                  onToggleCompare={() => setCompareMode(prev => !prev)}
                  onCollapse={toggleSidebar}
                />
              </ResizablePanel>
              <ResizableHandle withHandle orientation="horizontal" />
            </>
          )}

          {/* Editor panel (conditional, replaces sidebar) */}
          {editorOpen && (
            <>
              <ResizablePanel id="editor" defaultSize={40} minSize={25} maxSize={60}>
                <div className="flex flex-col h-full min-h-0 border-r border-border">
                  <ErrorBoundary t={t}>
                    <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">{t('ui.loading')}</div>}>
                      <ScadEditor slug={projectSlug} handleGenerate={handleGenerate} manifest={manifest} onForkRequest={handleForkRequest} />
                      <GitPanel slug={projectSlug} />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              </ResizablePanel>
              <ResizableHandle withHandle orientation="horizontal" />
            </>
          )}

          {/* Main view panel */}
          <ResizablePanel id="main" defaultSize={editorOpen ? 60 : (layout.sidebarCollapsed ? 100 : (100 - layout.sidebarSize))} minSize={40}>
            <ErrorBoundary t={t}>
              <StudioMainView
                compareMode={compareMode}
                comparisonSlots={comparisonSlots}
                onAddComparisonSlot={handleAddComparisonSlot}
                onRemoveComparisonSlot={handleRemoveComparisonSlot}
                consoleSize={layout.consoleSize}
                consoleCollapsed={layout.consoleCollapsed}
                onConsoleResize={setConsoleSize}
                onToggleConsole={toggleConsole}
              />
            </ErrorBoundary>
          </ResizablePanel>
        </ResizablePanelGroup>

        {/* Sidebar collapsed: floating expand button */}
        {layout.sidebarCollapsed && !editorOpen && (
          <button
            onClick={toggleSidebar}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-20 flex min-h-[44px] min-w-[32px] items-center justify-center bg-card border border-border border-l-0 rounded-r-md shadow-sm hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
            title={t('sidebar.show')}
            aria-label={t('sidebar.show')}
            aria-expanded={false}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      ) : (
      /* Mobile: original layout */
      <div className="flex flex-1 overflow-hidden flex-col lg:hidden">
        {/* Phone and tablet editor */}
        {editorSheet && (
          <Sheet open={editorSheet} onOpenChange={(open: boolean) => { if (!open) toggleEditor() }}>
            <SheetContent
              side="bottom"
              aria-describedby={undefined}
              onEscapeKeyDown={keepEditorSheetOpen}
              className="flex max-h-[90dvh] flex-col gap-0 p-0 pb-safe [&>button]:hidden"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
                <SheetTitle className="text-sm">{t('editor.sheet_title')}</SheetTitle>
                <SheetClose asChild>
                  <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]">
                    <X aria-hidden="true" className="h-5 w-5" />
                    <span className="sr-only">{t('btn.editor_close')}</span>
                  </Button>
                </SheetClose>
              </div>
              <div className="flex min-h-0 max-h-[82dvh] flex-col overflow-y-auto phone-landscape:max-h-[75dvh]">
                <ErrorBoundary t={t}>
                  <Suspense fallback={<div className="flex items-center justify-center h-32 text-muted-foreground text-sm">{t('ui.loading')}</div>}>
                    <ScadEditor slug={projectSlug} handleGenerate={handleGenerate} manifest={manifest} onForkRequest={handleForkRequest} />
                    <GitPanel slug={projectSlug} />
                  </Suspense>
                </ErrorBoundary>
              </div>
            </SheetContent>
          </Sheet>
        )}

        {/* Sidebar: mobile bar */}
        {!editorOpen && (
          <StudioSidebar
            variant="mobile"
            compareMode={compareMode}
            onToggleCompare={() => setCompareMode(prev => !prev)}
            onSheetOpenChange={setControlsOpen}
          />
        )}

        <ErrorBoundary t={t}>
          <div style={{ flex: 1.618, minWidth: 0 }} className="flex flex-col min-h-0">
            <StudioMainView
              compareMode={compareMode}
              comparisonSlots={comparisonSlots}
              onAddComparisonSlot={handleAddComparisonSlot}
              onRemoveComparisonSlot={handleRemoveComparisonSlot}
            />
          </div>
        </ErrorBoundary>
      </div>
      )}

      </main>{/* /#main-content */}

      {/* AI Configurator overlay */}
      {aiPanelOpen && !editorOpen && (
        <>
          {/* Mobile dismiss backdrop */}
          {isMobile && (
            <div
              className="fixed inset-0 z-30 bg-black/20"
              onClick={toggleAiPanel}
              aria-hidden="true"
            />
          )}
          <div className="fixed right-0 top-12 phone-landscape:top-10 bottom-0 w-full sm:w-80 z-40 border-l border-border shadow-lg bg-background max-h-[calc(100dvh-3rem)] phone-landscape:max-h-[calc(100dvh-2.5rem)] pb-safe pr-safe">
            <ErrorBoundary t={t}>
              <Suspense fallback={<div className="flex items-center justify-center h-full text-sm text-muted-foreground">{t('ui.loading')}</div>}>
                <AiChatPanel
                  mode="configurator"
                  projectSlug={projectSlug}
                  manifest={manifest}
                  params={params}
                  setParams={setParams}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        </>
      )}

      {/* Fork dialog */}
      {forkDialogSlug && (
        <Suspense fallback={null}>
          <ForkDialog
            slug={forkDialogSlug}
            projectName={(manifest?.project?.name as string) || forkDialogSlug}
            onClose={() => setForkDialogSlug(null)}
            onForked={handleForked}
          />
        </Suspense>
      )}

      <ConfirmRenderDialog
        open={showConfirmDialog}
        onConfirm={handleConfirmRender}
        onCancel={handleCancelRender}
        estimatedTime={pendingEstimate}
      />

      <SynthesisModal
        open={synthesisModalOpen}
        onOpenChange={setSynthesisModalOpen}
        onSynthesisComplete={handleSynthesisComplete}
      />

      <StudioNotices isPhone={isMobile} isDesktop={isDesktop} sheetOpen={controlsOpen || editorSheet} />
    </div>
  )
}

export default App
