import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '@/contexts/system/LanguageProvider'
import { getSharedParams } from '@/hooks/project/useShareableUrl'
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
    expect(screen.getByRole('spinbutton', { name: /Radial clearance/ })).toHaveValue(0.4)
    expect(scene.dispose).not.toHaveBeenCalled()
  })

  it('shares exact millimetres with the slider, tested gap and editor URL', async () => {
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    const field = screen.getByRole('spinbutton', { name: 'Radial clearance (mm)' })
    const gap = screen.getByRole('slider', { name: 'Radial clearance' })
    expect(field).toHaveValue(0.3)
    expect(field).toHaveAttribute('step', '0.05')
    fireEvent.change(field, { target: { value: '0.45' } })
    expect(gap).toHaveValue('45')
    expect(gap).toHaveAttribute('aria-valuetext', '0.45 mm')
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ gap: 45 }))
    fireEvent.change(field, { target: { value: '0.41' } })
    expect(gap).toHaveValue('45')
    fireEvent.blur(field)
    expect(field).toHaveValue(0.4)
    click('32 mm')
    const url = new URL((screen.getByRole('link', { name: 'Edit test rings' }) as HTMLAnchorElement).href)
    expect(JSON.parse(atob(url.searchParams.get('p')!)).clearance).toBe(0.4)
    fireEvent.change(gap, { target: { value: '25' } })
    expect(field).toHaveValue(0.25)
  })

  it('commits bounded values on Enter and restores on Escape or an empty field', async () => {
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    const field = screen.getByRole('spinbutton', { name: /Radial clearance/ })
    field.focus()
    fireEvent.change(field, { target: { value: '0.20' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(field).toHaveValue(0.3)
    for (const [value, expected] of [['0.55', 0.5], ['', 0.5], ['-1', 0.15]] as const) {
      field.focus()
      fireEvent.change(field, { target: { value } })
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(field).toHaveValue(expected)
    }
  })

  it('accepts a cap lift in tenths of a millimetre and keeps it in scale', async () => {
    visit()
    await screen.findByRole('button', { name: 'Reset view' })
    click('Open a doll')
    const lift = () => screen.getByRole('spinbutton', { name: 'Cap lift (mm)' })
    const slide = () => screen.getByRole('slider', { name: 'Cap lift' })
    expect(lift()).toHaveAttribute('step', '0.1')
    expect(lift()).toHaveAttribute('max', '19.2')
    fireEvent.change(lift(), { target: { value: '6.4' } })
    expect(slide()).toHaveAttribute('aria-valuetext', '6.4 mm')
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ lift: 6.4 }))
    click(/White elephant/)
    expect(lift()).toHaveValue(16)
    expect(lift()).toHaveAttribute('max', '48.0')
    fireEvent.change(slide(), { target: { value: '478' } })
    expect(lift()).toHaveValue(47.8)
    expect(scene.set).toHaveBeenLastCalledWith(expect.objectContaining({ lift: 47.8 }))
  })

  it('hands the browser the updated clearance when returning to the same editor preset', async () => {
    const original = window.location.href
    try {
      visit()
      await screen.findByRole('button', { name: 'Reset view' })
      const editor = () => screen.getByRole('link', { name: 'Edit print settings' }) as HTMLAnchorElement
      const first = new URL(editor().href)
      window.history.replaceState(null, '', first)
      expect(getSharedParams()).toMatchObject({ clearance: 0.3, coupon: false })
      window.history.replaceState(null, '', '/projects?set=nesting-vessel')
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Radial clearance (mm)' }), {
        target: { value: '0.45' },
      })
      const next = new URL(editor().href)
      expect(next.pathname).toBe(first.pathname)
      // Catch the native navigation after React has had a chance to consume it.
      let native = false
      document.addEventListener('click', event => {
        native = !event.defaultPrevented
        event.preventDefault()
      }, { once: true })
      fireEvent.click(editor())
      expect(native).toBe(true)
      window.history.replaceState(null, '', next)
      expect(getSharedParams()).toMatchObject({ clearance: 0.45, coupon: false })
    } finally {
      window.history.replaceState(null, '', original)
    }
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
