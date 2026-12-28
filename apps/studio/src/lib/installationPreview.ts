import manifest from '../assets/installation-previews/manifest.json'
import sheet from '../assets/installation-previews/sheet.glb?url&no-inline'
import panel from '../assets/installation-previews/panel.glb?url&no-inline'
import roller from '../assets/installation-previews/roller.glb?url&no-inline'
import plate from '../assets/installation-previews/plate.glb?url&no-inline'
import pair from '../assets/installation-previews/pair.glb?url&no-inline'
import sourceText from '../assets/installation-previews/NOTICE.md?raw'

// Keep the licence available without requesting a file with the sample URL as referrer.
const notice = 'data:text/markdown;charset=utf-8,' + encodeURIComponent(sourceText)

// Only Vite's fixed, same-origin public assets. A link cannot supply a URL.
const files = { sheet, panel, roller, plate, pair }
const bundled = new Set(Object.values(files))

export function isBundledPreview(url: string): boolean {
  return bundled.has(url)
}

export interface PreviewSelection {
  mode: string
  params: Record<string, unknown>
}

/** Show these illustrations only for their complete selection and the
 * catalogue revision used to produce them. They never become render parts. */
export function installationPreview(slug: string, pin: string | null, { mode, params }: PreviewSelection) {
  if (pin !== manifest.commonsPin) return null
  for (const name of Object.keys(files) as (keyof typeof files)[]) {
    const entry = manifest.samples[name]
    if (entry.slug !== slug || entry.mode !== mode) continue
    const dimensions = Object.entries(entry.params)
    if (dimensions.length === Object.keys(params).length && dimensions.every(([k, v]) => params[k] === v)) {
      return { url: files[name], notice }
    }
  }
  return null
}
