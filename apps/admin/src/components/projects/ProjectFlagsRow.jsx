import { useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { Loader2, Check, X } from 'lucide-react'

const FLAGS = [
    { id: 'is_demo', label: 'Demo' },
    { id: 'is_hyperobject', label: 'Hyperobject' },
    { id: 'unlisted', label: 'Unlisted' },
]

/**
 * One project's flags. `patchFlags` comes from the list that fetched the
 * projects: calling `useAdminProjects()` here fetched the whole list again for
 * every row, one request per cartridge. The list updates its own copy when a
 * patch succeeds, so the flags are read from the project, never kept twice.
 *
 * `layout="row"` is a table row; `layout="card"` is the same thing on a phone.
 */
export default function ProjectFlagsRow({ project, patchFlags, isLast, layout = 'row' }) {
    const [pending, setPending] = useState(null)
    const [toast, setToast] = useState(null)

    const toggle = async (flag) => {
        const newVal = !project[flag]
        setPending(flag)
        try {
            await patchFlags(project.slug, { [flag]: newVal })
            setToast({ type: 'ok', msg: `${flag.replace('is_', '')} → ${newVal ? 'on' : 'off'}` })
        } catch (err) {
            setToast({ type: 'err', msg: err.message })
        } finally {
            setPending(null)
            setTimeout(() => setToast(null), 2500)
        }
    }

    const flagSwitch = ({ id, label }) => pending === id
        ? <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" aria-label="Saving" />
        : (
            <Switch
                id={`${project.slug}-${label.toLowerCase()}`}
                checked={Boolean(project[id])}
                onCheckedChange={() => toggle(id)}
                aria-label={`Toggle ${label.toLowerCase()} for ${project.slug}`}
            />
        )

    const title = (
        <div className="min-w-0">
            {project.name && project.name !== project.slug && (
                <div className="font-medium text-sm break-words">{project.name}</div>
            )}
            <code className="font-mono text-xs text-muted-foreground break-all">{project.slug}</code>
        </div>
    )

    // Always in the page, so its text is announced when it changes.
    const status = (
        <span
            role="status"
            className={toast
                ? `inline-flex items-center gap-1 text-xs font-medium ${toast.type === 'ok' ? 'text-success' : 'text-destructive-readable'}`
                : 'sr-only'}
        >
            {toast && (toast.type === 'ok' ? <Check className="h-3 w-3" aria-hidden="true" /> : <X className="h-3 w-3" aria-hidden="true" />)}
            {toast?.msg}
        </span>
    )

    if (layout === 'card') {
        return (
            <li className="rounded-lg border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">{title}{status}</div>
                <div className="grid grid-cols-3 gap-2">
                    {FLAGS.map((flag) => (
                        <div key={flag.id} className="flex min-h-[44px] flex-col items-start justify-center gap-1.5">
                            <span className="text-xs text-muted-foreground">{flag.label}</span>
                            {flagSwitch(flag)}
                        </div>
                    ))}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>{project.mode_count ?? '–'} {project.mode_count === 1 ? 'mode' : 'modes'}</span>
                    <span>{project.parameter_count ?? '–'} {project.parameter_count === 1 ? 'param' : 'params'}</span>
                </div>
            </li>
        )
    }

    return (
        <tr className={`transition-colors hover:bg-muted/30 ${!isLast ? 'border-b border-border' : ''}`}>
            <td className="px-4 py-3">
                <div className="flex items-center gap-3">{title}{status}</div>
            </td>
            {FLAGS.map((flag) => (
                <td key={flag.id} className="px-4 py-3 text-center">{flagSwitch(flag)}</td>
            ))}
            <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{project.mode_count ?? '—'}</td>
            <td className="px-4 py-3 text-right text-muted-foreground tabular-nums">{project.parameter_count ?? '—'}</td>
        </tr>
    )
}
