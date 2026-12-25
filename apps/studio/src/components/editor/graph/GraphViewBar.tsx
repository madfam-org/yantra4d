import { FoldVertical, UnfoldVertical } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { GraphScope, GraphView } from '../../../hooks/editor/useGraphView'
import type { GraphDoc } from '../../../lib/graph/graphDocument'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import GraphFind from './GraphFind'
import type { NodeWords } from './nodeWords'

/** From this many nodes on, looking for one by eye takes longer than typing its name. */
const FIND_FROM = 12

/** Whether a graph has anything for the bar to do. */
export const needsViewBar = (doc: GraphDoc, view: GraphView) => doc.nodes.length >= FIND_FROM || view.scopes.length > 1

interface GraphViewBarProps {
  doc: GraphDoc
  view: GraphView
  words: NodeWords
  valueOf: ValueOf
  partLabel: (partId: string) => string
  onPick: (id: string) => void
  /** More to choose, after what to show and how much of it. */
  children?: React.ReactNode
}

/** Finding a node, choosing what to show, and how much of it: the three things a large graph needs. */
export default function GraphViewBar({ doc, view, words, valueOf, partLabel, onPick, children }: GraphViewBarProps) {
  const { t } = useLanguage()
  const { scope, scopes } = view
  const only = scope.startsWith('node:') ? doc.nodes.find((n) => n.id === scope.slice(5)) : undefined
  const folded = view.folded.size > 0
  const say = (choice: GraphScope) => {
    if (choice === 'all') return t('graph.show_all', { count: doc.nodes.length })
    return choice === 'mode' ? t('graph.show_mode') : partLabel(choice.slice(5))
  }
  const Icon = folded ? UnfoldVertical : FoldVertical
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-xs" data-testid="graph-view-bar">
      {doc.nodes.length >= FIND_FROM && <GraphFind nodes={doc.nodes} words={words} valueOf={valueOf} onPick={onPick} />}
      {(scopes.length > 1 || only) && (
        <select
          value={scope}
          onChange={(e) => view.setScope(e.target.value as GraphScope)}
          aria-label={t('graph.show_label')}
          data-testid="graph-scope"
          className="h-11 min-w-0 max-w-full flex-[1_1_8rem] sm:max-w-[16rem] truncate rounded-md border border-input bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:text-xs"
        >
          {only && <option value={scope}>{t('graph.show_node', { name: words.name(only) })}</option>}
          {scopes.map((choice) => <option key={choice} value={choice}>{say(choice)}</option>)}
        </select>
      )}
      {view.large && (
        <button type="button" onClick={folded ? view.openAll : view.foldAll} data-testid="graph-fold-all"
          className="flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md px-1 text-left text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[32px]">
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {folded ? t('graph.fold_open_all', { count: view.within.length }) : t('graph.fold_all')}
        </button>
      )}
      {children}
    </div>
  )
}
