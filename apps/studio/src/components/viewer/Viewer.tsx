import React, { Suspense, useState, useEffect, useLayoutEffect, useMemo, memo, forwardRef, useImperativeHandle, useCallback } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, OrthographicCamera, Grid, Edges, Bounds, GizmoHelper, GizmoViewport, Html } from '@react-three/drei'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useWorkerLoader } from '../../hooks/render/useWorkerLoader'
import { Box, Grid3x3, Pause, Play, Square } from 'lucide-react'
import { Box3, Box3Helper, Vector3, Color, Plane as ThreePlane } from 'three'
import { useIsMobile } from '../../hooks/system/useMediaQuery'
import { useLanguage } from "../../contexts/system/LanguageProvider"
import { useTheme } from "../../contexts/system/ThemeProvider"
import { useManifest } from "../../contexts/project/ManifestProvider"
import { ErrorBoundary } from '../feedback/ErrorBoundary'
import SceneController, { type SceneControllerHandle } from './SceneController'
import SceneEnvironment from './SceneEnvironment'
import ModelOrigin from './ModelOrigin'
import NumberedAxes from './NumberedAxes'
import AnimatedGrid from './AnimatedGrid'
import StressMesh from './StressMesh'
import { computeCentroid } from '../../lib/printEstimator'
import { meshVolumeMm3, meshBoundingBox, cachedGeomCoreMetrics, prefetchGeomCoreMetrics } from '../../lib/meshMetrics'
import { isGeomCoreBrowserEnabled } from '../../lib/geomCoreBrowser'
import ClippingPlane from './ClippingPlane'
import MeasureTool, { type Measurement } from './MeasureTool'
import ThicknessOverlay from './ThicknessOverlay'
import OverhangOverlay from './OverhangOverlay'
import type { HoveredParam } from './AxisScaleHint'
import ParameterPreviewOverlay from './ParameterPreviewOverlay'
import AsyncEdges from './AsyncEdges'
import PartMaterial from './PartMaterial'
import ViewerPerformance, { CompileGate, InvalidateOnCommit, KeepRendering } from './ViewerPerformance'
import { stressColours, type StressMap } from '../../lib/stressMap'
import { MAX_DPR, useRenderScale } from '../../lib/viewerQuality'
import type { GhostVariants } from './GhostGeometryOverlay'
import { partGrain, PLAIN_SURFACE, type LookGrain, type MaterialLook } from '../../lib/materialLooks'
import { PRERENDERED_PREVIEW_PART } from '../../lib/prerenderedPreview'
import { PREVIEW_CREASE_ANGLE_DEG, RENDER_CREASE_ANGLE_DEG } from '../../lib/creaseNormals'

const DEFAULT_AXIS_COLORS = ['#ef4444', '#22c55e', '#3b82f6']
// Grid colors will be evaluated dynamically based on theme.

/** Camera constants — kept as named values to avoid magic numbers in JSX */
const CAMERA_FOV_DESKTOP = 45
const CAMERA_FOV_MOBILE = 60
const ORBIT_MIN_DISTANCE_MM = 0.5
const ORBIT_MAX_DISTANCE_MM = 5000  // far enough for large assemblies (mm)
// The Canvas camera draws only the first 1000 mm unless told otherwise, and a part is
// framed from about 2.6 times its longest side: past 385 mm the viewer opened empty.
// Reach well past the orbit limit, so the part shows from wherever the camera can go.
const CAMERA_FAR_MM = ORBIT_MAX_DISTANCE_MM * 2
const SCENE_UP_VECTOR: [number, number, number] = [0, 0, 1]   // Z-up coordinate system
/** How far from the camera the floor has faded out, under a part up to 100 mm across. */
const FLOOR_FADE_MM = 500
/** Under a larger part, in its own diagonals: the camera stands about 1.5 of them back from its middle. */
const FLOOR_FADE_DIAGONALS = 5
/** Past this diagonal the floor's squares are ten times as large: small ones would run together into a grey haze. */
const FLOOR_LARGE_SQUARES_MM = 250
// The grid draws a square this many times its fade distance wide. Centred under the camera, two
// reach to where it has faded out on every side, so the floor never ends in an edge.
const FLOOR_SQUARE: [number, number] = [2, 2]

/** Volumetric centroid per geometry: O(triangles), so computed once, not on every viewer render. */
const centroidCache = new WeakMap<THREE.BufferGeometry, { x: number; y: number; z: number }>()
function centroidOf(geometry: THREE.BufferGeometry) {
    // geom-core WASM result, only when VITE_GEOM_CORE_BROWSER / ?geomcore=1 is on and it has run.
    const fromGeomCore = cachedGeomCoreMetrics(geometry)
    if (fromGeomCore) return fromGeomCore.centroid
    let centroid = centroidCache.get(geometry)
    if (!centroid) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- BufferGeometry structurally matches GeometryLike
        centroid = computeCentroid(geometry as any)
        centroidCache.set(geometry, centroid)
    }
    return centroid
}

/** One object, so that a viewer given no looks does not re-render its parts for them. */
const NO_LOOKS: Record<string, MaterialLook> = {}

type HighlightMode = 'normal' | 'highlight' | 'ghost' | 'hidden' | 'preview'

export interface PartData {
    type: string
    url?: string
    isGlb?: boolean
}

export interface ThicknessData {
    points: number[][]
    thicknesses: number[]
}

export interface OverhangData {
    points: number[][]
    angles: number[]
    threshold_deg?: number
}

interface Dims { width: number; depth: number; height: number }

export interface GeometryStats {
    total: {
        volumeMm3: number
        /** Around every part, where it stands. */
        boundingBox: Dims | null
        /** The most any one part measures along each axis. Parts are printed side by side, not assembled. */
        largestPart: Dims | null
        triangleCount: number
    }
    parts: Record<string, { volumeMm3: number; boundingBox: Dims }>
}

const longestSide = (box: Box3) => Math.max(...box.getSize(new Vector3()).toArray())
const dimsOf = (box: Box3): Dims => {
    const { x, y, z } = box.getSize(new Vector3())
    return { width: x, depth: y, height: z }
}

interface KinematicDef {
    part: string
    modes?: string[]
    type?: string
    range?: [number, number]
    axis?: [number, number, number]
    origin?: [number, number, number]
}

