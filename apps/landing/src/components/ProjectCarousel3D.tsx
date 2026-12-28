import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { useCarouselNavigation } from './useCarouselNavigation';
import { GLBErrorBoundary } from './GLBErrorBoundary';
import type { GalleryItem } from '../lib/gallery';
import type { GalleryLabels } from './CommonsGallery';
import { modelUrl, type ModelsManifest } from '../lib/models-manifest';
import { PREVIEW_CREASE_ANGLE_DEG } from '../lib/creaseNormals';
import { shadeWithCreaseNormals } from '../lib/creaseShading';
import type { Tier } from '../lib/tier';

/**
 * The 3D stage of the gallery: a ring of live meshes. This module — and the
 * `vendor-three` chunk it pulls in — is imported lazily by `CommonsGallery`
 * only on the lite/full tiers, so nothing here runs for a still-tier visitor.
 *
 * Meshes come from `public/models` via the manifest: meshopt-compressed LOD1
 * files when the pipeline has produced them (`GLTFLoader.setMeshoptDecoder`),
 * the legacy uncompressed `<slug>.glb` otherwise. The render loop pauses while
 * the stage is off-screen or the tab is hidden: a carousel nobody is looking
 * at should cost nothing.
 */

const DragIcon = ({ browse, tilt }: { browse: boolean; tilt: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0" aria-hidden="true">
    {browse && <path d="M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4" />}
    {tilt && <path d="M12 2v20M8 6l4-4 4 4m-8 12 4 4 4-4" />}
  </svg>
);
const ChevronLeftIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <polyline points="15 18 9 12 15 6"></polyline>
  </svg>
);
const ChevronRightIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <polyline points="9 18 15 12 9 6"></polyline>
  </svg>
);

// A stale model URL can outlive the asset. Treat a missing preview as
// unavailable so the matching thumbnail stays usable within the same stage.
class GalleryModelLoader extends THREE.Loader<GLTF | null> {
  private readonly decoder = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

  load(url: string, done: (asset: GLTF | null) => void, progress?: (event: ProgressEvent) => void) {
    this.decoder.load(url, done, progress, () => done(null));
  }
}

type ModelReady = (url: string) => void;

function LoadedModel({ url, onReady }: { url: string; onReady: ModelReady }) {
  const gltf = useLoader(GalleryModelLoader, url);
  const scene = useMemo(() => {
    if (!gltf) return null;
    const root = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(root);
    const center = new THREE.Vector3();
    box.getCenter(center);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    if (!(maxDim > 0) || !Number.isFinite(maxDim)) return null;
    const scale = 2.5 / maxDim;
    // The pipeline's LOD files carry POSITION only (no normals, no materials: the page owns
    // the look). Left to itself three.js flat-shades such a mesh and every triangle of the
    // decimated preview shows; crease-angle normals shade round faces as round and keep real
    // edges sharp. See docs/guides/landing-models-pipeline.md.
    const creased = shadeWithCreaseNormals(root, PREVIEW_CREASE_ANGLE_DEG);
    const material = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.4, metalness: 0.1 });
    root.traverse((child: any) => {
      if (child.isMesh) child.material = material;
    });
    return { root, scale, center, owned: [...creased, material] };
  }, [gltf]);
  // The shaded copies and the material belong to this clone, not to the loader's cache.
  useEffect(() => () => scene?.owned.forEach((resource) => resource.dispose()), [scene]);
  useEffect(() => {
    if (scene) onReady(url);
  }, [scene, onReady, url]);
  if (!scene) return null;
  const { root, scale, center } = scene;
  return (
    <group scale={scale} position={[-center.x * scale, -center.y * scale, -center.z * scale]}>
      <primitive object={root} />
    </group>
  );
}

