import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { downloadFile, downloadZip } from '../../lib/downloadUtils'
import { verify } from '../../services/engine/verifyService'
import { renderParts } from '../../services/engine/renderService'
import type { GenerateOptions, GenerateOutcome } from '../render/useRender'

const TOAST_DURATION_MS = 2000

interface RenderPart {
  type: string
  url?: string
  download_url?: string
  isGlb?: boolean
  blob?: Blob
  /**
   * The geometry format this part's `url`/`blob` hold, when the URL cannot say
   * so itself. Set by the browser (WASM) kernel and by the L2 cache restore,
   * whose `blob:` URLs carry no extension. Absent on server renders.
   */
  format?: string
  /** The format `download_url` holds, when that URL cannot say so either. */
  download_format?: string
  [key: string]: unknown
}

/**
 * Whether *part* already holds geometry in `ext`, without re-rendering.
 *
 * Three ways a part can say what it is, in order of authority:
 *
 *   1. `format` — the renderer stated it outright. The only signal a browser
 *      (WASM) render has, since a `blob:` URL never carries an extension.
 *   2. the extension on `download_url` or `url` — how a server render says it.
 *      Both may carry a `?t=` cache-buster, so compare the path only.
 *   3. `isGlb` — the viewer's own flag, meaningful for exactly one format.
 *
 * Getting this wrong is not merely a slow path: a false negative here re-renders
 * geometry the page is already displaying, and because `canBrowserEmitFormat`
 * lets an `stl` re-render be placed anywhere, that redundant render can land on
 * the server queue. See the note in `renderService`'s `renderWasm`.
 */
function partHasFormat(part: RenderPart, ext: string): boolean {
  if (declaredFormat(part.download_format) === ext && part.download_url) return true
  if (declaredFormat(part.format) === ext && part.url) return true
  const bare = (u?: string) => (u || '').split('?')[0].toLowerCase()
  if (bare(part.download_url).endsWith(`.${ext}`)) return true
  if (bare(part.url).endsWith(`.${ext}`)) return true
  return ext === 'glb' && !!part.isGlb
}

/** A declared format, normalised, or null when the part declares none. */
function declaredFormat(value: unknown): string | null {
  return typeof value === 'string' && value ? value.toLowerCase() : null
}

interface Manifest {
  modes: Array<{ id: string; parts: string[]; [key: string]: unknown }>
  parts: Array<{ id: string; render_mode: number; [key: string]: unknown }>
  [key: string]: unknown
}

interface UseProjectActionsOptions {
  parts: RenderPart[]
  mode: string
  projectSlug: string
  t: (key: string) => string
  setLogs: (updater: (prev: string) => string) => void
  getDefaultParams: () => Record<string, unknown>
  getDefaultColors: () => Record<string, string>
  setParams: (valueOrUpdater: Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>)) => void
  setColors: (colors: Record<string, string>) => void
  /** The looks the visitor chose; emptied, every part goes back to its default. */
  setLooks: (looks: Record<string, never>) => void
  setWireframe: (val: boolean) => void
  copyShareUrl: () => Promise<boolean>
  exportFormat?: string
  handleGenerate: (forceRender?: boolean, overridePayload?: Record<string, unknown> | null, options?: GenerateOptions) => Promise<GenerateOutcome | undefined>
  handleExportImage: (view: string) => void
  handleExportAllViews: () => Promise<void>
  params: Record<string, unknown>
  manifest: Manifest
}

interface UseProjectActionsResult {
  shareToast: boolean
  handleShare: () => Promise<void>
  handleVerify: () => Promise<void>
  handleDownloadStl: () => Promise<void>
  /**
   * Render the settings selected now if need be, then save them as STL: for a
   * page without a Generate button. Resolves to what to tell the visitor when
   * there is no file, and to null when there is one or nothing to add.
   */
  handleRenderAndDownloadStl: () => Promise<string | null>
  handleReset: () => void
  handleExportImage: (view: string) => void
  handleExportAllViews: () => Promise<void>
}

/**
 * High-level user actions that operate on current render state:
 * verify, download STL, reset params, share URL, and image export.
 */
