import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Settings2, ArrowRight } from 'lucide-react'

export interface CarouselOverlayProject {
    name: string
    slug: string
    version?: string
    description?: string | Record<string, string>
    parameter_count?: number
    difficulty?: string
    is_hyperobject?: boolean
    tags?: string[]
}

interface CarouselUIOverlayProps {
    project: CarouselOverlayProject | null
    loc: (val: unknown) => string
    index: number
    total: number
    t?: (key: string) => string
    /** Client-side navigation to the project, supplied by a component inside the Router. */
    onOpen?: (slug: string) => void
}

/**
 * The 3D carousel's HTML layer. drei's `<Scroll html>` mounts it in a separate
 * React root, which carries none of the app's contexts, so a react-router
 * `<Link>` here threw "Cannot destructure property 'basename' of
 * useContext(...)" and took the carousel down. The button is a plain link;
 * `onOpen` (from ProjectCarousel3D, which is inside the Router) keeps the
 * navigation client-side, and modifier clicks still open a new tab.
 */
export default function CarouselUIOverlay({ project, loc, index, total, onOpen }: CarouselUIOverlayProps) {
    if (!project) return null

    return (
        <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-8">

            {/* Top Bar Navigation / Paginator */}
            <div className="flex justify-between items-start pointer-events-auto">
                <div className="bg-background/80 backdrop-blur-md px-4 py-2 rounded-full border border-border shadow-sm">
                    <span className="text-sm font-medium">
                        {index + 1} <span className="text-muted-foreground mr-1">/</span> {total}
                    </span>
                </div>
            </div>

            {/* Bottom Card Info Overlay */}
            <div className="w-full max-w-md pointer-events-auto mt-auto">
                <Card className="bg-background/80 backdrop-blur-xl border-border/50 shadow-2xl transition-all duration-300 transform translate-y-0 opacity-100">
                    <CardHeader className="pb-3">
                        <div className="flex items-center justify-between">
                            <CardTitle className="text-2xl font-bold tracking-tight">
                                {project.name}
                            </CardTitle>
                            {project.version && (
                                <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary-readable text-xs font-semibold">
                                    v{project.version}
                                </span>
                            )}
                        </div>
                        <CardDescription className="text-base text-foreground/80 line-clamp-2 leading-relaxed">
                            {loc(project.description)}
                        </CardDescription>
                    </CardHeader>

                    <CardContent className="pb-4">
                        <div className="flex items-center gap-4 text-sm text-muted-foreground mb-4">
                            <div className="flex items-center gap-1.5">
                                <Settings2 className="w-4 h-4" />
                                <span>{project.parameter_count || 0} Param{project.parameter_count !== 1 ? 's' : ''}</span>
                            </div>
                            {project.difficulty && (
                                <div className="capitalize font-medium">
                                    {project.difficulty}
                                </div>
                            )}
                        </div>

                        {/* Badges */}
                        <div className="flex flex-wrap gap-2">
                            {project.is_hyperobject && (
                                <span className="px-2.5 py-1 rounded border border-primary/30 bg-primary/10 text-primary-readable text-xs font-medium tracking-wide uppercase">
                                    Hyperobject
                                </span>
                            )}
                            {(project.tags || []).slice(0, 3).map(tag => (
                                <span key={tag} className="px-2 py-1 rounded bg-muted text-muted-foreground text-xs font-medium">
                                    {tag}
                                </span>
                            ))}
                        </div>
                    </CardContent>

                    <CardFooter className="pt-0 border-t border-border/40 mt-4 flex items-center justify-between">
                        <p className="text-xs text-muted-foreground italic">Live 3D Rendering Active</p>
                        <a
                            href={`/project/${project.slug}`}
                            onClick={(event) => {
                                if (!onOpen || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                                event.preventDefault()
                                onOpen(project.slug)
                            }}
                        >
                            <Button className="gap-2 shrink-0 group">
                                Open Studio
                                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                            </Button>
                        </a>
                    </CardFooter>
                </Card>
            </div>

        </div>
    )
}
