import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

// Run the same frame listeners as the mounted track and its two children.
const track = vi.hoisted(() => ({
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
    useLoader: () => null,
  }
})
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
}))
vi.mock('three', () => ({
  Vector3: class { x = 0; y = 0; z = 0; set() { return this } lerp() { return this } },
  Box3: class { setFromObject() { return this }; getCenter(v: any) { return v }; getSize(v: any) { return v } },
  Group: class {},
  Loader: class {},
  MeshStandardMaterial: class {},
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
function pointer(area: HTMLElement, kind: string, x: number, y = 80) {
  const event = new MouseEvent('pointer' + kind, { bubbles: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } })
  fireEvent(area, event)
}

describe('ProjectCarousel3D', () => {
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
    const group = container.querySelector('group')!
    const rotation = { y: 0 }
    Object.assign(group, { rotation })
    const parts = Array.from(group.children, (node, index) => Object.assign(node, {
      rotation: { y: 0 },
      scale: { lerp() {} },
      visible: true,
      getWorldPosition(position: { x: number; z: number }) {
        const angle = index * Math.PI + rotation.y
        position.x = 4 * Math.sin(angle)
        position.z = 4 * Math.cos(angle) - 4
      },
    }))
    expect(parts).toHaveLength(2)
    function advance() {
      act(() => {
        for (let i = 0; i < 90; i++) {
          for (const frame of track.frames) frame({}, 1 / 60)
        }
      })
    }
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
