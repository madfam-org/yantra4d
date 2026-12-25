import { useMemo } from 'react'
import { topologicalOrder } from '../../lib/graph/graphDocument'
import type { GraphDoc, GraphIssue } from '../../lib/graph/graphDocument'
import { validateGraph } from '../../lib/graph/graphValidation'
import { say } from '../../lib/graph/graphWords'
import { useLanguage } from '../../contexts/system/LanguageProvider'

/** "node", "node.socket" or "node.param": where on the graph the problem is. */
function issueAddress(issue: GraphIssue): string {
  const where = issue.socket ?? issue.param
  return where ? `${issue.nodeId}.${where}` : `${issue.nodeId}`
}

interface GraphIssuesProps {
  /** Current editor buffer for a .graph.json file. */
  content: string
  /** When the graph editor is showing, an issue on a node selects that node. */
  onSelectNode?: (nodeId: string) => void
}

/**
 * Live validation for a graph document being edited.
 *
 * The server refuses to save a graph the transpiler would reject, but that
 * answer only arrives on the save round-trip. This runs the same rules against
 * the buffer as the author types, so a dangling input or a cycle is visible
 * immediately — and when the document is valid, it shows the evaluation order
 * the transpiler will emit, which is the thing a node graph otherwise hides.
 */
export default function GraphIssues({ content, onSelectNode }: GraphIssuesProps) {
  const { t } = useLanguage()
  const result = useMemo(() => {
    const trimmed = content.trim()
    if (!trimmed) return { kind: 'empty' as const }

    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (err) {
      return { kind: 'unparseable' as const, message: (err as Error).message }
    }

    const issues = validateGraph(parsed)
    if (issues.length > 0) return { kind: 'invalid' as const, issues }

    const doc = parsed as GraphDoc
    return {
      kind: 'valid' as const,
      order: topologicalOrder(doc.nodes) ?? [],
      nodes: doc.nodes,
      outputs: doc.outputs,
    }
  }, [content])

  if (result.kind === 'empty') return null

  if (result.kind === 'unparseable') {
    return (
      <div className="border-t border-border bg-destructive/5 px-3 py-2 text-xs" role="status">
        <span className="font-medium text-destructive-readable">{t('graph.not_json')}</span>
        <span className="ml-2 text-muted-foreground">{result.message}</span>
      </div>
    )
  }

  if (result.kind === 'invalid') {
    return (
      <div className="border-t border-border bg-destructive/5 px-3 py-2 text-xs" role="status">
        <div className="font-medium text-destructive-readable mb-1">
          {t(result.issues.length === 1 ? 'graph.problems_one' : 'graph.problems', { count: result.issues.length })}
        </div>
        <ul className="space-y-0.5 max-h-32 overflow-y-auto">
          {result.issues.map((issue, i) => (
            <li key={`${issue.nodeId ?? ''}-${i}`} className="text-muted-foreground">
              {issue.nodeId && onSelectNode ? (
                <button
                  type="button"
                  className="min-h-[44px] font-mono text-foreground underline decoration-dotted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
                  onClick={() => onSelectNode(issue.nodeId as string)}
                >
                  {issueAddress(issue)}:
                </button>
              ) : (
                issue.nodeId && <span className="font-mono text-foreground">{issueAddress(issue)}: </span>
              )}{' '}
              {issue.said ? say(issue.said, t) : issue.message}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  const parts = Object.keys(result.outputs).length
  const nodes = result.nodes.length
  return (
    <details className="border-t border-border px-3 py-1.5 text-xs" data-testid="graph-valid">
      <summary className="min-h-[44px] cursor-pointer content-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">
        <span role="status">
          {[
            t('graph.valid'),
            t(nodes === 1 ? 'inside.node_count_one' : 'inside.node_count', { count: nodes }),
            t(parts === 1 ? 'graph.part_count_one' : 'graph.part_count', { count: parts }),
          ].join(' · ')}
        </span>
      </summary>
      <div className="max-h-32 overflow-y-auto pt-1 leading-5 text-muted-foreground">
        <span className="font-medium">{t('graph.build_order')}: </span>
        <span className="font-mono">{result.order.join(' → ')}</span>
      </div>
    </details>
  )
}
