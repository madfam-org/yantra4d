/**
 * Read-only reading of a graph document, for the public "Inside" view.
 *
 * The questions the view asks of a graph that the editor never had to:
 *
 *   1. What drives each input of a node? A literal, a manifest parameter bound
 *      to it, or an expression (graph 1.1) reading parameters and derived values.
 *   2. Which nodes does a manifest parameter drive? Through a binding, or
 *      through an expression that reads it directly or via derived values.
 *      This is what links a slider to the boxes it moves.
 *   3. Which nodes build the parts of this mode? A cartridge often keeps every
 *      mode in one document, and the others are noise here.
 *   4. What is each input worth right now, and which side of a choice is in use?
 *   5. What is a node called, in words?
 *
 * Pure functions over the same model the editor uses (`graphDocument.ts`); no
 * React, no I/O.
 */
import { LIMITS, NODE_TYPES, dependenciesOf, formulasIn, isExpressionValue, kindReads, paramNames } from './graphDocument'
import type { GraphDoc, GraphNode, ParamValue } from './graphDocument'
import { bindingKey } from './graphBindings'
import type { BindingMap } from './graphBindings'
import { socketsOf } from './graphLayout'
import { buildScope, checkExpression, evaluateAt, expressionIdentifiers } from './graphExpressions'
import { plainWords } from './graphWords'

export type ParamSource =
  | { kind: 'bound'; parameterId: string; value: ParamValue | undefined }
  | { kind: 'expression'; expr: string; reads: string[] }
  | { kind: 'literal'; value: ParamValue }
  | { kind: 'default'; value: unknown }

export interface ParamRow {
  name: string
  source: ParamSource
}

export interface SocketRow {
  socket: string
  type: string
  /** The node wired into this socket, or null when it is unconnected. */
  from: string | null
}

/** Parse a graph document's text for viewing. Never throws; null means unreadable. */
export function readGraph(content: string): GraphDoc | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const doc = parsed as GraphDoc
  if (!Array.isArray(doc.nodes)) return null
  if (!doc.nodes.every((n) => typeof n === 'object' && n !== null && typeof n.id === 'string' && typeof n.type === 'string')) {
    return null
  }
  if (typeof doc.outputs !== 'object' || doc.outputs === null || Array.isArray(doc.outputs)) doc.outputs = {}
  return doc
}

/** Work out something about a document once, and keep it for as long as the document is in use. */
function once<T>(work: (doc: GraphDoc) => T): (doc: GraphDoc) => T {
  const known = new WeakMap<GraphDoc, T>()
  return (doc) => {
    if (!known.has(doc)) known.set(doc, work(doc))
    return known.get(doc) as T
  }
}

/**
 * Manifest parameters each derived value reads, transitively. Derived values
 * are evaluated in list order and may only read earlier ones, so one pass in
 * order resolves the whole chain.
 */
const derivedReads = once((doc) => {
  const declared = new Set(Object.keys(doc.parameters ?? {}))
  const reads = new Map<string, Set<string>>()
  for (const d of doc.derived ?? []) {
    if (!d || typeof d.id !== 'string' || typeof d.expr !== 'string') continue
    const out = new Set<string>()
    for (const ident of expressionIdentifiers(d.expr)) {
      if (declared.has(ident)) out.add(ident)
      for (const p of reads.get(ident) ?? []) out.add(p)
    }
    reads.set(d.id, out)
  }
  return reads
})

/** The manifest parameters an expression reads, directly or through derived values. */
export function parametersRead(expr: string, doc: GraphDoc): string[] {
  const declared = doc.parameters ?? {}
  const derived = derivedReads(doc)
  const out = new Set<string>()
  for (const ident of expressionIdentifiers(expr)) {
    if (Object.prototype.hasOwnProperty.call(declared, ident)) out.add(ident)
    for (const p of derived.get(ident) ?? []) out.add(p)
  }
  return [...out]
}

/** The nodes whose formulas read each manifest parameter. */
const nodesReading = once((doc) => {
  const readers = new Map<string, Set<string>>()
  for (const node of doc.nodes) {
    for (const { expr } of formulasIn(node.params ?? {})) {
      for (const id of parametersRead(expr, doc)) readers.set(id, (readers.get(id) ?? new Set()).add(node.id))
    }
  }
  return readers
})