function getKinematicDef(manifest: unknown, partType: string, mode: string): KinematicDef | undefined {
    const kinematics = (manifest as { kinematics?: unknown }).kinematics
    if (!Array.isArray(kinematics)) return undefined

    return kinematics.find((item): item is KinematicDef => {
        if (!item || typeof item !== 'object') return false
        const candidate = item as Partial<KinematicDef>
        return candidate.part === partType
            && (!Array.isArray(candidate.modes) || candidate.modes.includes(mode))
    })
}

interface ModelProps {
    url?: string
    isGlb?: boolean
    partType: string
    color: string
    wireframe: boolean
    /** What the surface is drawn as. Ghosting, wireframe and the stress map take its place. */
    look: MaterialLook
    grain?: LookGrain
    onGeometry?: (partType: string, geometry: THREE.BufferGeometry) => void
    onGeometryRemove?: (partType: string) => void
    highlightMode: HighlightMode
    isDark: boolean
    stressData?: StressMap | null
    physicsFrames?: boolean[] | null
    /** The GLB is meshopt-compressed (the landing's prerendered previews). */
    meshopt?: boolean
    /** Replaces the loader's console.error when the mesh cannot be loaded. */
    onLoadError?: (error: unknown) => void
    /**
     * One angle decides both what is shaded as an edge and what is outlined as one, so the
     * outline never crosses a face that is drawn smooth. Defaults to the render angle.
     */
    creaseAngleDeg?: number
}

const Model = ({ url, isGlb, partType, color, wireframe, look, grain, onGeometry, onGeometryRemove, highlightMode, isDark, stressData, meshopt, onLoadError, creaseAngleDeg = RENDER_CREASE_ANGLE_DEG }: ModelProps) => {
    const bareUrl = (url || '').split('?')[0].toLowerCase()
    const isGLTF = isGlb || bareUrl.endsWith('.gltf') || bareUrl.endsWith('.glb')

    // Asynchronously loads geometries; .stl via WebWorker, .gltf natively.
    const { geometry: geom, scene: gltfScene } = useWorkerLoader(url, isGLTF, { meshopt, creaseAngleDeg, onError: onLoadError })

    useEffect(() => {
        if (geom && onGeometry) onGeometry(partType, geom)
        return () => {
            if (onGeometryRemove) onGeometryRemove(partType)
        }
    }, [geom, partType, onGeometry, onGeometryRemove])

    const stressField = stressData?.parts[partType]
    const stressPaint = useMemo(
        () => (geom && stressData && stressField ? stressColours(geom, stressField, stressData.min, stressData.max) : null),
        [geom, stressData, stressField],
    )

    // Apply the React-driven UI colors to native GLTF/GLB scenes.
    // The backend `stl_to_glb` optimizer generates default grey materials,
    // so we must traverse and inject the correct dynamic part color here.
    // If the GLB contains vertex colors (from 3MF color pipeline), those
    // are preserved and vertex color rendering is enabled.
    useEffect(() => {
        if (gltfScene && color) {
            gltfScene.traverse((child) => {
                const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
                if (mesh.isMesh && mesh.material) {
                    // Check if mesh has vertex colors from the 3MF→GLB color pipeline
                    const hasVertexColors = mesh.geometry?.attributes?.color != null

                    if (hasVertexColors) {
                        // GLB has per-vertex colors — enable vertex color rendering
                        mesh.material.vertexColors = true
                        mesh.material.color.set('#ffffff')  // White base lets vertex colors show true
                    } else {
                        // No vertex colors — apply the UI color picker color
                        mesh.material.color.set(color)
                    }

                    // Our GLBs carry no material, and glTF reads that as bare metal: the part came out
                    // nearly black, while the same part sent as an STL was light.
                    mesh.material.setValues(PLAIN_SURFACE)

                    const isHighlight = highlightMode === 'highlight'
                    const isPreviewGltf = highlightMode === 'preview'
                    mesh.material.emissive.set(isHighlight ? color : isPreviewGltf ? '#f59e0b' : '#000000')
                    mesh.material.emissiveIntensity = isHighlight ? 0.15 : isPreviewGltf ? 0.25 : 0

                    mesh.material.needsUpdate = true
                }
            })
        }
    }, [gltfScene, color, highlightMode])

    // Colours the mesh brought with it (a 3MF's) win over the part's one colour. Asked of the
    // loaded scene, not of the merged geometry: the stress map writes its own colours there.
    const meshColors = useMemo(() => {
        let found = false
        gltfScene?.traverse((child) => {
            if ((child as THREE.Mesh).geometry?.attributes?.color) found = true
        })
        return found
    }, [gltfScene])

    // highlightMode: 'normal' | 'highlight' | 'ghost' | 'hidden' | 'preview'
    if (highlightMode === 'hidden') return null
    // The stress map takes the place of the part's own surface, whatever that is.
    if (geom && stressPaint && highlightMode !== 'ghost') {
        return (
            <CompileGate signature={`stress-${geom.uuid}`}>
                <StressMesh geometry={geom} colours={stressPaint} wireframe={wireframe} />
                <AsyncEdges geometry={geom} threshold={creaseAngleDeg} color={isDark ? "#ffffff" : "#18181b"} />
            </CompileGate>
        )
    }
    if (!geom) return null

    const clear = look === 'clear'
    // A clear part shows what is behind it already, so ghosting leaves it as it is.
    const isGhost = highlightMode === 'ghost' && !clear
    const isHighlight = highlightMode === 'highlight'
    const isPreview = highlightMode === 'preview'
    const emissive = isHighlight ? color : isPreview ? '#f59e0b' : '#000000'
    const emissiveIntensity = isHighlight ? 0.15 : isPreview ? 0.25 : 0

    // A clear part's outline is its own colour: a dark one would read as a solid frame around it.
    const edgeColor = clear ? color : isDark ? "#ffffff" : "#18181b"

    if (look !== 'plain' && !wireframe && !isGhost && !stressData) {
        return (
            <CompileGate signature={geom.uuid}>
            <mesh geometry={geom}>
                <PartMaterial
                    look={look}
                    grain={grain}
                    geometry={geom}
                    color={color}
                    vertexColors={meshColors}
                    emissive={emissive}
                    emissiveIntensity={emissiveIntensity}
                />
                <AsyncEdges geometry={geom} threshold={creaseAngleDeg} color={edgeColor} />
            </mesh>
            </CompileGate>
        )
    }

    const opacity = wireframe ? (clear ? 0.1 : 0.2) : isGhost ? 0.15 : 1

    // If it's a native GLTF scene and we have no material overrides (like wireframe/ghost), render the rich scene!
    if (gltfScene && !wireframe && !isGhost) {
        return (
            <CompileGate signature={geom.uuid}>
                <primitive object={gltfScene} />
                {!isGhost && <AsyncEdges geometry={geom} threshold={creaseAngleDeg} color={edgeColor} />}
            </CompileGate>
        )
    }

    return (
        <CompileGate signature={geom.uuid}>
        <mesh geometry={geom}>
            <meshStandardMaterial
                key={`${wireframe}-${highlightMode}`}
                {...PLAIN_SURFACE}
                color={color}
                transparent={wireframe || isGhost}
                opacity={opacity}
                emissive={emissive}
                emissiveIntensity={emissiveIntensity}
                depthWrite={!isGhost}
            />
            {!isGhost && <AsyncEdges geometry={geom} threshold={creaseAngleDeg} color={edgeColor} />}
        </mesh>
        </CompileGate>
    )
}

