import React, { useState, useCallback, useMemo } from 'react'
import { Download, Loader2, Share2, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { useProject } from '../../contexts/project/ProjectProvider'
import { apiFetch } from '../../services/core/apiClient'
import { getApiBase } from '../../services/core/backendDetection'
import { hardwareRows } from '../../lib/hardwareRows'
import type { LocalizedText } from '../../lib/assemblySteps'
import AuthGate from '../auth/AuthGate'
import PresetGallery from './PresetGallery'

interface StorefrontViewProps {
    onExitStorefront?: () => void
}

export default function StorefrontView({ onExitStorefront }: StorefrontViewProps) {
    const { t, language } = useLanguage()
    const { manifest } = useManifest()
    const { params, setParams, mode, loading, progress, handleRenderAndDownloadStl, projectSlug } = useProject()

    const [activePreset, setActivePreset] = useState<string | null>(null)
    const [, setShareUrl] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const [preparing, setPreparing] = useState(false)
    const [problem, setProblem] = useState<string | null>(null)

    const project = manifest?.project ?? {} as Record<string, unknown>
    const name = (typeof project.name === 'object' ? ((project.name as Record<string, string>)?.[language] ?? (project.name as Record<string, string>)?.en) : project.name) || project.slug || ''
    const rawDescription = project.description as LocalizedText | undefined
    const description = (typeof rawDescription === 'object' ? (rawDescription?.[language] ?? rawDescription?.en) : rawDescription) || ''
    const tags = project.tags as string[] | undefined
    const thumbnail = typeof project.thumbnail === 'string' && project.thumbnail.length > 0 ? project.thumbnail : null
    const presets = manifest?.presets ?? []
    // The first parameter group is the one a cartridge leads with (a device
    // cartridge's envelope); its parameters head each preset card's summary.
    const parameterGroups = ((manifest as Record<string, unknown>)?.parameter_groups as Array<Record<string, unknown>> | undefined) ?? []
    const firstGroupId = typeof parameterGroups[0]?.id === 'string' ? (parameterGroups[0].id as string) : null
    const summaryKeys = firstGroupId
        ? (((manifest as Record<string, unknown>)?.parameters as Array<Record<string, unknown>> | undefined) ?? [])
            .filter(param => param.group === firstGroupId && typeof param.id === 'string')
            .map(param => param.id as string)
        : []
    const bom = useMemo(() => hardwareRows(manifest, params ?? {}), [manifest, params])
    const modes = manifest?.modes ?? []
    const firstMode = modes[0]?.id ?? ''
    const currentMode = modes.find(m => m.id === mode) as { parts?: string[] } | undefined
    const isZip = (currentMode?.parts?.length ?? 0) > 1

    // Apply a preset's values to params
    const handleSelectPreset = useCallback((preset: Record<string, unknown>) => {
        setActivePreset(preset.id as string)
        setProblem(null)
        setParams((prev: Record<string, unknown>) => ({ ...prev, ...(preset.values as Record<string, unknown>) }))
    }, [setParams])

    // This page has no viewer and no Generate button: one press makes the file and saves it.
    const handleDownload = useCallback(async () => {
        setProblem(null)
        setPreparing(true)
        try {
            setProblem(await handleRenderAndDownloadStl())
        } finally {
            setPreparing(false)
        }
    }, [handleRenderAndDownloadStl])

    // Fetch and copy share URL for the active preset
    const handleShare = useCallback(async () => {
        if (!activePreset || !projectSlug) return
        try {
            const res = await apiFetch(`${getApiBase()}/api/projects/${projectSlug}/share/${activePreset}`)
            const data = await res.json()
            // An error answer has no link: never copy "undefined".
            if (!data.share_url) throw new Error('No share link in the answer')
            setShareUrl(data.share_url)
            await navigator.clipboard.writeText(data.share_url)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            // Fallback: copy current URL
            await navigator.clipboard.writeText(window.location.href)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        }
    }, [activePreset, projectSlug])

    return (
        <div className="flex flex-col min-h-dvh bg-background" data-testid="storefront-view">
            {/* Header */}
            <header className="border-b border-border bg-card px-4 py-4 sm:px-6 sm:py-6">
                <div className="flex items-start justify-between gap-4 max-w-4xl mx-auto">
                    {thumbnail && (
                        <img
                            src={thumbnail}
                            alt={name}
                            data-testid="storefront-thumbnail"
                            className="w-24 h-24 sm:w-32 sm:h-32 rounded-lg object-cover bg-muted shrink-0"
                            loading="eager"
                        />
                    )}
                    <div className="min-w-0 flex-1">
                        <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight" data-testid="storefront-title">
                            {name}
                        </h1>
                        {description && (
                            <p className="text-sm sm:text-base text-muted-foreground mt-1">{description}</p>
                        )}
                        {tags && tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {tags.map((tag: string) => (
                                    <span key={tag} className="text-xs bg-muted px-2 py-0.5 rounded-full text-muted-foreground">#{tag}</span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Exit storefront (dev shortcut) */}
                    {onExitStorefront && (
                        <button
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground min-h-[44px] min-w-[44px] justify-center"
                            onClick={onExitStorefront}
                            data-testid="exit-storefront"
                            title={t('storefront.exitPreview')}
                        >
                            <ExternalLink size={14} />
                            {t('storefront.exitPreview')}
                        </button>
                    )}
                </div>
            </header>

            <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8 max-w-4xl mx-auto w-full space-y-8">
                {/* Preset Gallery */}
                {presets.length > 0 && (
                    <section>
                        <PresetGallery
                            presets={presets}
                            currentMode={firstMode}
                            onSelect={handleSelectPreset}
                            activePreset={activePreset}
                            summaryKeys={summaryKeys}
                        />
                    </section>
                )}

                {/* BOM */}
                {bom.length > 0 && (
                    <section data-testid="storefront-bom">
                        <h2 className="text-lg font-semibold mb-3">
                            {t('storefront.bom')}
                        </h2>
                        <table className="w-full text-sm border-collapse">
                            <thead>
                                <tr>
                                    <th className="text-left text-xs text-muted-foreground py-2 pr-4 border-b border-border">{t('bom.part')}</th>
                                    <th className="text-left text-xs text-muted-foreground py-2 pr-4 border-b border-border">{t('bom.qty')}</th>
                                    <th className="text-left text-xs text-muted-foreground py-2 pr-4 border-b border-border">{t('bom.supplier')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bom.map((item, i) => (
                                    <tr key={i}>
                                        <td className="py-2 pr-4 border-b border-border/50">{(typeof item.label === 'object' ? (item.label?.[language] ?? item.label?.en) : item.label) || item.id}</td>
                                        <td className="py-2 pr-4 border-b border-border/50">{item.quantity}</td>
                                        <td className="py-2 pr-4 border-b border-border/50">
                                            {(item.url ?? item.supplier_url)
                                                ? <a href={(item.url ?? item.supplier_url) as string} target="_blank" rel="noopener noreferrer">
                                                    {(item.supplier as string) || t('bom.buy')}
                                                </a>
                                                : ((item.supplier as string) || '—')}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                )}

                {/* CTAs */}
                <section className="flex flex-col sm:flex-row gap-3">
                    <AuthGate
                        action="download_stl"
                        fallback={
                            <Button disabled className="gap-2 min-h-[44px]">
                                <Download size={16} aria-hidden="true" />
                                {t('auth.sign_in_to_download')}
                            </Button>
                        }
                    >
                        <Button
                            onClick={handleDownload}
                            disabled={preparing}
                            className="gap-2 min-h-[44px] tabular-nums"
                            data-testid="storefront-download"
                        >
                            {preparing
                                ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                : <Download size={16} aria-hidden="true" />}
                            {preparing
                                ? `${t('storefront.preparing')}${loading ? ` ${Math.round(progress)}%` : ''}`
                                : `${t('storefront.downloadStl')}${isZip ? ' (ZIP)' : ''}`}
                        </Button>
                    </AuthGate>

                    {activePreset && (
                        <Button
                            variant="outline"
                            onClick={handleShare}
                            className="gap-2 min-h-[44px]"
                            data-testid="storefront-share"
                        >
                            <Share2 size={16} />
                            {copied
                                ? t('storefront.copied')
                                : t('storefront.share')}
                        </Button>
                    )}
                </section>
                {problem && (
                    <p role="alert" className="text-sm text-destructive max-w-prose" data-testid="storefront-problem">{problem}</p>
                )}
            </main>
        </div>
    )
}
