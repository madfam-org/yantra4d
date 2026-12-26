import { memo, useContext } from 'react'
import { Handle, Position } from '@xyflow/react'
import type { NodeProps, Node } from '@xyflow/react'
import { AlertTriangle, ChevronDown, ChevronRight, Flag, OctagonX, SlidersHorizontal } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { GraphIssue, GraphNode, NodeTypeSpec } from '../../../lib/graph/graphDocument'
import { CARD_FOOT, CARD_LINE, CARD_SOCKETS, CARD_WIDTH } from '../../../lib/graph/graphLayout'
import type { StackPlace } from '../../../lib/graph/graphLayout'
import { kindWords, say } from '../../../lib/graph/graphWords'
import { FoldToggle } from './flowSettings'
import { NodeIcon } from './nodeWords'

export const OUTPUT_HANDLE = 'out'
/** Where wires enter a card that stands for its steps too: as a whole, not at one of its inputs. */
export const FOLDED_HANDLE = 'folded'
/** How far from the card's left edge wires run: under the middle of the icon. */
export const WIRE_X = 25

export interface CardSocket {
  socket: string
  type: string
  label: string
  /** For a choice: whether this side is the one in use, or undefined when that is not known. */
  chosen?: boolean
}

export interface GraphNodeData extends Record<string, unknown> {
  node: GraphNode
  spec: NodeTypeSpec | undefined
  issues: GraphIssue[]
  /** What the card says, already in the visitor's language. */
  name: string
  typeName: string
  summary: string
  sockets: CardSocket[]
  /** Labels of the finished parts this node is, if any. */
  parts: string[]
  /** Another node uses this one. */
  feeds: boolean
  /** A slider sets one of this node's params. */
  adjustable: boolean
  stack: StackPlace
  /** Set by the slider the visitor is hovering, changing or following. */
  highlighted?: boolean
  /** On the side of a choice that is not taken with the current settings. */
  unused?: boolean
  /** The steps that belong to it, when the card says so: folded into it, or opened by the visitor. */
  steps?: { count: number; folded: boolean }
  /** A limit on the settings that the current ones break. */
  limitBroken?: boolean
}

export type GraphFlowNode = Node<GraphNodeData, 'graphNode'>

/** The card's exact height, so the layout can place cards before they are drawn. */
export function cardHeight({ sockets, parts, issues, steps = false, limitBroken = false }: {
  sockets: number
  parts: number
  issues: number
  steps?: boolean
  limitBroken?: boolean
}): number {
  const feet = [parts > 0, issues > 0, steps, limitBroken].filter(Boolean).length
  return CARD_LINE + (sockets > 1 ? CARD_SOCKETS : 0) + feet * CARD_FOOT
}

/** Where along the top edge each socket sits: the body on the left, the rest towards the right. */
export function socketX(index: number, count: number): number {
  return count < 2 ? WIRE_X : WIRE_X + (index * (CARD_WIDTH - 2 * WIRE_X)) / (count - 1)
}

const CORNERS: Record<StackPlace, string> = {
  single: 'rounded-md',
  first: 'rounded-t-md',
  middle: 'border-t-0',
  last: 'rounded-b-md border-t-0',
}

/** Characters that fit on a card's second line: the type's name and its values. */
const LINE = 22

const HANDLE = '!border-foreground'
const HANDLE_LIVE = '!size-3 !border-[1.5px] after:absolute after:-inset-4 after:content-[""] md:after:-inset-2.5'
const HANDLE_STILL = '!size-[7px] !min-h-0 !min-w-0 !border !cursor-[inherit]'

/**
 * One node on the canvas: what it is called, what it does and the sizes it has
 * right now. Wires enter at the top (the body on the left, what is added to it
 * or cut from it on the right) and leave at the bottom. An open dot carries a
 * flat outline and a filled dot a solid, because that decides what may connect
 * to what. Colour is kept for state: what a slider sets, and problems.
 */