interface LoadingOverlayProps {
    loading: boolean
    progress: number
    progressPhase?: string | null
    t: (key: string) => string
}

const LoadingOverlay = memo(function LoadingOverlay({ loading, progress, progressPhase, t }: LoadingOverlayProps) {
    if (!loading) return null
    return (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background/80 backdrop-blur-sm">
            <div className="text-base sm:text-xl font-bold">{t("loader.loading")}</div>
            <div className="mt-2 h-2 w-32 sm:w-48 overflow-hidden rounded-full bg-secondary">
                <div
                    className="h-full bg-primary transition-all duration-300 ease-out"
                    style={{ width: `${progress}%` }}
                />
            </div>
            <div className="mt-1 text-sm text-muted-foreground">{progress}%</div>
            {progressPhase && (
                <div className="text-sm text-muted-foreground mt-1 text-center max-w-[60vw]">{progressPhase}</div>
            )}
        </div>
    )
})

interface BoundingBoxHelperProps {
    boundingBox: boolean
    box: THREE.Box3 | null
    formatDimension: ((value: number, decimals?: number) => string) | null
    children: React.ReactNode
}

const BoundingBoxHelper = ({ boundingBox, box, formatDimension, children }: BoundingBoxHelperProps) => {
    // Only compute center and size if box exists
    const center = box ? box.getCenter(new Vector3()) : new Vector3()
    const size = box ? box.getSize(new Vector3()) : new Vector3()

    return (
        <group>
            {children}
            {boundingBox && box && (
                <group>
                    <mesh position={center}>
                        <boxGeometry args={[size.x, size.y, size.z]} />
                        <meshBasicMaterial visible={false} />
                        <Edges color="#06b6d4" linewidth={1.5} />
                    </mesh>
                    {/* Width label (X axis) - bottom front edge */}
                    <Html
                        position={[box.min.x + (box.max.x - box.min.x) / 2, box.min.y, box.min.z]}
                        center
                        className="pointer-events-none select-none"
                    >
                        <div className="bg-background/90 text-primary-readable text-xs font-mono px-1 py-0.5 rounded shadow-sm border border-primary/30 backdrop-blur-sm whitespace-nowrap">
                            {formatDimension ? formatDimension(box.max.x - box.min.x) : `${(box.max.x - box.min.x).toFixed(1)}mm`}
                        </div>
                    </Html>
                    {/* Depth label (Y axis) - bottom right edge */}
                    <Html
                        position={[box.max.x, box.min.y + (box.max.y - box.min.y) / 2, box.min.z]}
                        center
                        className="pointer-events-none select-none"
                    >
                        <div className="bg-background/90 text-primary-readable text-xs font-mono px-1 py-0.5 rounded shadow-sm border border-primary/30 backdrop-blur-sm whitespace-nowrap">
                            {formatDimension ? formatDimension(box.max.y - box.min.y) : `${(box.max.y - box.min.y).toFixed(1)}mm`}
                        </div>
                    </Html>
                    {/* Height label (Z axis) - back left edge */}
                    <Html
                        position={[box.min.x, box.max.y, box.min.z + (box.max.z - box.min.z) / 2]}
                        center
                        className="pointer-events-none select-none"
                    >
                        <div className="bg-background/90 text-primary-readable text-xs font-mono px-1 py-0.5 rounded shadow-sm border border-primary/30 backdrop-blur-sm whitespace-nowrap">
                            {formatDimension ? formatDimension(box.max.z - box.min.z) : `${(box.max.z - box.min.z).toFixed(1)}mm`}
                        </div>
                    </Html>
                </group>
            )}
        </group>
    )
}

/** Use wider FOV on narrow viewports so models fit better on mobile */
function useResponsiveFov() {
    const isMobile = useIsMobile()
    return isMobile ? CAMERA_FOV_MOBILE : CAMERA_FOV_DESKTOP
}

export interface ViewerHandle {
    captureSnapshot: () => string | undefined
    setCameraView: (view: string) => void
    animateTo: (position: number[], target?: number[] | null, duration?: number) => void
    getCameraState: () => { position: number[]; target: number[] } | undefined
}

interface ViewerProps {
    parts?: PartData[]
    colors: Record<string, string>
    /** What each part's surface is drawn as; a part left out is drawn plain. */
    looks?: Record<string, MaterialLook>
    wireframe: boolean
    boundingBox: boolean
    loading: boolean
    progress: number
    progressPhase?: string | null
    animating: boolean
    /** Left out where nothing can play, such as a comparison pane; the button is then not offered. */
    setAnimating?: React.Dispatch<React.SetStateAction<boolean>>
    mode: string
    params: Record<string, unknown>
    onGeometryStats?: (stats: GeometryStats) => void
    assemblyActive: boolean
    highlightedParts?: string[]
    /** Parts the graph view is pointing at; the others step back while there are any. */
    focusedParts?: string[]
    visibleParts?: string[]
    headDiffMode?: boolean
    headParts?: PartData[]
    hoveredParam?: HoveredParam | null
    cachedVariants?: Map<string, GhostVariants> | null
    orthoCamera?: boolean
    /** Left out where the projection is fixed; the button is then not offered. */
    setOrthoCamera?: React.Dispatch<React.SetStateAction<boolean>>
    clippingEnabled?: boolean
    clippingAxis?: 'x' | 'y' | 'z'
    clippingPosition?: number
    measureMode?: boolean
    onMeasure?: (measurement: Measurement) => void
    measurements?: Measurement[]
    explodeFactor?: number
    lightIntensity?: number
    environmentPreset?: string
    thicknessData?: ThicknessData | null
    overhangData?: OverhangData | null
    formatDimension?: ((value: number, decimals?: number) => string) | null
    unit?: string
    stressData?: StressMap | null
    physicsFrames?: boolean[] | null
    /**
     * A prerendered GLB of the cartridge's default configuration, shown only
     * while `parts` is empty (nothing has rendered yet). A real render replaces it.
     */
    prerenderedPreviewUrl?: string | null
    /** The preview could not be loaded; the caller decides what to try next. */
    onPrerenderedPreviewError?: (url: string) => void
    /**
     * A parameter sweep's frames (hooks/render/useSweepPlayer). While set, the
     * frame at `sweepFrameIndex` is shown and the configuration is hidden, not
     * unmounted, so its geometry and stats are still there when the sweep ends.
     * Every frame stays mounted, so playback flips visibility instead of
     * reloading a mesh per frame.
     */
    sweepFrames?: Array<{ parts: Array<{ part: string; url: string }> }> | null
    sweepFrameIndex?: number
}

