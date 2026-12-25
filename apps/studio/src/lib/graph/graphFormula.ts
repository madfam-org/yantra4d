/**
 * The formulas of a graph (`{"expr": "..."}` and derived values).
 *
 * A mirror of `_ExprParser`, `_emit_expr_tree` and `_g_call` in the engine
 * (apps/api/services/engine/graph_engine.py): the same tokens, precedence,
 * limits, value rules and refusals, checked against values the Python engine
 * gave (graphFormula.test.js). It is NOT the manifest constraint dialect of
 * `../safeFormula.ts`: that one has no functions and must not gain them.
 *
 * A formula is parsed once and kept, because a graph of several hundred nodes
 * is read again on every slider move.
 */
import catalog from '../../config/graph-node-catalog.json'

type Range = { start: number; end: number }
type Arithmetic = '+' | '-' | '*' | '/' | '%'
type Comparison = '<' | '<=' | '>' | '>=' | '==' | '!=' | '===' | '!=='

export type FormulaTree = Range & (
  | { op: 'number'; value: number }
  | { op: 'name'; name: string }
  | { op: 'group'; of: FormulaTree }
  | { op: 'unary'; sign: '!' | '-' | '+'; of: FormulaTree }
  | { op: 'arith'; sign: Arithmetic; left: FormulaTree; right: FormulaTree }
  | { op: 'compare'; sign: Comparison; left: FormulaTree; right: FormulaTree }
  | { op: 'and' | 'or'; left: FormulaTree; right: FormulaTree }
  | { op: 'if'; when: FormulaTree; yes: FormulaTree; no: FormulaTree }
  | { op: 'call'; name: string; values: FormulaTree[] }
)

export type FormulaScope = Record<string, number | boolean>

/** Why a formula cannot be read or worked out: a `graph.formula.<code>` text and what goes in it. */
export class FormulaError extends Error {
  code: string
  values: Record<string, string | number>

  constructor(code: string, values: Record<string, string | number> = {}) {
    super(code)
    this.name = 'FormulaError'
    this.code = code
    this.values = values
  }
}

const expression = (catalog as { expression?: { max_length?: number; max_tokens?: number } }).expression
/** Formula limits as the catalog states them, else the engine's own constants. */
export const EXPRESSION_LIMITS = {
  max_length: expression?.max_length ?? 256,
  max_tokens: expression?.max_tokens ?? 128,
}
/** The engine refuses a formula whose generated Python nests deeper than this (`_MAX_EMITTED_NESTING`). */
const MAX_NESTING = 150

/** The functions a formula may call, with how few and how many values each takes. */
export const FORMULA_FUNCTIONS: Record<string, [number, number]> = {
  sqrt: [1, 1], sin: [1, 1], cos: [1, 1], tan: [1, 1], asin: [1, 1],
  acos: [1, 1], atan: [1, 1], floor: [1, 1], ceil: [1, 1], round: [1, 1],
  abs: [1, 1], exp: [1, 1], log: [1, 1], atan2: [2, 2], hypot: [2, 2],
  pow: [2, 2], min: [2, 8], max: [2, 8],
}

/** A half goes to the even neighbour, as Python's `round` does. */
function roundHalfEven(value: number): number {
  const below = Math.floor(value)
  const rest = value - below
  if (rest !== 0.5) return rest < 0.5 ? below : below + 1
  return below % 2 === 0 ? below : below + 1
}

/** C's `pow`, which Python uses: 1 to any power is 1, where JavaScript says NaN. */
function power(base: number, exponent: number): number {
  if (base === 1 || (base === -1 && Math.abs(exponent) === Infinity)) return 1
  return Math.pow(base, exponent)
}

const MATHS: Record<string, (a: number, b: number) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin,
  acos: Math.acos, atan: Math.atan, exp: Math.exp, log: Math.log, abs: Math.abs,
  atan2: Math.atan2, hypot: (a, b) => Math.hypot(a, b), pow: power,
}
const WHOLE: Record<string, (value: number) => number> = { floor: Math.floor, ceil: Math.ceil, round: roundHalfEven }

