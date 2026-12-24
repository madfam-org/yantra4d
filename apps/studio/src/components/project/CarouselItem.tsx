import { Component, Suspense, useRef, useMemo, useState, useEffect, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { Image, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { renderParts } from '../../services/engine/renderService'

export interface CarouselItemProject {
    slug: string
    parameters?: Array<{ id: string; default?: unknown }>
    modes?: Array<{ id: string }>
    thumbnail?: string
}

interface CarouselItemProps {
    project: CarouselItemProject
    position: [number, number, number]
    gap: number
    index?: number
}

/**
 * The mode the active item may live-render, or null when there is none.
 *
 * The catalog's search records carry `mode_count` but no `modes`, so the old
 * `modes?.[0]?.id || 'default'` sent every active item to the API as mode
 * "default": HTTP 400 invalid_mode_id_default, a red wireframe box, and one
 * token of the visitor's render quota per item scrolled to. Without a real
 * mode the item keeps showing its thumbnail.
 */
export function liveRenderMode(project: { modes?: Array<{ id?: string }> }): string | null {
    const id = project.modes?.[0]?.id
    return typeof id === 'string' && id.length > 0 ? id : null
}

interface CarouselAssetBoundaryProps {
    slug: string
    children: ReactNode
}

/**
 * Isolates one carousel item's asset loads (thumbnail texture, live GLB).
 *
 * drei's <Image> and useGLTF throw when an asset cannot be loaded, and nothing
 * between them and the catalog's top-level ErrorBoundary caught it, so one
 * missing thumbnail replaced the whole 3D catalog with "Something went wrong".
 * On production that happened on open: ten commons manifests point at a
 * /projects/<slug>.webp the Studio image does not ship, and the first of them
 * (ab-drive) sorts first. A failed item now renders nothing; the rest of the
 * carousel keeps working. It also never shows the boundary's DOM fallback,
 * which cannot live inside an R3F scene.
 */
class CarouselAssetBoundary extends Component<CarouselAssetBoundaryProps, { failed: boolean }> {
    state = { failed: false }

    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true }
    }

    componentDidCatch(error: Error): void {
        console.warn(`Carousel item "${this.props.slug}" could not load an asset:`, error?.message)
    }

    render() {
        // The local Suspense keeps a loading texture from suspending the whole
        // scene (and the catalog's «Cargando proyectos…» fallback with it).
        return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>
    }
}

/** The picture on both sides: the active card turns all the way round, and one plane has no back. */
function ThumbnailCard({ url }: { url: string }) {
    return [0, Math.PI].map(turn => (
        <Image key={turn} url={url} rotation={[0, turn, 0]} transparent opacity={1} scale={[3, 2]} radius={0.1} />
    ))
}

export default function CarouselItem({ project, position, gap }: CarouselItemProps) {
    const groupRef = useRef<THREE.Group>(null)
    const [isActive, setIsActive] = useState(false)

    // We use a global state equivalent or prop-driven active check.
    // In our architecture, the parent ScrollControls handles the global panning X offset.
    // The closest item to world X=0 is active.

    useFrame(() => {
        if (!groupRef.current) return

        // Find world position of this item
        const worldPos = new THREE.Vector3()
        groupRef.current.getWorldPosition(worldPos)

        // It is "active" if it's within 0.5 distance of the center X=0
        const dist = Math.abs(worldPos.x)
        const active = dist < (gap * 0.5)

        if (active !== isActive) {
            setIsActive(active)
        }

        // Turntable rotation only if active
        if (active) {
            groupRef.current.rotation.y += 0.005
        } else {
            // Lerp back to front-facing when inactive
            groupRef.current.rotation.y += (0 - groupRef.current.rotation.y) * 0.1
        }

        // Z Depth Parallax effect: push inactive items slightly back
        const targetZ = active ? 1 : 0
        groupRef.current.position.z += (targetZ - groupRef.current.position.z) * 0.1

        // Scale effect
        const targetScale = active ? 1.2 : 1.0
        groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.1)
    })

    // Conditional Rendering Hook Logic
    // Only attempt to load complex 3D geometry if active or hovered to save system resources.

    // We'll construct a mock parameters object from defaults just to get a mesh output
    const liveMode = liveRenderMode(project)

    const defaults = useMemo(() => {
        const d: Record<string, unknown> = {}
        if (project.parameters) {
            project.parameters.forEach(p => {
                if (p.default !== undefined) d[p.id] = p.default
            })
        }
        return d
    }, [project.parameters])

    return (
        <group ref={groupRef} position={position}>

            {/* If Not Active, show highly optimized Thumbnail Plane */}
            {((!isActive || !liveMode) && project.thumbnail) && (
                <CarouselAssetBoundary key={`thumb:${project.thumbnail}`} slug={project.slug}>
                    <ThumbnailCard url={project.thumbnail} />
                </CarouselAssetBoundary>
            )}

            {/* If Active (or fallback no-thumbnail), try to render Live Model */}
            {isActive && liveMode && (
                <CarouselAssetBoundary key="live" slug={project.slug}>
                    <LiveModel project={project} mode={liveMode} defaults={defaults} />
                </CarouselAssetBoundary>
            )}
        </group>
    )
}

interface LiveModelProps {
    project: CarouselItemProject
    mode: string
    defaults: Record<string, unknown>
}

function LiveModel({ project, mode, defaults }: LiveModelProps) {
    const [renderResult, setRenderResult] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        let cancelled = false

        renderParts(
            mode,
            defaults,
            project as never, // manifest
            { project: project.slug }
        )
            .then(parts => {
                if (cancelled) return
                // Use the first part's URL for the preview
                const url = parts?.[0]?.url
                if (url) {
                    setRenderResult(url)
                }
                setLoading(false)
            })
            .catch(err => {
                if (cancelled) return
                console.error("Carousel live render failed:", err)
                setLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [project, mode, defaults])

    if (loading) {
        return (
            <mesh>
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial color="gray" wireframe />
            </mesh>
        )
    }

    if (!renderResult) {
        return (
            <mesh>
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial color="red" wireframe />
            </mesh>
        )
    }

    return <GLTFRenderer url={renderResult} />
}

interface GLTFRendererProps {
    url: string
}

function GLTFRenderer({ url }: GLTFRendererProps) {
    const gltf = useGLTF(url)
    if (!gltf.scene) return null

    // Center and normalize the imported GLTF scale for uniform gallery viewing
    const box = new THREE.Box3().setFromObject(gltf.scene)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z)

    // Scale down to roughly 2-3 units wide
    const normalizedScale = 2.5 / maxDim

    return (
        <group scale={normalizedScale} position={[-center.x * normalizedScale, -center.y * normalizedScale, -center.z * normalizedScale]}>
            <primitive object={gltf.scene} />
        </group>
    )
}
