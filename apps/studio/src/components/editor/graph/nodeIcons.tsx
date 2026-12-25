import {
  Box, Circle, CircleDashed, Cone, Copy, Cylinder, Drill, Ellipsis, FlipHorizontal, FlipHorizontal2, Globe, Hexagon,
  Layers2, Move, Octagon, PackageOpen, Pill, RectangleHorizontal, Rotate3d, RotateCw, Shapes, ShieldCheck, Spline, Split,
  SquareRoundCorner, SquaresIntersect, SquaresSubtract, SquaresUnite, Torus, Waypoints, ArrowUpFromLine, createLucideIcon,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// Four shapes the icon set has no drawing for, in its own hand: a 24 px square and 2 px round strokes.
const Ellipse = createLucideIcon('ellipse', [['ellipse', { cx: '12', cy: '12', rx: '10', ry: '6', key: 'oval' }]])
const Slant = createLucideIcon('slant', [
  ['path', { d: 'M3 20h18', key: 'base' }],
  ['path', { d: 'M5 16 9 5h6l4 11', key: 'sides' }],
])
const Loft = createLucideIcon('loft', [
  ['ellipse', { cx: '12', cy: '5', rx: '4', ry: '2', key: 'upper' }],
  ['path', { d: 'M8 5c0 6-5 7-5 13', key: 'left' }],
  ['path', { d: 'M16 5c0 6 5 7 5 13', key: 'right' }],
  ['path', { d: 'M3 18c0 1.7 4 3 9 3s9-1.3 9-3', key: 'lower' }],
])
const Helix = createLucideIcon('helix', [
  ['path', { d: 'M5 6c0-4 14-4 14 0S5 10 5 14s14 4 14 0', key: 'turns' }],
  ['path', { d: 'M5 14c0 4 14 4 14 8', key: 'end' }],
])

/** One icon per node type. A type the engine adds later shows the neutral one until it gets its own. */
const NODE_ICONS: Record<string, LucideIcon> = {
  box: Box,
  cylinder: Cylinder,
  sphere: Globe,
  cone: Cone,
  torus: Torus,
  profile_rect: RectangleHorizontal,
  profile_circle: Circle,
  profile_polygon: Hexagon,
  profile_polyline: Waypoints,
  profile_slot: Pill,
  profile_ellipse: Ellipse,
  profile_path: Spline,
  profile_stack: Layers2,
  extrude: ArrowUpFromLine,
  extrude_taper: Slant,
  revolve: Rotate3d,
  loft: Loft,
  sweep_helix: Helix,
  union: SquaresUnite,
  cut: SquaresSubtract,
  intersect: SquaresIntersect,
  translate: Move,
  rotate: RotateCw,
  mirror: FlipHorizontal,
  reflect: FlipHorizontal2,
  select: Split,
  require: ShieldCheck,
  pattern_linear: Ellipsis,
  pattern_polar: CircleDashed,
  repeat: Copy,
  fillet: SquareRoundCorner,
  chamfer: Octagon,
  shell: PackageOpen,
  hole: Drill,
}

export function NodeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = NODE_ICONS[type] ?? Shapes
  return <Icon className={className} aria-hidden="true" />
}