function call(name: string, values: number[]): number {
  if (name === 'min' || name === 'max') {
    if (values.some(Number.isNaN)) return NaN
    // The first of equal values wins, so a 0 and a −0 come out as they do in Python.
    return values.reduce((best, v) => ((name === 'min' ? v < best : v > best) ? v : best))
  }
  if (name in WHOLE) return Number.isFinite(values[0]) ? WHOLE[name](values[0]) + 0 : values[0]
  const result = MATHS[name](values[0], values[1])
  // Python raises where JavaScript answers Infinity (log 0, exp 1000), and the engine turns that into NaN.
  return Number.isFinite(result) || values.some((v) => !Number.isFinite(v)) ? result : NaN
}

// ── Reading ───────────────────────────────────────────────────────────────────

type Token = Range & { kind: 'number' | 'identifier' | 'operator' | '(' | ')' | '?' | ':' | ',' | 'eof'; value: string }

const OPERATORS = ['===', '!==', '<=', '>=', '&&', '||', '==', '!=', '+', '-', '*', '/', '%', '<', '>', '!']
const COMPARISONS = new Set(['<', '<=', '>', '>=', '==', '!=', '===', '!=='])
const isDigit = (char: string | undefined) => char !== undefined && char >= '0' && char <= '9'
/** What Python's `str.isspace` accepts, where it differs from `\s`. */
const isSpace = (char: string) => char !== '\uFEFF' && (/\s/.test(char) || '\x1c\x1d\x1e\x1f\x85'.includes(char))

function tokenize(source: string): Token[] {
  if (source.length > EXPRESSION_LIMITS.max_length) throw new FormulaError('too_long', { max: EXPRESSION_LIMITS.max_length })
  const tokens: Token[] = []
  let index = 0
  const push = (kind: Token['kind'], start: number) => tokens.push({ kind, value: source.slice(start, index), start, end: index })
  while (index < source.length) {
    const char = source[index]
    const start = index
    if (isSpace(char)) {
      index += 1
    } else if (isDigit(char) || (char === '.' && isDigit(source[index + 1]))) {
      index += 1
      while (isDigit(source[index])) index += 1
      if (source[index] === '.') {
        index += 1
        while (isDigit(source[index])) index += 1
      }
      push('number', start)
    } else if (/[A-Za-z_$]/.test(char)) {
      index += 1
      while (index < source.length && /[A-Za-z0-9_$]/.test(source[index])) index += 1
      push('identifier', start)
    } else if ('()?:,'.includes(char)) {
      index += 1
      push(char as Token['kind'], start)
    } else {
      const operator = OPERATORS.find((op) => source.startsWith(op, index))
      if (!operator) throw new FormulaError('token', { token: char })
      index += operator.length
      push('operator', start)
    }
  }
  if (tokens.length > EXPRESSION_LIMITS.max_tokens) throw new FormulaError('too_many', { max: EXPRESSION_LIMITS.max_tokens })
  tokens.push({ kind: 'eof', value: '', start: source.length, end: source.length })
  return tokens
}

class Parser {
  private readonly tokens: Token[]
  private at = 0

  constructor(source: string) {
    this.tokens = tokenize(source)
  }

  private get token(): Token { return this.tokens[this.at] }

  /** Step over a sign that must be here, and say where it ended. */
  private expect(kind: Token['kind'], otherwise: string): number {
    if (this.token.kind !== kind) throw new FormulaError(otherwise)
    this.at += 1
    return this.tokens[this.at - 1].end
  }

  private match(...signs: string[]): string | null {
    if (this.token.kind !== 'operator' || !signs.includes(this.token.value)) return null
    this.at += 1
    return this.tokens[this.at - 1].value
  }

  parse(): FormulaTree {
    const tree = this.conditional()
    if (this.token.kind !== 'eof') throw new FormulaError('trailing', { token: this.token.value })
    return tree
  }

  private conditional(): FormulaTree {
    const when = this.logical('||')
    if (this.token.kind !== '?') return when
    this.at += 1
    const yes = this.conditional()
    this.expect(':', 'otherwise')
    const no = this.conditional()
    return { op: 'if', when, yes, no, start: when.start, end: no.end }
  }

  private logical(sign: '||' | '&&'): FormulaTree {
    const next = () => (sign === '||' ? this.logical('&&') : this.comparison())
    let left = next()
    while (this.match(sign)) {
      const right = next()
      left = { op: sign === '||' ? 'or' : 'and', left, right, start: left.start, end: right.end }
    }
    return left
  }

