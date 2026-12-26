/**
 * Formulas as a person would say them: "Slots ≥ 4 and Wall < 3 mm" rather than
 * `slots_2 >= 4 && wall < 3`.
 *
 * Converted graphs are full of names nobody chose. A value called `step_12` is
 * only a piece of a longer sum, so its own formula is said in its place;
 * `slots_2` is the setting `slots` after a limit was put on it, so it is called
 * what the setting is called.
 */
import type { GraphDoc } from '../../../lib/graph/graphDocument'
import type { ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { namesIn, readFormula, sayFormula } from '../../../lib/graph/graphFormula'
import type { FormulaTree } from '../../../lib/graph/graphFormula'
import { plainWords } from '../../../lib/graph/graphWords'
import type { Translate } from '../../../lib/graph/graphWords'

/** A text the manifest gives in one language or several. */
export function inLanguage(text: unknown, language: string): string | null {
  if (typeof text === 'string') return text
  if (!text || typeof text !== 'object') return null
  const words = text as Record<string, unknown>
  const said = words[language] ?? words.en ?? Object.values(words)[0]
  return typeof said === 'string' ? said : null
}

/** A manifest parameter's label in the visitor's language, or its id. */
export function settingLabel(parameter: { id: string }, language: string): string {
  return inLanguage((parameter as { label?: unknown }).label, language) ?? parameter.id
}

/** The name the converter gives to a piece of a longer sum. */
export const PIECE = /^step(_\d+)?$/
/** Beyond this a formula said in full is harder to read than the name of the value. */
const SAID_IN_FULL = 90
const DEEPEST = 6

export interface FormulaSource {
  doc: GraphDoc | null
  settings: ManifestParameterLike[]
}

export interface FormulaSayer {
  /** What a name in a formula is called. */
  name: (id: string) => string
  /** The formula in words, or as written when it cannot be read. */
  formula: (expr: string) => string
}

export function formulaSayer({ doc, settings }: FormulaSource, t: Translate, language: string, number: (value: number) => string): FormulaSayer {
  const byId = new Map(settings.map((s) => [s.id, s]))
  const derived = new Map((doc?.derived ?? []).map((d) => [d.id, d.expr]))
  const labelOf = (id: string) => (byId.has(id) ? settingLabel(byId.get(id)!, language) : null)

  /** The setting a derived value is a limited copy of: `slots_2`, worked out from `slots` alone. */
  const settingBehind = (id: string): string | null => {
    if (byId.has(id)) return id
    const base = /^(.+)_\d+$/.exec(id)?.[1]
    const expr = derived.get(id)
    if (!base || !byId.has(base) || expr === undefined) return null
    const tree = readFormula(expr)
    return tree && [...namesIn(tree)].every((name) => name === base) ? base : null
  }

  const optionOf = (id: string, value: number): string | null => {
    const setting = settingBehind(id)
    if (setting === null) return null
    const map = doc?.parameters?.[setting]?.map ?? {}
    const option = (byId.get(setting)?.options ?? []).find((o) => (map[String(o.value)] ?? Number(o.value)) === value)
    return option ? inLanguage((option as { label?: unknown }).label, language) ?? String(option.value) : null
  }

  const sayTree = (tree: FormulaTree, depth: number): string => sayFormula(tree, {
    nameOf: (id) => {
      const setting = settingBehind(id)
      const called = setting === null ? null : labelOf(setting) ?? setting
      if (doc?.parameters?.[id]?.measure !== undefined) return t('graph.say.letters', { of: called ?? plainWords(id) })
      if (called !== null) return called
      const expr = PIECE.test(id) && depth < DEEPEST ? derived.get(id) : undefined
      const inner = expr === undefined ? null : readFormula(expr)
      if (inner) {
        const said = sayTree(inner, depth + 1)
        if (said.length <= SAID_IN_FULL) return inner.op === 'name' || inner.op === 'number' || inner.op === 'call' || inner.op === 'group' ? said : `(${said})`
      }
      return id.length === 1 ? id : plainWords(id)
    },
    optionOf,
    number,
    and: t('graph.say.and'),
    or: t('graph.say.or'),
    not: (of) => t('graph.say.not', { of }),
    choose: (when, yes, no) => t('graph.say.choose', { when, yes, no }),
  })

  return {
    name: (id) => { const setting = settingBehind(id); return setting === null ? plainWords(id) : labelOf(setting) ?? setting },
    formula: (expr) => {
      const tree = readFormula(expr)
      if (!tree) return expr
      // A condition that is only a piece's name is that piece's formula.
      const piece = tree.op === 'name' && PIECE.test(tree.name) ? readFormula(derived.get(tree.name) ?? '') : null
      return sayTree(piece ?? tree, 0)
    },
  }
}
