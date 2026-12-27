import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { CAROUSEL_LIMIT, PAGE_SIZE, type GalleryItem } from '../lib/gallery'

// The 3D stage is mocked: it is lazily imported by the island, and the test
// cares about WHEN it is asked for, not what it draws.
vi.mock('./ProjectCarousel3D', () => ({
  default: (props: any) => (
    <div
      data-testid="commons-stage"
      data-count={props.projects.length}
      data-slugs={props.projects.map((p: GalleryItem) => p.slug).join(',')}
      data-note={props.note ?? ''}
      data-manifest={props.manifest ? 'yes' : 'no'}
      data-tier={props.tier}
    >
      Stage
    </div>
  ),
}))
vi.mock('./ProjectGalleryGrid', () => ({
  default: (props: any) => (
    <div data-testid="grid" data-count={props.projects.length} data-slugs={props.projects.map((p: any) => p.slug).join(',')}>
      <a href={`/project/${props.projects[0].slug}`}>Grid</a>
    </div>
  ),
}))

import CommonsGallery, { type GalleryLabels } from './CommonsGallery'

const LABELS: GalleryLabels = {
  search: 'Search',
  allCategories: 'All categories',
  allDomains: 'All domains',
  showMore: 'Show more',
  showing: 'Showing {shown} of {total}',
  inThreeD: 'Showing {shown} of {total} in 3D — browse all below',
  noResults: 'No hyperobjects found.',
  openStudio: 'Open Studio',
  openInStudio: 'Open in Studio →',
  swipe: 'Swipe',
  drag: 'Drag',
  prev: 'Prev',
  next: 'Next',
  live: 'Live',
  stillStrip: 'A selection',
  hyperobject: 'Hyperobject',
  loading: 'Loading…',
  categories: { all: 'All', commons: 'Commons', storage: 'Storage', mechanical: 'Mechanical', art: 'Art' },
  domains: { household: 'Household', medical: 'Medical' },
}

const TOTAL = 80
const ALL: GalleryItem[] = Array.from({ length: TOTAL }, (_, i) => ({
  slug: `item-${i}`,
  name: i === 0 ? 'Gridfinity Bin' : `Item ${i}`,
  description: i < 10 ? 'medical grade' : 'general purpose',
  category: i % 3 === 0 ? 'storage' : 'mechanical',
  thumbnail: `/projects/item-${i}.webp`,
  isHyperobject: i % 4 !== 3,
  domain: i < 10 ? 'medical' : 'household',
}))
const MODELLED = ALL.slice(0, 5).map((p) => p.slug)
// The server's pick: modelled hyperobjects first, then fill with unmodelled hyperobjects.
const STAGE = [
  ...ALL.filter((p) => p.isHyperobject && MODELLED.includes(p.slug)),
  ...ALL.filter((p) => !p.isHyperobject && MODELLED.includes(p.slug)),
  ...ALL.filter((p) => p.isHyperobject && !MODELLED.includes(p.slug)),
].slice(0, CAROUSEL_LIMIT)

const DATA_URL = '/data/en/commons.json'
const MANIFEST_URL = '/models/manifest.json'

function mountSsrNeighbours() {
  const ssr = document.createElement('div')
  ssr.setAttribute('data-testid', 'commons-grid')
  const more = document.createElement('a')
  more.setAttribute('data-testid', 'commons-more')
  more.href = '#'
  document.body.append(ssr, more)
  return { ssr, more }
}

function renderIsland(tier: 'still' | 'lite' | 'full') {
  return render(
    <CommonsGallery
      lang="en"
      labels={LABELS}
      stage={STAGE}
      modelled={MODELLED}
      total={TOTAL}
      categories={['all', 'commons', 'storage', 'mechanical', 'art']}
      domains={['medical', 'household']}
      dataUrl={DATA_URL}
      manifestUrl={MANIFEST_URL}
      studioUrl="https://app.example.test"
      forcedTier={tier}
    />,
  )
}

const calls = (spy: ReturnType<typeof vi.spyOn>, url: string) =>
  spy.mock.calls.filter((args: unknown[]) => String(args[0]) === url).length

