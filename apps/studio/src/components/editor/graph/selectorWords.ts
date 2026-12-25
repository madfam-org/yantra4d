/** Which edges or faces, in words. The engine's own selectors are CadQuery's: `|Z`, `>X`, `|Y and <X`. */
import type { Translate } from '../../../lib/graph/graphWords'

type Choices = Record<string, string>

/** The ones offered by name; any other is typed as the engine writes it. */
const EDGES: Choices = {
  '': 'graph.edges.all', '|Z': 'graph.edges.upright', '>Z': 'graph.edges.top', '<Z': 'graph.edges.bottom',
  '|X': '', '|Y': '', '%CIRCLE': 'graph.edges.round', '%LINE': 'graph.edges.straight',
}
const FACES: Choices = { '': 'graph.faces.all', '>Z': 'graph.faces.top', '<Z': 'graph.faces.bottom', '>X': '', '<X': '', '>Y': '', '<Y': '' }
/** One face to open or to drill into: "every face" is not a choice there. */
const FACE: Choices = { '>Z': 'graph.face.top', '<Z': 'graph.face.bottom', '>X': '', '<X': '', '>Y': '', '<Y': '' }

const TERMS: Record<string, string> = {
  '|': 'graph.pick.along', '>': 'graph.pick.high', '<': 'graph.pick.low', '#': 'graph.pick.across',
}
/** A face is chosen by where it looks, an edge by where it runs. */
const FACE_TERMS: Record<string, string> = { ...TERMS, '|': 'graph.pick.facing', '#': 'graph.pick.facing_across' }
const TOKEN = /\s*(?:([|<>#])([XYZxyz])|%(circle|line)|(and|or|not)\b|([()]))/giy

export function selectorChoices(param: string): string[] {
  return Object.keys(choicesOf(param))
}

const choicesOf = (param: string): Choices => (param === 'face' ? FACE : param === 'faces' ? FACES : EDGES)

/** The selector in words, or as written when it holds something that has none. */
export function saySelector(param: string, selector: string, t: Translate): string {
  const known = choicesOf(param)[selector.toUpperCase()]
  if (known) return t(known)
  const words: string[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < selector.trimEnd().length) {
    const found = TOKEN.exec(selector)
    if (!found) return selector
    const [, sign, axis, curve, join, paren] = found
    if (sign) words.push(t((param === 'edges' ? TERMS : FACE_TERMS)[sign], { axis: axis.toUpperCase() }))
    else if (curve) words.push(t(curve.toLowerCase() === 'line' ? 'graph.pick.straight' : 'graph.pick.round'))
    else if (join) words.push(join.toLowerCase() === 'not' ? t('graph.pick.not') : t(`graph.say.${join.toLowerCase()}`))
    else words.push(paren)
  }
  const said = words.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')')
  return t(param === 'edges' ? 'graph.edges.which' : 'graph.faces.which', { which: said })
}
