import { afterEach, describe, it, expect, vi } from 'vitest'
import * as THREE from 'three'
import { render, screen, fireEvent, act } from '@testing-library/react'

// Run the same frame listeners as the mounted track and its two children.
const track = vi.hoisted(() => ({
  asset: null as { scene: THREE.Group } | null,
  frames: new Set<(state: unknown, delta: number) => void>(),
}))

vi.mock('@react-three/fiber', async () => {
  const { useLayoutEffect } = await import('react')
  return {
    Canvas: ({ children, frameloop }: any) => <div data-testid="canvas" data-frameloop={frameloop}>{children}</div>,
    useFrame(frame: (state: unknown, delta: number) => void) {
      useLayoutEffect(() => {
        track.frames.add(frame)
        return () => { track.frames.delete(frame) }
      }, [frame])
    },
    useLoader: () => track.asset,
  }
})
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
}))
vi.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({ GLTFLoader: class { setMeshoptDecoder() {} } }))
vi.mock('three/examples/jsm/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: {} }))
vi.mock('./GLBErrorBoundary', () => ({ GLBErrorBoundary: ({ children }: any) => <>{children}</> }))

import ProjectCarousel3D from './ProjectCarousel3D'
import type { GalleryLabels } from './CommonsGallery'

const LABELS: GalleryLabels = {
  search: 'Buscar', allCategories: 'Todas', allDomains: 'Todos', showMore: 'Ver más', showing: '{shown}/{total}',
  inThreeD: 'Mostrando {shown} de {total} en 3D', noResults: 'No se encontraron hiperobjetos.', openStudio: 'Abrir Studio',
  openInStudio: 'Abrir en Studio →', swipe: 'Desliza para explorar', drag: 'Arrastra para explorar', prev: 'Proyecto anterior',
  next: 'Proyecto siguiente', live: 'Render 3D en vivo', stillStrip: 'Selección', hyperobject: 'Hiperobjeto', loading: 'Cargando…',
  categories: { storage: 'Almacenamiento', art: 'Arte', mechanical: 'Mecánico' }, domains: {},
}

const MANIFEST = {
  version: 2,
  generated: '2026-09-19T00:00:00Z',
  models: [
    { slug: 'gridfinity', size: 9000, lod1: { file: 'gridfinity.lod1.glb', bytes: 9000, triangles: 2000 } },
    { slug: 'framing-hyperobject', size: 17360 },
  ],
}

const PROJECTS = [
  { slug: 'gridfinity', name: 'Gridfinity', description: 'Contenedores', category: 'storage', thumbnail: '/p/g.webp', isHyperobject: true, domain: 'household' },
  { slug: 'framing-hyperobject', name: 'Framing', description: 'Enmarcado', category: 'art', thumbnail: '/p/f.webp', isHyperobject: true, domain: 'household' },
  { slug: 'gear-reducer', name: 'Gear Reducer', description: 'Engranes', category: 'mechanical', thumbnail: '/p/r.webp', isHyperobject: true, domain: 'industrial' },
]

const renderStage = (over: Partial<React.ComponentProps<typeof ProjectCarousel3D>> = {}) =>
  render(
    <ProjectCarousel3D
      tier="full"
      labels={LABELS}
      projects={PROJECTS}
      manifest={MANIFEST as any}
      studioUrl="https://app.example.test"
      {...over}
    />,
  )

// jsdom 24 lacks PointerEvent. Keep the coordinate and primary-pointer
// fields on a bubbling mouse event instead of dropping them from the test.
function pointer(area: HTMLElement, kind: string, x: number, y = 80, pointerType = 'touch', buttons = 0) {
  const event = new MouseEvent(kind === 'lost' ? 'lostpointercapture' : 'pointer' + kind, { bubbles: true, clientX: x, clientY: y, button: 0, buttons })
  Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 1 }, isPrimary: { value: true } })
  fireEvent(area, event)
}

function loadMesh() {
  track.asset = { scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry())) }
}

// Bind the live frame callbacks to Three's transforms without a WebGL context.
function ring(container: HTMLElement) {
  function bind(node: Element): THREE.Group {
    const group = new THREE.Group()
    const axes = (key: string) => node.getAttribute(key)?.split(',').map(Number) as [number, number, number]
    if (node.hasAttribute('rotation')) group.rotation.set(...axes('rotation'))
    if (node.hasAttribute('position')) group.position.set(...axes('position'))
    Object.assign(node, {
      rotation: group.rotation, scale: group.scale,
      getWorldPosition: group.getWorldPosition.bind(group),
    })
    Object.defineProperty(node, 'visible', { set: (value: boolean) => { group.visible = value } })
    for (const child of node.children) group.add(bind(child))
    return group
  }
  return bind(container.querySelector('group')!)
}