describe('CommonsGallery', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input)
      if (url === MANIFEST_URL) return { ok: true, json: async () => ({ version: 2, models: MODELLED.map((slug) => ({ slug, size: 1 })) }) } as Response
      if (url === DATA_URL) return { ok: true, json: async () => ({ items: ALL }) } as Response
      return { ok: false, json: async () => ({}) } as Response
    })
  })
  afterEach(() => {
    cleanup()
    fetchSpy.mockRestore()
    document.body.innerHTML = ''
  })

  it('still tier: shows the thumbnail strip, never the stage, and fetches nothing', () => {
    renderIsland('still')
    expect(screen.getByTestId('commons-still')).toBeInTheDocument()
    expect(screen.queryByTestId('commons-stage')).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('lite tier: loads the stage lazily with the mesh manifest', async () => {
    renderIsland('lite')
    const stage = await screen.findByTestId('commons-stage')
    expect(stage).toHaveAttribute('data-count', String(MODELLED.length))
    const posters = screen.getByTestId('commons-still').querySelectorAll('a')
    expect([...posters].map((link) => link.href.split('/').pop())).toEqual(
      STAGE.filter((p) => !MODELLED.includes(p.slug)).map((p) => p.slug),
    )
    expect(stage).toHaveAttribute('data-tier', 'lite')
    await waitFor(() => expect(stage).toHaveAttribute('data-manifest', 'yes'))
    expect(calls(fetchSpy, MANIFEST_URL)).toBe(1)
    expect(calls(fetchSpy, DATA_URL)).toBe(0)
  })

  it('fetches the commons list once, on the first search, and filters from it', async () => {
    renderIsland('still')
    const search = screen.getByTestId('commons-search') as HTMLInputElement
    fireEvent.change(search, { target: { value: 'medical' } })
    await waitFor(() => expect(calls(fetchSpy, DATA_URL)).toBe(1))
    // 10 medical items, 8 of them hyperobjects (i % 4 !== 3): all fit on the stage.
    await waitFor(() => expect(screen.getByTestId('commons-still')).toBeInTheDocument())
    fireEvent.change(search, { target: { value: 'Gridfinity' } })
    await waitFor(() => expect(screen.queryByTestId('commons-empty')).not.toBeInTheDocument())
    expect(calls(fetchSpy, DATA_URL)).toBe(1)
  })

  it('shows the empty state when nothing matches', async () => {
    renderIsland('still')
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: 'zzzz-no-such-thing' } })
    expect(await screen.findByTestId('commons-empty')).toHaveTextContent('No hyperobjects found.')
  })

  it('hides the server-rendered first page while a filter is active, and restores it', async () => {
    const { ssr, more } = mountSsrNeighbours()
    renderIsland('still')
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: 'general' } })
    await waitFor(() => expect(ssr.hidden).toBe(true))
    expect(more.hidden).toBe(true)
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: '' } })
    await waitFor(() => expect(ssr.hidden).toBe(false))
  })

  it('"show more" pages past the server-rendered first page without duplicating it', async () => {
    const { more } = mountSsrNeighbours()
    renderIsland('still')
    expect(screen.queryByTestId('commons-grid-more')).not.toBeInTheDocument()
    fireEvent.click(more)
    const dyn = await screen.findByTestId('grid')
    // 80 total − 24 on the stage = 56 in the grid; page 1 (24) is SSR, page 2 is ours.
    expect(dyn).toHaveAttribute('data-count', String(Math.min(PAGE_SIZE, TOTAL - CAROUSEL_LIMIT - PAGE_SIZE)))
    const shown = dyn.getAttribute('data-slugs')!.split(',')
    const stageSlugs = new Set(STAGE.map((p) => p.slug))
    expect(shown.some((s) => stageSlugs.has(s))).toBe(false)
    expect(calls(fetchSpy, DATA_URL)).toBe(1)
  })

  it.each(['lite', 'full'] as const)('uses the image cards when a %s search has no meshes', async (tier) => {
    renderIsland(tier)
    await screen.findByTestId('commons-stage')
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: 'general' } })
    const grid = await screen.findByTestId('grid')
    expect(grid.dataset.slugs?.split(',')).toEqual(ALL.slice(10, 10 + PAGE_SIZE).map((p) => p.slug))
    expect(screen.queryByTestId('commons-stage')).not.toBeInTheDocument()
    expect(screen.queryByTestId('commons-empty')).not.toBeInTheDocument()
  })

  it.each(['lite', 'full', 'still'] as const)('starts a %s search with the design, ahead of a reference to it', async (tier) => {
    const related = { ...ALL[0], description: 'fits item-3' }
    const results = { ok: true, json: async () => ({ items: [related, ALL[3]] }) } as Response
    renderIsland(tier)
    if (tier !== 'still') await screen.findByTestId('commons-stage')
    fetchSpy.mockResolvedValueOnce(results)
    const selection = () => tier === 'still'
      ? [...screen.getByTestId('commons-still').querySelectorAll('a')].map((a) => a.href.split('/').pop())
      : screen.getByTestId('commons-stage').dataset.slugs?.split(',')
    const search = screen.getByTestId('commons-search')
    fireEvent.change(search, { target: { value: '  ITEM-3 ' } })
    await waitFor(() => expect(selection()).toEqual(['item-3', 'item-0']))
    fireEvent.change(search, { target: { value: 'item-' } })
    await waitFor(() => expect(selection()).toEqual(['item-0', 'item-3']))
    expect(calls(fetchSpy, MANIFEST_URL)).toBe(tier === 'still' ? 0 : 1)
    expect(calls(fetchSpy, DATA_URL)).toBe(1)
  })

  it('keeps exactly the available meshes on stage in a mixed search', async () => {
    renderIsland('full')
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: 'medical' } })
    const grid = await screen.findByTestId('grid')
    await waitFor(() => expect(screen.getByTestId('commons-stage')).toHaveAttribute('data-count', '5'))
    expect(screen.getByTestId('commons-stage')).toHaveAttribute('data-note', 'Showing 5 of 10 in 3D — browse all below')
    expect(grid.dataset.slugs?.split(',')).toEqual(ALL.slice(5, 10).map((p) => p.slug))
  })

  it('preserves the server selection as images when the model manifest cannot load', async () => {
    fetchSpy.mockRejectedValueOnce(new Error('offline'))
    renderIsland('lite')
    const fallback = await screen.findByTestId('commons-still')
    expect([...fallback.querySelectorAll('a')].map((link) => link.href.split('/').pop())).toEqual(STAGE.map((p) => p.slug))
    expect(screen.queryByTestId('commons-stage')).not.toBeInTheDocument()
    expect(calls(fetchSpy, DATA_URL)).toBe(0)
  })

  it('falls back to images even when a successful manifest response is null', async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, json: async () => null } as Response)
    renderIsland('full')
    await screen.findByTestId('commons-still')
    expect(screen.queryByTestId('commons-loading')).not.toBeInTheDocument()
    expect(screen.queryByTestId('commons-stage')).not.toBeInTheDocument()
  })

  it('keeps a focused result on a delayed manifest and uses 3D on the next search', async () => {
    let finish!: (response: Response) => void
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve }))
    renderIsland('full')
    const search = screen.getByTestId('commons-search')
    fireEvent.change(search, { target: { value: 'gridfinity' } })
    const card = await screen.findByRole('link', { name: 'Grid' })
    act(() => { card.focus() })
    expect(card).toHaveFocus()
    await act(async () => {
      finish({ ok: true, json: async () => ({ models: [{ slug: 'item-0' }] }) } as Response)
    })
    expect(card).toHaveFocus()
    expect(screen.queryByTestId('commons-stage')).not.toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'medical' } })
    expect(await screen.findByTestId('commons-stage')).toHaveAttribute('data-count', '1')
  })

  it('uses only the meshes that are present in the fetched model list', async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, json: async () => ({ models: [{ slug: 'item-0' }] }) } as Response)
    renderIsland('full')
    fireEvent.change(screen.getByTestId('commons-search'), { target: { value: 'medical' } })
    await waitFor(() => expect(screen.getByTestId('commons-stage')).toHaveAttribute('data-count', '1'))
    expect((await screen.findByTestId('grid')).dataset.slugs?.split(',')).toEqual(ALL.slice(1, 10).map((p) => p.slug))
  })

  it('category "commons" keeps hyperobjects only', async () => {
    renderIsland('still')
    const select = screen.getByLabelText('All categories') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'commons' } })
    await waitFor(() => expect(calls(fetchSpy, DATA_URL)).toBe(1))
    // 60 hyperobjects → 24 on the stage, 36 in the grid → first page of 24 rendered by the island.
    const dyn = await screen.findByTestId('grid')
    expect(dyn).toHaveAttribute('data-count', String(PAGE_SIZE))
  })
})
