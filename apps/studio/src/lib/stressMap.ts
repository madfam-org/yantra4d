/**
 * The stress map: one estimated value per point of each part, painted on the
 * mesh the viewer draws.
 *
 * The API answers a value per vertex of the mesh file. The viewer does not draw
 * those vertices one for one: an STL has a corner per triangle, and a GLB
 * without normals is un-indexed when it loads (`addCreaseNormals`), so counts
 * and order differ. Both sides read the same file, though, so a drawn vertex
 * sits at exactly the position of one of the answer's points, and it is matched
 * by that position. A mesh with any unmatched vertex is not painted at all: the
 * values would belong to some other shape.
 */
import { BufferAttribute, Color, SRGBColorSpace, type BufferGeometry } from 'three'

export interface StressField {
  points: number[][]
  stresses: number[]
}

export interface StressMap {
  /** Lowest and highest value over every part, so a colour means the same on all of them. */
  min: number
  max: number
  /** By part type, as in the stage's `parts`. */
  parts: Record<string, StressField>
}

/** The artifact name in a render's URL, or null for a mesh the browser made (`blob:`). */
export function renderFileName(url: string | undefined): string | null {
  if (!url || url.startsWith('blob:')) return null
  const name = /\/static\/([^?#]+)/.exec(url)?.[1]
  return name ? decodeURIComponent(name) : null
}

interface StressResponse {
  meshes?: Array<{ mesh_file?: string; simulation?: Partial<StressField> & { min?: number; max?: number } }>
}

/** The answer to a `mesh_files` request, by part. Null unless every part has a field. */
export function stressMapFrom(body: unknown, partOfFile: Map<string, string>): StressMap | null {
  const map: StressMap = { min: Infinity, max: -Infinity, parts: {} }
  for (const { mesh_file, simulation } of (body as StressResponse | null)?.meshes ?? []) {
    const part = mesh_file === undefined ? undefined : partOfFile.get(mesh_file)
    if (!part || !simulation?.points?.length || simulation.points.length !== simulation.stresses?.length) continue
    map.parts[part] = { points: simulation.points, stresses: simulation.stresses }
    map.min = Math.min(map.min, simulation.min ?? Infinity)
    map.max = Math.max(map.max, simulation.max ?? -Infinity)
  }
  const complete = Object.keys(map.parts).length === partOfFile.size && partOfFile.size > 0
  return complete && Number.isFinite(map.min) && Number.isFinite(map.max) ? map : null
}

/** Blue (low) through green to red (high), in steps: a colour per vertex is a table lookup. */
const RAMP_STEPS = 256
let ramp: Float32Array | null = null
function colourRamp(): Float32Array {
  if (ramp) return ramp
  ramp = new Float32Array(RAMP_STEPS * 3)
  const colour = new Color()
  for (let i = 0; i < RAMP_STEPS; i++) {
    colour.setHSL((2 / 3) * (1 - i / (RAMP_STEPS - 1)), 1, 0.5, SRGBColorSpace).toArray(ramp, i * 3)
  }
  return ramp
}

const EMPTY = -1

/**
 * One colour per vertex of `geometry`, or null when the field is not this mesh's.
 * The geometry itself is not touched.
 */
export function stressColours(geometry: BufferGeometry, field: StressField, min: number, max: number): BufferAttribute | null {
  const position = geometry.getAttribute('position')
  const pointCount = field.points.length
  if (!position?.count || pointCount === 0) return null

  // An open-addressing table over the points' float32 bit patterns: a mesh has up to
  // a million corners, and a string key for each would stall the page.
  let size = 16
  while (size < pointCount * 2) size *= 2
  const mask = size - 1
  const table = new Int32Array(size).fill(EMPTY)
  const points = new Float32Array(pointCount * 3)
  for (let i = 0; i < pointCount; i++) points.set(field.points[i], i * 3)

  const probe = new Float32Array(3)
  const bits = new Int32Array(probe.buffer)
  /** The point at x, y, z, or the bitwise complement of the free slot it would take. */
  const find = (x: number, y: number, z: number): number => {
    // Adding 0 turns -0 into 0: they are equal, so they must hash alike.
    probe[0] = x + 0; probe[1] = y + 0; probe[2] = z + 0
    let slot = Math.imul(bits[0], 0x9e3779b1) ^ Math.imul(bits[1], 0x85ebca6b) ^ Math.imul(bits[2], 0xc2b2ae35)
    slot = (slot ^ (slot >>> 15)) & mask
    for (;;) {
      const at = table[slot]
      if (at === EMPTY) return ~slot
      if (points[at * 3] === probe[0] && points[at * 3 + 1] === probe[1] && points[at * 3 + 2] === probe[2]) return at
      slot = (slot + 1) & mask
    }
  }
  // A mesh with a vertex per face corner lists a point more than once, each with its
  // own value. They share one place on the model, so they share their mean.
  const total = new Float64Array(pointCount)
  const sharing = new Uint32Array(pointCount)
  for (let i = 0; i < pointCount; i++) {
    const found = find(points[i * 3], points[i * 3 + 1], points[i * 3 + 2])
    const point = found < 0 ? i : found
    if (found < 0) table[~found] = i
    total[point] += field.stresses[i]
    sharing[point] += 1
  }

  const palette = colourRamp()
  const span = max - min
  const colours = new Float32Array(position.count * 3)
  for (let v = 0; v < position.count; v++) {
    const point = find(position.getX(v), position.getY(v), position.getZ(v))
    if (point < 0) return null
    const share = span > 0 ? (total[point] / sharing[point] - min) / span : 0
    const step = Math.round(Math.min(Math.max(share, 0), 1) * (RAMP_STEPS - 1)) * 3
    colours[v * 3] = palette[step]; colours[v * 3 + 1] = palette[step + 1]; colours[v * 3 + 2] = palette[step + 2]
  }
  return new BufferAttribute(colours, 3)
}
