import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react'
import type { OnMount, OnChange } from '@monaco-editor/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { FileCode, Plus, X, Loader2, Sparkles } from 'lucide-react'

const AiChatPanel = lazy(() => import('../ai/AiChatPanel'))
import { useTheme } from '../../contexts/system/ThemeProvider'
import GraphIssues from './GraphIssues'
// Keep the text editor and its workers out of the initial Studio bundle.
const Editor = lazy(() => import('./StudioTextEditor'))
const GraphEditor = lazy(() => import('./graph/GraphEditor'))
import { listFiles, readFile, createFile, deleteFile } from '../../services/domain/editorService'
import type { GraphBindingsResponse } from '../../services/domain/editorService'
import { registerScadLanguage, SCAD_LANGUAGE_ID } from '../../lib/scad-language'
import { useEditorRender } from '../../hooks/editor/useEditorRender'
import { useGraphPersistence } from '../../hooks/editor/useGraphPersistence'
import { useProjectMeta } from '../../hooks/project/useProjectMeta'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { validateGraph } from '../../lib/graph/graphValidation'
import { settingLabel } from './graph/nodeWords'
import { bindableParameters, bindingChanges, bindingConflicts, bindingsFromManifest } from '../../lib/graph/graphBindings'
import type { BindingMap } from '../../lib/graph/graphBindings'
import type { ManifestParameterLike } from '../../lib/graph/graphExpressions'

interface FileEntry {
  path: string
  [key: string]: unknown
}

interface OpenTab {
  path: string
  content: string
  originalContent: string
  dirty: boolean
}

interface CodeEdit {
  file: string
  search: string
  replace: string
}

interface ScadEditorProps {
  slug: string
  handleGenerate: (forceRender?: boolean) => void
  manifest: Record<string, unknown>
  /** The mode on screen: a graph with several parts opens on the ones this mode builds. */
  mode?: string
  /** Opens the fork dialog — how a commons cartridge becomes something this editor may save. */
  onForkRequest?: () => void
}

/**
 * Whether a graph buffer, with the binding map it would be saved with, would
 * pass the transpiler's rules (an expression-valued param cannot also be bound).
 */
function isSavableGraph(content: string, bindings: BindingMap = {}): boolean {
  try {
    const doc = JSON.parse(content)
    return validateGraph(doc).length === 0 && bindingConflicts(doc, bindings).length === 0
  } catch {
    return false
  }
}

