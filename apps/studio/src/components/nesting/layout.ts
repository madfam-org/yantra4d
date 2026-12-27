import { encodeParams } from '../../hooks/project/useShareableUrl'
import fit from './fit.json'
import catalog from './figures.json'

export type Figure = (typeof catalog.figures)[number]
export type View = 'family' | 'inspect' | 'section' | 'plate'
export type Part = 'both' | 'base' | 'cap' | 'rings'
export type Choice = { view: View; selected: number; lift: number; painted: boolean; gap: number; part: Part }
export const gaps = fit.hundredths
export function variant(file: string) {
  const hash = (fit.files as Record<string, string>)[file]
  if (!hash || fit.pin !== catalog.pin || fit.source !== catalog.source) throw new Error('Stale fit study')
  return '/sets/' + catalog.slug + '/fit/' + file + '?v=' + hash.slice(0, 12)
}
export const figures = catalog.figures
export const asset = (figure: Figure, kind: 'svg' | 'glb' | 'webp') =>
  '/sets/' + catalog.slug + '/' + figure.id + '.' + kind + '?v=' + figure[kind].slice(0, 12)
export function preset(figure: Figure, gap: number, rings: boolean) {
  const id = rings ? 'rings-' + figure.diameter : figure.id
  const p = encodeParams({ diameter: figure.diameter, clearance: gap / 100, coupon: rings }, {})
  return '/project/' + catalog.slug + '/pair/' + id + '?p=' + p
}
export const source = 'https://github.com/madfam-org/solid-hyperobjects/tree/' + catalog.pin + '/' + catalog.slug

// Millimetres. The cartridge lays two open halves on the bed with a 4 mm
// gap. The cap is printed on its crown. Its local +Y becomes assembled -Y.
export function pairPose(diameter: number, plate: boolean, lift: number) {
  const offset = diameter / 2 + 2
  return {
    baseX: plate ? 0 : offset,
    capX: plate ? 0 : -offset,
    capY: plate ? 0 : diameter * 1.5 + lift,
    capTurn: plate ? 0 : Math.PI,
  }
}

const gap = 12
const width = figures.reduce((sum, f) => sum + f.diameter + gap, -gap)
export function arrangement({ view, selected, lift, part }: Choice) {
  let cursor = -width / 2
  return figures.map(({ diameter }, i) => {
    const together = view === 'family'
    const nested = view === 'section'
    const shift = part === 'base' ? 1 : part === 'cap' ? -1 : 0
    const x = together ? cursor + diameter / 2 : view === 'plate' ? shift * (diameter / 2 + 2) : 0
    cursor += diameter + gap
    return {
      visible: together || (nested ? i <= selected : i === selected),
      x, y: nested ? 1.8 * (selected - i) : 0,
      cut: nested && i !== 0,
      ...pairPose(diameter, view === 'plate', view === 'inspect' ? lift : 0),
    }
  })
}

// Lock the frame while sliding the cap. The camera can be reoriented without
// re-fitting on every pointer event. Framing includes the highest open pose.
export function framing({ view, selected, part }: Choice) {
  const d = figures[selected].diameter
  switch (view) {
    case 'family': return { width: width * 1.14, height: 163, middle: 58, pitch: 0.105 }
    case 'inspect': return { width: d * 1.55, height: d * 2.55, middle: d * 0.99, pitch: 0.22 }
    case 'section': return { width: d * 1.45, height: d * 1.88, middle: d * 0.75, pitch: 0.06 }
    case 'plate': {
      if (part === 'rings') return { width: 2.55 * d + 4, height: 1.22 * d, middle: 4, pitch: 0.86 }
      const single = part === 'base' || part === 'cap'
      return { width: (single ? 1.4 : 2.55) * d + 4, height: 1.65 * d, middle: d * (part === 'base' ? 0.36 : 0.43), pitch: 0.62 }
    }
  }
}
