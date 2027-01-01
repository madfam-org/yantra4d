import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { LanguageProvider } from '@/contexts/system/LanguageProvider'
import { getSharedParams } from '@/hooks/project/useShareableUrl'
import InstrumentSet from './InstrumentSet'
import { readPlayables } from './contacts'
import * as api from './inspection'

const viewer = vi.hoisted(() => ({
  set: vi.fn(), zoom: vi.fn(), turn: vi.fn(), fit: vi.fn(), dispose: vi.fn(),
  highlight: vi.fn(), section: vi.fn(),
  initialSection: vi.fn((axis = 'z') => ({ axis, min:-95, max:15, value:-40, reverse:false })),
  pick: (id: string): void => { throw new Error('Viewer not ready for '+id) }, lost: () => {}, fail: false,
}))
vi.mock('./viewer', () => ({
  createViewer: (_host: HTMLElement, _pack: api.Pack, pick: typeof viewer.pick,
                 lost: typeof viewer.lost, signal: AbortSignal) => {
    if (viewer.fail) throw new Error('No WebGL')
    viewer.pick = pick
    viewer.lost = lost
    signal.addEventListener('abort',viewer.dispose)
    return viewer
  },
}))

const guitar = api.models.find(m => m.slug === 'classical-guitar')!

async function fixture(model = guitar) {
  const zip = await JSZip.loadAsync(new Uint8Array(readFileSync('public'+api.url(model))))
  const inspection: api.Inspection = JSON.parse(await zip.file('inspection.json')!.async('string'))
  const twin = JSON.parse(await zip.file(/\.twin\.json$/)[0].async('string'))
  const parts = new Map(inspection.parts.map(p => [p.id,p]))
  return {
    inspection, playables:readPlayables(twin.playables,parts), surfaces: new Map(), model: new ArrayBuffer(0),
    warnings: model === guitar ? ["neck: constraint 'scale_length <= 420' does not hold"] : [],
    parts,
    bill: new Blob(['bill']), archive: new Blob(['archive']),
  }
}

function Address() {
  const location = useLocation()
  return <span hidden data-testid="instrument-address">{location.search}</span>
}

function visit(path = api.link(guitar,62), language = 'en') {
  return render(<MemoryRouter initialEntries={[path]}>
    <Address />
    <LanguageProvider defaultLanguage={language} storageKey="instrument-test-language">
      <InstrumentSet />
    </LanguageProvider>
  </MemoryRouter>)
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button',{ name }))
const select = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByRole('combobox',{ name }),{ target: { value } })
const href = (name: string) => screen.getByRole('link',{ name }).getAttribute('href')!

