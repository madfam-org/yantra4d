import { useMemo } from 'react'
import {
  Box, Circle, CircleDashed, CircleDot, Cone, Cylinder, Drill, Ellipsis, FlipHorizontal, FlipHorizontal2,
  Globe, Hexagon, Move, Octagon, PackageOpen, RectangleHorizontal, Rotate3d, RotateCw, Shapes, Split,
  SquareRoundCorner, SquaresIntersect, SquaresSubtract, SquaresUnite, Waypoints, ArrowUpFromLine,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { NODE_TYPES } from '../../../lib/graph/graphDocument'
import type { GraphNode } from '../../../lib/graph/graphDocument'
import { formatValue, nodeName } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'

/** One icon per node type. A type the engine adds later shows the neutral one until it gets its own. */
const NODE_ICONS: Record<string, LucideIcon> = {
  box: Box,
  cylinder: Cylinder,
  sphere: Globe,
  profile_rect: RectangleHorizontal,
  profile_circle: Circle,
  profile_polygon: Hexagon,
  profile_polyline: Waypoints,
  extrude: ArrowUpFromLine,
  revolve: Rotate3d,
  union: SquaresUnite,
  cut: SquaresSubtract,
  intersect: SquaresIntersect,
  translate: Move,
  rotate: RotateCw,
  mirror: FlipHorizontal,
  reflect: FlipHorizontal2,
  select: Split,
  pattern_linear: Ellipsis,
  pattern_polar: CircleDashed,
  fillet: SquareRoundCorner,
  chamfer: Octagon,
  shell: PackageOpen,
  hole: Drill,
  cone: Cone,
  torus: CircleDot,
}

export function NodeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = NODE_ICONS[type] ?? Shapes
  return <Icon className={className} aria-hidden="true" />
}

/** Params measured as an angle; every other number that is not a count is a length. */
const ANGLES = new Set(['angle'])
export const EDGE_WORDS: Record<string, string> = { '': 'all', '|Z': 'upright', '>Z': 'top', '<Z': 'bottom' }
export const FACE_WORDS: Record<string, string> = { '>Z': 'top', '<Z': 'bottom' }
const MM_PER_INCH = 25.4

/** Without trailing zeros, and with a real minus sign. */
const trimmed = (value: number, digits: number) => String(Number(value.toFixed(digits))).replace('-', '−')
const asNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export interface NodeWords {
  /** The node's own name: its label, or its id read as words. */
  name: (node: GraphNode) => string
  typeName: (type: string) => string
  /** The type as one word that reads on into its values: "Repeat 6 × every 32 mm". */
  verb: (type: string) => string
  /** One plain sentence on what the type does, or null for a type without one. */
  does: (type: string) => string | null
  socketName: (type: string, socket: string) => string
  paramName: (param: string) => string
  /** What a param is measured in, or '' when it has no unit. */
  unitOf: (type: string, param: string) => string
  /** One param's value in words: with its unit, or what it selects. */
  value: (type: string, param: string, value: unknown) => string
  /** The values that matter most on a node, short enough for its card. */
  summary: (node: GraphNode, valueOf: ValueOf) => string
}

/** A manifest parameter's label in the visitor's language, or its id. */
export function settingLabel(parameter: { id: string }, language: string): string {
  const label = (parameter as { label?: unknown }).label
  if (typeof label === 'string') return label
  if (label && typeof label === 'object') {
    const words = label as Record<string, unknown>
    const text = words[language] ?? words.en ?? Object.values(words)[0]
    if (typeof text === 'string') return text
  }
  return parameter.id
}