/** What drives each param of a node, in reading order, then any extra params the node carries. */
export function paramRows(
  doc: GraphDoc,
  node: GraphNode,
  bindings: BindingMap,
  values: Record<string, unknown> = {},
): ParamRow[] {
  const spec = NODE_TYPES[node.type]
  const names = paramNames(spec)
  for (const name of Object.keys(node.params ?? {})) if (!names.includes(name)) names.push(name)
  return names.map((name) => {
    const key = bindingKey(node.id, name)
    const boundTo = Object.entries(bindings).find(([, targets]) => targets.includes(key))?.[0]
    if (boundTo) {
      return { name, source: { kind: 'bound', parameterId: boundTo, value: values[boundTo] as ParamValue | undefined } }
    }
    const value = node.params?.[name]
    if (value === undefined) return { name, source: { kind: 'default', value: spec?.params?.[name]?.default } }
    if (isExpressionValue(value)) {
      return { name, source: { kind: 'expression', expr: value.expr, reads: parametersRead(value.expr, doc) } }
    }
    const formulas = formulasIn(value)
    if (formulas.length > 0) {
      const reads = [...new Set(formulas.flatMap((f) => parametersRead(f.expr, doc)))]
      return { name, source: { kind: 'expression', expr: formatValue(value), reads } }
    }
    return { name, source: { kind: 'literal', value } }
  })
}

/** The node's input sockets and what is wired into each. A type the catalog lacks has the sockets it is wired by. */
export function socketRows(node: GraphNode): SocketRow[] {
  return socketsOf(node).map((socket) => ({
    socket,
    type: NODE_TYPES[node.type]?.inputs[socket] ?? 'solid',
    from: node.inputs?.[socket] ?? null,
  }))
}

/**
 * Ids of the nodes a manifest parameter drives: through a binding on one of
 * their params, or through an expression that reads it (directly or via a
 * derived value).
 */
export function nodesDrivenBy(doc: GraphDoc, bindings: BindingMap, parameterId: string): Set<string> {
  const driven = new Set(nodesReading(doc).get(parameterId) ?? [])
  for (const target of bindings[parameterId] ?? []) {
    const dot = target.indexOf('.')
    if (dot > 0) driven.add(target.slice(0, dot))
  }
  return driven
}

/** A param value as one line of text: numbers as written, lists and objects as compact JSON. */
export function formatValue(value: unknown): string {
  if (value === undefined) return ''
  if (isExpressionValue(value)) return value.expr
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value, (_k, v) => (isExpressionValue(v) ? v.expr : v))
}

/** Part ids each node produces, keyed by node id. */
export function partsByNode(doc: GraphDoc): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [part, ref] of Object.entries(doc.outputs ?? {})) out.set(ref, [...(out.get(ref) ?? []), part])
  return out
}

/** Everything the given nodes are made from, themselves included. */
export function upstreamOf(nodes: GraphNode[], ids: Iterable<string>): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const found = new Set<string>()
  const todo = [...ids]
  while (todo.length > 0) {
    const id = todo.pop() as string
    const node = byId.get(id)
    if (!node || found.has(id)) continue
    found.add(id)
    todo.push(...dependenciesOf(node))
  }
  return found
}

/**
 * The part of a document that builds the given parts, in document order, or
 * the whole document when it outputs none of them.
 */
export function graphForParts(doc: GraphDoc, partIds: string[]): GraphDoc {
  const here = partIds.filter((p) => doc.outputs[p] !== undefined)
  if (here.length === 0) return doc
  const used = upstreamOf(doc.nodes, here.map((p) => doc.outputs[p]))
  if (used.size === 0) return doc
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => used.has(n.id)),
    outputs: Object.fromEntries(here.map((p) => [p, doc.outputs[p]])),
  }
}

export type ValueOf = (node: GraphNode, param: string) => unknown

/**
 * What each param is worth with the current slider values: a bound parameter's
 * value, an evaluated expression, a literal, or the node's default. A value for
 * each copy (`series`) that differs between copies is the list of them. An
 * expression that cannot be evaluated gives undefined, never a guess.
 */
export function valueReader(doc: GraphDoc, bindings: BindingMap, values: Record<string, unknown>): ValueOf {
  const { scope } = buildScope(doc, values)
  const declared = doc.parameters ?? {}
  const derivedIds = new Set((doc.derived ?? []).map((d) => d.id))
  const boundTo = new Map(Object.entries(bindings).flatMap(([pid, targets]) => targets.map((target) => [target, pid] as const)))
  const resolve = (value: unknown, also?: Record<string, number>): unknown => {
    if (isExpressionValue(value)) return checkExpression(value.expr, declared, scope, derivedIds, also).value
    if (Array.isArray(value)) return value.map((v) => resolve(v))
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, resolve(inner)]))
  }
  const valueOf: ValueOf = (node, param) => {
    const parameterId = boundTo.get(bindingKey(node.id, param))
    if (parameterId !== undefined && values[parameterId] !== undefined) return values[parameterId]
    const spec = NODE_TYPES[node.type]?.params?.[param]
    const stored = node.params?.[param] ?? spec?.default
    if (isExpressionValue(stored)) {
      const read = expressionIdentifiers(stored.expr)
      const counters = kindReads(spec?.kind ?? '').filter((name) => read.includes(name))
      if (counters.length > 0) {
        const places = placesOf(countsOf(node, valueOf), counters)
        if (checkExpression(stored.expr, declared, scope, derivedIds, places[0]).value === undefined) return undefined
        return evaluateAt(stored.expr, scope, places).map((v) => (typeof v === 'object' ? undefined : Number(v)))
      }
    }
    const value = resolve(stored)
    return typeof value === 'boolean' && isExpressionValue(stored) && spec?.kind !== 'condition' ? Number(value) : value
  }
  return valueOf
}