function CarouselItem({ url, index, total, radius, tilt, onReady }: {
  url: string | null;
  index: number;
  total: number;
  radius: number;
  tilt?: React.RefObject<number>;
  onReady: ModelReady;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const modelRef = useRef<THREE.Group>(null);
  const angle = (index / total) * Math.PI * 2;
  const x = Math.sin(angle) * radius;
  const z = Math.cos(angle) * radius;
  const worldPos = useMemo(() => new THREE.Vector3(), []);
  const targetScale = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    if (!groupRef.current || !modelRef.current) return;
    groupRef.current.getWorldPosition(worldPos);
    const dist = Math.sqrt(worldPos.x * worldPos.x + worldPos.z * worldPos.z);
    const active = dist < radius * 0.5;
    // Through-holes must show the background, never the opposite model.
    groupRef.current.visible = worldPos.z > -radius;
    // The outer group's fixed yaw cancels the ring's turn at the front.
    // Apply pitch inside that frame so every selection tilts the same way.
    const rotation = modelRef.current.rotation;
    const pitch = active && tilt ? tilt.current : 0;
    rotation.set(pitch, active ? rotation.y + 0.005 : rotation.y * 0.9, 0);
    const s = active ? 1.2 : 0.6;
    groupRef.current.scale.lerp(targetScale.set(s, s, s), 0.1);
  });

  return (
    <group ref={groupRef} position={[x, 0, z]} rotation={[0, angle, 0]}>
      <group ref={modelRef}>
        {url && (
          <GLBErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <LoadedModel url={url} onReady={onReady} />
            </Suspense>
          </GLBErrorBoundary>
        )}
      </group>
    </group>
  );
}

function CarouselTrack({ urls, steps, offset, activeIndex, tilt, onReady }: {
  urls: Array<string | null>;
  steps: number;
  offset: React.RefObject<number>;
  activeIndex: number;
  tilt: React.RefObject<number>;
  onReady: ModelReady;
}) {
  const numItems = urls.length;
  const gap = 3.5;
  const radius = Math.max(4, (numItems * gap) / (2 * Math.PI));
  const trackRef = useRef<THREE.Group>(null as any);

  useFrame((_state, delta) => {
    if (trackRef.current) {
      const targetRotation = -(steps + offset.current) * ((Math.PI * 2) / numItems);
      trackRef.current.rotation.y += (targetRotation - trackRef.current.rotation.y) * Math.min(1, 5 * delta);
    }
  });

  return (
    <group ref={trackRef as any} position={[0, 0, -radius]}>
      {urls.map((url, i) => (
        <CarouselItem key={`${i}:${url ?? 'none'}`} url={url} index={i} total={numItems} radius={radius} tilt={i === activeIndex ? tilt : undefined} onReady={onReady} />
      ))}
    </group>
  );
}

