import type { Box3 } from 'three'
import { wirePoint } from './contacts'
import { controlGuide } from './controls'
import type { Inspection, Pack, Position, Selection, Vector } from './inspection'
import coordinates from './playing.json'

type Membrane = { radius: number; directional: boolean }
type Shell = { length: number; profile: number[][]; grip?: number }
type PlayingMap = {
  sound: string
  actuator: string
  hardness: number
  sustain: boolean
  declaresMute?: boolean
  fit: boolean
  course?: number
  surfaces?: Record<string, Membrane | Shell>
}
const items: Record<string,PlayingMap> = coordinates.items
export const playingCredit = coordinates.notice.match(/^Copyright.*$/m)?.[0]

// Derived from the MIT-licensed sound-hyperobjects graphs. Their full notice
// accompanies the coordinates. Never mix strike rules across graph revisions.
export function playingMap(data: Inspection) {
  const row = items[data.instrument.slug]
  if (data.sounds === coordinates.revision && row?.sound === data.instrument.sound) return row
}

export type Strike = { part: string; mm: number } & (
  | { kind: 'bar'; fraction: number }
  | { kind: 'film'; angle?: number }
  | { kind: 'shell'; radius: number; z: number; limited: boolean }
  | { kind: 'range'; max: number }
)

/** The shell coordinate runs along a folded mid-surface, including the
 * dome but excluding an open eye. The player bounds it by the mallet size. */
function shellStrike(part: string, shell: Shell, fraction: number, hardness: number,
                     mallet: number, effort: string | null): Strike {
  const { grip, length, profile } = shell
  const requested = fraction*length
  function distance(velocity: number) {
    if (!grip) return requested
    const hard = Math.max(0,Math.min(1,hardness + (velocity-0.62)*0.23 - mallet*0.125))
    return Math.max(requested,grip+(9-7*hard)*0.5)
  }
  // Without a player-supplied effort the two services can choose different
  // defaults. Report bounds instead of drawing a particular contact circle.
  const mm = distance(effort ? Number(effort)/100 : 1)
  if (!effort && mm !== distance(0.01)) return { kind:'range', part, mm, max:distance(0.01) }
  const station = mm/length*(profile.length-1)
  const i = Math.floor(station)
  const t = station-i
  const [r0,z0] = profile[i], [r1,z1] = profile[i+1]
  return { kind:'shell', part, mm, limited:mm > requested,
    radius:r0+(r1-r0)*t, z:z0+(z1-z0)*t }
}

/** Compute in acoustic coordinates, independent of WebGL or the current
 * camera. Only resonators driven by this position can have a strike. */
export function strikes(pack: Pack, position: Position, settings: URLSearchParams): Strike[] {
  const map = playingMap(pack.inspection)
  const percent = Number(settings.get('contact'))
  if (!map || !Number.isInteger(percent) || percent < 2 || percent > 98 || position.controls.shake) return []
  const fraction = percent/100
  const result: Strike[] = []
  for (const part of position.resonators) {
    const item = pack.parts.get(part)
    const surface = map.surfaces?.[part]
    if (item?.slug === 'tuned-bar') {
      result.push({ kind:'bar', part, fraction, mm:fraction*item.mm[1] })
    } else if (surface && 'radius' in surface) {
      // The eccentric bass load defines an angular datum. For a concentric
      // load the graph's arbitrary zero is not a physical direction.
      const { angle_rad, bass_angle_rad } = position.controls
      const angle = surface.directional ? bass_angle_rad ?? angle_rad : undefined
      result.push({ kind:'film', part, mm:fraction*surface.radius, angle })
    } else if (surface) {
      const hard = settings.has('hardness') ? Number(settings.get('hardness'))/100 : map.hardness
      result.push(shellStrike(part,surface,fraction,hard,position.controls.mallet ?? 0,settings.get('effort')))
    }
  }
  return result
}

type Mark =
  | { kind: 'line'; from: Vector; to: Vector }
  | { kind: 'circle'; radius: number; z: number }
  | { kind: 'point'; at: Vector }

/** Local Z is the shaft of revolution, or the normal of the playing face.
 * Never infer a centre from the bounds of an asymmetrically faceted rim. */
export function mark(strike: Strike, bounds: Box3): Mark | null {
  const { min,max } = bounds
  switch (strike.kind) {
    case 'bar': {
      const y = min.y+(max.y-min.y)*strike.fraction
      return { kind:'line', from:[min.x,y,max.z], to:[max.x,y,max.z] }
    }
    case 'film':
      if (strike.angle !== undefined) return { kind:'point',
        at:[strike.mm*Math.cos(strike.angle),strike.mm*Math.sin(strike.angle),max.z] }
      return { kind:'circle', radius:strike.mm, z:max.z }
    case 'shell':
      return { kind:'circle', radius:strike.radius, z:strike.z }
    case 'range':
      return null
  }
}

export function displaySelection(pack: Pack, selected: Selection, settings: URLSearchParams): Selection {
  const position = pack.inspection.positions[selected.port]
  if (position.spans.length) {
    const natural = settings.has('stroke') ? playingMap(pack.inspection)?.course : undefined
    const contact = settings.has('contact') ? Number(settings.get('contact')) : natural && natural*100
    return contact ? { ...selected, contact } : selected
  }
  const guide = controlGuide(pack,selected.port,settings)
  if (guide) return { ...selected, guide }
  const impacts = strikes(pack,position,settings)
  return impacts.length ? { ...selected, strikes:impacts } : selected
}

/** At the player's specified 1 m/s, 1 mm of travel takes 1 ms. Spans
 * retain the source order of the graph, including stopped strings. */
export function crossings(position: Position, contact: number | undefined, direction: string | null) {
  if (!contact || position.spans.length < 2 || (direction !== 'forward' && direction !== 'reverse')) return []
  const order = direction === 'forward' ? position.spans : [...position.spans].reverse()
  let previous: Vector | undefined, ms = 0
  return order.map(span => {
    const point = wirePoint(span,contact/100)
    if (previous) ms += Math.hypot(point[0]-previous[0],point[1]-previous[1],point[2]-previous[2])
    previous = point
    return { part:span.id, ms }
  })
}
