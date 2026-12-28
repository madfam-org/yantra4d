import { useState, useCallback } from 'react'
import { toast } from 'sonner'
import { fittingStudy, matchesStudy } from '../../lib/sampleDimensions'
import { useSample } from './useSample'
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

// Use exactly the same resolver before and after a render. The requested
// extension is not evidence that a server actually returned that format.
function downloadUrl(part: RenderPart, ext: string): string | undefined {
  const matches = (url?: string, declared?: string) => {
    if (!url) return false
    // Browser and L2 blob URLs have a declared format. Legacy blobs may
    // instead carry a #.stl marker. Server URLs include a cache buster.
    if (typeof declared === 'string' && declared) return declared.toLowerCase() === ext
    return url.split('?')[0].toLowerCase().endsWith(`.${ext}`)
  }
  if (matches(part.download_url, part.download_format)) return part.download_url
  if (matches(part.url, part.format)) return part.url
  if (ext === 'glb' && part.isGlb && !part.format && part.url?.startsWith('blob:')) return part.url
  return undefined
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
  t: (key: string, values?: Record<string, string | number>) => string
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

  const sample = useSample()
  const study = sample ? fittingStudy(projectSlug) : undefined
  const changedStudy = study !== undefined && !matchesStudy(study, mode, params)
  const handleShare = useCallback(async () => {
    if (changedStudy) {
      setShareToast(false)
      toast.error(t('sample.share_original'))
      return
    }
    const ok = await copyShareUrl()
    if (ok) {
      setShareToast(true)
      setTimeout(() => setShareToast(false), TOAST_DURATION_MS)
      toast.success(t('act.share_copied'), { duration: TOAST_DURATION_MS })
    } else {
      toast.error(t('toast.share_failed'))
    }
  }, [changedStudy, copyShareUrl, t])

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
  const saveParts = useCallback(async (from: RenderPart[], format: string): Promise<boolean> => {
    const ext = format.trim().toLowerCase()
    const display = { format: ext.toUpperCase() }
    // Check if the viewer already has files in the requested format.
    const viewerHasFormat = from.every(p => downloadUrl(p, ext))

    let downloadParts = from
    if (!viewerHasFormat) {
      setLogs(prev => prev + `\n${t('log.preparing_download', display)}`)
      try {
        downloadParts = await renderParts(mode, params, manifest as unknown as Parameters<typeof renderParts>[2], {
          project: projectSlug,
          exportFormat: ext,
          purpose: 'download',
        }) as unknown as RenderPart[]
      } catch (e) {
        setLogs(prev => prev + `\n${t("log.error")}${(e as Error).message}`)
        return false
      }
    }

    // Resolve the entire assembly before starting a download. A missing
    // format on one part must never produce a mislabeled or partial archive.
    const items = []
    for (const part of downloadParts) {
      const url = downloadUrl(part, ext)
      if (!url) break
      items.push({ url, filename: `${projectSlug}_${mode}_${part.type}.${ext}` })
    }
    if (!items.length || items.length !== downloadParts.length) {
      const reason = t('log.format_unavailable', display)
      setLogs(prev => prev + `\n${t('log.error')}${reason}`)
      toast.error(reason)
      return false
    }

    if (items.length === 1) {
      try {
        await downloadFile(items[0].url, items[0].filename)
      } catch (e) {
        setLogs(prev => prev + `\n${t("log.error")}` + (e as Error).message)
        toast.error((e as Error).message)
        return false
      }
      return true
    }
    setLogs(prev => prev + `\n${t("log.zipping")}`)
    try {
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
