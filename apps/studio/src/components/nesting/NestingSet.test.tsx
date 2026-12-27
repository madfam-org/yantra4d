import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '@/contexts/system/LanguageProvider'
import NestingSet from './NestingSet'

const scene = vi.hoisted(() => ({
  set: vi.fn(), reset: vi.fn(), zoom: vi.fn(), rotate: vi.fn(), dispose: vi.fn(), available: true,
}))
vi.mock('./viewer', () => ({
  createViewer: (_host: HTMLElement, ready: () => void) => {
    if (!scene.available) throw new Error('WebGL unavailable')
    ready()
    return scene
  },
}))

function visit() {
  return render(<MemoryRouter>
    <LanguageProvider defaultLanguage="en" storageKey="nest-test-language"><NestingSet /></LanguageProvider>
  </MemoryRouter>)
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('NestingSet', () => {
  beforeEach(() => { localStorage.clear(); scene.available = true; vi.clearAllMocks() })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('calls the active viewer only when the camera controls are used', async () => {
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    expect(scene.zoom).not.toHaveBeenCalled()
    expect(scene.rotate).not.toHaveBeenCalled()
    expect(scene.reset).not.toHaveBeenCalled()
    click('Zoom in')
    click('Zoom out')
    click('Rotate 30°')
    click('Reset view')
    expect(scene.zoom.mock.calls).toEqual([[1.25], [0.8]])
    expect(scene.rotate).toHaveBeenCalledTimes(1)
    expect(scene.reset).toHaveBeenCalledTimes(1)
  })

  it('puts the fit beside the halves on narrow screens and carries it across views', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 940px)', media: query,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    const gap = () => screen.getByRole('slider', { name: /Radial clearance/ }) as HTMLInputElement
    expect(gap().closest('.nest-workspace')).not.toBeNull()
    fireEvent.change(gap(), { target: { value: '40' } })
    click('Full set')
    expect(gap().closest('aside')).not.toBeNull()
    expect(gap().value).toBe('40')
    click('Print layout')
    expect(gap().value).toBe('40')
    expect(scene.dispose).not.toHaveBeenCalled()
  })

  it('starts on the smallest print pair and takes the selected gap to the editor', async () => {
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ selected: 0, view: 'plate', part: 'both', gap: 30 }))
    expect(screen.getByRole('button', { name: 'Colour 3MF' })).toBeEnabled()
    click('Base')
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ part: 'base' }))
    fireEvent.change(screen.getByRole('slider', { name: /Radial clearance/ }), { target: { value: '35' } })
    click('80 mm')
    expect(screen.queryByRole('button', { name: 'Colour 3MF' })).toBeNull()
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ part: 'rings', gap: 35, selected: 4 }))
    const link = screen.getByRole('link', { name: 'Edit test rings' }) as HTMLAnchorElement
    const url = new URL(link.href)
    expect(url.pathname).toBe('/project/nesting-vessel/pair/rings-80')
    expect(JSON.parse(atob(url.searchParams.get('p')!))).toEqual({ diameter: 80, clearance: 0.35, coupon: true })
    click(/Jaguar/)
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ part: 'both', selected: 2, gap: 35 }))
  })

  it('opens the selected animal from the lineup, then switches to its section', async () => {
    const mounted = visit()
    await screen.findByRole('button', { name: 'Reset view' })
    click('Full set')
    click(/Fox/)
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'inspect', selected: 1 }))
    click('Cutaway')
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'section', selected: 1 }))
    mounted.unmount()
    expect(scene.dispose).toHaveBeenCalled()
  })

  it('keeps the plate image and elevations usable without a renderer', async () => {
    scene.available = false
    visit()
    await screen.findByText(/3D unavailable/)
    expect(screen.getByRole('img', { name: 'Print layout · Mouse' }).getAttribute('src')).toContain('mouse.webp')
    click('Full set')
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(5))
    expect(screen.getByRole('img', { name: 'White elephant' }).getAttribute('src')).toContain('elephant.svg')
  })
})
