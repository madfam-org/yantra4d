import {
  Amphora, ArrowUpFromLine, Box, Circle, CircleDashed, Cog, Cone, Copy, Cylinder, Drill, Ellipsis, FlipHorizontal, FlipHorizontal2, Globe,
  Group, Hexagon, Infinity as Loop, Layers2, Move, Octagon, PackageOpen, Pill, Pyramid, RectangleHorizontal, Rotate3d, RotateCw, Route, Scaling,
  Shapes, Shell, ShieldCheck, Spline, Split, SquareRoundCorner, SquaresIntersect, SquaresSubtract, SquaresUnite, Star, Torus, Type, Waypoints,
  createLucideIcon,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// Shapes the icon set has no drawing for, in its own hand: a 24 px square and 2 px round strokes.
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

const Twist = createLucideIcon('twist', [
  ['path', { d: 'M8 3h8', key: 'top' }],
  ['path', { d: 'M6 21h12', key: 'base' }],
  ['path', { d: 'M8 3c0 7 10 9 10 18', key: 'left' }],
  ['path', { d: 'M16 3c0 7-10 9-10 18', key: 'right' }],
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
  text: Type,
  polyhedron: Pyramid,
  skin: Amphora,
  tube: Loop,
  bent_bar: Shell,
  profile_series: Star,
  profile_gear: Cog,
  extrude_twist: Twist,
  sweep_path: Route,
  group: Group,
  scale: Scaling,
}

export function NodeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = NODE_ICONS[type] ?? Shapes
  return <Icon className={className} aria-hidden="true" />
}