describe('InstrumentSet', () => {
  beforeEach(async () => {
    localStorage.clear()
    viewer.fail = false
    vi.clearAllMocks()
    vi.spyOn(api,'loadPack').mockResolvedValue(await fixture())
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.history.replaceState(null,'','/')
  })

  it('binds a playing position, the visible selection and the studio dimensions', async () => {
    visit()
    await screen.findByRole('button',{ name: 'Zoom in' },{ timeout: 12000 })
    expect(screen.getByText('579.118 mm')).toBeTruthy()
    expect(screen.getByText('≈ 481.416 mm²')).toBeTruthy()
    expect(screen.getByText('≈ 154.839 mm³')).toBeTruthy()
    expect(screen.getByText(/650 mm scale exceeds/)).toBeTruthy()
    expect(href('Standard part source')).toContain('/parts/fret-wire.json')
    click(/String 4/)
    click('Isolate part')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'string_4', view:'part' })
    expect(href('Standard part source')).toContain('/parts/instrument-string.json')
    click('Linked parts')
    select(/^Select part/,'bridge')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'bridge', view:'whole' })
    expect(href('Source cartridge')).toContain('/'+guitar.commit+'/guitar-bridge')
    const link = href('Open with assembly dimensions')
    expect(link).toMatch(/^\/project\/guitar-bridge\/bridge\?p=/)
    window.history.replaceState(null,'',link)
    expect(getSharedParams()).toMatchObject({ bridge_span:184, slot_length:78 })
    click('Linked parts')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'bridge', view:'related' })
    expect(screen.getByText('Tie bridge is selected but hidden in this view.')).toBeTruthy()
    expect(href('Open with assembly dimensions')).toBe(link)
    expect(href('Source cartridge')).toContain('/'+guitar.commit+'/guitar-bridge')
    const dimensions = () => [...document.querySelectorAll('.instrument-dims dd')].map(el => el.textContent)
    expect(dimensions()).toEqual(['29 mm','184 mm','9.5 mm'])
    click('Isolate part')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'bridge', view:'part' })
    expect(screen.queryByText(/hidden in this view/)).toBeNull()
    expect(href('Open with assembly dimensions')).toBe(link)
    expect(dimensions()).toEqual(['29 mm','184 mm','9.5 mm'])
    select(/^Playing position/,'61')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:61, part:'fret_1', view:'whole' })
    expect(href('Inspect in Vibes')).toBe(api.vibes(guitar,61))
    expect(href('Play in Nuit One')).toBe(api.nuit(guitar,61))
    expect(href('Sound graph')).toContain('/classical-guitar/sound.graph.json')
    expect(api.loadPack).toHaveBeenCalledTimes(1)
  })

  it('makes the same selection and camera available without a mouse', async () => {
    const tree = visit()
    await screen.findByRole('button',{ name: 'Zoom in' },{ timeout: 12000 })
    const plate = screen.getByRole('application')
    for (const key of ['ArrowLeft','ArrowDown','+','-','0','Home']) fireEvent.keyDown(plate,{key})
    fireEvent.keyDown(plate,{key:'+',ctrlKey:true})
    expect(viewer.turn.mock.calls).toEqual([[-1,0],[0,-1]])
    expect(viewer.zoom.mock.calls).toEqual([[1.25],[0.8]])
    expect(viewer.fit.mock.calls).toEqual([[false],[]])
    act(() => viewer.pick('bridge'))
    expect(href('Source cartridge')).toContain('/guitar-bridge')
    click('Rotate right')
    click('Tilt up')
    expect(viewer.turn).toHaveBeenLastCalledWith(0,1)
    act(() => viewer.lost())
    expect(screen.getByText(/3D viewer is unavailable/)).toBeTruthy()
    tree.unmount()
    expect(viewer.dispose).toHaveBeenCalled()
  })

  it('sections the current scope, retains the selected component and reveals its underlying finish', async () => {
    visit()
    await screen.findByRole('button',{ name:'Highlights' })
    click('Highlights')
    expect(viewer.highlight).toHaveBeenLastCalledWith(false)
    click('Section')
    expect(viewer.section).toHaveBeenLastCalledWith({ axis:'z', min:-95, max:15, value:-40, reverse:false })
    select(/Section axis/,'x')
    const input = screen.getByRole('spinbutton',{ name:/Section position/ })
    fireEvent.change(input,{ target:{ value:'-16.703' } })
    click('Flip side')
    expect(viewer.section).toHaveBeenLastCalledWith(expect.objectContaining({ axis:'x', value:-16.703, reverse:true }))
    fireEvent.change(input,{ target:{ value:'999' } })
    fireEvent.blur(input)
    expect((input as HTMLInputElement).value).toBe('-16.703')
    fireEvent.change(screen.getByRole('slider'),{ target:{ value:'4.0317' } })
    expect((input as HTMLInputElement).value).toBe('4.032')
    click('Isolate part')
    expect(viewer.section).toHaveBeenLastCalledWith(null)
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('button',{ name:'Highlights' }).getAttribute('aria-pressed')).toBe('false')
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'fret_2', view:'part' })
  })

  it('passes the verified wire contact to the renderer and forwards only applicable settings', async () => {
    visit(api.link(guitar,62)+'&effort=89&fit=0&contact=88&technique=nail&shift=-10.125&air=20&other=1')
    await screen.findByRole('button',{ name:'Highlights' })
    expect(viewer.set).toHaveBeenLastCalledWith({ port:62, part:'fret_2', view:'whole', contact:88 })
    expect(screen.getByText(/ring marks the playing point at 88%/)).toBeTruthy()
    expect(screen.getByText('509.623 mm')).toBeTruthy()
    select(/^Playing position/,'61')
    const settings = '&effort=89&fit=0&contact=88&technique=nail&shift=-10.125'
    expect(href('Inspect in Vibes')).toBe('https://vibes-lab.madfam.io/?port=61'+settings+'#classical-guitar')
    expect(href('Play in Nuit One')).toBe(api.nuit(guitar,61)+settings)
    click('Highlights')
    expect(screen.queryByText(/ring marks the playing point/)).toBeNull()
  })

  it('distinguishes both heads of the tabla and keeps the two distances without WebGL', async () => {
    const row = api.models.find(m => m.slug === 'tabla')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,4)+'&contact=50')
    await screen.findByRole('button',{ name:'Highlights' })
    expect(screen.getByRole('button',{ name:/dayan_skin/ })).toBeTruthy()
    expect(screen.getByRole('button',{ name:/bayan_skin/ })).toBeTruthy()
    expect(screen.getByText(/small ring marks the bass strike/)).toBeTruthy()
    click('Isolate part')
    expect(screen.queryByText(/small ring marks the bass strike/)).toBeNull()
    act(() => viewer.lost())
    expect(screen.getByText('35 mm')).toBeTruthy()
    expect(screen.getByText('54.75 mm')).toBeTruthy()
  })

  it('identifies a small opening and inspects an unlinked open pad without changing pitch', async () => {
    const row = api.models.find(m => m.slug === 'clarinet')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,36))
    await screen.findByRole('button',{ name:'Highlights' })
    expect(screen.getByText('2 · 0.18% open area')).toBeTruthy()
    click('Linked parts')
    click(/^2 · .*0\.18% open area/)
    expect(viewer.set).toHaveBeenLastCalledWith(expect.objectContaining({ port:36, part:'pad_02', finger:2, view:'related' }))
    click(/^1 · .*Open$/)
    expect(viewer.set).toHaveBeenLastCalledWith(expect.objectContaining({ port:36, part:'pad_01', finger:1, view:'whole' }))
    expect(screen.getByRole('button',{ name:/^1 · .*Open$/ })).toHaveAttribute('aria-current','true')
    select(/Playing position/,'0')
    expect(screen.queryByText(/open area/)).toBeNull()
    expect(screen.getByRole('button',{ name:/^1 · .*Covered$/ })).not.toHaveAttribute('aria-current')
  })

  it('uses separate addresses for holes in the same ocarina face', async () => {
    const row = api.models.find(m => m.slug === 'ocarina')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,0))
    await screen.findByRole('button',{ name:'Highlights' })
    click(/^8 · .*Covered$/)
    expect(viewer.set).toHaveBeenLastCalledWith(expect.objectContaining({ part:'top', finger:8 }))
    click(/^9 · .*Covered$/)
    expect(viewer.set).toHaveBeenLastCalledWith(expect.objectContaining({ part:'back', finger:9 }))
    expect(screen.getByRole('button',{ name:/^8 · .*Covered$/ })).not.toHaveAttribute('aria-current')
  })

  it('keeps the added path separate from a valve button’s mechanical travel', async () => {
    const row = api.models.find(m => m.slug === 'trumpet')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,4))
    await screen.findByRole('button',{ name:'Highlights' })
    click(/^1 · .*Pressed$/)
    expect(screen.getByText('15.4 mm')).toBeTruthy()
    expect(screen.getByText('179.897 mm')).toBeTruthy()
    expect(screen.getByText(/line marks the declared travel/)).toBeTruthy()
    click(/^3 · .*Released$/)
    expect(screen.getByText('0 mm')).toBeTruthy()
    expect(screen.queryByText(/line marks the declared travel/)).toBeNull()
  })

  it('updates the links at every step while combining rapid position changes in history', async () => {
    const row = api.models.find(m => m.slug === 'theremin')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    const original = api.link(row,33)+'&effort=42&to=45&sweep=1000'
    visit(original)
    await screen.findByRole('button',{ name:'Highlights' })
    const address = () => screen.getByTestId('instrument-address').textContent
    vi.useFakeTimers()
    for (const i of [43,44,45,46]) {
      select(/^Playing position/,String(i))
      expect(href('Inspect in Vibes')).toBe(api.vibes(row,i,
        new URLSearchParams(i < 45 ? 'effort=42&to=45&sweep=1000' : 'effort=42')))
      expect(viewer.set).toHaveBeenLastCalledWith(expect.objectContaining({ port:i }))
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      expect(address()).toBe(original.slice(original.indexOf('?')))
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(address()).toBe('?instrument=theremin&port=46&effort=42')
  })

  it('does not overwrite a navigation while the previous instrument is still on screen', async () => {
    const row = api.models.find(m => m.slug === 'theremin')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,33))
    await screen.findByRole('button',{ name:'Highlights' })
    const { href } = window.location
    const state = window.history.state
    const address = screen.getByTestId('instrument-address')
    const before = address.textContent
    vi.useFakeTimers()
    try {
      select(/^Playing position/,'19')
      // The history API runs synchronously, before the router commits its next view.
      window.history.replaceState(null,'','/projects?instrument=trumpet&port=13')
      await act(async () => { await vi.advanceTimersByTimeAsync(400) })
      expect(address.textContent).toBe(before)
    } finally {
      window.history.replaceState(state,'',href)
    }
  })

  it('keeps both theremin distances in the readings if the viewer is lost', async () => {
    const row = api.models.find(m => m.slug === 'theremin')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,33)+'&to=45&sweep=1000')
    await screen.findByRole('button',{ name:'Highlights' })
    expect(screen.getByText(/ring marks the final gap/)).toBeTruthy()
    act(() => viewer.lost())
    expect(screen.queryByText(/ring marks the final gap/)).toBeNull()
    expect(screen.getByText('137.879 mm → 70.766 mm · 1,000 ms')).toBeTruthy()
  })

  it('lists the actual string crossings in reverse order at the prescribed speed', async () => {
    const row = api.models.find(m => m.slug === 'qanun')!
    vi.mocked(api.loadPack).mockResolvedValue(await fixture(row))
    visit(api.link(row,0)+'&stroke=reverse')
    const order = await screen.findByRole('list',{ name:'String order at 1 m/s' })
    expect([...order.children].map(el => el.textContent)).toEqual([
      'string_03 +0 ms','string_02 +3.62 ms','string_01 +7.24 ms',
    ])
    expect(await screen.findByText(/ring marks the playing point at 79\.5%/)).toBeTruthy()
  })

  it('keeps source, measurements and download available without WebGL', async () => {
    viewer.fail = true
    visit('/projects?instrument=unknown&port=99999')
    await screen.findByText(/The 3D viewer is unavailable/,{},{ timeout: 12000 })
    expect(screen.getByText(/That instrument is unavailable/)).toBeTruthy()
    expect(screen.getByText('579.118 mm')).toBeTruthy()
    const blob = vi.fn(() => 'blob:fixture')
    vi.stubGlobal('URL',class extends URL { static createObjectURL = blob; static revokeObjectURL = vi.fn() })
    const download = vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(() => {})
    click(/Geometry pack/)
    click(/Parts list/)
    expect(download.mock.instances.map(a => (a as HTMLAnchorElement).download)).toEqual([
      'classical-guitar.zip','classical-guitar.parts.csv',
    ])
    expect(blob.mock.calls).toHaveLength(2)
    viewer.fail = false
    click('Try again')
    await waitFor(() => expect(viewer.set).toHaveBeenCalled())
  })

  it('retries a rejected archive before showing the Spanish reading', async () => {
    vi.mocked(api.loadPack).mockRejectedValueOnce(new Error('Digest mismatch'))
    visit(api.link(guitar,62),'es')
    await screen.findByRole('alert')
    expect(screen.queryByRole('application')).toBeNull()
    fireEvent.click(screen.getByRole('button'))
    await screen.findByText('Guitarra clásica',{ selector: 'h1' })
    await screen.findByText(/579,118 mm/)
    expect(api.loadPack).toHaveBeenCalledTimes(2)
  })
})
