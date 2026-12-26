/**
 * Texts that are worked out away from the interface (a problem in a graph, the
 * place of a value) and said later in the visitor's language.
 *
 * A `Said` names a locale key and what goes in it, which may itself be a text
 * to translate: "Width: needs a number" is the text of `graph.issue.at` with
 * the texts of `graph.param.w` and `graph.wrong.number` inside.
 */
import en from '../../locales/en.json'

export type SaidValue = string | number | Said | SaidValue[]
export interface Said {
  key: string
  values?: Record<string, SaidValue>
}
export type Translate = (key: string, params?: Record<string, string | number>) => string

const ENGLISH = en as Record<string, string>

const isSaid = (value: SaidValue): value is Said => typeof value === 'object' && !Array.isArray(value)

/** A text in the visitor's language. */
export function say(said: SaidValue, t: Translate): string {
  if (Array.isArray(said)) return said.map((s) => say(s, t)).join(', ')
  if (!isSaid(said)) return String(said)
  if (!said.values) return t(said.key)
  const values = Object.entries(said.values).map(([name, value]) => [name, typeof value === 'number' ? value : say(value, t)] as const)
  return t(said.key, Object.fromEntries(values))
}

/** The same text in English: for messages that leave the interface, and for tests. */
export function english(said: SaidValue): string {
  return say(said, (key, params) => (ENGLISH[key] ?? key).replace(/\{(\w+)\}/g, (hole, name) => String(params?.[name] ?? hole)))
}

/** A phrase standing alone as a line of its own. */
export function asLine(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1)
}

/** `loft_between` → "loft between": what to call something the Studio has no words for yet. */
export function plainWords(id: string): string {
  return id.replace(/[_-]+/g, ' ').trim() || id
}

/** The first of these keys the Studio has words for, or the id read as words. */
function wordsFor(id: string, ...keys: string[]): SaidValue {
  const key = keys.find((k) => ENGLISH[k] !== undefined)
  return key ? { key } : plainWords(id)
}

export const typeWords = (type: string): SaidValue => wordsFor(type, `graph.type.${type}`)
/** One of the words a setting chooses from. */
export const choiceWords = (kind: string, choice: string): SaidValue => wordsFor(choice, `graph.choice.${kind}.${choice}`)
export const kindWords = (kind: string): SaidValue => wordsFor(kind, `graph.kind.${kind}`)
export const socketWords = (type: string, socket: string): SaidValue =>
  wordsFor(socket, `graph.socket.${type}.${socket}`, `graph.socket.${socket}`)
/** A setting may be called differently on one type: the `height` of a stack is the gap between its outlines. */
export const paramWords = (type: string, param: string): SaidValue =>
  wordsFor(param, `graph.param.${type}.${param}`, `graph.param.${param}`)

/** A problem as it reads right under the setting it is about: without the setting's name. */
export function besideSetting(said: Said, t: Translate): string {
  if (said.key !== 'graph.issue.at') return say(said, t)
  const { where, problem } = said.values as { where: SaidValue; problem: SaidValue }
  const place = isSaid(where) && where.key === 'graph.issue.inside' ? where.values?.place : undefined
  return asLine(place === undefined ? say(problem, t) : say({ key: said.key, values: { where: place, problem } }, t))
}