/** The settings that say how far each counter of a formula goes. */
const COUNTED_BY: Record<string, string[]> = { i: ['count', 'around'], j: ['rings'] }

/**
 * How far each counter goes on a node with these values: `i` over its copies,
 * the points of its outline or the points of one of its rings, `j` over the
 * rings. The engine keeps every count within the same limits.
 */
export function countsOf(node: GraphNode, valueOf: ValueOf): Record<string, number> {
  const params = NODE_TYPES[node.type]?.params ?? {}
  return Object.fromEntries(Object.entries(COUNTED_BY).map(([counter, names]) => {
    const name = names.find((n) => n in params)
    const count = name === undefined ? 1 : Number(valueOf(node, name))
    const [low, high] = name !== undefined && params[name].kind === 'samples' ? [3, LIMITS.max_samples] : [1, LIMITS.max_pattern_count]
    return [counter, Number.isFinite(count) ? Math.min(Math.max(Math.trunc(count), low), high) : low]
  }))
}

/** Places worked out at most: every copy and every point of an outline, and a spread over a skin of rings. */
const WORKED_OUT = 2000

/** The places a formula is worked out at, as the values of its counters: `i` runs fastest, and both ends are always there. */
export function placesOf(counts: Record<string, number>, counters: string[]): Array<Record<string, number>> {
  const most = Math.floor(WORKED_OUT ** (1 / counters.length))
  const steps = (count: number) => (count <= most
    ? Array.from({ length: count }, (_, n) => n)
    : Array.from({ length: most }, (_, n) => Math.round((n * (count - 1)) / (most - 1))))
  return [...counters].reverse().reduce<Array<Record<string, number>>>(
    (places, counter) => places.flatMap((place) => steps(counts[counter] ?? 1).map((n) => ({ ...place, [counter]: n }))), [{}])
}

/** The input a `select` node passes on with the current values, or null when that is unknown. */
export function chosenInput(node: GraphNode, valueOf: ValueOf): string | null {
  if (node.type !== 'select') return null
  const when = valueOf(node, 'when')
  if (typeof when !== 'boolean' && typeof when !== 'number') return null
  return when ? 'if_true' : 'if_false'
}

/** The nodes with each choice wired only to the side it takes with the current values. */
export function choicesMade(nodes: GraphNode[], valueOf: ValueOf): GraphNode[] {
  return nodes.map((node) => {
    const socket = chosenInput(node, valueOf)
    const from = socket ? node.inputs?.[socket] : undefined
    return socket && from ? { ...node, inputs: { [socket]: from } } : node
  })
}

/** Nodes that reach no finished part with the current values: the side of a choice not taken. */
export function unusedNow(doc: GraphDoc, valueOf: ValueOf): Set<string> {
  const used = upstreamOf(choicesMade(doc.nodes, valueOf), Object.values(doc.outputs))
  const reachable = upstreamOf(doc.nodes, Object.values(doc.outputs))
  return new Set([...reachable].filter((id) => !used.has(id)))
}

/** Limits (`require`) the current values break: the engine refuses to build past them. */
export function limitsBroken(doc: GraphDoc, valueOf: ValueOf, unused: Set<string>): Set<string> {
  return new Set(doc.nodes.filter((node) => {
    if (node.type !== 'require' || unused.has(node.id)) return false
    const when = valueOf(node, 'when')
    return (typeof when === 'boolean' || typeof when === 'number') && !when
  }).map((node) => node.id))
}

/** A node's name in the visitor's language: its `meta.label`, or its id read as words. */
export function nodeName(node: GraphNode, language = 'en'): string {
  const label = node.meta?.label as unknown
  if (typeof label === 'string' && label.trim()) return label
  if (typeof label === 'object' && label !== null) {
    const byLanguage = label as Record<string, unknown>
    const text = byLanguage[language] ?? byLanguage.en ?? byLanguage.es ?? Object.values(byLanguage)[0]
    if (typeof text === 'string' && text.trim()) return text
  }
  const words = plainWords(node.id)
  return words[0].toUpperCase() + words.slice(1)
}