function CarouselDetails({
  project, index, total, labels, studioUrl, mouse, live, step,
}: {
  project: GalleryItem;
  index: number;
  total: number;
  labels: GalleryLabels;
  studioUrl: string;
  mouse: boolean;
  live: boolean;
  step: (by: number) => void;
}) {
  const navigation = 'stage-scroll-target inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  return (
    <div className="flex min-w-0 flex-col gap-3 bg-card p-4 text-card-foreground sm:p-5 short-stage:gap-2 lg:gap-5 lg:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2 short-stage:gap-1">
        <div className="flex items-center gap-1">
          {total > 1 && (
            <button type="button" className={navigation} aria-label={labels.prev} onClick={() => step(-1)}>
              <ChevronLeftIcon className="h-5 w-5" />
            </button>
          )}
          <span className="min-w-12 text-center font-mono text-sm tabular-nums" data-testid="stage-counter">
            {index + 1} / {total}
          </span>
          {total > 1 && (
            <button type="button" className={navigation} aria-label={labels.next} onClick={() => step(1)}>
              <ChevronRightIcon className="h-5 w-5" />
            </button>
          )}
        </div>
        {(total > 1 || (mouse && live)) && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground short-stage:flex-1 short-stage:gap-1">
            <DragIcon browse={total > 1} tilt={mouse && live} />
            {mouse ? labels.drag : labels.swipe}
          </span>
        )}
      </div>
      <div className="my-auto min-w-0 space-y-2 short-stage:space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
          {project.isHyperobject && (
            <span className="font-medium uppercase tracking-wide text-primary-readable">{labels.hyperobject}</span>
          )}
          <span className="text-muted-foreground">{labels.categories[project.category] ?? project.category}</span>
        </div>
        <h3 aria-live="polite" className="text-lg font-bold leading-tight tracking-tight [overflow-wrap:anywhere] lg:text-2xl">
          {project.name}
        </h3>
        <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground short-stage:leading-5 lg:line-clamp-3 lg:text-base">{project.description}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 short-stage:pt-2">
        <a
          href={`${studioUrl}/project/${project.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="stage-scroll-target inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {labels.openStudio}
          <span aria-hidden="true">→</span>
        </a>
        {live && <span className="text-xs text-muted-foreground">{labels.live}</span>}
      </div>
    </div>
  );
}

/** Render only while someone can see it: on-screen and in a visible tab. */
function useShouldRender(ref: React.RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true);
  const [visible, setVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'));
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return inView && visible;
}

export interface ProjectCarousel3DProps {
  lang?: string;
  tier: Tier;
  labels: GalleryLabels;
  projects: GalleryItem[];
  manifest: ModelsManifest | null;
  note?: string;
  studioUrl: string;
}

export default function ProjectCarousel3D({ tier, labels, projects, manifest, note, studioUrl }: ProjectCarousel3DProps) {
  const count = projects.length;
  const { index: activeIndex, steps, offset, tilt, step, handlers } = useCarouselNavigation(count);
  const [ready, setReady] = useState<Set<string>>(() => new Set());
  const onReady = React.useCallback((url: string) => {
    setReady((current) => current.has(url) ? current : new Set(current).add(url));
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldRender = useShouldRender(containerRef);

  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    const handler = (e: MediaQueryListEvent | MediaQueryList) => setIsMobile(e.matches);
    handler(mql);
    mql.addEventListener('change', handler as (e: MediaQueryListEvent) => void);
    return () => mql.removeEventListener('change', handler as (e: MediaQueryListEvent) => void);
  }, []);

  // A touchscreen laptop can alternate between a swipe and a mouse.
  const [mouse, setMouse] = useState<boolean | null>(null);
  function notePointer(event: React.PointerEvent<HTMLDivElement>) {
    setMouse(event.pointerType === 'mouse');
  }

  const urls = useMemo(() => projects.map((p) => modelUrl(manifest, p.slug, 'lod1')), [projects, manifest]);
  const activeProject = projects[activeIndex];
  const activeUrl = urls[activeIndex];
  const live = !!activeUrl && ready.has(activeUrl);
  const lite = tier === 'lite';
  const fov = isMobile ? 60 : 45;
  const dpr: [number, number] = lite || isMobile ? [1, 1] : [1, 2];

  return (
    <div
      ref={containerRef}
      data-testid="commons-stage"
      data-stage-tier={tier}
      className="w-full overflow-hidden rounded-xl border border-border bg-card"
    >
      {note && count > 0 && (
        <p className="border-b border-border px-4 py-2 text-sm text-muted-foreground">{note}</p>
      )}
      <div className="grid min-w-0 sm:grid-cols-[minmax(0,1fr)_minmax(18rem,39%)]">
        <div
          data-testid="stage-viewport"
          className={`stage-scroll-target relative min-h-[clamp(13rem,40svh,22rem)] min-w-0 bg-zinc-950 sm:min-h-[clamp(16rem,48svh,32rem)] ${count > 1 ? 'touch-pan-y touch-pinch-zoom' : ''} ${count > 1 || live ? 'select-none cursor-grab active:cursor-grabbing' : ''}`}
          // A pen press can generate a second, pressed mouse enter.
          // Only an idle hover or a new press should change the hint.
          onPointerEnter={(event) => { if (event.buttons === 0) notePointer(event); }}
          onPointerDownCapture={notePointer}
          {...(count > 1 || live ? handlers : {})}
        >
          <div className="pointer-events-none absolute inset-0">
            <Canvas
              camera={{ position: [0, 0, 6], fov }}
              className="w-full h-full flex-grow"
              dpr={dpr}
              frameloop={shouldRender ? 'always' : 'never'}
              gl={{ antialias: !lite, powerPreference: lite ? 'low-power' : 'default' }}
            >
              <color attach="background" args={['#0a0a0a']} />
              <ambientLight intensity={0.6} />
              <directionalLight position={[-5, 5, 5]} intensity={0.6} />
              <pointLight position={[0, 5, -5]} intensity={0.5} />
              <Suspense fallback={null}>
                {projects.length > 0 && (
                  <CarouselTrack urls={urls} steps={steps} offset={offset} activeIndex={activeIndex} tilt={tilt} onReady={onReady} />
                )}
                {!lite && !isMobile && <ContactShadows position={[0, -2, 0]} opacity={0.4} scale={20} blur={2} far={4.5} />}
              </Suspense>
            </Canvas>
          </div>
          {activeProject && !live && (
            <img
              alt={activeProject.name}
              src={activeProject.thumbnail}
              className="pointer-events-none absolute inset-0 h-full w-full bg-zinc-950 object-contain"
            />
          )}
        </div>
        {activeProject ? (
          <CarouselDetails
            project={activeProject}
            index={activeIndex}
            total={count}
            labels={labels}
            studioUrl={studioUrl}
            mouse={mouse ?? !isMobile}
            live={live}
            step={step}
          />
        ) : (
          <p className="self-center p-5 text-muted-foreground">{labels.noResults}</p>
        )}
      </div>
    </div>
  );
}
