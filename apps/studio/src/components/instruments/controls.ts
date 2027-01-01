import type { Playable } from './contacts'
import type { Pack, Selection, Vector } from './inspection'

export type Fingering = {
  number: number
  control: Playable
} & (
  | { state: 'open' | 'closed' }
  | { state: 'partial'; area: number }
  | { state: 'pressed' | 'released'; path: number; mm: number; end: Vector }
)

export type ControlGuide =
  | { kind: 'holes'; stops: Fingering[] }
  | { kind: 'valves'; stops: Fingering[]; extra: number }
  | { kind: 'slide' | 'field'; part: string; start: Vector; end: Vector; limit: Vector
      mm: number; sweep?: { end: Vector; mm: number; ms: number } }

function along(origin: Vector, direction: Vector, mm: number): Vector {
  return [origin[0]+direction[0]*mm, origin[1]+direction[1]*mm, origin[2]+direction[2]*mm]
}

function mask(value: number, count: number) {
  return count > 0 && count <= 30 && Number.isInteger(value) && value >= 0 && value < 2**count
}

// Follow the centreline of the two returns, including the connection on
// each side of the valve. A folded branch has two further straight runs.
function branchLength(parts: Pack['parts'], n: number) {
  const valve = parts.get('valve_'+n)
  const loop = parts.get('branch_'+n)
  if (valve?.slug !== 'brass-valve' || !loop) return
  const { reach } = valve.parameters
  const { leg, radius, offset, run } = loop.parameters
  if (typeof reach !== 'number' || typeof leg !== 'number' || typeof radius !== 'number') return
  if (loop.slug === 'tuning-loop') return 2*(reach+leg) + Math.PI*radius
  if (loop.slug === 'folded-loop' && typeof offset === 'number' && typeof run === 'number') {
    return 2*(reach+leg+run) + Math.PI*(offset+2*radius)
  }
}

function valves(pack: Pack, value: number): ControlGuide | undefined {
  const buttons = pack.playables.filter(p => p.role === 'valve')
  if (!mask(value,buttons.length)) return
  const stops: Fingering[] = []
  let extra = 0
  for (const control of buttons) {
    // Trumpet and horn enumerate their buttons in reverse playing order.
    const n = Number(/^touch_(\d+)$/.exec(control.node)?.[1])
    const path = branchLength(pack.parts,n)
    if (!(n > 0 && n <= buttons.length) || stops[n-1] || !control.travel ||
        path === undefined || !Number.isFinite(path) || path <= 0) return
    const pressed = (value & (1 << (n-1))) !== 0
    const mm = pressed ? control.travel.depth : 0
    if (pressed) extra += path
    stops[n-1] = { number:n, control, state:pressed ? 'pressed' : 'released', path, mm,
      end:along(control.origin,control.travel.direction,mm) }
  }
  return { kind:'valves', stops, extra }
}

function holes(pack: Pack, c: Record<string, number>): ControlGuide | undefined {
  const vents = pack.playables.filter(p => p.role === 'tone_hole')
  if (!mask(c.holes,vents.length)) return
  const vessel = pack.inspection.instrument.slug === 'ocarina'
  const top = vessel ? vents.filter(p => p.component === 'top').length : 0
  // A vessel's shade would represent conductance, not area. The current
  // ocarina has only binary fingerings. Do not interpret a new shade as area.
  if (vessel && (c.shade_hole !== 0 || c.shade !== 0)) return
  const partial = vessel ? 0 : c.vent
  if (!Number.isInteger(partial) || partial < 0 || partial > vents.length) return
  const stops: Fingering[] = []
  for (const control of vents) {
    // A hole in a woodwind may be played by a separate pad. On the ocarina
    // the two faces number their own openings independently, top first.
    const n = vessel
      ? Number(/^hole_(\d+)$/.exec(control.id)?.[1]) +
        (control.component === 'top' ? 0 : control.component === 'back' ? top : NaN)
      : Number(/^(?:chanter_)?hole_(\d+)$/.exec(control.component)?.[1])
    if (!(n > 0 && n <= vents.length) || stops[n-1]) return
    const open = (c.holes & (1 << (n-1))) !== 0
    if (n === partial) {
      if (!open || !(c.opening > 0 && c.opening < 1)) return
      stops[n-1] = { number:n, control, state:'partial', area:c.opening }
    } else {
      stops[n-1] = { number:n, control, state:open ? 'open' : 'closed' }
    }
  }
  return { kind:'holes', stops }
}

/** Recover the physical controls for the selected note. Coordinates here
 * use the twin's Z-up millimetres. The exported geometry stays at rest. */
export function controlGuide(pack: Pack, port: number, settings: URLSearchParams): ControlGuide | undefined {
  const { instrument, positions } = pack.inspection
  const c = positions[port].controls
  if (instrument.slug === 'theremin') {
    const rod = pack.playables.find(p => p.role === 'aerial' && p.id === 'pitch')
    if (!rod || !(c.distance_mm > 0)) return
    const at = (mm: number) => along(rod.origin,rod.normal,mm)
    const maximum = Math.max(...positions.map(p => p.controls.distance_mm))
    // Use a stable frame for every note, even after a near-to-far change.
    const guide: ControlGuide = { kind:'field', part:rod.node, start:rod.origin, mm:c.distance_mm,
      end:at(c.distance_mm), limit:at(maximum) }
    const to = settings.get('to')
    const ms = Number(settings.get('sweep'))
    if (to !== null && /^(0|[1-9]\d*)$/.test(to) && Number(to) !== port &&
        Number.isInteger(ms) && ms >= 100 && ms <= 2400) {
      const mm = positions[Number(to)]?.controls.distance_mm
      if (mm > 0) guide.sweep = { mm, ms, end:at(mm) }
    }
    return guide
  }
  if (instrument.slug === 'trombone') {
    const slide = pack.playables.find(p => p.role === 'slide' && p.node === 'slide')
    if (!slide?.travel || !(c.slide_mm >= 0 && c.slide_mm <= slide.travel.depth)) return
    const { direction, depth } = slide.travel
    return { kind:'slide', part:slide.node, start:slide.origin, mm:c.slide_mm,
      end:along(slide.origin,direction,c.slide_mm), limit:along(slide.origin,direction,depth) }
  }
  if (c.holes !== undefined && pack.playables.some(p => p.role === 'tone_hole')) return holes(pack,c)
  if (c.valves !== undefined) return valves(pack,c.valves)
}

/** An open hole need not be linked in the graph. Conversely, many holes
 * can belong to the same part. Only show an unambiguous contact. */
export function selectedStop({ guide, part, finger }: Selection) {
  if (!guide || !('stops' in guide)) return
  const matches = guide.stops.filter(s => s.control.node === part && (finger === undefined || s.number === finger))
  return matches.length === 1 ? matches[0] : undefined
}
