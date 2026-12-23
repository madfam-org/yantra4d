import { useMemo, useState } from 'react'
import { useAdminProjects } from '../../hooks/useAdminProjects'
import ProjectFlagsRow from './ProjectFlagsRow'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { RefreshCw, AlertCircle, Loader2 } from 'lucide-react'

export default function ProjectList() {
    const { projects, loading, error, refresh, patchFlags } = useAdminProjects()
    const [query, setQuery] = useState('')
    // One layout in the page, not both: with several hundred projects the
    // hidden one doubled the switches React had to mount.
    const isPhone = useMediaQuery('(max-width: 639px)')
    const shown = useMemo(() => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean)
        return projects.filter((p) => {
            const text = `${p.slug} ${p.name || ''}`.toLowerCase()
            return words.every((word) => text.includes(word))
        })
    }, [projects, query])

    if (loading) {
        return (
            <div role="status" className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-sm">Loading projects…</p>
            </div>
        )
    }

    if (error) {
        return (
            <div role="alert" className="flex flex-col items-center justify-center gap-3 py-16 text-destructive-readable">
                <AlertCircle className="h-6 w-6" />
                <p className="text-sm">Failed to load projects: {error}</p>
                <Button variant="outline" size="sm" onClick={refresh}>Retry</Button>
            </div>
        )
    }

    const demoCount = projects.filter(p => p.is_demo).length
    const hyperobjectCount = projects.filter(p => p.is_hyperobject).length
    const unlistedCount = projects.filter(p => p.unlisted).length

    return (
        <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex items-center justify-between">
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                        {demoCount} demo
                    </Badge>
                    <Badge variant="outline">
                        {hyperobjectCount} hyperobject
                    </Badge>
                    {unlistedCount > 0 && (
                        <Badge variant="outline">
                            {unlistedCount} unlisted
                        </Badge>
                    )}
                    <Badge variant="secondary">{projects.length} total</Badge>
                </div>
                <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]" onClick={refresh} title="Refresh">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Refresh</span>
                </Button>
            </div>

            <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or slug"
                aria-label="Search projects"
                className="block min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-base sm:max-w-sm sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />

            {shown.length === 0 && (
                <p role="status" className="py-12 text-center text-sm text-muted-foreground">
                    {query ? `No project matches “${query}”.` : 'No projects yet.'}
                </p>
            )}

            {isPhone && shown.length > 0 && (
                <ul className="space-y-3">
                    {shown.map((project) => (
                        <ProjectFlagsRow key={project.slug} project={project} patchFlags={patchFlags} layout="card" />
                    ))}
                </ul>
            )}

            {!isPhone && shown.length > 0 && (
            <div className="rounded-lg border border-border overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                    <thead>
                        <tr className="border-b border-border bg-muted/50">
                            <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">Project</th>
                            <th className="px-4 py-2.5 text-center text-xs font-semibold text-muted-foreground">Demo</th>
                            <th className="px-4 py-2.5 text-center text-xs font-semibold text-muted-foreground">Hyperobject</th>
                            <th className="px-4 py-2.5 text-center text-xs font-semibold text-muted-foreground">Unlisted</th>
                            <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted-foreground">Modes</th>
                            <th className="px-4 py-2.5 text-right text-xs font-semibold text-muted-foreground">Params</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map((project, i) => (
                            <ProjectFlagsRow
                                key={project.slug}
                                project={project}
                                patchFlags={patchFlags}
                                isLast={i === shown.length - 1}
                            />
                        ))}
                    </tbody>
                </table>
            </div>
            )}

            <p className="text-xs text-muted-foreground leading-relaxed">
                <strong className="text-foreground">Demo</strong> projects appear in the landing page gallery and studio quick-start.{' '}
                <strong className="text-foreground">Hyperobject</strong> projects expose CDG interfaces for parametric composition.{' '}
                <strong className="text-foreground">Unlisted</strong> projects are hidden from public listings but accessible via direct URL.
            </p>
        </div>
    )
}