export default function ScadEditor({ slug, handleGenerate, manifest, mode, onForkRequest }: ScadEditorProps) {
  const { theme } = useTheme()
  const { t, language } = useLanguage()
  const [files, setFiles] = useState<FileEntry[]>([])
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([])
  const [activeTab, setActiveTab] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [showNewFileDialog, setShowNewFileDialog] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const fileButtons = useRef(new Map<string, HTMLDivElement>())
  const tabButtons = useRef(new Map<string, HTMLButtonElement>())
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null)

  const { saveAndRender, saveImmediate } = useEditorRender({ slug, handleGenerate })

  // ── Graph editing: where saves may go, and the manifest bindings ──────────
  // A project with no `source.type` in project.meta.json is a commons
  // cartridge (the header offers "Fork & Edit" instead of the editor). The
  // graph editor never writes one: edits stay in the buffer, export works,
  // and saving means forking first. Bindings live in the manifest and the
  // server only accepts binding edits on a fork.
  // A fork or import is saved only by the account that created it (or an
  // admin): the API reports that as `can_write`, and one it says no to is
  // treated like a commons cartridge here — buffer, export, "Fork to save".
  const projectMeta = useProjectMeta(slug)
  const sourceType = ((projectMeta?.source as Record<string, unknown> | undefined)?.type as string | undefined) ?? null
  const writableSource = sourceType === 'fork' || sourceType === 'github'
  const notOwner = writableSource && projectMeta?.can_write === false
  const graphSaveBlocked = !writableSource
    ? t('graph.save_blocked_commons')
    : notOwner ? t('graph.save_blocked_not_owner') : null
  const bindBlocked = notOwner
    ? t('graph.save_blocked_not_owner')
    : sourceType === 'fork' ? null : t('graph.bind_blocked_not_fork')
  const manifestParameters = useMemo(
    () => ((manifest?.parameters as ManifestParameterLike[] | undefined) ?? []).filter((p) => p && typeof p.id === 'string'),
    [manifest],
  )
  const partIds = useMemo(
    () => ((manifest?.parts as Array<{ id?: unknown }> | undefined) ?? []).map((p) => p?.id).filter((id): id is string => typeof id === 'string'),
    [manifest],
  )
  const shownParts = useMemo(
    () => (manifest?.modes as Array<{ id?: string; parts?: string[] }> | undefined)?.find((m) => m?.id === mode)?.parts ?? [],
    [manifest, mode],
  )
  const partLabel = useCallback((id: string) => {
    const part = (manifest?.parts as Array<{ id: string }> | undefined)?.find((p) => p?.id === id)
    return part ? settingLabel(part, language) : id
  }, [manifest, language])
  const bindable = useMemo(() => bindableParameters(manifestParameters), [manifestParameters])
  const manifestBindings = useMemo(() => bindingsFromManifest(manifestParameters), [manifestParameters])
  const [bindingState, setBindingState] = useState<{ source: BindingMap; saved: BindingMap; draft: BindingMap }>(
    () => ({ source: manifestBindings, saved: manifestBindings, draft: manifestBindings }),
  )
  if (bindingState.source !== manifestBindings) {
    setBindingState({ source: manifestBindings, saved: manifestBindings, draft: manifestBindings })
  }
  const { saved: savedBindings, draft: draftBindings } = bindingState
  const pendingBindings = useMemo(() => bindingChanges(savedBindings, draftBindings), [savedBindings, draftBindings])
  const onBindingsSaved = useCallback((response: GraphBindingsResponse) => {
    const saved: BindingMap = {}
    for (const [pid, value] of Object.entries(response.bindings)) saved[pid] = Array.isArray(value) ? value : [value]
    setBindingState((prev) => ({ ...prev, saved }))
  }, [])
  const onGraphSaved = useCallback((path: string, content: string) => {
    setOpenTabs(prev => prev.map(t =>
      t.path === path ? { ...t, originalContent: content, dirty: t.content !== content } : t
    ))
  }, [])
  const graphPersistence = useGraphPersistence({ slug, handleGenerate, onBindingsSaved, onSaved: onGraphSaved })

  // Load file list
  useEffect(() => {
    let cancelled = false
    listFiles(slug)
      .then((f: unknown) => { if (!cancelled) { setFiles(f as FileEntry[]); setError(null); setLoading(false) } })
      .catch((e: Error) => { if (!cancelled) { setError(e.message); setLoading(false) } })
    return () => { cancelled = true }
  }, [slug])

  const handleEditorMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    registerScadLanguage(monaco)
  }, [])

  const openFile = useCallback(async (path: string) => {
    // Already open?
    const existing = openTabs.find(t => t.path === path)
    if (existing) {
      setActiveTab(path)
      return
    }
    try {
      const data = await readFile(slug, path)
      setOpenTabs(prev => [...prev, { path, content: data.content, originalContent: data.content, dirty: false }])
      setActiveTab(path)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [slug, openTabs])

  const closeTab = useCallback((path: string, restoreFocus = false) => {
    const remaining = openTabs.filter(tab => tab.path !== path)
    const selected = activeTab === path ? remaining[remaining.length - 1]?.path ?? null : activeTab
    setOpenTabs(prev => prev.filter(tab => tab.path !== path))
    setActiveTab(selected)
    if (restoreFocus) {
      const next = selected ? tabButtons.current.get(selected) : fileButtons.current.get(path)
      next?.focus()
    }
  }, [activeTab, openTabs])

  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event
    const count = openTabs.length
    const target = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[key]
    if (target === undefined) return
    event.preventDefault()
    const path = openTabs[target].path
    setActiveTab(path)
    tabButtons.current.get(path)?.focus()
  }

  // Text, canvas and accepted suggestions share the same permissions,
  // validation, binding updates and forced preview for graph documents.
  const scheduleGraph = useCallback((path: string, content: string, bindings = draftBindings) => {
    if (graphSaveBlocked || !isSavableGraph(content, bindings)) {
      graphPersistence.cancel(path)
      return
    }
    graphPersistence.schedule(path, content, bindBlocked ? null : bindingChanges(savedBindings, bindings))
  }, [graphSaveBlocked, bindBlocked, draftBindings, savedBindings, graphPersistence])

  const saveText = useCallback((path: string, content: string) => {
    if (path.endsWith('.graph.json')) scheduleGraph(path, content)
    else void saveAndRender(path, content)
  }, [scheduleGraph, saveAndRender])

  const handleContentChange: OnChange = useCallback((value) => {
    if (!activeTab) return
    const content = value ?? ''
    setOpenTabs(prev => prev.map(t =>
      t.path === activeTab ? { ...t, content, dirty: content !== t.originalContent } : t
    ))
    saveText(activeTab, content)
  }, [activeTab, saveText])

  const handleSave = useCallback(async () => {
    const tab = openTabs.find(t => t.path === activeTab)
    if (tab && tab.path.endsWith('.graph.json')) {
      // Graph documents save through the graph path: never into a commons
      // cartridge, and together with any binding the author changed.
      if (graphSaveBlocked || !isSavableGraph(tab.content, draftBindings)) {
        graphPersistence.cancel(tab.path)
        if (graphSaveBlocked) setError(graphSaveBlocked)
        return
      }
      const changes = bindBlocked ? null : pendingBindings
      if (!tab.dirty && (!changes || Object.keys(changes).length === 0)) return
      setSaving(true)
      await graphPersistence.saveNow(tab.path, tab.content, changes)
      setSaving(false)
      return
    }
    if (!tab || !tab.dirty) return
    setSaving(true)
    try {
      await saveImmediate(tab.path, tab.content)
      setOpenTabs(prev => prev.map(t =>
        t.path === activeTab ? { ...t, originalContent: tab.content, dirty: t.content !== tab.content } : t
      ))
    } catch (e) {
      setError((e as Error).message)
    }
    setSaving(false)
  }, [activeTab, openTabs, saveImmediate, graphSaveBlocked, bindBlocked, draftBindings, pendingBindings, graphPersistence])

  // Ctrl+S handler
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleSave])

  const handleNewFile = useCallback(async (name: string) => {
    if (!name || !name.endsWith('.scad')) return
    try {
      await createFile(slug, name)
      const updated = await listFiles(slug)
      setFiles(updated as unknown as FileEntry[])
      openFile(name)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [slug, openFile])

  const handleNewFileConfirm = useCallback(() => {
    const name = newFileName.trim()
    if (!name) return
    const finalName = name.endsWith('.scad') ? name : `${name}.scad`
    setShowNewFileDialog(false)
    setNewFileName('')
    handleNewFile(finalName)
  }, [newFileName, handleNewFile])

  const handleDeleteFile = useCallback(async (path: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (!confirm(t('editor.delete_confirm', { path }))) return
    try {
      await deleteFile(slug, path)
      closeTab(path)
      const updated = await listFiles(slug)
      setFiles(updated as unknown as FileEntry[])
    } catch (err) {
      setError((err as Error).message)
    }
  }, [slug, closeTab, t])

  const activeGraphTab = openTabs.find(t => t.path === activeTab)
  const activeContent = activeGraphTab?.content || ''
  // Graph documents are JSON, not OpenSCAD — highlight them as such and run the
  // transpiler's validation rules against the buffer as the author types.
  const isGraphFile = (activeTab ?? '').endsWith('.graph.json')
  // A graph opens as the graph it is; its text is one button away.
  const [graphView, setGraphView] = useState(true)
  const showCanvas = isGraphFile && graphView
  const [graphSelection, setGraphSelection] = useState<string | null>(null)

  const handleGraphChange = useCallback((
    content: string,
    { layoutOnly, bindings }: { layoutOnly: boolean; bindings?: BindingMap },
  ) => {
    if (!activeTab) return
    setOpenTabs(prev => prev.map(t =>
      t.path === activeTab ? { ...t, content, dirty: content !== t.originalContent } : t
    ))
    if (bindings) setBindingState(prev => ({ ...prev, draft: bindings }))
    // Moving a node changes no geometry, so it waits for an explicit save.
    if (!layoutOnly) scheduleGraph(activeTab, content, bindings)
  }, [activeTab, scheduleGraph])

  const handleGraphBindingsChange = useCallback((draft: BindingMap) => {
    setBindingState(prev => ({ ...prev, draft }))
    // A binding changes what the render reads, so it previews like a geometry edit.
    const tab = openTabs.find(t => t.path === activeTab)
    if (tab && !bindBlocked) scheduleGraph(tab.path, tab.content, draft)
  }, [openTabs, activeTab, bindBlocked, scheduleGraph])

  const graphSaveStatus = graphPersistence.status === 'saving' ? 'saving'
    : graphPersistence.status === 'error' ? 'error'
      : (activeGraphTab?.dirty || Object.keys(pendingBindings).length > 0) ? 'dirty'
        : graphPersistence.status === 'saved' ? 'saved' : 'clean'

  // Build file contents map for AI code editor
  const getFileContents = useCallback(() => {
    const contents: Record<string, string> = {}
    for (const tab of openTabs) {
      contents[tab.path] = tab.content
    }
    return contents
  }, [openTabs])

  const handleApplyEdits = useCallback((edits: CodeEdit[]) => {
    // Apply all substitutions before validating. Saving inside a state updater
    // can duplicate writes when React replays it, or save a partial edit.
    const updated = openTabs.map(tab => {
      let content = tab.content
      for (const edit of edits) {
        if (edit.file === tab.path) content = content.replace(edit.search, edit.replace)
      }
      if (content === tab.content) return tab
      saveText(tab.path, content)
      return { ...tab, content, dirty: content !== tab.originalContent }
    })
    setOpenTabs(updated)
  }, [openTabs, saveText])

  return (
    <div className="flex flex-col h-full border-r border-border">
      {error && (
        <div className="px-3 py-1.5 text-xs bg-destructive/15 text-destructive-readable">
          {error}
          <button type="button" onClick={() => setError(null)} className="ml-2 min-h-[44px] underline underline-offset-4 lg:min-h-0">{t('graph.dismiss')}</button>
        </div>
      )}

      {/* File tree */}
      <div className="flex-none border-b border-border">
        <div className="flex items-center justify-between px-3 py-1.5">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('editor.files')}</span>
          <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px] lg:h-6 lg:w-6 lg:min-h-0 lg:min-w-0" onClick={() => { setNewFileName(''); setShowNewFileDialog(true) }} title={t('editor.new_file')}>
            <Plus className="h-3.5 w-3.5" />
            <span className="sr-only">{t('editor.new_file')}</span>
          </Button>
        </div>
        {loading ? (
          <div className="px-3 py-2 text-xs text-muted-foreground flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" /> {t('ui.loading')}
          </div>
        ) : (
          <ul className="max-h-40 overflow-y-auto text-xs" role="listbox" aria-label={t('editor.files_label')}>
            {files.map(f => (
              <li key={f.path} role="option" aria-selected={activeTab === f.path}>
                <div
                  ref={(element) => {
                    if (element) fileButtons.current.set(f.path, element)
                    else fileButtons.current.delete(f.path)
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
                    event.preventDefault()
                    openFile(f.path)
                  }}
                  className={`w-full text-left px-3 py-1 min-h-[44px] lg:min-h-0 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none flex items-center gap-1.5 group cursor-pointer ${activeTab === f.path ? 'bg-muted font-medium' : ''}`}
                  onClick={() => openFile(f.path)}
                >
                  <FileCode className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate flex-1">{f.path}</span>
                  <button
                    type="button"
                    className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 flex items-center justify-center text-muted-foreground hover:text-destructive-readable focus-visible:opacity-100"
                    onClick={(e: React.MouseEvent<HTMLButtonElement>) => handleDeleteFile(f.path, e)}
                    title={t('editor.delete_file', { path: f.path })}
                  >
                    <X className="h-3 w-3" />
                    <span className="sr-only">{t('editor.delete_file', { path: f.path })}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Tabs */}
      {openTabs.length > 0 && (
        <div className="flex-none flex items-center border-b border-border overflow-x-auto" role="tablist">
          {openTabs.map((tab, index) => (
            <div key={tab.path} role="presentation"
              className={`flex shrink-0 items-stretch border-r border-border ${tab.path === activeTab ? 'bg-background text-foreground' : 'bg-muted/50 text-muted-foreground hover:bg-muted'}`}>
              <button
                ref={(element) => {
                  if (element) tabButtons.current.set(tab.path, element)
                  else tabButtons.current.delete(tab.path)
                }}
                type="button"
                role="tab"
                aria-selected={tab.path === activeTab}
                tabIndex={tab.path === activeTab ? 0 : -1}
                className="flex min-h-11 items-center gap-1 pl-3 pr-1 text-xs whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:min-h-8"
                onClick={() => setActiveTab(tab.path)}
                onKeyDown={(event) => onTabKey(event, index)}
              >
                {tab.dirty && <span className="size-1.5 rounded-full bg-primary" title={t('editor.unsaved')} />}
                {tab.path.split('/').pop()}
              </button>
              <button
                type="button"
                className="flex size-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:size-8"
                onClick={() => closeTab(tab.path, true)}
                aria-label={t('editor.close_file', { path: tab.path })}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
          {saving && <Loader2 className="h-3 w-3 animate-spin ml-2 text-muted-foreground" />}
        </div>
      )}

      {/* How to see the file (graphs only) and the AI helper, on one row */}
      {openTabs.length > 0 && (
        <div className="flex flex-none items-center gap-1 border-b border-border px-2 py-1">
          {isGraphFile && (
            <div role="group" aria-label={t('graph.view_switch')} className="flex gap-1">
              {[false, true].map((asGraph) => (
                <Button
                  key={String(asGraph)}
                  size="sm"
                  variant={graphView === asGraph ? 'secondary' : 'ghost'}
                  className="h-7 min-h-[44px] lg:min-h-0 px-2 text-xs"
                  onClick={() => setGraphView(asGraph)}
                  aria-pressed={graphView === asGraph}
                >
                  {t(asGraph ? 'graph.view_graph' : 'graph.view_text')}
                </Button>
              ))}
            </div>
          )}
          <Button
            variant={aiOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="ml-auto min-h-[44px] lg:h-7 lg:min-h-0 text-xs gap-1"
            onClick={() => setAiOpen(prev => !prev)}
          >
            <Sparkles className="h-3 w-3" />
            AI
          </Button>
        </div>
      )}

      {/* Editor */}
      {/* A sheet has no fixed parent height. Give percentage-sized editors a definite canvas. */}
      <div
        className="h-[min(22rem,55dvh)] min-h-[200px] flex-none overflow-hidden lg:h-auto lg:flex-1"
        data-text-editor={activeTab && !showCanvas ? true : undefined}
      >
        {showCanvas ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-muted-foreground">{t('inside.loading')}</div>}>
            <GraphEditor
              key={activeTab}
              content={activeContent}
              fileName={(activeTab ?? 'graph.graph.json').split('/').pop() ?? 'graph.graph.json'}
              onDocumentChange={handleGraphChange}
              manifestParameters={manifestParameters}
              partIds={partIds}
              partLabel={partLabel}
              shownParts={shownParts}
              bindings={draftBindings}
              bindable={bindable}
              onBindingsChange={handleGraphBindingsChange}
              bindBlockedReason={bindBlocked}
              saveBlockedReason={graphSaveBlocked}
              saveStatus={graphSaveStatus}
              saveError={graphPersistence.error}
              onSave={handleSave}
              onForkRequest={onForkRequest}
              selectedId={graphSelection}
              onSelect={setGraphSelection}
            />
          </Suspense>
        ) : activeTab ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-muted-foreground">{t('ui.loading')}</div>}>
            <Editor
              language={isGraphFile ? 'json' : SCAD_LANGUAGE_ID}
              value={activeContent}
              onChange={handleContentChange}
              onMount={handleEditorMount}
              theme={theme === 'dark' ? 'vs-dark' : 'light'}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                wordWrap: 'on',
                tabSize: 2,
                automaticLayout: true,
              }}
            />
          </Suspense>
        ) : (
          <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
            {t('editor.select_file')}
          </div>
        )}
      </div>

      {activeTab && isGraphFile && (
        <GraphIssues content={activeContent} onSelectNode={showCanvas ? setGraphSelection : undefined} />
      )}

      {/* AI Code Editor panel */}
      {aiOpen && (
        <div className="flex-none h-56 border-t border-border">
          <Suspense fallback={<div className="flex items-center justify-center h-full text-xs text-muted-foreground">{t('ui.loading')}</div>}>
            <AiChatPanel
              mode="code-editor"
              projectSlug={slug}
              manifest={manifest}
              fileContents={getFileContents()}
              onApplyEdits={handleApplyEdits}
            />
          </Suspense>
        </div>
      )}

      {/* New file dialog */}
      <AlertDialog open={showNewFileDialog} onOpenChange={setShowNewFileDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('editor.new_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('editor.new_description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={newFileName}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewFileName(e.target.value)}
            placeholder={t('editor.new_example')}
            aria-label={t('editor.new_title')}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') handleNewFileConfirm() }}
            autoFocus
          />
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setShowNewFileDialog(false); setNewFileName('') }}>{t('editor.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleNewFileConfirm} disabled={!newFileName.trim()}>{t('editor.create')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
