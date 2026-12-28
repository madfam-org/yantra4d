import previews from '../assets/installation-previews/manifest.json'

/** A temporary example is a complete numeric point, never a diff against a
 * preset or the visitor's draft. Keep it on the bare project route. Older
 * versions of Studio won't apply it as a normal ?p= share. */
interface SampleManifest {
  project: { slug: string }
  modes: { id: string }[]
  parameters: { id: string; type: string; min?: number; max?: number; step?: unknown }[]
}

export type Dimensions = Record<string, number>

const MAX_PAYLOAD = 2048

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function accepts(manifest: SampleManifest, values: unknown): values is Dimensions {
  const { modes, parameters } = manifest
  if (!record(values) || modes.length !== 1 || !modes[0].id || !parameters.length) return false
  if (Object.keys(values).length !== parameters.length || new Set(parameters.map(p => p.id)).size !== parameters.length) return false

  // Only the two reviewed public designs and their complete input sets.
  // A writable fork may offer persistent source edits and a different render policy.
  const supported = Object.values(previews.samples).some(entry =>
    entry.slug === manifest.project.slug && entry.mode === modes[0].id &&
    Object.keys(entry.params).length === parameters.length &&
    parameters.every(({ id }) => Object.prototype.hasOwnProperty.call(entry.params, id)))
  if (!supported) return false

  return parameters.every(({ id, type, min, max, step }) => {
    if (type !== 'slider' || !Object.prototype.hasOwnProperty.call(values, id) || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(id)) return false
    const value = values[id]
    if (typeof value !== 'number' || typeof min !== 'number' || typeof max !== 'number' || typeof step !== 'number') return false
    if (![min, max, value, step].every(Number.isFinite) || step <= 0 || value < min || value > max) return false
    // Fractional millimetre steps need a little room for binary rounding.
    const steps = (value - min) / step
    return Math.abs(steps - Math.round(steps)) < 1e-7
  })
}

export function samplePath(manifest: SampleManifest, params: unknown): string | null {
  const { slug } = manifest.project
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug) || !accepts(manifest, params)) return null
  const encoded = btoa(JSON.stringify({ v: 1, slug, params }))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return encoded.length <= MAX_PAYLOAD ? '/project/' + slug + '?sample=' + encoded : null
}

/** undefined is a normal project. null is an invalid example that must never
 * mount the regular project, even while its manifest is being fetched. */
export function readSample(manifest: SampleManifest, pathname: string, search: string): Dimensions | null | undefined {
  const query = new URLSearchParams(search)
  if (!query.has('sample')) return undefined
  const encoded = query.get('sample')
  if (query.size !== 1 || !encoded || encoded.length > MAX_PAYLOAD || !/^[a-zA-Z0-9_-]+$/.test(encoded)) return null
  if (pathname !== '/project/' + manifest.project.slug) return null
  try {
    const payload: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')))
    if (!record(payload) || Object.keys(payload).length !== 3 || payload.v !== 1 || payload.slug !== manifest.project.slug) return null
    return accepts(manifest, payload.params) ? payload.params : null
  } catch {
    return null
  }
}