  private comparison(): FormulaTree {
    let left = this.additive()
    while (this.token.kind === 'operator' && COMPARISONS.has(this.token.value)) {
      const sign = this.token.value as Comparison
      this.at += 1
      const right = this.additive()
      left = { op: 'compare', sign, left, right, start: left.start, end: right.end }
    }
    return left
  }

  private additive(): FormulaTree {
    let left = this.multiplicative()
    for (let sign = this.match('+', '-'); sign; sign = this.match('+', '-')) {
      const right = this.multiplicative()
      left = { op: 'arith', sign: sign as Arithmetic, left, right, start: left.start, end: right.end }
    }
    return left
  }

  private multiplicative(): FormulaTree {
    let left = this.unary()
    for (let sign = this.match('*', '/', '%'); sign; sign = this.match('*', '/', '%')) {
      const right = this.unary()
      left = { op: 'arith', sign: sign as Arithmetic, left, right, start: left.start, end: right.end }
    }
    return left
  }

  private unary(): FormulaTree {
    const { start } = this.token
    const sign = this.match('!', '-', '+')
    if (!sign) return this.primary()
    const of = this.unary()
    return { op: 'unary', sign: sign as '!' | '-' | '+', of, start, end: of.end }
  }

  private primary(): FormulaTree {
    const { kind, value, start, end } = this.token
    if (kind === 'number') {
      this.at += 1
      if (!Number.isFinite(Number(value))) throw new FormulaError('number')
      return { op: 'number', value: Number(value), start, end }
    }
    if (kind === 'identifier') {
      this.at += 1
      return this.token.kind === '(' ? this.call(value, start) : { op: 'name', name: value, start, end }
    }
    if (kind === '(') {
      this.at += 1
      const of = this.conditional()
      return { op: 'group', of, start, end: this.expect(')', 'parenthesis') }
    }
    throw new FormulaError('value')
  }

  private call(name: string, start: number): FormulaTree {
    const takes = Object.prototype.hasOwnProperty.call(FORMULA_FUNCTIONS, name) ? FORMULA_FUNCTIONS[name] : null
    if (!takes) throw new FormulaError('function', { name })
    this.at += 1
    const values = [this.conditional()]
    while (this.token.kind === ',') {
      this.at += 1
      values.push(this.conditional())
    }
    const end = this.expect(')', 'parenthesis')
    const [low, high] = takes
    if (values.length < low || values.length > high) {
      throw new FormulaError(low < high ? 'takes_range' : low === 1 ? 'takes_one' : 'takes_two', { name, count: values.length, low, high })
    }
    return { op: 'call', name, values, start, end }
  }
}

/** The parts of a tree, in reading order. */
export function childrenOf(tree: FormulaTree): FormulaTree[] {
  switch (tree.op) {
    case 'number':
    case 'name': return []
    case 'group':
    case 'unary': return [tree.of]
    case 'if': return [tree.when, tree.yes, tree.no]
    case 'call': return tree.values
    default: return [tree.left, tree.right]
  }
}

/** How deep the Python the engine writes for this tree nests its brackets. */
function nesting(tree: FormulaTree): number {
  const inside = Math.max(0, ...childrenOf(tree).map(nesting))
  switch (tree.op) {
    case 'number':
    case 'name': return 0
    case 'group': return inside
    case 'unary': return inside + (tree.sign === '+' ? 1 : 2)
    case 'arith': return inside + (tree.sign === '/' || tree.sign === '%' ? 1 : 2)
    case 'compare': return inside + (tree.sign === '==' || tree.sign === '===' ? 1 : 2)
    default: return inside + 1
  }
}

const parsed = new Map<string, FormulaTree | FormulaError>()
const KEEP = 4096

/** The formula as a tree. Throws a FormulaError that says why it cannot be read. */
export function parseFormula(source: string): FormulaTree {
  let found = parsed.get(source)
  if (!found) {
    try {
      const tree = new Parser(source).parse()
      found = nesting(tree) > MAX_NESTING ? new FormulaError('too_deep') : tree
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error
      found = error
    }
    if (parsed.size >= KEEP) parsed.clear()
    parsed.set(source, found)
  }
  if (found instanceof FormulaError) throw found
  return found
}

/** The formula as a tree, or null when it cannot be read. */
export function readFormula(source: string): FormulaTree | null {
  try {
    return parseFormula(source)
  } catch {
    return null
  }
}