/** Everything the graph surfaces say about nodes, in the visitor's language and unit. */
export function useNodeWords(unit: 'mm' | 'in' = 'mm'): NodeWords {
  const { t, language } = useLanguage()
  return useMemo(() => {
    /** The translation, or null when the Studio has no words for it (t gives the key back). */
    const known = (key: string) => {
      const text = t(key)
      return text === key ? null : text
    }
    const length = (mm: number) => (unit === 'in' ? trimmed(mm / MM_PER_INCH, 3) : trimmed(mm, 2))
    const angle = (degrees: number) => `${trimmed(degrees, 2)}°`

    const typeName = (type: string) => (NODE_TYPES[type] ? known(`graph.type.${type}`) : null) ?? type.replace(/_/g, ' ')

    const value = (type: string, param: string, raw: unknown): string => {
      const kind = NODE_TYPES[type]?.params?.[param]?.kind
      if (raw === undefined) return ''
      if (kind === 'condition') return t(raw ? 'graph.value.yes' : 'graph.value.no')
      if (kind === 'points' && Array.isArray(raw)) return t('graph.value.points', { count: raw.length })
      if (kind === 'axis') return String(raw).toUpperCase()
      if (kind === 'selector') {
        const word = param === 'face' ? FACE_WORDS[String(raw)] : EDGE_WORDS[String(raw)]
        return word ? t(`graph.${param === 'face' ? 'face' : 'edges'}.${word}`) : String(raw)
      }
      const number = asNumber(raw)
      if (number === null) return formatValue(raw)
      if (kind === 'count') return trimmed(number, 0)
      if (kind !== 'float') return trimmed(number, 4)
      return ANGLES.has(param) ? angle(number) : `${length(number)} ${unit}`
    }

    const summary = (node: GraphNode, valueOf: ValueOf): string => {
      const read = (param: string) => valueOf(node, param)
      const say = (param: string) => value(node.type, param, read(param))
      const lengths = (...params: string[]) => {
        const numbers = params.map((p) => asNumber(read(p)))
        return numbers.some((n) => n === null) ? '' : `${numbers.map((n) => length(n as number)).join(' × ')} ${unit}`
      }
      const across = (param: string, factor = 1) => {
        const number = asNumber(read(param))
        return number === null ? '' : `⌀ ${length(number * factor)} ${unit}`
      }
      const alongAxes = (axes: Array<[string, string]>, alone: boolean) => {
        const numbers = axes.map(([param, axis]) => [asNumber(read(param)), axis] as const)
        if (numbers.some(([n]) => n === null)) return null
        const moved = numbers.filter(([n]) => n !== 0) as Array<readonly [number, string]>
        if (moved.length === 0) return ''
        const text = moved.map(([n, axis]) => (alone && moved.length === 1 ? length(n) : `${axis} ${length(n)}`)).join(' ')
        return `${text} ${unit}`
      }
      const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ')

      switch (node.type) {
        case 'box': return lengths('w', 'd', 'h')
        case 'cylinder': return joined(across('r', 2), say('h'))
        case 'sphere':
        case 'profile_circle': return across('r', 2)
        case 'profile_rect': return lengths('w', 'd')
        case 'profile_polygon': return joined(t('graph.value.sides', { count: say('sides') }), across('diameter'))
        case 'profile_polyline': return say('points')
        case 'extrude': return say('height')
        case 'revolve': return t('graph.value.about', { angle: say('angle'), axis: say('axis') })
        case 'rotate': return t('graph.value.about', { angle: say('angle'), axis: say('axis') })
        case 'translate': {
          const text = alongAxes([['x', 'X'], ['y', 'Y'], ['z', 'Z']], false)
          return text === '' ? t('graph.value.in_place') : text ?? ''
        }
        case 'mirror':
        case 'reflect': return t('graph.value.across', { plane: String(read('plane') ?? '') })
        case 'pattern_linear': {
          const step = alongAxes([['dx', 'X'], ['dy', 'Y'], ['dz', 'Z']], true)
          return step ? t('graph.value.every', { count: say('count'), step }) : ''
        }
        case 'pattern_polar': return t('graph.value.every', { count: say('count'), step: say('angle') })
        case 'fillet': return say('radius')
        case 'chamfer': return say('distance')
        case 'shell': return say('thickness')
        case 'hole': return across('diameter')
        case 'select': return say('when')
        default: return ''
      }
    }

    return {
      name: (node) => nodeName(node, language),
      typeName,
      verb: (type) => known(`graph.short.${type}`) ?? typeName(type),
      does: (type) => known(`graph.does.${type}`),
      socketName: (type, socket) => known(`graph.socket.${type}.${socket}`) ?? known(`graph.socket.${socket}`) ?? socket,
      paramName: (param) => known(`graph.param.${param}`) ?? param,
      unitOf: (type, param) => {
        if (NODE_TYPES[type]?.params?.[param]?.kind !== 'float') return ''
        return ANGLES.has(param) ? '°' : unit
      },
      value,
      summary,
    }
  }, [t, language, unit])
}
