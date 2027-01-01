import JSZip from 'jszip'
import catalog from './catalog.json'
import { readPlayables, type Playable } from './contacts'
import { readSurfaces, type Surface } from './surfaces'
import type { Strike } from './playing'
import type { ControlGuide } from './controls'

export type Vector = [number, number, number]
export const axes = ['x','y','z'] as const
export type Label = { en: string; es?: string; [lang: string]: string | undefined }
export type Model = (typeof catalog.items)[number]
export type Part = {
  id: string
  label: Label
  type: 'cartridge' | 'standard'
  slug: string
  mode: string | null
  source: string
  parameters: Record<string, string | number | boolean>
  mm: Vector
  center: Vector
  triangles: number
  area_mm2: number
  volume_mm3: number
}
export type Position = {
  label: Label
  primary: string
  related: string[]
  resonators: string[]
  spans: { id: string; ends: [Vector, Vector]; mm: number }[]
  controls: Record<string, number>
}
export type Inspection = {
  instrument: Model
  status: 'unmeasured'
  units: 'mm'
  graph: string
  source: string
  spec: string
  sounds: string
  positions: Position[]
  parts: Part[]
}
export type Pack = {
  inspection: Inspection
  playables: Playable[]
  surfaces: Map<string, Surface>
  model: ArrayBuffer
  warnings: string[]
  parts: Map<string, Part>
  bill: Blob
  archive: Blob
}
export type Visibility = 'whole' | 'related' | 'part'
export type Selection = {
  port: number
  part: string
  view: Visibility
  contact?: number
  strikes?: Strike[]
  guide?: ControlGuide
  finger?: number
}

export const models: Model[] = catalog.items
export const text = (label: Label, lang: string) => label[lang] || label.en
export const url = (model: Model) => `/instruments/${model.slug}.zip`
const extra = (drive?: URLSearchParams) => drive?.size ? '&'+drive.toString() : ''
export const link = (model: Model, port: number, drive?: URLSearchParams) =>
  `/projects?instrument=${model.slug}&port=${port}${extra(drive)}`
export const vibes = (model: Model, port: number, drive?: URLSearchParams) =>
  `https://vibes-lab.madfam.io/?port=${port}${extra(drive)}#${model.slug}`
export const nuit = (model: Model, port: number, drive?: URLSearchParams) =>
  `https://nuit.one/practice/synesthesia?instrument=${model.slug}&port=${port}${extra(drive)}`

export function resolve(model: Model, value: string | null) {
  if (value === null || !/^\d+$/.test(value)) return model.start
  const i = Number(value)
  return i < model.positions ? i : model.start
}

export function target(data: Inspection, port: number): Selection {
  const position = data.positions[port]
  return { port, part: position.primary, view: 'whole' }
}

function requireMatch(ok: boolean) {
  if (!ok) throw new Error('Instrument verification failed')
}

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

export async function unpack(row: Model, bytes: ArrayBuffer): Promise<Pack> {
  requireMatch(bytes.byteLength === row.bytes && (await digest(bytes)) === row.sha256)
  const archive = await JSZip.loadAsync(bytes)
  const inspection: Inspection = JSON.parse(await archive.file('inspection.json')!.async('string'))
  const cert = JSON.parse(await archive.file('PROVENANCE.json')!.async('string'))
  const { instrument, positions, parts } = inspection
  requireMatch(
    inspection.status === 'unmeasured' && inspection.units === 'mm' &&
    inspection.spec === catalog.spec && inspection.sounds === catalog.sounds &&
    instrument.slug === row.slug && instrument.program === row.program &&
    instrument.sound === row.sound && instrument.commit === row.commit &&
    cert.source.commit === row.commit && cert.source.slug === row.slug &&
    cert.preset.id === row.preset && cert.model.sha256 === row.model &&
    cert.contract === 'instrument.twin.v1' && cert.status === inspection.status &&
    positions.length === row.positions && parts.length === row.components,
  )
  const byId = new Map(parts.map(part => [part.id, part]))
  requireMatch(parts.every(p => Number.isFinite(p.area_mm2) && p.area_mm2 > 0 &&
    Number.isFinite(p.volume_mm3) && p.volume_mm3 > 0))
  requireMatch(byId.size === row.components && positions.every(p =>
    byId.has(p.primary) && p.related.includes(p.primary) &&
    p.related.every(id => byId.has(id)) && p.resonators.every(id => p.related.includes(id)) &&
    p.spans.every(span => p.resonators.includes(span.id) && span.mm > 0)))
  const [mesh, twinBytes, bill] = await Promise.all([
    archive.file(cert.model.file)!.async('arraybuffer'),
    archive.file(cert.twin.file)!.async('arraybuffer'),
    archive.file('parts.csv')!.async('blob'),
  ])
  requireMatch(mesh.byteLength === cert.model.bytes && (await digest(mesh)) === row.model &&
    (await digest(twinBytes)) === cert.twin.sha256)
  const twin = JSON.parse(new TextDecoder().decode(twinBytes))
  requireMatch(twin.units === 'mm' && twin.slug === row.slug && twin.model.sha256 === row.model &&
    twin.nodes.length === byId.size && twin.nodes.every((node: { name: string }) => byId.has(node.name)))
  const zip = new Blob([bytes], { type: 'application/zip' })
  const surfaces = await readSurfaces(archive,row,twin.nodes,byId)
  return { inspection, surfaces, playables: readPlayables(twin.playables,byId),
    parts: byId, model: mesh, warnings: cert.warnings, bill, archive: zip }
}

export async function loadPack(row: Model, signal: AbortSignal): Promise<Pack> {
  const response = await fetch(url(row), { signal, redirect: 'error', mode: 'same-origin' })
  if (!response.ok) throw new Error('Archive unavailable')
  const data = await response.arrayBuffer()
  signal.throwIfAborted()
  return unpack(row, data)
}