function GraphNodeCard({ data, selected, isConnectable }: NodeProps<GraphFlowNode>) {
  const { t } = useLanguage()
  const { node, spec, issues, name, typeName, summary, sockets, parts, feeds, adjustable, stack, highlighted = false, unused = false, steps, limitBroken = false } = data
  const givesOutline = spec !== undefined && spec.output !== 'solid'
  const toggle = useContext(FoldToggle)
  const hasIssue = issues.length > 0
  const folded = steps?.folded ?? false
  // On the read-only canvas the card itself is the button, and the keyboard opens it with "+".
  const sayKind = (kind: string) => say(kindWords(kind), t)
  const Steps = isConnectable ? 'button' : 'span'
  const Chevron = folded ? ChevronRight : ChevronDown

  return (
    <div
      data-testid={`graph-node-${node.id}`}
      data-has-issue={hasIssue ? 'true' : 'false'}
      data-highlighted={highlighted ? 'true' : 'false'}
      data-unused={unused ? 'true' : 'false'}
      data-folded={folded ? 'true' : 'false'}
      style={{ width: CARD_WIDTH, height: cardHeight({ sockets: sockets.length, parts: parts.length, issues: issues.length, steps: steps !== undefined, limitBroken }) }}
      className={[
        'relative flex flex-col border bg-card text-card-foreground transition-colors motion-reduce:transition-none',
        CORNERS[stack],
        hasIssue || limitBroken ? 'border-destructive-readable' : highlighted ? 'border-primary-readable' : parts.length > 0 ? 'border-foreground' : unused ? 'border-dashed border-muted-foreground' : 'border-border',
        highlighted ? 'z-10 ring-1 ring-primary-readable' : '',
        selected ? 'z-10 outline outline-2 outline-offset-2 outline-ring' : '',
      ].join(' ')}
    >
      {sockets.length > 1 && (
        <div className="relative shrink-0 text-xs leading-[22px] text-muted-foreground" style={{ height: CARD_SOCKETS }}>
          {sockets.map(({ socket, label, chosen }, index) => {
            const problem = issues.find((i) => i.socket === socket)
            const last = index === sockets.length - 1
            return (
              <span
                key={socket}
                data-testid={`graph-socket-${node.id}-${socket}`}
                title={problem && (problem.said ? say(problem.said, t) : problem.message)}
                className={['absolute max-w-[45%] truncate', problem ? 'font-medium text-destructive-readable' : chosen ? 'font-medium text-foreground' : ''].join(' ')}
                style={last ? { right: CARD_WIDTH - socketX(index, sockets.length) + 9 } : { left: socketX(index, sockets.length) + 9 }}
              >
                <span className={problem ? 'text-destructive-readable' : ''}>{label}</span>
              </span>
            )
          })}
        </div>
      )}

      <div className="flex shrink-0 items-center gap-2.5 px-2.5" style={{ height: CARD_LINE - (stack === 'single' || stack === 'first' ? 2 : 1) }}>
        <span className={['flex size-[30px] shrink-0 items-center justify-center rounded-sm bg-muted', highlighted ? 'text-primary-readable' : unused ? 'text-muted-foreground' : 'text-foreground'].join(' ')}>
          <NodeIcon type={node.type} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={`min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px] ${unused ? 'text-muted-foreground' : ''}`} title={name}>{name}</span>
            {adjustable && (
              <SlidersHorizontal aria-hidden="true" data-testid={`graph-adjustable-${node.id}`}
                className={`size-3 shrink-0 ${highlighted ? 'text-primary-readable' : 'text-muted-foreground'}`} />
            )}
          </span>
          <span className="flex gap-1.5 text-xs leading-4 text-muted-foreground">
            {/* The icon already says what it does; long values need the line more than the word does. */}
            {typeName.length + summary.length <= LINE && <span className="truncate" title={typeName}>{typeName}</span>}
            {summary && <span className="max-w-full shrink-0 truncate tabular-nums text-card-foreground" title={summary}>{summary}</span>}
          </span>
        </span>
      </div>

      {steps && (
        <Steps
          onClick={(event: React.MouseEvent) => { event.stopPropagation(); toggle(node.id) }}
          {...(isConnectable ? { type: 'button' as const, 'aria-expanded': !folded } : { 'aria-hidden': true })}
          data-testid={`graph-steps-${node.id}`}
          className={[
            'nodrag nokey relative flex w-full shrink-0 cursor-pointer items-center gap-1.5 border-t border-border px-2.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground',
            // A finger needs more than the line is high; what is around it only selects the card.
            'after:absolute after:inset-x-0 after:-top-2 after:-bottom-2.5 after:content-[""] md:after:inset-y-0',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            parts.length > 0 || hasIssue || limitBroken || stack === 'first' || stack === 'middle' ? '' : 'rounded-b-md',
          ].join(' ')}
          style={{ height: CARD_FOOT }}
        >
          <Chevron aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{t(`graph.${folded ? 'steps' : 'steps_fold'}${steps.count === 1 ? '_one' : ''}`, { count: steps.count })}</span>
        </Steps>
      )}
      {limitBroken && (
        <div className="flex shrink-0 items-center gap-1.5 px-2.5 text-xs text-destructive-readable" style={{ height: CARD_FOOT }}>
          <OctagonX aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{t('graph.limit_broken')}</span>
        </div>
      )}
      {parts.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 bg-foreground px-2.5 text-xs font-medium text-background" style={{ height: CARD_FOOT }}>
          <Flag aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{t('inside.produces', { parts: parts.join(', ') })}</span>
        </div>
      )}
      {hasIssue && (
        <div className="flex shrink-0 items-center gap-1.5 px-2.5 text-xs text-destructive-readable" style={{ height: CARD_FOOT }}
          title={issues.map((i) => (i.said ? say(i.said, t) : i.message)).join('\n')}>
          <AlertTriangle aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{t(issues.length === 1 ? 'graph.node_issue_count_one' : 'graph.node_issue_count', { count: issues.length })}</span>
        </div>
      )}

      {/* The dots are for a pointer; the details of a node connect it from the keyboard. */}
      {folded && (
        <Handle type="target" id={FOLDED_HANDLE} position={Position.Top} isConnectable={false}
          className={`${HANDLE} ${HANDLE_STILL} !bg-foreground ${stack === 'middle' || stack === 'last' ? '!hidden' : ''}`} style={{ left: WIRE_X }} aria-hidden="true" />
      )}
      {sockets.map(({ socket, type, label }, index) => (
        <Handle
          key={socket}
          type="target"
          id={socket}
          position={Position.Top}
          isConnectable={isConnectable}
          className={[HANDLE, type === 'solid' ? '!bg-foreground' : '!bg-background', isConnectable ? HANDLE_LIVE : HANDLE_STILL,
            stack === 'middle' || stack === 'last' ? '!hidden' : '', issues.some((i) => i.socket === socket) ? '!border-destructive-readable' : ''].join(' ')}
          style={{ left: socketX(index, sockets.length) }}
          aria-hidden="true"
          title={t('graph.socket_handle', { socket: label, type: sayKind(type) })}
        />
      ))}
      <Handle
        type="source"
        id={OUTPUT_HANDLE}
        position={Position.Bottom}
        isConnectable={isConnectable}
        className={[HANDLE, givesOutline ? '!bg-background' : '!bg-foreground', isConnectable ? HANDLE_LIVE : HANDLE_STILL,
          stack === 'first' || stack === 'middle' || (!isConnectable && !feeds) ? '!hidden' : ''].join(' ')}
        style={{ left: WIRE_X }}
        aria-hidden="true"
        title={t('graph.output_handle', { type: t(`graph.kind.${givesOutline ? 'profile' : 'solid'}`) })}
      />
    </div>
  )
}

export default memo(GraphNodeCard)
