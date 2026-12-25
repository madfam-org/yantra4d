import type { Edge, EdgeProps } from '@xyflow/react'
import { wirePath } from '../../../lib/graph/graphWire'

export interface GraphWireData extends Record<string, unknown> {
  /** x of the clear column to travel down, when straight down would run behind a card. */
  via?: number
  /** Carries a flat outline rather than a solid. */
  outline?: boolean
  /** On the path of the selected node, or below a node the active slider sets. */
  active?: boolean
  /** Leads to the side of a choice that is not taken. */
  unused?: boolean
}

export type GraphFlowEdge = Edge<GraphWireData, 'wire'>

/** A wire between two cards. Colours are the theme's own, and clear 3:1 on the canvas. */
export default function GraphWire({ id, sourceX, sourceY, targetX, targetY, data, selected }: EdgeProps<GraphFlowEdge>) {
  const active = data?.active || selected
  const d = wirePath({ sourceX, sourceY, targetX, targetY, via: data?.via })
  return (
    <>
      <path
        id={id}
        d={d}
        fill="none"
        data-active={active ? 'true' : 'false'}
        stroke={active ? 'hsl(var(--primary-readable))' : 'hsl(var(--muted-foreground))'}
        strokeWidth={active ? 2.5 : 1.5}
        strokeDasharray={data?.unused ? '2 5' : data?.outline ? '6 3' : undefined}
        strokeLinecap="round"
      />
      <path d={d} fill="none" strokeOpacity={0} strokeWidth={24} className="react-flow__edge-interaction" />
    </>
  )
}