function advance(frames = 90) {
  act(() => {
    for (let i = 0; i < frames; i++) {
      for (const frame of track.frames) frame({}, 1 / 60)
    }
  })
}

function viewport() {
  const area = screen.getByTestId('stage-viewport')
  Object.assign(area, { setPointerCapture: vi.fn() })
  return area
}

// Front rises when a model's top leans away from the viewer. Measure in
// world space to catch a reversed tilt on the far side of the ring.
function pitch(item: THREE.Object3D) {
  const model = item.children[0] ?? item
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()))
  return Math.atan2(-up.z, up.y)
}

describe('ProjectCarousel3D', () => {
  afterEach(() => { track.asset = null })

  it('mounts the stage root the page contract names, with the canvas inside', () => {
    renderStage()
    const stage = screen.getByTestId('commons-stage')
    expect(stage).toHaveAttribute('data-stage-tier', 'full')
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
  })

  it('renders while visible (jsdom IntersectionObserver stub never fires)', () => {
    renderStage()
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-frameloop', 'always')
  })

  it('shows the active project card with a Studio link', () => {
    renderStage()
    expect(screen.getByRole('heading', { name: 'Gridfinity' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Abrir Studio/ })
    expect(link).toHaveAttribute('href', 'https://app.example.test/project/gridfinity')
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 3')
  })

  it('steps through projects with the previous / next controls', () => {
    renderStage()
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto siguiente' }))
    expect(screen.getByRole('heading', { name: 'Framing' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto anterior' }))
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto anterior' }))
    expect(screen.getByRole('heading', { name: 'Gear Reducer' })).toBeInTheDocument()
  })

  it('keeps mesh and selection together through buttons, a swipe and another frame', () => {
    const { container } = renderStage({ projects: PROJECTS.slice(0, 2) })
    const { rotation, children: parts } = ring(container)
    expect(parts).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto siguiente' }))
    advance()
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 2')
    expect(Math.cos(rotation.y)).toBeCloseTo(-1)
    expect(parts.map((p) => p.visible)).toEqual([false, true])
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('/framing-hyperobject'))
    const area = screen.getByTestId('stage-viewport')
    Object.assign(area, { setPointerCapture: vi.fn() })
    pointer(area, 'down', 200)
    pointer(area, 'move', 90)
    pointer(area, 'up', 90)
    advance()
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 2')
    expect(Math.cos(rotation.y)).toBeCloseTo(1)
    expect(parts.map((p) => p.visible)).toEqual([true, false])
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto anterior' }))
    advance()
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 2')
    expect(parts.map((p) => p.visible)).toEqual([false, true])
  })

  it('keeps a long swipe from wrapping through both results in either direction', () => {
    renderStage({ projects: PROJECTS.slice(0, 2) })
    const area = screen.getByTestId('stage-viewport')
    Object.assign(area, { setPointerCapture: vi.fn() })
    Object.defineProperty(area, 'clientWidth', { value: 340 })
    pointer(area, 'down', 305)
    pointer(area, 'move', 35)
    pointer(area, 'up', 35)
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 2')
    expect(screen.getByRole('heading', { name: 'Framing' })).toBeInTheDocument()
    pointer(area, 'down', 35)
    pointer(area, 'move', 305)
    pointer(area, 'up', 305)
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 2')
    expect(screen.getByRole('heading', { name: 'Gridfinity' })).toBeInTheDocument()
  })

  it('inverts only horizontal mouse travel, including the in-flight mesh and both destinations', () => {
    loadMesh()
    const { container } = renderStage()
    const track = ring(container)
    const area = viewport()
    pointer(area, 'down', 50, 80, 'mouse')
    pointer(area, 'move', 110, 80, 'mouse')
    advance()
    expect(track.rotation.y).toBeCloseTo(-Math.PI / 3)
    pointer(area, 'up', 170, 80, 'mouse')
    advance()
    expect(track.rotation.y).toBeCloseTo(-2 * Math.PI / 3)
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 3')
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('/framing-hyperobject'))

    pointer(area, 'down', 170, 80, 'mouse')
    pointer(area, 'up', 50, 80, 'mouse')
    advance()
    expect(track.rotation.y).toBeCloseTo(0)
    expect(screen.getByRole('heading', { name: 'Gridfinity' })).toBeInTheDocument()
    for (const type of ['touch', 'pen']) {
      pointer(area, 'down', 170, 80, type)
      pointer(area, 'up', 50, 80, type)
      expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 3')
      fireEvent.click(screen.getByRole('button', { name: LABELS.prev }))
    }
  })

  it('locks a mouse inspection to the selected model, clamps it and resets on selection', () => {
    loadMesh()
    const { container } = renderStage({ projects: PROJECTS.slice(0, 2) })
    const track = ring(container)
    const area = viewport()
    pointer(area, 'down', 80, 20, 'mouse')
    pointer(area, 'move', 82, 80, 'mouse')
    advance(1)
    expect(pitch(track.children[0])).toBeCloseTo(Math.PI / 6)
    expect(pitch(track.children[1])).toBeCloseTo(0)
    expect(track.rotation.x).toBe(0)
    // Sideways drift after engaging the tilt must not pick another design.
    pointer(area, 'up', 240, 90, 'mouse')
    advance()
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 2')
    expect(track.rotation.y).toBe(0)
    expect(pitch(track.children[0])).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: LABELS.next }))
    advance()
    expect(pitch(track.children[0])).toBeCloseTo(0)
    expect(pitch(track.children[1])).toBeCloseTo(0)

    pointer(area, 'down', 90, 80, 'mouse')
    pointer(area, 'up', 90, 980, 'mouse')
    advance()
    expect(pitch(track.children[1])).toBeCloseTo(Math.PI / 3)
    pointer(area, 'down', 90, 80, 'mouse')
    pointer(area, 'up', 90, -820, 'mouse')
    advance()
    expect(pitch(track.children[1])).toBeCloseTo(-Math.PI / 3)
    fireEvent.wheel(area, { deltaX: 50 })
    advance()
    expect(pitch(track.children[1])).toBeCloseTo(0)
  })

  it('restores a single model on cancellation or lost capture and ignores tiny motion', () => {
    loadMesh()
    const { container } = renderStage({ projects: PROJECTS.slice(0, 1) })
    const track = ring(container)
    const area = viewport()
    pointer(area, 'down', 50, 80, 'mouse')
    pointer(area, 'up', 50, 120, 'mouse')
    advance(1)
    const held = pitch(track.children[0])
    expect(held).toBeGreaterThan(0)
    for (const end of ['cancel', 'lost']) {
      pointer(area, 'down', 50, 120, 'mouse')
      pointer(area, 'move', 50, 30, 'mouse')
      advance(1)
      expect(pitch(track.children[0])).toBeLessThan(0)
      pointer(area, end, 50, 30, 'mouse')
      pointer(area, 'up', 50, 30, 'mouse')
      advance(1)
      expect(pitch(track.children[0])).toBeCloseTo(held)
    }
    pointer(area, 'down', 50, 80, 'mouse')
    pointer(area, 'up', 51, 82, 'mouse')
    advance(1)
    expect(pitch(track.children[0])).toBeCloseTo(held)
  })

  it('leaves vertical touch, pen and wheel gestures to the document', () => {
    loadMesh()
    const { container } = renderStage()
    const track = ring(container)
    const area = viewport()
    expect(area).toHaveClass('touch-pan-y', 'touch-pinch-zoom')
    for (const type of ['touch', 'pen']) {
      pointer(area, 'down', 80, 10, type)
      pointer(area, 'move', 90, 140, type)
      pointer(area, 'up', 90, 140, type)
    }
    fireEvent.wheel(area, { deltaY: 100 })
    advance(1)
    expect(pitch(track.children[0])).toBeCloseTo(0)
    expect(track.rotation.y).toBe(0)
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 3')
  })

  it('uses the active thumbnail until a mesh has actually loaded', () => {
    renderStage()
    expect(screen.getByRole('img', { name: 'Gridfinity' })).toHaveAttribute('src', PROJECTS[0].thumbnail)
    expect(screen.queryByText(LABELS.live)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Proyecto siguiente' }))
    expect(screen.getByRole('img', { name: 'Framing' })).toHaveAttribute('src', PROJECTS[1].thumbnail)
    expect(screen.queryByText(LABELS.live)).not.toBeInTheDocument()
  })

  it('ignores taps, vertical motion, pinch and cancelled drags', () => {
    renderStage()
    const area = screen.getByTestId('stage-viewport')
    Object.assign(area, { setPointerCapture: vi.fn() })
    pointer(area, 'down', 200)
    pointer(area, 'up', 197)
    pointer(area, 'down', 200)
    pointer(area, 'up', 160, 250)
    pointer(area, 'down', 200)
    pointer(area, 'move', 90)
    pointer(area, 'cancel', 90)
    pointer(area, 'up', 90)
    fireEvent.wheel(area, { deltaX: 100, deltaY: 200 })
    fireEvent.wheel(area, { deltaX: 100, ctrlKey: true })
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 3')
    fireEvent.wheel(area, { deltaX: 50 })
    fireEvent.wheel(area, { deltaX: 80 })
    expect(screen.getByTestId('stage-counter')).toHaveTextContent('2 / 3')
  })

  it('renders the empty state from the labels when no projects', () => {
    renderStage({ projects: [] })
    expect(screen.getByText('No se encontraron hiperobjetos.')).toBeInTheDocument()
  })

  it('shows only available drag axes and follows the pointer on a hybrid screen', () => {
    loadMesh()
    renderStage({ projects: PROJECTS.slice(0, 2) })
    const area = viewport()
    const hint = () => screen.getByText(LABELS.drag).querySelector('svg')!
    expect(screen.getByText(LABELS.live)).toBeInTheDocument()
    expect(hint()).toHaveAttribute('aria-hidden', 'true')
    expect(hint().querySelectorAll('path')).toHaveLength(2)
    pointer(area, 'over', 30, 40, 'touch')
    expect(screen.getByText(LABELS.swipe).querySelectorAll('path')).toHaveLength(1)
    pointer(area, 'over', 30, 40, 'mouse')
    expect(hint().querySelectorAll('path')).toHaveLength(2)
    pointer(area, 'over', 30, 40, 'pen')
    expect(screen.getByText(LABELS.swipe)).toBeInTheDocument()
  })

  it('keeps the contact hint when a pen press also triggers a pressed mouse enter', () => {
    loadMesh()
    renderStage({ projects: PROJECTS.slice(0, 2) })
    const area = viewport()
    pointer(area, 'down', 60, 70, 'pen', 1)
    pointer(area, 'over', 60, 70, 'mouse', 1)
    expect(screen.getByText(LABELS.swipe)).toBeInTheDocument()
    pointer(area, 'up', 60, 70, 'pen')
    pointer(area, 'over', 70, 80, 'mouse')
    expect(screen.getByText(LABELS.drag)).toBeInTheDocument()
  })

  it('offers vertical inspection on a loaded single result only with a mouse', () => {
    loadMesh()
    renderStage({ projects: PROJECTS.slice(0, 1) })
    const area = viewport()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(LABELS.drag).querySelectorAll('path')).toHaveLength(1)
    pointer(area, 'over', 20, 20, 'touch')
    expect(screen.queryByText(LABELS.drag)).toBeNull()
    expect(screen.queryByText(LABELS.swipe)).toBeNull()
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringContaining('/gridfinity'))
  })

  it('starts with swipe on a narrow screen and switches on an attached mouse press', () => {
    const media = window.matchMedia
    const narrow = vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      ({ ...media(query), matches: query === '(max-width: 767px)' }))
    try {
      loadMesh()
      renderStage({ tier: 'lite' })
      expect(screen.getByText(LABELS.swipe).querySelectorAll('path')).toHaveLength(1)
      const area = viewport()
      pointer(area, 'down', 20, 20, 'mouse')
      pointer(area, 'up', 20, 20, 'mouse')
      expect(screen.getByText(LABELS.drag).querySelectorAll('path')).toHaveLength(2)
      expect(screen.getByTestId('stage-counter')).toHaveTextContent('1 / 3')
    } finally {
      narrow.mockRestore()
    }
  })

  it('does not offer or capture a drag on a single poster', () => {
    renderStage({ projects: PROJECTS.slice(0, 1) })
    const area = viewport()
    pointer(area, 'down', 20, 20, 'mouse')
    expect(area.setPointerCapture).not.toHaveBeenCalled()
    expect(screen.queryByText(LABELS.drag)).toBeNull()
    expect(screen.queryByText(LABELS.swipe)).toBeNull()
  })

  it('renders the note and the swipe/drag hint', () => {
    renderStage({ note: 'Mostrando 3 de 40 en 3D' })
    expect(screen.getByText('Mostrando 3 de 40 en 3D')).toBeInTheDocument()
    expect(screen.getByText(/para explorar/)).toBeInTheDocument()
  })

  it('carries the tier onto the stage for the lite variant', () => {
    renderStage({ tier: 'lite' })
    expect(screen.getByTestId('commons-stage')).toHaveAttribute('data-stage-tier', 'lite')
  })
})
