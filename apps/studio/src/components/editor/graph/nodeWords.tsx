import { useMemo } from 'react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { NODE_TYPES, isExpressionValue, kindChoices } from '../../../lib/graph/graphDocument'
import type { GraphNode } from '../../../lib/graph/graphDocument'
import { countsOf, formatValue, nodeName } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import { choiceWords, paramWords, say as sayWords, socketWords, typeWords } from '../../../lib/graph/graphWords'
import { formulaSayer } from './formulaWords'
import type { FormulaSayer, FormulaSource } from './formulaWords'
import { saySelector } from './selectorWords'

export { settingLabel } from './formulaWords'
export { NodeIcon } from './nodeIcons'

/** Params measured as an angle; every other number that is not a count is a length. */
const ANGLES = new Set(['angle', 'taper', 'pressure_angle'])
/** Numbers that measure nothing: how many times larger, which one in a row. */
const PLAIN = new Set(['factor', 'rank'])
const MM_PER_INCH = 25.4
/** How many values of a list are said before "…". */
const LISTED = 3
/** A list that is longer than this and does not grow evenly is said by its lowest and highest value. */
const TOLD = 8

/** Without trailing zeros, and with a real minus sign. */
const trimmed = (value: number, digits: number) => String(Number(value.toFixed(digits)) || 0).replace('-', '−')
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
  paramName: (type: string, param: string) => string
  /** What a param is measured in, or '' when it has no unit or none that is known. */
  unitOf: (type: string, param: string) => string
  /** One param's value in words: with its unit, or what it selects. */
  value: (type: string, param: string, value: unknown) => string
  /** The values that matter most on a node, short enough for its card. */
  summary: (node: GraphNode, valueOf: ValueOf) => string
  /** Names and formulas as a person would say them. */
  say: FormulaSayer
}

const NO_SOURCE: FormulaSource = { doc: null, settings: [] }

/**
 * Everything the graph surfaces say about nodes, in the visitor's language and
 * unit. `source` is the document and the settings its formulas read; without it
 * a formula is said with the names it is written with.
 */
