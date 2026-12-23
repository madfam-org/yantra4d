import { useState, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { RefreshCw, AlertCircle, Loader2, Users, Info, Shield } from 'lucide-react'

function authHeaders() {
    const token = sessionStorage.getItem('janua_access_token')
    return token ? { Authorization: `Bearer ${token}` } : {}
}

// The tier table writes "no limit" as -1.
const limit = (n) => (n === -1 ? 'unlimited' : n)

export default function UserOverview() {
    const [tiers, setTiers] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)

    const fetchTiers = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            const res = await fetch('/api/tiers', {
                headers: { 'Content-Type': 'application/json', ...authHeaders() },
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            setTiers(await res.json())
        } catch (err) {
            setError(err.message)
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { fetchTiers() }, [fetchTiers])

    if (loading) {
        return (
            <div role="status" className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-sm">Loading tier definitions…</p>
            </div>
        )
    }

    if (error) {
        return (
            <div role="alert" className="flex flex-col items-center justify-center gap-3 py-16 text-destructive-readable">
                <AlertCircle className="h-6 w-6" />
                <p className="text-sm">Failed to load tiers: {error}</p>
                <Button variant="outline" size="sm" onClick={fetchTiers}>Retry</Button>
            </div>
        )
    }

    if (!tiers) return null

    // tiers is either an object { guest: {...}, basic: {...} } or an array
    const tierEntries = Array.isArray(tiers) ? tiers : Object.entries(tiers)

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium text-muted-foreground">Tier Definitions</span>
                </div>
                <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]" onClick={fetchTiers} title="Refresh">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Refresh</span>
                </Button>
            </div>

            {/* Tier cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(Array.isArray(tierEntries) ? tierEntries : []).map((entry) => {
                    // Handle both { name, ... } array entries and [key, value] entries
                    const [tierKey, tierData] = Array.isArray(entry) ? entry : [entry.name || entry.id, entry]

                    return (
                        <div key={tierKey} className="rounded-lg border border-border bg-card p-4 space-y-3">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Shield className="h-4 w-4 text-muted-foreground" />
                                    <Badge variant="outline" className="font-semibold">
                                        {tierKey}
                                    </Badge>
                                </div>
                            </div>

                            <div className="space-y-1.5 text-xs text-muted-foreground">
                                {(tierData.backend_renders_per_hour ?? tierData.renders_per_hour) != null && (
                                    <div className="flex justify-between">
                                        <span>Server renders/hr</span>
                                        <span className="font-mono tabular-nums">{limit(tierData.backend_renders_per_hour ?? tierData.renders_per_hour)}</span>
                                    </div>
                                )}
                                {tierData.max_projects != null && (
                                    <div className="flex justify-between">
                                        <span>Max projects</span>
                                        <span className="font-mono tabular-nums">
                                            {limit(tierData.max_projects)}
                                        </span>
                                    </div>
                                )}
                                {tierData.export_formats && (
                                    <div className="flex justify-between gap-2">
                                        <span className="shrink-0">Export formats</span>
                                        <span className="font-mono text-right break-words min-w-0">
                                            {Array.isArray(tierData.export_formats)
                                                ? tierData.export_formats.join(', ')
                                                : tierData.export_formats}
                                        </span>
                                    </div>
                                )}
                                {tierData.ai_requests_per_hour != null && (
                                    <div className="flex justify-between">
                                        <span>AI requests/hr</span>
                                        <span className="font-mono tabular-nums">{limit(tierData.ai_requests_per_hour)}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>

            {/* Integration note */}
            <div className="flex items-start gap-2.5 rounded-md border border-border bg-muted/40 px-3 py-2.5 text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="text-xs leading-relaxed">
                    Full user management requires Janua admin API integration. Tier assignments are managed
                    through Dhanam billing webhooks. This view shows the available tier definitions from the backend.
                </p>
            </div>
        </div>
    )
}