export function useProjectActions({
  parts, mode, projectSlug, t,
  setLogs, getDefaultParams, getDefaultColors,
  setParams, setColors, setLooks, setWireframe,
  copyShareUrl, exportFormat, handleGenerate,
  handleExportImage: exportImage,
  handleExportAllViews: exportAllViews,
  params, manifest,
}: UseProjectActionsOptions): UseProjectActionsResult {
  const [shareToast, setShareToast] = useState(false)

  const handleShare = useCallback(async () => {
    const ok = await copyShareUrl()
    if (ok) {
      setShareToast(true)
      setTimeout(() => setShareToast(false), TOAST_DURATION_MS)
      toast.success(t('act.share_copied'), { duration: TOAST_DURATION_MS })
    } else {
      toast.error(t('toast.share_failed'))
    }
  }, [copyShareUrl, t])

  const handleVerify = useCallback(async () => {
    setLogs(prev => prev + `\n${t("log.verify")}`)
    try {
      const res = await verify(parts as Array<{ type: string; url: string }>, mode, projectSlug)
      setLogs(prev => prev + "\n\n--- VERIFICATION REPORT ---\n" + res.output)
      if (res.passed) setLogs(prev => prev + `\n${t("log.pass")}`)
      else setLogs(prev => prev + `\n${t("log.fail")}`)
      if (res.source === 'client') {
        setLogs(prev => prev + '\n(Verified in browser — upgrade to Pro for full server-side analysis)')
      }
    } catch (e) {
      setLogs(prev => prev + `\n${t("log.error")}` + (e as Error).message)
    }
  }, [parts, mode, projectSlug, t, setLogs])

  /** Save `from` as files in `ext`. False when that failed; the log says why. */
  const saveParts = useCallback(async (from: RenderPart[], ext: string): Promise<boolean> => {
    // Check if the viewer already has files in the requested format.
    const viewerHasFormat = from.every(p => partHasFormat(p, ext))

    let downloadParts = from
    if (!viewerHasFormat) {
      setLogs(prev => prev + `\nRendering ${ext.toUpperCase()} for download...`)
      try {
        downloadParts = await renderParts(mode, params, manifest as unknown as Parameters<typeof renderParts>[2], {
          project: projectSlug,
          exportFormat: ext,
        }) as unknown as RenderPart[]
      } catch (e) {
        setLogs(prev => prev + `\n${t("log.error")}${(e as Error).message}`)
        return false
      }
    }

    // Pick the URL whose extension matches the requested format
    const pickUrl = (part: RenderPart): string => {
      const dlUrl = part.download_url || ''
      const viewUrl = part.url || ''
      if (dlUrl.split('?')[0].endsWith(`.${ext}`)) return dlUrl
      if (viewUrl.split('?')[0].endsWith(`.${ext}`)) return viewUrl
      if (ext === 'glb' && part.isGlb) return viewUrl
      // A blob-backed part states its format on the part, not in the URL: a
      // browser render (`format`, bytes in `url`) or an L2 cache restore, which
      // may also carry a separate download blob (`download_format`).
      if (declaredFormat(part.download_format) === ext && dlUrl) return dlUrl
      if (declaredFormat(part.format) === ext && viewUrl) return viewUrl
      return dlUrl || viewUrl
    }

    if (downloadParts.length === 1) {
      const part = downloadParts[0]
      try {
        await downloadFile(pickUrl(part), `${projectSlug}_${mode}_${part.type}.${ext}`)
      } catch (e) {
        setLogs(prev => prev + `\n${t("log.error")}` + (e as Error).message)
        toast.error((e as Error).message)
        return false
      }
      return true
    }
    setLogs(prev => prev + `\n${t("log.zipping")}`)
    try {
      const items = downloadParts.map(part => ({
        url: pickUrl(part),
        filename: `${projectSlug}_${mode}_${part.type}.${ext}`
      }))
      await downloadZip(items, `${projectSlug}_${mode}_all_parts.zip`)
      setLogs(prev => prev + `\n${t("log.zip_done")}`)
    } catch (e) {
      setLogs(prev => prev + `\n${t("log.error")}` + (e as Error).message)
      return false
    }
    return true
  }, [mode, projectSlug, t, setLogs, params, manifest])

  const handleDownloadStl = useCallback(async () => {
    if (parts.length === 0) return
    await saveParts(parts, exportFormat || 'stl')
  }, [parts, exportFormat, saveParts])

  const handleRenderAndDownloadStl = useCallback(async () => {
    const made = await handleGenerate(false, null, { confirmed: true, join: true })
    if (!made) return null
    if (made.parts?.length && await saveParts(made.parts, 'stl')) return null
    return made.notice ?? t('storefront.download_failed')
  }, [handleGenerate, saveParts, t])

  const handleReset = useCallback(() => {
    setParams(getDefaultParams())
    setColors(getDefaultColors())
    setLooks({})
    setWireframe(false)
  }, [getDefaultParams, getDefaultColors, setParams, setColors, setLooks, setWireframe])

  return {
    shareToast,
    handleShare,
    handleVerify,
    handleDownloadStl,
    handleRenderAndDownloadStl,
    handleReset,
    handleExportImage: exportImage,
    handleExportAllViews: exportAllViews,
  }
}