export function useNodeWords(unit: 'mm' | 'in' = 'mm', source: FormulaSource = NO_SOURCE): NodeWords {
  const { t, language } = useLanguage()
  const { doc, settings } = source
  return useMemo(() => {
    /** The translation, or null when the Studio has no words for it (t gives the key back). */
    const known = (key: string) => {
      const text = t(key)
      return text === key ? null : text
    }
    const length = (mm: number) => (unit === 'in' ? trimmed(mm / MM_PER_INCH, 3) : trimmed(mm, 2))
    const angle = (degrees: number) => `${trimmed(degrees, 2)}°`
    const say = formulaSayer({ doc, settings }, t, language, (n) => trimmed(n, 4))

    const typeName = (type: string) => sayWords(typeWords(type), t)
    const paramName = (type: string, param: string) => sayWords(paramWords(type, param), t)

    /** 'length', 'angle', or null for a number whose measure the Studio cannot tell. */
    const measure = (type: string, param: string) => {
      const kind = NODE_TYPES[type]?.params?.[param]?.kind
      if ((kind !== 'float' && kind !== 'series' && kind !== 'grid') || PLAIN.has(param)) return null
      if (ANGLES.has(param)) return 'angle'
      return typeof paramWords(type, param) === 'string' ? null : 'length'
    }
    const measured = (type: string, param: string, number: number) => {
      const as = measure(type, param)
      return as === 'angle' ? angle(number) : as === 'length' ? `${length(number)} ${unit}` : trimmed(number, 4)
    }

    const value = (type: string, param: string, raw: unknown): string => {
      const kind = NODE_TYPES[type]?.params?.[param]?.kind
      if (raw === undefined) return ''
      if (isExpressionValue(raw)) return say.formula(raw.expr)
      if (kind === 'condition') return t(raw ? 'graph.value.yes' : 'graph.value.no')
      if (kind === 'points' && Array.isArray(raw)) return t('graph.value.points', { count: raw.length })
      if (kind === 'path' && Array.isArray(raw)) return t('graph.value.pieces', { count: raw.length })
      // Its first entry is only where it starts.
      if (kind === 'open_path' && Array.isArray(raw)) return t(raw.length === 2 ? 'graph.value.pieces_one' : 'graph.value.pieces', { count: raw.length - 1 })
      if (kind === 'points3' && Array.isArray(raw)) return t('graph.value.corners', { count: raw.length })
      if (kind === 'faces' && Array.isArray(raw)) return t('graph.value.faces', { count: raw.length })
      if (kind === 'point' && Array.isArray(raw)) {
        return raw.map((n, axis) => `${'XYZ'[axis]} ${isExpressionValue(n) ? say.formula(n.expr) : typeof n === 'number' ? length(n) : '–'}`).join(' ') + ` ${unit}`
      }
      if ((kind === 'series' || kind === 'grid') && Array.isArray(raw)) {
        const numbers = raw.map(asNumber)
        if (numbers.some((n) => n === null)) return ''
        const list = numbers as number[]
        if (list.length > 0 && list.every((n) => n === list[0])) return measured(type, param, list[0])
        const plain = (n: number) => (measure(type, param) === 'angle' ? angle(n) : length(n))
        if (list.length > TOLD && evenStep(list) === null) {
          const [low, high] = list.reduce(([a, b], n) => [Math.min(a, n), Math.max(b, n)], [Infinity, -Infinity])
          return t('graph.value.range', { low: plain(low), high: measured(type, param, high) })
        }
        const shown = list.length > LISTED + 1 ? [...list.slice(0, LISTED).map(plain), '…', plain(list[list.length - 1])] : list.map(plain)
        return `${shown.join(', ')}${measure(type, param) === 'length' ? ` ${unit}` : ''}`
      }
      if (kind === 'axis' || kind === 'plane') return String(raw).toUpperCase()
      if (kind === 'selector') return saySelector(param, String(raw), t)
      if (kind !== undefined && kindChoices(kind)) return sayWords(choiceWords(kind, String(raw)), t)
      const number = asNumber(raw)
      if (number === null) return formatValue(raw)
      return kind === 'count' || kind === 'samples' ? trimmed(number, 0) : measured(type, param, number)
    }

    const summary = (node: GraphNode, valueOf: ValueOf): string => {
      const read = (param: string) => valueOf(node, param)
      const said = (param: string) => value(node.type, param, read(param))
      const lengths = (...params: string[]) => {
        const numbers = params.map((p) => asNumber(read(p)))
        return numbers.some((n) => n === null) ? '' : `${numbers.map((n) => length(n as number)).join(' × ')} ${unit}`
      }
      const across = (param: string, factor = 1) => {
        const number = asNumber(read(param))
        return number === null ? '' : `⌀ ${length(number * factor)} ${unit}`
      }
      const along = (axes: Array<[string, number | null]>, alone: boolean) => {
        if (axes.some(([, n]) => n === null)) return null
        const moved = axes.filter(([, n]) => n !== 0) as Array<[string, number]>
        if (moved.length === 0) return ''
        const text = moved.map(([axis, n]) => (alone && moved.length === 1 ? length(n) : `${axis} ${length(n)}`)).join(' ')
        return `${text} ${unit}`
      }
      const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ')
      const condition = () => {
        const when = node.params?.when
        return isExpressionValue(when) ? say.formula(when.expr) : said('when')
      }

      switch (node.type) {
        case 'box': return lengths('w', 'd', 'h')
        case 'cylinder': return joined(across('r', 2), said('h'))
        case 'cone': {
          const [low, high] = [asNumber(read('r1')), asNumber(read('r2'))]
          return low === null || high === null ? '' : joined(`⌀ ${length(2 * low)} → ${length(2 * high)} ${unit}`, said('h'))
        }
        case 'torus': return joined(across('major', 2), across('minor', 2))
        case 'sphere':
        case 'profile_circle': return across('r', 2)
        case 'profile_ellipse': {
          const [rx, ry] = [asNumber(read('rx')), asNumber(read('ry'))]
          return rx === null || ry === null ? '' : `⌀ ${length(2 * rx)} × ${length(2 * ry)} ${unit}`
        }
        case 'profile_rect': return lengths('w', 'd')
        case 'profile_slot': return lengths('length', 'width')
        case 'profile_polygon': return joined(t('graph.value.sides', { count: said('sides') }), across('diameter'))
        case 'profile_polyline': return said('points')
        case 'profile_path': return said('segments')
        case 'profile_stack': return said('height') && t('graph.value.above', { height: said('height') })
        case 'extrude': return said('height')
        case 'extrude_taper': return joined(said('height'), said('taper'))
        case 'loft': return read('ruled') ? t('graph.value.ruled') : ''
        case 'sweep_helix': {
          const [height, pitch] = [asNumber(read('height')), asNumber(read('pitch'))]
          return joined(across('radius', 2), height === null || !pitch ? '' : t('graph.value.turns', { count: trimmed(height / pitch, 1) }))
        }
        case 'revolve':
        case 'rotate': return t('graph.value.about', { angle: said('angle'), axis: said('axis') })
        case 'translate': {
          const text = along([['X', asNumber(read('x'))], ['Y', asNumber(read('y'))], ['Z', asNumber(read('z'))]], false)
          return text === '' ? t('graph.value.in_place') : text ?? ''
        }
        case 'mirror':
        case 'reflect': return t('graph.value.across', { plane: String(read('plane') ?? '') })
        case 'pattern_linear': {
          const step = along([['X', asNumber(read('dx'))], ['Y', asNumber(read('dy'))], ['Z', asNumber(read('dz'))]], true)
          return step ? t('graph.value.every', { count: said('count'), step }) : ''
        }
        case 'pattern_polar': return t('graph.value.every', { count: said('count'), step: said('angle') })
        case 'repeat': {
          const count = trimmed(countsOf(node, valueOf).i, 0)
          const steps = ['x', 'y', 'z', 'angle'].map((param) => evenStep(read(param)))
          const step = steps.some((s) => s === null) ? null : joined(
            along([['X', steps[0]], ['Y', steps[1]], ['Z', steps[2]]], true) ?? '', steps[3] ? angle(steps[3]) : '')
          return step ? t('graph.value.every', { count, step }) : t('graph.value.copies', { count })
        }
        case 'text': return joined(String(read('text') ?? '').trim() || said('instead'), said('size'))
        case 'polyhedron': return joined(said('points'), said('faces'))
        case 'skin': return t('graph.value.rings', { rings: said('rings'), count: said('around') })
        case 'tube': return across('radius', 2)
        case 'bent_bar': return lengths('wide', 'high')
        case 'profile_series': return t('graph.value.points', { count: said('count') })
        case 'profile_gear': {
          const size = Number(read('teeth')) * Number(read('module'))
          return joined(t('graph.value.teeth', { count: said('teeth') }), Number.isFinite(size) ? `⌀ ${length(size)} ${unit}` : '')
        }
        case 'extrude_twist': return joined(said('height'), said('angle'))
        case 'sweep_path': return said('path')
        case 'scale': return asNumber(read('factor')) === null ? '' : `× ${said('factor')}`
        case 'fillet': return said('radius')
        case 'chamfer': return said('distance')
        case 'shell': return said('thickness')
        case 'hole': return across('diameter')
        case 'select':
        case 'require': return condition()
        // A type the engine gained since: its first numbers, by name.
        default: return joined(...Object.entries(NODE_TYPES[node.type]?.params ?? {})
          .filter(([param, spec]) => (spec.kind === 'float' || spec.kind === 'count') && asNumber(read(param)) !== null)
          .sort(([a], [b]) => Number(b in (node.params ?? {})) - Number(a in (node.params ?? {})))
          .slice(0, 2)
          .map(([param]) => `${paramName(node.type, param)} ${said(param)}`))
      }
    }

    return {
      name: (node) => nodeName(node, language),
      typeName,
      verb: (type) => known(`graph.short.${type}`) ?? typeName(type),
      does: (type) => known(`graph.does.${type}`),
      socketName: (type, socket) => sayWords(socketWords(type, socket), t),
      paramName,
      unitOf: (type, param) => {
        const as = measure(type, param)
        return as === 'angle' ? '°' : as === 'length' ? unit : ''
      },
      value,
      summary,
      say,
    }
  }, [t, language, unit, doc, settings])
}

/**
 * What to call each node where several are listed: by its name, and by what it
 * does and its id too when another node has the same name.
 */
export function distinctNames(nodes: GraphNode[], words: NodeWords): (id: string) => string {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const named = new Map<string, number>()
  for (const node of nodes) named.set(words.name(node), (named.get(words.name(node)) ?? 0) + 1)
  return (id) => {
    const node = byId.get(id)
    if (!node) return id
    const name = words.name(node)
    return (named.get(name) as number) > 1 ? `${name} · ${words.verb(node.type)} · ${id}` : name
  }
}

/** How much a value grows from each copy to the next: 0 when it does not, null when it is not even. */
function evenStep(value: unknown): number | null {
  if (!Array.isArray(value)) return asNumber(value) === null ? null : 0
  const list = value.map(asNumber)
  if (list.some((n) => n === null)) return null
  const step = list.length > 1 ? (list[1] as number) - (list[0] as number) : 0
  return list.every((n, i) => i === 0 || Math.abs((n as number) - (list[i - 1] as number) - step) < 1e-6) ? step : null
}

