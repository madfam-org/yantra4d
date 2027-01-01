import type JSZip from 'jszip'
import type { LookGrain } from '@/lib/materialLooks'
import type { Model, Part } from './inspection'

type Node = {
  name: string
  source: { type: 'standard'; key: string } | { type: 'cartridge'; slug: string; part: string }
}
type SourcePart = { id: string; color: string; look?: string; look_grain?: LookGrain }
type Manifest = { project: { slug: string; tags: string[] }; parts: SourcePart[] }

export type Surface = {
  finish: 'wood' | 'metal' | 'plain' | 'fabric'
  color?: string
  grain?: LookGrain
  accidental?: boolean
  satin?: boolean
}

// These are visual cues, never a material assignment or a change to the BOM.
// Many shared cartridges specify "wood" even on a bronze plate or a membrane.
// Resolve the illustration from the declared role and its assembled context.
function appearance(model: Model, part: Part, source: SourcePart, tags: string[], tube?: string): Surface {
  const color = source.color
  const has = (...roles: string[]) => roles.some(tag => tags.includes(tag))
  const note = part.parameters.note_number
  if (has('keyboard') && has('lever') && typeof note === 'number') {
    return { finish: 'plain', color, accidental: [1,3,6,8,10].includes(note % 12) }
  }
  if (tube && (source.id === 'button' || source.id === 'cup')) return { finish: 'metal', color, satin:true }
  if (tube && (has('brass','tone-hole') || source.id === 'head')) {
    return { finish: 'metal', color: tube }
  }
  if (has('lamellophone','snare') || has('harmonica') && has('reed')) {
    return { finish: 'metal', color, satin:true }
  }
  if (has('bronze','sensor','jingle','flue') ||
      has('tuning') && source.id !== 'peg' ||
      ['drum-stand','tail-stud','arched-stop','hat-spacer'].includes(part.slug) ||
      has('bell','gong') && has('percussion') && source.id !== 'stand' ||
      has('percussion') && ['hoop','resonator'].includes(source.id) ||
      ['pedal','pad','dial','panel','pickup'].includes(source.id)) {
    return { finish: 'metal', color }
  }
  if (source.id === 'bar' && ['vibraphone','glockenspiel','celesta'].includes(model.slug)) {
    return { finish: 'metal', satin:true }
  }
  if (has('reservoir','bellows') || source.id === 'bellows') return { finish: 'fabric', color }
  if (has('membrane','skin','leather','ocarina','hammer','wax','saddle','nut','contact','mouthpiece') ||
      source.id === 'mouthpiece' || source.id === 'tie') return { finish: 'plain', color }
  if (source.look === 'wood' || has('neck','fingerboard')) {
    return { finish: 'wood', color, grain: source.look_grain }
  }
  return { finish: source.look === 'metal' ? 'metal' : 'plain', color }
}

/** One read per cartridge, even for hundreds of copies. The archive digest has
 * already matched the catalogue. No mutable project or network lookup. */
export async function readSurfaces(
  archive: JSZip, model: Model, nodes: Node[], parts: Map<string, Part>,
): Promise<Map<string, Surface>> {
  const sources = new Map<string, Manifest>()
  const slugs = new Set([...parts.values()].filter(p => p.type === 'cartridge').map(p => p.slug))
  await Promise.all([...slugs].map(async slug => {
    const file = archive.file(`source/solid-hyperobjects/${slug}/project.json`)
    if (!file) throw new Error('Missing cartridge')
    const data: Manifest = JSON.parse(await file.async('string'))
    if (data.project.slug !== slug) throw new Error('Cartridge mismatch')
    sources.set(slug,data)
  }))
  // A shared hollow section serves woodwinds, sax and brass alike. Give the
  // connected air path its own head or bell tint, including the returns.
  const tube = model.family === 'brass' || model.slug === 'saxophone'
    ? sources.get('flared-bell')?.parts[0]?.color
    : sources.get('transverse-head')?.parts[0]?.color
  const result = new Map<string, Surface>()
  for (const { name,source } of nodes) {
    const part = parts.get(name)
    if (!part || result.has(name) || source.type !== part.type) throw new Error('Invalid part binding')
    if (source.type === 'standard') {
      if (source.key !== part.slug) throw new Error('Standard part mismatch')
      result.set(name,{ finish: 'metal' })
      continue
    }
    const manifest = sources.get(source.slug)
    const definition = manifest?.parts.find(p => p.id === source.part)
    if (!manifest || source.slug !== part.slug || !definition || !/^#[\da-f]{6}$/i.test(definition.color)) {
      throw new Error('Part finish mismatch')
    }
    result.set(name,appearance(model,part,definition,manifest.project.tags,tube))
  }
  if (result.size !== parts.size) throw new Error('Incomplete surface table')
  return result
}
