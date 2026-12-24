import { Component, Suspense, type ReactNode } from 'react'
import { Environment, useEnvironment } from '@react-three/drei'
import { ENVIRONMENT_HDRI_PATH, environmentFile } from '@/lib/environmentPresets'

/**
 * Light for a scene while its environment map is missing. The colours and the
 * strength are the default map's own (potsdamer_platz_1k.hdr): what a surface
 * receives facing +Y, and facing away from it. A part keeps its colours; only
 * the reflections are missing until the map arrives.
 */
const StandInLight = () => <hemisphereLight args={['#eaecff', '#554342', 5]} position={[0, 1, 0]} />

interface MapBoundaryProps { file: string; children: ReactNode }

/** Keeps a map that fails to load from taking the scene down with it. */
class MapBoundary extends Component<MapBoundaryProps, { failed: boolean }> {
    state = { failed: false }

    static getDerivedStateFromError() {
        return { failed: true }
    }

    componentDidCatch(error: Error) {
        console.warn(`Environment map ${this.props.file} did not load; using the stand-in light.`, error)
        // The loader remembers the failure. Forget it, so that choosing this lighting again asks for the file again.
        useEnvironment.clear({ files: this.props.file })
    }

    render() {
        return this.state.failed ? <StandInLight /> : this.props.children
    }
}

/**
 * The environment map of a scene. It loads on its own: the scene does not wait
 * for the file (1.5 MB) and does not need it.
 */
export default function SceneEnvironment({ preset }: { preset: string }) {
    const file = environmentFile(preset)
    return (
        <MapBoundary key={file} file={file}>
            <Suspense fallback={<StandInLight />}>
                <Environment files={file} path={ENVIRONMENT_HDRI_PATH} />
            </Suspense>
        </MapBoundary>
    )
}