/** Every distinct name a tree reads, in first-use order. Function names are not names. */
export function namesIn(tree: FormulaTree, found: Set<string> = new Set()): Set<string> {
  if (tree.op === 'name') found.add(tree.name)
  for (const child of childrenOf(tree)) namesIn(child, found)
  return found
}

// ── Working out ───────────────────────────────────────────────────────────────

export function evaluateTree(tree: FormulaTree, scope: FormulaScope): number | boolean {
  const value = (child: FormulaTree) => evaluateTree(child, scope)
  switch (tree.op) {
    case 'number': return tree.value
    case 'name': {
      const known = Object.prototype.hasOwnProperty.call(scope, tree.name) ? scope[tree.name] : undefined
      if (typeof known !== 'number' && typeof known !== 'boolean') throw new FormulaError('missing', { name: tree.name })
      return known
    }
    case 'group': return value(tree.of)
    case 'unary': {
      const of = value(tree.of)
      return tree.sign === '!' ? !of : tree.sign === '-' ? -Number(of) : Number(of)
    }
    case 'arith': {
      const left = Number(value(tree.left))
      const right = Number(value(tree.right))
      if ((tree.sign === '/' || tree.sign === '%') && right === 0) throw new FormulaError('zero')
      switch (tree.sign) {
        case '+': return left + right
        case '-': return left - right
        case '*': return left * right
        case '/': return left / right
        default: return left % right
      }
    }
    case 'compare': {
      const left = value(tree.left)
      const right = value(tree.right)
      switch (tree.sign) {
        case '<': return Number(left) < Number(right)
        case '<=': return Number(left) <= Number(right)
        case '>': return Number(left) > Number(right)
        case '>=': return Number(left) >= Number(right)
        case '==':
        case '===': return left === right
        default: return left !== right
      }
    }
    // Both sides are worked out, as the engine does: an error in the one not used is still an error.
    case 'and': {
      const left = value(tree.left)
      const right = value(tree.right)
      return Boolean(left) && Boolean(right)
    }
    case 'or': {
      const left = value(tree.left)
      const right = value(tree.right)
      return Boolean(left) || Boolean(right)
    }
    case 'if': {
      const when = value(tree.when)
      const yes = value(tree.yes)
      const no = value(tree.no)
      return when ? yes : no
    }
    case 'call': return call(tree.name, tree.values.map((v) => Number(value(v))))
  }
}

/** What a formula gives. Throws a FormulaError. */
export function evaluateFormula(source: string, scope: FormulaScope): number | boolean {
  return evaluateTree(parseFormula(source), scope)
}

// ── Taking a formula apart, so it can be edited in plain fields ───────────────

const bare = (tree: FormulaTree): FormulaTree => (tree.op === 'group' ? bare(tree.of) : tree)
const textOf = (tree: FormulaTree, source: string) => source.slice(bare(tree).start, bare(tree).end)
const reads = (tree: FormulaTree, name: string) => namesIn(tree).has(name)

/** Text that can stand inside a larger formula: in parentheses when it would not hold together without. */
function held(text: string, tight: boolean): string {
  const tree = readFormula(text)
  if (!tree) return text
  const simple = ['number', 'name', 'group', 'call'].includes(tree.op) || (tree.op === 'unary' && tree.sign !== '!')
  return simple || (!tight && tree.op === 'arith') ? text.trim() : `(${text.trim()})`
}

/** A value for each copy that starts somewhere and grows by the same step. */
export interface Steps {
  first: string
  step: string
}

/** `first + step * i` as its two halves, or null when a formula is not of that form. */
export function readSteps(source: string, counter = 'i'): Steps | null {
  const isCounter = (tree: FormulaTree) => { const b = bare(tree); return b.op === 'name' && b.name === counter }
  const growth = (tree: FormulaTree): string | null => {
    const t = bare(tree)
    if (isCounter(t)) return '1'
    if (t.op !== 'arith' || t.sign !== '*') return null
    if (isCounter(t.right) && !reads(t.left, counter)) return textOf(t.left, source)
    if (isCounter(t.left) && !reads(t.right, counter)) return textOf(t.right, source)
    return null
  }
  const tree = readFormula(source)
  if (!tree) return null
  const alone = growth(tree)
  if (alone !== null) return { first: '0', step: alone }
  const whole = bare(tree)
  if (whole.op !== 'arith' || whole.sign !== '+') return null
  for (const [start, grows] of [[whole.left, whole.right], [whole.right, whole.left]]) {
    const step = growth(grows)
    if (step !== null && !reads(start, counter)) return { first: textOf(start, source), step }
  }
  return null
}

