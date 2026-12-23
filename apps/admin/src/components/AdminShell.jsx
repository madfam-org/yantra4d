import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { LayoutDashboard, ExternalLink, Menu, X, User, BarChart3, Cpu, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import ProjectList from './projects/ProjectList'
import TablacoLinkPanel from './projects/TablacoLinkPanel'
import AnalyticsDashboard from './analytics/AnalyticsDashboard'
import RenderQueuePanel from './renders/RenderQueuePanel'
import UserOverview from './users/UserOverview'

const UserProfile = lazy(() => import('@janua/react-sdk').then(m => ({ default: m.UserProfile })))

const VIEWS = [
    { id: 'projects', label: 'Projects', icon: LayoutDashboard },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'renders', label: 'Renders', icon: Cpu },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'tablaco', label: 'Tablaco Link', icon: ExternalLink },
]

export default function AdminShell({ auth }) {
    const [activeView, setActiveView] = useState('projects')
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const menuButton = useRef(null)
    const closeButton = useRef(null)
    const wasOpen = useRef(false)

    // On a phone the sidebar is a drawer: focus goes in with it, Escape closes
    // it, and focus comes back to the button that opened it.
    useEffect(() => {
        if (!sidebarOpen) {
            if (wasOpen.current) menuButton.current?.focus()
            wasOpen.current = false
            return undefined
        }
        wasOpen.current = true
        closeButton.current?.focus()
        const onKeyDown = (e) => { if (e.key === 'Escape') setSidebarOpen(false) }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
    }, [sidebarOpen])
    const isProd = import.meta.env.VITE_AUTH_ENABLED === 'true'

    return (
        <div className="flex h-screen h-dvh overflow-hidden bg-background">
            {/* Mobile backdrop */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 z-30 bg-black/40 md:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Sidebar */}
            <aside className={`fixed inset-y-0 left-0 z-40 flex w-48 lg:w-56 flex-shrink-0 flex-col border-r border-border bg-card pl-safe transition-[transform,visibility] duration-200 motion-reduce:transition-none md:visible md:relative md:translate-x-0 ${sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
                id="admin-sidebar">
                {/* Brand */}
                <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
                    <div className="flex h-7 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground text-xs font-black tracking-tight">
                        Y4D
                    </div>
                    <span className="font-semibold text-sm">Admin</span>
                    <Button
                        variant="ghost"
                        size="icon"
                        ref={closeButton}
                        className="ml-auto h-11 w-11 md:hidden"
                        onClick={() => setSidebarOpen(false)}
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">Close sidebar</span>
                    </Button>
                </div>

                {/* Nav */}
                <nav aria-label="Admin sections" className="flex flex-1 flex-col gap-1 p-2">
                    {VIEWS.map(({ id, label, icon: Icon }) => (
                        <button
                            key={id}
                            onClick={() => { setActiveView(id); setSidebarOpen(false) }}
                            aria-current={activeView === id ? 'page' : undefined}
                            className={`flex w-full items-center gap-2.5 rounded-md min-h-[44px] px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
                ${activeView === id
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                                }`}
                        >
                            <Icon className="h-4 w-4 shrink-0" />
                            {label}
                        </button>
                    ))}
                </nav>

                {/* Footer */}
                <div className="flex items-center gap-2 border-t border-border p-3">
                    {isProd ? (
                        <Suspense fallback={<div className="h-8 w-8 rounded-full bg-muted animate-pulse mr-2" />}>
                            <UserProfile showManageAccount={false} />
                        </Suspense>
                    ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                            <User className="h-4 w-4" />
                        </div>
                    )}
                    <span className="flex-1 truncate text-xs text-muted-foreground">{auth.user?.email}</span>
                </div>
            </aside>

            {/* Main */}
            <main className="flex flex-1 flex-col overflow-hidden" id="main-content">
                <header className="flex shrink-0 items-center justify-between border-b border-border px-4 sm:px-6 py-4">
                    <div className="flex items-center gap-2">
                        <Button
                            variant="ghost"
                            size="icon"
                            ref={menuButton}
                            className="h-11 w-11 md:hidden"
                            aria-expanded={sidebarOpen}
                            aria-controls="admin-sidebar"
                            onClick={() => setSidebarOpen(true)}
                        >
                            <Menu className="h-5 w-5" />
                            <span className="sr-only">Open sidebar</span>
                        </Button>
                        <h1 className="text-lg font-bold">
                            {VIEWS.find(v => v.id === activeView)?.label}
                        </h1>
                    </div>
                    <Badge variant={isProd ? 'default' : 'secondary'}>
                        {isProd ? 'Production' : 'Local Dev'}
                    </Badge>
                </header>

                <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                    {activeView === 'projects' && <ProjectList />}
                    {activeView === 'analytics' && <AnalyticsDashboard />}
                    {activeView === 'renders' && <RenderQueuePanel />}
                    {activeView === 'users' && <UserOverview />}
                    {activeView === 'tablaco' && <TablacoLinkPanel />}
                </div>
            </main>
        </div>
    )
}
