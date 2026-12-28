import previews from '../assets/installation-previews/manifest.json'

/** Keep all examples on the bare project route. A v1 point contains every
 * slider. A v2 study can only name one of two reviewed, complete presets.
 * Neither form is a diff against a visitor's draft or an ordinary ?p= link. */
type Parameter = {
  id: string; type: string; min?: number; max?: number; step?: unknown; options?: unknown
}

interface SampleManifest {
  project: { slug: string }
  modes: { id: string; parts?: string[] }[]
  parameters: Parameter[]
  presets?: { id: string; mode?: string; visible_in_modes?: string[]; values: unknown }[]
}

type Dimensions = Record<string, number>
export type SampleValues = Record<string, number | string | boolean>

const MAX_PAYLOAD = 2048
const { sheet, panel, roller, plate, pair } = previews.samples
const studies = [plate, pair]
type Study = typeof studies[number]

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onSlider({ min, max, step }: Parameter, value: unknown): boolean {
  if (typeof value !== 'number' || typeof min !== 'number' || typeof max !== 'number' || typeof step !== 'number') return false
  if (![min, max, value, step].every(Number.isFinite) || step <= 0 || value < min || value > max) return false
  // Fractional millimetre steps need a little room for binary rounding.
  const steps = (value - min) / step
  return Math.abs(steps - Math.round(steps)) < 1e-7
}

function sameKeys(parameters: Parameter[], point: Record<string, unknown>) {
  return parameters.length === Object.keys(point).length &&
    new Set(parameters.map(p => p.id)).size === parameters.length &&
    parameters.every(p => Object.prototype.hasOwnProperty.call(point, p.id))
}

function accepts({ project, modes, parameters }: SampleManifest, values: unknown): values is Dimensions {
  if (!record(values) || modes.length !== 1 || !modes[0].id || !parameters.length || !sameKeys(parameters, values)) return false
  // Keep the numeric protocol limited to the original two single-mode designs.
  const supported = [sheet, panel, roller].some(entry =>
    entry.slug === project.slug && entry.mode === modes[0].id && sameKeys(parameters, entry.params))
  return supported && parameters.every(p =>
    p.type === 'slider' && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.id) && onSlider(p, values[p.id]))
}

export function fittingStudy(slug: string) {
  return studies.find(study => study.slug === slug)
}

export function matchesStudy(study: Study, mode: string | undefined, values: unknown) {
  if (study.mode !== mode || !record(values)) return false
  const entries = Object.entries(study.params)
  return entries.length === Object.keys(values).length &&
    entries.every(([id, value]) => Object.prototype.hasOwnProperty.call(values, id) && values[id] === value)
}

/** Resolve the named preset against both the shipped illustration and the
 * loaded editor. Do not treat the URL as a source for controls or modes. */
function available({ modes, presets, parameters }: SampleManifest, study: Study) {
  if (!Array.isArray(presets)) return false
  const enabled = modes.filter(m => m.id === study.mode)
  const options = presets.filter(p => p.id === study.preset)
  if (enabled.length !== 1 || options.length !== 1) return false
  const { parts } = enabled[0]
  const { mode, values, visible_in_modes: visible } = options[0]
  if (!Array.isArray(parts) || parts.length !== 1 || parts[0] !== study.mode ||
      !Array.isArray(visible) || visible.length !== 1 || visible[0] !== study.mode ||
      !matchesStudy(study, mode, values) || !sameKeys(parameters, study.params)) return false
  const params: SampleValues = study.params
  return parameters.every(p => {
    const value = params[p.id]
    if (p.type === 'slider') return onSlider(p, value)
    if (p.type === 'checkbox') return typeof value === 'boolean'
    return p.type === 'select' && typeof value === 'string' && Array.isArray(p.options) &&
      p.options.filter(o => record(o) && o.value === value).length === 1
  })
}

function encode(payload: unknown) {
  return '?sample=' + btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function studyQuery({ slug, preset }: Study) {
  return encode({ v: 2, slug, preset })
}

export function samplePath(manifest: SampleManifest, params: unknown, mode?: string): string | null {
  const { slug } = manifest.project
  const path = '/project/' + slug
  const study = fittingStudy(slug)
  if (study) return matchesStudy(study, mode, params) && available(manifest, study) ? path + studyQuery(study) : null
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(slug) || !accepts(manifest, params)) return null
  const query = encode({ v: 1, slug, params })
  return query.length <= MAX_PAYLOAD + '?sample='.length ? path + query : null
}

/** undefined is a normal project. null is an invalid example that must never
 * mount the regular project, even while its manifest is being fetched. */
export function readSample(manifest: SampleManifest, pathname: string, search: string): SampleValues | null | undefined {
  const query = new URLSearchParams(search)
  if (!query.has('sample')) return undefined
  const encoded = query.get('sample')
  if (query.size !== 1 || !encoded || encoded.length > MAX_PAYLOAD || !/^[a-zA-Z0-9_-]+$/.test(encoded)) return null
  if (pathname !== '/project/' + manifest.project.slug) return null
  try {
    const study = fittingStudy(manifest.project.slug)
    if (study) return search === studyQuery(study) && available(manifest, study) ? { ...study.params } : null
    const payload: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')))
    if (!record(payload) || Object.keys(payload).length !== 3 || payload.v !== 1 || payload.slug !== manifest.project.slug) return null
    return accepts(manifest, payload.params) ? payload.params : null
  } catch {
    return null
  }
}