export function writeSteps({ first, step }: Steps, counter = 'i'): string {
  const grows = `${held(step, true)} * ${counter}`
  return Number(first) === 0 && first.trim() !== '' ? grows : `${held(first, false)} + ${grows}`
}

/** One line of a condition: `left sign right`, or a name that must be `on` or `off`. */
export interface Comparing {
  left: string
  sign: string
  right: string
}

/** A condition as comparisons that must all hold, or null when it is not one. */
export function readComparisons(source: string): Comparing[] | null {
  const rows: Comparing[] = []
  const collect = (tree: FormulaTree): boolean => {
    const t = bare(tree)
    if (t.op === 'and') return collect(t.left) && collect(t.right)
    const off = t.op === 'unary' && t.sign === '!'
    const name = off ? bare(t.of) : t
    if (name.op === 'name') {
      rows.push({ left: name.name, sign: off ? 'off' : 'on', right: '' })
      return true
    }
    if (t.op !== 'compare' || bare(t.left).op === 'compare' || bare(t.right).op === 'compare') return false
    const sign = t.sign === '===' ? '==' : t.sign === '!==' ? '!=' : t.sign
    rows.push({ left: textOf(t.left, source), sign, right: textOf(t.right, source) })
    return true
  }
  const tree = readFormula(source)
  return tree && collect(tree) ? rows : null
}

export function writeComparisons(rows: Comparing[]): string {
  return rows.map(({ left, sign, right }) => {
    if (sign === 'on') return held(left, true)
    return sign === 'off' ? `!${held(left, true)}` : `${held(left, false)} ${sign} ${held(right, false)}`
  }).join(' && ')
}

// ── Saying a formula in words ─────────────────────────────────────────────────

export interface FormulaWords {
  /** What a name is called: a setting's label, or the name itself. */
  nameOf: (name: string) => string
  /** What a setting is set to when it has this value: "GT2" rather than 0. */
  optionOf?: (name: string, value: number) => string | null
  number: (value: number) => string
  and: string
  or: string
  not: (of: string) => string
  /** "yes, if when; otherwise no". */
  choose: (when: string, yes: string, no: string) => string
}

const SIGNS: Record<string, string> = {
  '*': '×', '-': '−', '>=': '≥', '<=': '≤', '==': '=', '===': '=', '!=': '≠', '!==': '≠', '%': 'mod',
}

/** The formula as a person would write it: "Size ≥ 19.2 and Wall < 4". */
export function sayFormula(tree: FormulaTree, words: FormulaWords): string {
  const say = (child: FormulaTree) => sayFormula(child, words)
  switch (tree.op) {
    case 'number': return words.number(tree.value)
    case 'name': return words.nameOf(tree.name)
    case 'group': {
      // A lone value needs no parentheses: "(−4) × S" is how the converter writes a negative number.
      const of = bare(tree)
      const alone = of.op === 'number' || of.op === 'name' || of.op === 'call' || (of.op === 'unary' && of.of.op === 'number')
      return alone ? say(of) : `(${say(tree.of)})`
    }
    case 'unary': return tree.sign === '!' ? words.not(say(tree.of)) : tree.sign === '-' ? `−${say(tree.of)}` : say(tree.of)
    case 'if': return words.choose(say(tree.when), say(tree.yes), say(tree.no))
    case 'call': return `${tree.name}(${tree.values.map(say).join(', ')})`
    case 'and':
    case 'or': return `${say(tree.left)} ${tree.op === 'and' ? words.and : words.or} ${say(tree.right)}`
    default: {
      const [left, right] = [bare(tree.left), bare(tree.right)]
      const option = tree.op === 'compare' && /=/.test(tree.sign) && left.op === 'name' && right.op === 'number' ? words.optionOf?.(left.name, right.value) : null
      return `${say(tree.left)} ${SIGNS[tree.sign] ?? tree.sign} ${option ?? say(tree.right)}`
    }
  }
}
