import type { Assembly } from './geometry'
import type { Pack, Part, Position, Selection, Vector } from './inspection'

// The contact belongs to the assembled twin. A mated component can declare
// it on a different mesh (e.g. a vent and its pad). IDs are local to the
// declaring component, so "key" alone cannot identify one piano key.
export type Playable = {
  component: string
  node: string
  id: string
  role: string
  origin: Vector
  normal: Vector
  travel?: { direction: Vector; depth: number }
}

/** The player measures excitation from the active nut or stop toward the
 * saddle, in percent of this wire's speaking length. Keep all three axes
 * in assembly millimetres so a stopped string follows its deflected line. */
export function drivePoint(span: Position['spans'][number], contact: number): Vector {
  if (!Number.isInteger(contact) || contact < 2 || contact > 98) {
    throw new RangeError('Wire contact must be an integer from 2 to 98 percent')
  }
  return wirePoint(span,contact/100)
}

/** A graph's default pluck can sit between whole percent steps. */
export function wirePoint(span: Position['spans'][number], t: number): Vector {
  if (!(t >= 0 && t <= 1)) throw new RangeError('Point outside the speaking length')
  const [start, end] = span.ends
  return [
    start[0] + (end[0] - start[0]) * t,
    start[1] + (end[1] - start[1]) * t,
    start[2] + (end[2] - start[2]) * t,
  ]
}

function triple(value: unknown): value is Vector {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
}

export function readPlayables(raw: unknown, parts: ReadonlyMap<string, Part>): Playable[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error('Missing assembly contacts')
  const seen = new Set<string>()
  return raw.map(entry => {
    const { component, node, id, role, contact, movement } = entry ?? {}
    const { origin, normal } = contact ?? {}
    if (![component, node, id, role].every(key => typeof key === 'string' && key.length) ||
        !parts.has(node) || !parts.has(component) || !triple(origin) || !triple(normal) ||
        Math.abs(Math.hypot(...normal) - 1) > 0.0002) {
      throw new Error('Invalid assembly contact')
    }
    const key = JSON.stringify([component, id])
    if (seen.has(key)) throw new Error('Duplicate assembly contact')
    seen.add(key)
    const result: Playable = { component, node, id, role, origin, normal }
    if (movement?.mode === 'travel') {
      const { direction, depth } = movement
      if (!triple(direction) || Math.abs(Math.hypot(...direction) - 1) > 0.0002 ||
          !Number.isFinite(depth) || depth <= 0) throw new Error('Invalid control travel')
      result.travel = { direction, depth }
    }
    return result
  })
}

/** Return the selected control's rest datum in Z-up assembly mm. Aperture
 * centres can be in free space. A control does not specify the trajectory
 * of a hand, or the point where a moving actuator hits its resonator. */
export function contact(pack: Pack, selection: Selection, model: Assembly): Vector | null {
  const { port, part } = selection
  const position = pack.inspection.positions[port]
  if (!position?.related.includes(part)) return null
  const mesh = model.meshes.get(part)
  const box = mesh?.geometry.boundingBox
  if (!mesh || !box) return null
  let candidates = pack.playables.filter(t => t.node === part)
  const { channel, radius } = position.controls
  const kind = pack.parts.get(part)?.slug
  if (kind === 'harmonica-comb') {
    // Blow and draw on the same chamber share the exact inlet.
    candidates = candidates.filter(t => t.id === 'hole_' + String(channel).padStart(2, '0'))
  } else if (kind === 'gong-plate') {
    // The two gestures in the pinned graph bind to the boss and rim.
    // An unfamiliar radius must not silently pick either control.
    const id = radius === 0.017 ? 'centre' : radius === 0.902 ? 'rim' : null
    candidates = candidates.filter(t => t.id === id)
  }
  if (candidates.length !== 1) return null
  const { role, origin } = candidates[0]
  // The actual speaking endpoints already show the played stop. A fret
  // reference at the middle of the board would point to another string.
  if (role === 'string' || role === 'fret') return null
  // Test the oriented part bounds, before any display rotation. The twin
  // rounds assembly coordinates to 0.0001 mm, the GLB stores float32 mm.
  const local = mesh.position.clone().fromArray(origin).applyMatrix4(mesh.matrix.clone().invert())
  return box.distanceToPoint(local) <= 0.002 ? origin : null
}