const NO_PARTS: string[] = []

const Viewer = forwardRef<ViewerHandle, ViewerProps>(({ parts = [], prerenderedPreviewUrl = null, onPrerenderedPreviewError, colors, looks = NO_LOOKS, wireframe, boundingBox, loading, progress, progressPhase, animating, setAnimating, mode, params, onGeometryStats, assemblyActive, highlightedParts = [], visibleParts = [], focusedParts = NO_PARTS, headDiffMode = false, headParts = [], hoveredParam = null, cachedVariants = null, orthoCamera = false, setOrthoCamera, clippingEnabled = false, clippingAxis = 'z', clippingPosition = 0.5, measureMode = false, onMeasure, measurements = [], explodeFactor = 0, lightIntensity = 1.0, environmentPreset = 'city', thicknessData = null, overhangData = null, formatDimension = null, unit = 'mm', stressData = null, sweepFrames = null, sweepFrameIndex = 0 }, ref) => {
    const geometriesRef = React.useRef<Record<string, THREE.BufferGeometry>>({})
    /** What the camera was last framed on, so that a re-render of the same size leaves it alone. */
    const framedBoxRef = React.useRef<THREE.Box3 | null>(null)
    /** The names under which the models on screen report their geometry, loaded or not. */
    const expectedRef = React.useRef<string[]>([])
    // A layout effect, so it runs before the effects in which the models report.
    useLayoutEffect(() => {
        expectedRef.current = headDiffMode
            ? [...headParts.map(p => `head-${p.type}`), ...parts.map(p => `diff-${p.type}`)]
            : parts.map(p => p.type)
    })
    const sceneRef = React.useRef<SceneControllerHandle>(null)
    const [centerOfMass, setCenterOfMass] = useState<number[]>([0, 0, 0])
    const [sceneBox, setSceneBox] = useState<THREE.Box3 | null>(null)

    /** The side the project opens from, as a point around the origin. A ref, so that `frame` never changes. */
    const openingSideRef = React.useRef<[number, number, number]>([1, 1, 1])

    /** Show the whole of `box` from the project's opening side; how far is up to SceneController, which knows the lens. */
    const frame = useCallback((box: THREE.Box3, duration: number) => {
        const centre = box.getCenter(new Vector3())
        const from = centre.clone().add(new Vector3(...openingSideRef.current))
        sceneRef.current?.animateTo(from.toArray(), centre.toArray(), duration, box)
    }, [])

    const recalculateSceneStats = useCallback(() => {
        // Aggregate stats across all parts, and collect per-part stats for individual estimates
        let totalVolume = 0
        let totalTriangles = 0
        const weightedCenterSum = { x: 0, y: 0, z: 0 }
        let largestPart: Dims | null = null
        let box: Box3 | null = null
        const perPartStats: GeometryStats['parts'] = {}

        for (const [partType, geom] of Object.entries(geometriesRef.current)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const geomAny = geom as any
            const vol = meshVolumeMm3(geomAny)
            totalVolume += vol

            // Count triangles from geometry
            const triCount = geom.index
                ? geom.index.count / 3
                : (geom.attributes?.position?.count || 0) / 3
            totalTriangles += triCount
            const centroid = centroidOf(geom)

            weightedCenterSum.x += centroid.x * vol
            weightedCenterSum.y += centroid.y * vol
            weightedCenterSum.z += centroid.z * vol

            const bbox = meshBoundingBox(geomAny)

            // Collect individual part stats for per-part print estimates
            perPartStats[partType] = { volumeMm3: vol, boundingBox: bbox }

            largestPart = largestPart ? {
                width: Math.max(largestPart.width, bbox.width),
                depth: Math.max(largestPart.depth, bbox.depth),
                height: Math.max(largestPart.height, bbox.height),
            } : bbox

            if (!geom.boundingBox) geom.computeBoundingBox()
            box = box ? box.union(geom.boundingBox!) : new Box3().copy(geom.boundingBox!)
        }

        // Parts arrive one by one. Until all are in, keep what was framed, unless one reaches past it.
        const framed = framedBoxRef.current
        const fits = box && framed?.clone().expandByScalar(1).containsBox(box)
        const complete = expectedRef.current.every(name => name in geometriesRef.current)
        if (complete || (box && !fits)) {
            setSceneBox(box)
            const centre = box?.getCenter(new Vector3())
            if (box && centre && !(
                framed && fits
                && centre.distanceTo(framed.getCenter(new Vector3())) <= 1
                && Math.abs(longestSide(box) - longestSide(framed)) <= 1
            )) {
                framedBoxRef.current = box
                frame(box, 0.5)
            }
        }

        if (totalVolume > 0) {
            const newCenter = [
                weightedCenterSum.x / totalVolume,
                weightedCenterSum.y / totalVolume,
                weightedCenterSum.z / totalVolume
            ]
            setCenterOfMass(newCenter)
        } else {
            // Handle complete empty state
            setCenterOfMass([0, 0, 0])
        }

        // The prerendered preview frames the camera above, but it is a picture of
        // the defaults, not a render: no print estimate or model info from it.
        if (PRERENDERED_PREVIEW_PART in geometriesRef.current) return
        onGeometryStats?.({
            total: {
                volumeMm3: totalVolume,
                boundingBox: box ? dimsOf(box) : null,
                largestPart,
                triangleCount: Math.round(totalTriangles),
            },
            parts: perPartStats,
        })
    }, [onGeometryStats, frame])

    const handleGeometry = useCallback((partType: string, geometry: THREE.BufferGeometry) => {
        geometriesRef.current[partType] = geometry
        geometry.computeBoundingBox()
        recalculateSceneStats()
        if (isGeomCoreBrowserEnabled()) {
            // Experimental: re-derive the stats from geom-core's WASM once it has analysed this part.
            void prefetchGeomCoreMetrics(geometry).then((cached) => {
                if (cached && geometriesRef.current[partType] === geometry) recalculateSceneStats()
            })
        }
    }, [recalculateSceneStats])

    const handleGeometryRemove = useCallback((partType: string) => {
        if (geometriesRef.current[partType]) {
            delete geometriesRef.current[partType]
            recalculateSceneStats()
        }
    }, [recalculateSceneStats])

    const { language, t } = useLanguage()
    const { theme } = useTheme()
    const { getCameraViews, getViewerConfig, getLabel, getMode, manifest } = useManifest()

    // Helper: get the precomputed initial bounding box for the current mode from the manifest
    const getModeBbox = useCallback((modeId: string): { center_mm: number[]; max_dim_mm: number } | null => {
        const mode = manifest?.modes?.find(m => m.id === modeId)
        return (mode?.initial_bbox as { center_mm: number[]; max_dim_mm: number } | undefined) || null
    }, [manifest])

    const viewerAxisColors = manifest?.viewer?.axis_colors as { x?: string; y?: string; z?: string } | undefined
    const axisColors: [string, string, string] = viewerAxisColors
        ? [viewerAxisColors.x || DEFAULT_AXIS_COLORS[0], viewerAxisColors.y || DEFAULT_AXIS_COLORS[1], viewerAxisColors.z || DEFAULT_AXIS_COLORS[2]]
        : DEFAULT_AXIS_COLORS as [string, string, string]
    const cameraViews = getCameraViews()
    const viewerConfig = getViewerConfig()
    const defaultColor = (viewerConfig.default_color as string) || "#e5e7eb"
    // The preview is one mesh of the first mode's parts, and nothing says which triangles are
    // whose. So it wears a look only when all of them share it, and a colour only when there is one.
    const previewParts = manifest?.modes?.[0]?.parts ?? []
    const previewLook = previewParts.every(id => looks[id] === looks[previewParts[0]]) ? looks[previewParts[0]] ?? 'plain' : 'plain'
    const previewColor = previewParts.length === 1 && previewLook !== 'plain' ? colors[previewParts[0]] : undefined
    const sweepActive = Array.isArray(sweepFrames) && sweepFrames.length > 0
    const isoView = cameraViews.find(v => v.id === 'iso') || cameraViews[0]
    const initialCameraPos: [number, number, number] = (isoView?.position || [50, 50, 50]) as [number, number, number]
    // The canvas takes its first camera before the project's manifest is in, so `frame` has to know the side too.
    useLayoutEffect(() => { openingSideRef.current = initialCameraPos })

    // Structural parts: in grid mode but not in assembly mode (e.g. rods, stoppers)
    const gridMode = getMode('grid')
    const assemblyMode = getMode('assembly')
    const structuralPartIds = useMemo(() => {
        if (!gridMode || !assemblyMode) return []
        return gridMode.parts.filter(p => !assemblyMode.parts.includes(p))
    }, [gridMode, assemblyMode])

    const [showAxes, setShowAxes] = useState(true)
    const [activeView, setActiveView] = useState('iso')
    const [animReady, setAnimReady] = useState(false)
    const [animError, setAnimError] = useState(false)
    // Sticky record of "the animated grid gave up and turned itself off".
    // `animError` cannot carry this: onError sets animError AND animating=false,
    // and the reset below immediately clears animError because animating
    // just became false — so the error state is erased within a tick and nothing
    // outside the component can ever observe it. That invisibility is what made
    // the e2e read an app-initiated revert as a click that never landed. This
    // flag survives the revert and is cleared only by an explicit user toggle.
    const [animAborted, setAnimAborted] = useState(false)

    // When the mode changes AND loading completes (progress reaches 100), position the camera
    // where the manifest says the parts will be. Once per mode: a re-render is not a new view.
    const placedModeRef = React.useRef<string | null>(null)
    useEffect(() => {
        const bbox = getModeBbox(mode)
        if (!bbox || !sceneRef.current || progress < 100 || placedModeRef.current === mode) return
        placedModeRef.current = mode

        // Seed what is framed so geometry load won't trigger a redundant jump
        // (only re-animates if the parts are off the precomputed centre or size by more than 1mm)
        const box = new Box3().setFromCenterAndSize(new Vector3(...bbox.center_mm), new Vector3().setScalar(bbox.max_dim_mm))
        framedBoxRef.current = box
        frame(box, 0.4)
    }, [mode, getModeBbox, progress, frame])

    // Forget animReady and animError when the animation is toggled off, during the
    // render that sees the change, so the next run starts from "preparing".
    const [wasAnimating, setWasAnimating] = useState(animating)
    if (wasAnimating !== animating) {
        setWasAnimating(animating)
        if (!animating) { setAnimReady(false); setAnimError(false) }
    }

    const getHighlightMode = useCallback((partType: string): HighlightMode => {
        // Assembly mode takes priority
        if (assemblyActive) {
            const isVisible = visibleParts.includes(partType)
            if (!isVisible) return 'hidden'
            const isHighlighted = highlightedParts.includes(partType)
            return isHighlighted ? 'highlight' : 'ghost'
        }

        // Parameter preview: highlight affected parts, ghost others
        if (hoveredParam?.hint?.affected_parts && hoveredParam.hint.affected_parts.length > 0) {
            const isAffected = hoveredParam.hint.affected_parts.includes(partType)
            return isAffected ? 'preview' : 'ghost'
        }

        if (focusedParts.length > 0) return focusedParts.includes(partType) ? 'preview' : 'ghost'

        return 'normal'
    }, [assemblyActive, highlightedParts, visibleParts, hoveredParam, focusedParts])

    useImperativeHandle(ref, () => ({
        captureSnapshot: () => sceneRef.current?.captureSnapshot(),
        setCameraView: (view: string) => {
            sceneRef.current?.setCameraView(view)
            setActiveView(view)
        },
        animateTo: (position: number[], target?: number[] | null, duration?: number) => sceneRef.current?.animateTo?.(position, target, duration),
        getCameraState: () => sceneRef.current?.getCameraState?.(),
    }))

    const handleViewChange = useCallback((view: string) => {
        sceneRef.current?.setCameraView(view)
        setActiveView(view)
    }, [])

    // The parts are framed on the middle of their box, so the camera turns about it too:
    // about the centre of mass, lopsided parts would run off one side.
    const orbitTarget = useMemo(
        () => (sceneBox ? sceneBox.getCenter(new Vector3()).toArray() : [0, 0, 0]),
        [sceneBox],
    )

    const floor = useMemo(() => {
        const diagonal = sceneBox?.getSize(new Vector3()).length() ?? 0
        const square = (unit === 'in' ? 25.4 : 10) * (diagonal > FLOOR_LARGE_SQUARES_MM ? 10 : 1)
        return { fade: Math.max(FLOOR_FADE_MM, FLOOR_FADE_DIAGONALS * diagonal), square }
    }, [sceneBox, unit])

    const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    const bgColor = isDark ? '#09090b' : '#f4f4f5'
    const isMobile = useIsMobile()
    const fov = useResponsiveFov()
    const renderScale = useRenderScale()
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR) * renderScale
    const [reducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)

    return (
        <div
            className="relative h-full w-full"
            style={{ touchAction: 'none' }}
            // Machine-readable render state for e2e. `loading` is exactly the
            // condition under which LoadingOverlay covers the viewer with an
            // `inset-0 z-50` sheet that intercepts pointer events, so tests can
            // wait on "idle" instead of guessing at the overlay's visibility.
            data-testid="viewer-root"
            data-render-state={loading ? 'rendering' : 'idle'}
            data-sweep-frame={sweepActive ? sweepFrameIndex : undefined}
            data-render-scale={renderScale}
        >
            <LoadingOverlay loading={loading} progress={progress} progressPhase={progressPhase} t={t} />

            {animating && mode === 'grid' && !animReady && !animError && (
                <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none" aria-live="polite">
                    <div className="flex flex-col items-center gap-2 rounded-lg bg-background backdrop-blur-sm px-6 py-4 opacity-90">
                        <div className="text-sm font-medium">{t("anim.preparing")}</div>
                        <div className="h-1.5 w-32 overflow-hidden rounded-full bg-secondary">
                            <div className="h-full w-full bg-primary motion-safe:animate-pulse rounded-full" />
                        </div>
                    </div>
                </div>
            )}

            <button
                type="button"
                data-testid="axes-toggle"
                onClick={() => setShowAxes(s => !s)}
                className="absolute top-2 left-2 z-10 flex items-center justify-center w-11 h-11 rounded bg-background/90 border border-border hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={showAxes ? t("viewer.hide_axes") : t("viewer.show_axes")}
                aria-label={showAxes ? t("viewer.hide_axes") : t("viewer.show_axes")}
            >
                <Grid3x3 className={`h-4 w-4 ${showAxes ? '' : 'opacity-50'}`} aria-hidden="true" />
            </button>

            {setOrthoCamera && (
                <button
                    onClick={() => setOrthoCamera(v => !v)}
                    className="absolute top-2 left-14 z-10 flex items-center justify-center w-11 h-11 rounded bg-background/90 border border-border hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title={orthoCamera ? t("viewer.ortho_on") : t("viewer.ortho_off")}
                    aria-label={orthoCamera ? t("viewer.ortho_on") : t("viewer.ortho_off")}
                    data-testid="ortho-toggle"
                >
                    {orthoCamera ? <Square className="h-4 w-4" aria-hidden="true" /> : <Box className="h-4 w-4" aria-hidden="true" />}
                </button>
            )}

            {mode === 'grid' && setAnimating && (
                <button
                    data-testid="animation-toggle"
                    onClick={() => { setAnimAborted(false); setAnimating(a => !a) }}
                    className="absolute top-16 left-2 z-10 flex items-center justify-center w-11 h-11 rounded bg-background/90 border border-border hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title={animating ? t("viewer.pause_anim") : t("viewer.play_anim")}
                    aria-pressed={animating}
                    aria-label={animating ? t("viewer.pause_anim") : t("viewer.play_anim")}
                    // The animated grid resets `animating` to false by itself when
                    // its geometry fetch/parse fails (see AnimatedGrid onError
                    // below). Without this attribute an e2e cannot tell "the user
                    // toggled it off" from "the app gave up", and reads the revert
                    // as a click that never landed. Surface the three states.
                    data-anim-state={animAborted ? 'error' : animating ? (animReady ? 'playing' : 'preparing') : 'paused'}
                >
                    {animating ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                </button>
            )}

            {/* Camera view controls — compact dropdown on mobile, button grid on desktop */}
            <div className="absolute top-2 right-2 z-10">
                {/* Mobile: compact select dropdown */}
                <select
                    value={activeView}
                    onChange={(e) => handleViewChange(e.target.value)}
                    className="sm:hidden min-h-[44px] px-2 py-1 text-base font-medium rounded bg-background/90 border border-border cursor-pointer"
                    aria-label={t('viewer.camera')}
                >
                    {cameraViews.map(view => (
                        <option key={view.id} value={view.id}>
                            {getLabel(view, 'label', language)}
                        </option>
                    ))}
                </select>

                {/* Desktop: button grid */}
                <div className="hidden sm:flex flex-wrap gap-1 rounded bg-background/90 border border-border p-0.5 max-w-[calc(100vw-5rem)]">
                    {cameraViews.map(view => (
                        <button
                            key={view.id}
                            type="button"
                            aria-pressed={activeView === view.id}
                            onClick={() => handleViewChange(view.id)}
                            className={`px-2 py-1 min-h-[44px] min-w-[44px] text-xs rounded font-medium transition-colors ${activeView === view.id
                                ? 'bg-primary text-primary-foreground'
                                : 'hover:bg-muted text-muted-foreground'
                                }`}
                        >
                            {getLabel(view, 'label', language)}
                        </button>
                    ))}
                </div>
            </div>

            <ErrorBoundary t={t}>
                <Canvas shadows frameloop="demand" dpr={dpr} className="h-full w-full" camera={{ position: initialCameraPos, fov, far: CAMERA_FAR_MM, up: SCENE_UP_VECTOR }} gl={{ preserveDrawingBuffer: true, localClippingEnabled: clippingEnabled }}>
                    <color attach="background" args={[bgColor]} />
                    <ViewerPerformance />
                    <KeepRendering active={(animating && mode === 'grid') || !!hoveredParam} />
                    <SceneController ref={sceneRef} cameraViews={cameraViews} bounds={sceneBox} target={orbitTarget} />

                    {/* No position or zoom here: SceneController places it and fits the part. */}
                    {orthoCamera && (
                        <OrthographicCamera makeDefault far={CAMERA_FAR_MM} up={SCENE_UP_VECTOR} />
                    )}

                    <SceneEnvironment preset={environmentPreset} />
                    <ambientLight intensity={0.3 * lightIntensity} />
                    <pointLight position={[10, 10, 10]} intensity={0.5 * lightIntensity} />

                    {/* @ts-expect-error target accepts number[] at runtime */}
                    <OrbitControls makeDefault enableDamping={!reducedMotion} up={SCENE_UP_VECTOR} minDistance={ORBIT_MIN_DISTANCE_MM} maxDistance={ORBIT_MAX_DISTANCE_MM} target={orbitTarget} />
                    <GizmoHelper alignment="bottom-left" margin={isMobile ? [40, 40] : [60, 60]}>
                        <GizmoViewport axisColors={axisColors} labelColor="white" />
                    </GizmoHelper>

                    {/* A sweep's frames differ in size, so each one is measured by itself. */}
                    <ModelOrigin bounds={sweepActive ? null : sceneBox}>
                        <Grid
                            args={FLOOR_SQUARE}
                            infiniteGrid
                            followCamera
                            sectionSize={floor.square}
                            sectionThickness={1.5}
                            sectionColor={isDark ? '#4b5563' : '#9ca3af'}
                            cellSize={floor.square / 10}
                            cellThickness={0.8}
                            cellColor={isDark ? '#4b5563' : '#cbd5e1'}
                            fadeDistance={floor.fade}
                            fadeStrength={1.5}
                            rotation={[Math.PI / 2, 0, 0]}
                        />
                        {showAxes && <NumberedAxes axisColors={axisColors} />}
                    </ModelOrigin>

                    {clippingEnabled && (
                        <ClippingPlane axis={clippingAxis} position={clippingPosition} bbox={sceneBox} />
                    )}

                    {measureMode && (
                        <MeasureTool active={measureMode} onMeasure={onMeasure} measurements={measurements} formatDimension={formatDimension ?? undefined} />
                    )}

                    {thicknessData && thicknessData.points?.length > 0 && (
                        <ThicknessOverlay points={thicknessData.points} thicknesses={thicknessData.thicknesses} />
                    )}

                    {overhangData && overhangData.points?.length > 0 && (
                        <OverhangOverlay points={overhangData.points} angles={overhangData.angles} threshold={overhangData.threshold_deg} />
                    )}

                    {hoveredParam && !assemblyActive && !headDiffMode && !loading && parts.length > 0 && (
                        <ParameterPreviewOverlay
                            hoveredParam={hoveredParam}
                            sceneBox={sceneBox}
                            centerOfMass={centerOfMass}
                            cachedVariants={cachedVariants}
                        />
                    )}

                    {sweepActive && (
                        <group>
                            {sweepFrames!.map((frame, i) => (
                                <group key={i} visible={i === sweepFrameIndex}>
                                    {frame.parts.map((part) => (
                                        <Suspense key={part.part} fallback={null}>
                                            <Model
                                                url={part.url}
                                                partType={`sweep-${i}-${part.part}`}
                                                color={colors[part.part] || defaultColor}
                                                wireframe={wireframe}
                                                look={looks[part.part] ?? 'plain'}
                                                grain={partGrain(manifest?.parts, part.part)}
                                                highlightMode="normal"
                                                isDark={isDark}
                                            />
                                        </Suspense>
                                    ))}
                                </group>
                            ))}
                        </group>
                    )}

                    <group visible={!sweepActive}>
                    <Suspense fallback={null}>
                        {parts.length > 0 ? (
                            <>
                                <BoundingBoxHelper boundingBox={boundingBox} box={sceneBox} formatDimension={formatDimension ?? null}>
                                    {/* 3D Git Diff Mode */}
                                    {headDiffMode ? (
                                        <group>
                                            {headParts.map((part) => (
                                                <Model
                                                    key={`head-${part.type}`}
                                                    url={part.url}
                                                    isGlb={part.isGlb}
                                                    partType={`head-${part.type}`}
                                                    color="#ef4444" // red
                                                    wireframe={false}
                                                    look="plain"
                                                    onGeometry={handleGeometry}
                                                    onGeometryRemove={handleGeometryRemove}
                                                    highlightMode="ghost"
                                                    isDark={isDark} stressData={stressData}
                                                />
                                            ))}
                                            {parts.map((part) => (
                                                <Model
                                                    key={`diff-${part.type}`}
                                                    url={part.url}
                                                    isGlb={part.isGlb}
                                                    partType={`diff-${part.type}`}
                                                    color="#22c55e" // green
                                                    wireframe={false}
                                                    look="plain"
                                                    onGeometry={handleGeometry}
                                                    onGeometryRemove={handleGeometryRemove}
                                                    highlightMode="ghost"
                                                    isDark={isDark} stressData={stressData}
                                                />
                                            ))}
                                        </group>
                                    ) : (
                                        <>
                                            {/* Structural parts (grid-only, e.g. rods/stoppers) — always visible */}
                                            <group>
                                                {/* eslint-disable-next-line react-hooks/refs -- R3F geometry ref for explode displacement */}
                                                {parts.filter(p => structuralPartIds.includes(p.type)).map((part) => {
                                                    const geom = geometriesRef.current[part.type]
                                                    const centroid = geom ? centroidOf(geom) : null
                                                    const centroidVec = centroid ? new Vector3(centroid.x, centroid.y, centroid.z) : null
                                                    const displacement: [number, number, number] = explodeFactor > 0 && centroidVec
                                                        ? centroidVec.sub(new Vector3(...centerOfMass)).multiplyScalar(explodeFactor).toArray() as [number, number, number]
                                                        : [0, 0, 0]

                                                    // Kinematic Calculation
                                                    const kinematicValue = (params.kinematic_value as number) || 0
                                                    const kDef = getKinematicDef(manifest, part.type, mode)
                                                    const kRot: [number, number, number] = [0, 0, 0]
                                                    let origin: [number, number, number] = [0, 0, 0]
                                                    
                                                    if (kDef?.type === 'rotation' && kDef.range && kDef.axis) {
                                                        const angle = kDef.range[0] + (kDef.range[1] - kDef.range[0]) * kinematicValue
                                                        const ax = kDef.axis.join(',')
                                                        const rad = angle * Math.PI / 180
                                                        if (ax === '1,0,0') kRot[0] = rad
                                                        if (ax === '0,1,0') kRot[1] = rad
                                                        if (ax === '0,0,1') kRot[2] = rad
                                                        if (kDef.origin) origin = kDef.origin
                                                    }

                                                    let innerContent = (
                                                        <Model
                                                            url={part.url}
                                                            isGlb={part.isGlb}
                                                            partType={part.type}
                                                            color={colors[part.type] || defaultColor}
                                                            wireframe={wireframe}
                                                            look={looks[part.type] ?? 'plain'}
                                                            grain={partGrain(manifest?.parts, part.type)}
                                                            onGeometry={handleGeometry}
                                                            onGeometryRemove={handleGeometryRemove}
                                                            highlightMode={getHighlightMode(part.type)}
                                                            isDark={isDark} stressData={stressData}
                                                        />
                                                    )

                                                    if (kDef?.origin) {
                                                        innerContent = (
                                                            <group position={origin}>
                                                                <group rotation={kRot}>
                                                                    <group position={[-origin[0], -origin[1], -origin[2]] as [number, number, number]}>
                                                                        {innerContent}
                                                                    </group>
                                                                </group>
                                                            </group>
                                                        )
                                                    }

                                                    return (
                                                        <group key={part.type} position={displacement}>
                                                            {innerContent}
                                                        </group>
                                                    )
                                                })}
                                            </group>
                                            {/* Assembly parts — hidden when animated grid is active */}
                                            <group visible={!(animating && mode === 'grid' && animReady)}>
                                                {/* eslint-disable-next-line react-hooks/refs -- R3F geometry ref for explode displacement */}
                                                {parts.filter(p => !structuralPartIds.includes(p.type)).map((part) => {
                                                    const geom = geometriesRef.current[part.type]
                                                    const centroid = geom ? centroidOf(geom) : null
                                                    const centroidVec = centroid ? new Vector3(centroid.x, centroid.y, centroid.z) : null
                                                    const displacement: [number, number, number] = explodeFactor > 0 && centroidVec
                                                        ? centroidVec.sub(new Vector3(...centerOfMass)).multiplyScalar(explodeFactor).toArray() as [number, number, number]
                                                        : [0, 0, 0]

                                                    // Kinematic Calculation
                                                    const kinematicValue = (params.kinematic_value as number) || 0
                                                    const kDef = getKinematicDef(manifest, part.type, mode)
                                                    const kRot: [number, number, number] = [0, 0, 0]
                                                    let origin: [number, number, number] = [0, 0, 0]
                                                    
                                                    if (kDef?.type === 'rotation' && kDef.range && kDef.axis) {
                                                        const angle = kDef.range[0] + (kDef.range[1] - kDef.range[0]) * kinematicValue
                                                        const ax = kDef.axis.join(',')
                                                        const rad = angle * Math.PI / 180
                                                        if (ax === '1,0,0') kRot[0] = rad
                                                        if (ax === '0,1,0') kRot[1] = rad
                                                        if (ax === '0,0,1') kRot[2] = rad
                                                        if (kDef.origin) origin = kDef.origin
                                                    }

                                                    let innerContent = (
                                                        <Model
                                                            url={part.url}
                                                            isGlb={part.isGlb}
                                                            partType={part.type}
                                                            color={colors[part.type] || defaultColor}
                                                            wireframe={wireframe}
                                                            look={looks[part.type] ?? 'plain'}
                                                            grain={partGrain(manifest?.parts, part.type)}
                                                            onGeometry={handleGeometry}
                                                            onGeometryRemove={handleGeometryRemove}
                                                            highlightMode={getHighlightMode(part.type)}
                                                            isDark={isDark} stressData={stressData}
                                                        />
                                                    )

                                                    if (kDef?.origin) {
                                                        innerContent = (
                                                            <group position={origin}>
                                                                <group rotation={kRot}>
                                                                    <group position={[-origin[0], -origin[1], -origin[2]] as [number, number, number]}>
                                                                        {innerContent}
                                                                    </group>
                                                                </group>
                                                            </group>
                                                        )
                                                    }

                                                    return (
                                                        <group key={part.type} position={displacement}>
                                                            {innerContent}
                                                        </group>
                                                    )
                                                })}
                                            </group>
                                        </>
                                    )}
                                </BoundingBoxHelper>
                                {/* Animated grid — mounted when animating, visible once ready */}
                                {animating && mode === 'grid' && (
                                    <group visible={animReady}>
                                        <AnimatedGrid
                                            params={params}
                                            colors={colors}
                                            looks={looks}
                                            wireframe={wireframe}
                                            onReady={() => setAnimReady(true)}
                                            onError={() => { setAnimError(true); setAnimAborted(true); setAnimating?.(false) }}
                                            // The grid went away before its geometry arrived (mode
                                            // switch, unmount mid-fetch). Nothing is animating, so
                                            // the toggle must not keep reporting "preparing".
                                            onCancelled={() => { setAnimReady(false); setAnimating?.(false) }}
                                        />
                                    </group>
                                )}
                            </>
                        ) : prerenderedPreviewUrl ? (
                            <group>
                                <Model
                                    key={prerenderedPreviewUrl}
                                    url={prerenderedPreviewUrl}
                                    isGlb
                                    meshopt
                                    creaseAngleDeg={PREVIEW_CREASE_ANGLE_DEG}
                                    partType={PRERENDERED_PREVIEW_PART}
                                    color={previewColor || defaultColor}
                                    wireframe={wireframe}
                                    look={previewLook}
                                    onGeometry={handleGeometry}
                                    onGeometryRemove={handleGeometryRemove}
                                    onLoadError={() => onPrerenderedPreviewError?.(prerenderedPreviewUrl)}
                                    highlightMode="normal"
                                    isDark={isDark}
                                />
                            </group>
                        ) : null}
                    </Suspense>
                    </group>
                    <InvalidateOnCommit />
                </Canvas>
            </ErrorBoundary>
        </div>
    )
})

Viewer.displayName = "Viewer"

export default Viewer
