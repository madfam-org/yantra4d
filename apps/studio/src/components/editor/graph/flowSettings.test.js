import { describe, it, expect, vi } from 'vitest'
import { getViewportForBounds } from '@xyflow/react'
import { READABLE, fitPadding, focusSoon, keepNodeFocus, openingView, panInto } from './flowSettings'

const card = (x, y) => ({ x, y, width: 200, height: 50 })
const SIZE = { width: 600, height: 400 }
/** Where a card lands on the canvas under a view. */
const seen = (view, c) => ({
  left: c.x * view.zoom + view.x, top: c.y * view.zoom + view.y,
  right: (c.x + c.width) * view.zoom + view.x, bottom: (c.y + c.height) * view.zoom + view.y,
})
const inSight = (view, c, size = SIZE) => {
  const s = seen(view, c)
  return s.left >= 0 && s.top >= 0 && s.right <= size.width && s.bottom <= size.height
}

describe('keepNodeFocus', () => {
  it('gives the focus back to the node Escape was pressed on, and to nothing else', () => {
    vi.stubGlobal('requestAnimationFrame', (run) => { run(); return 1 })
    const node = document.createElement('div')
    node.className = 'react-flow__node'
    node.tabIndex = 0
    const field = node.appendChild(document.createElement('input'))
    document.body.append(node)
    keepNodeFocus({ key: 'Enter', target: node })
    keepNodeFocus({ key: 'Escape', target: field })
    expect(node).not.toHaveFocus()
    keepNodeFocus({ key: 'Escape', target: node })
    expect(node).toHaveFocus()
    node.remove()
    vi.unstubAllGlobals()
  })
})

describe('fitPadding', () => {
  it.each([
    [510, 248, 32, 0, 0],
    [390, 384, 48, 0, 0],
    [390, 500, 48, 220, 0],
    [1200, 720, 32, 0, 320],
  ])('keeps the output sockets clear at %i × %i', (width, height, strip, bottom, right) => {
    vi.stubGlobal('matchMedia', () => ({ matches: width >= 768 }))
    try {
      const bounds = { x: 0, y: 0, width: 452, height: 230 }
      const view = getViewportForBounds(bounds, width, height, 0.05, 1, fitPadding({ bottom, right }))
      const box = seen(view, bounds)
      // Include the handle below the last card, not just the card body.
      expect(box.bottom + 8).toBeLessThanOrEqual(height - bottom - strip - 8)
      expect(box.right).toBeLessThanOrEqual(width - right - 8)
      expect(box.left).toBeGreaterThanOrEqual(8)
      expect(box.top).toBeGreaterThanOrEqual(8)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('openingView', () => {
  it('shows a small graph whole, in the middle, never enlarged', () => {
    const view = openingView(SIZE, [card(0, 0), card(0, 100)], [])
    expect(view).toEqual({ x: 200, y: 125, zoom: 1 })
  })

  it('opens a large graph on the part on screen, readable', () => {
    const part = [card(2000, 300), card(2000, 400)]
    const view = openingView(SIZE, [card(0, 0), ...part], part, part[1])
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE)
    for (const c of part) expect(inSight(view, c)).toBe(true)
  })

  it('puts the finished end at the foot when even the part is too large', () => {
    const part = Array.from({ length: 12 }, (_, i) => card(0, i * 90))
    const view = openingView(SIZE, part, part, part[11])
    expect(view.zoom).toBe(READABLE)
    expect(inSight(view, part[11])).toBe(true)
    expect(inSight(view, part[0])).toBe(false)
  })
})

describe('panInto', () => {
  const still = { x: 0, y: 0, zoom: 1 }
  it('does not move for a card already in sight', () => {
    expect(panInto(still, SIZE, [card(50, 50)])).toEqual(still)
  })

  it('moves only the way it has to', () => {
    const view = panInto(still, SIZE, [card(50, 500)])
    expect(view.x).toBe(0)
    expect(inSight(view, card(50, 500))).toBe(true)
  })

  it('makes a view too small to read readable', () => {
    const view = panInto({ x: 0, y: 0, zoom: 0.3 }, SIZE, [card(900, 900)])
    expect(view.zoom).toBe(READABLE)
    expect(inSight(view, card(900, 900))).toBe(true)
  })

  it('drops the least important cards before it lets the text get too small', () => {
    const view = panInto(still, SIZE, [card(0, 1000), card(0, 1100), card(5000, 0)])
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE)
    expect(inSight(view, card(0, 1000))).toBe(true)
    expect(inSight(view, card(0, 1100))).toBe(true)
  })
})

describe('focus on a node that is about to be drawn', () => {
  const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((done) => requestAnimationFrame(done)) }
  const canvas = () => { const root = document.createElement('div'); document.body.replaceChildren(root); return root }
  const draw = (root, id) => { const node = document.createElement('div'); node.className = 'react-flow__node'; node.dataset.id = id; node.tabIndex = 0; root.append(node); return node }

  it('waits until the canvas has reached it', async () => {
    const root = canvas()
    focusSoon(root, 'far')
    await frames(3)
    const node = draw(root, 'far')
    await frames(2)
    expect(document.activeElement).toBe(node)
  })

  it('leaves the focus alone when the person went somewhere else meanwhile', async () => {
    const root = canvas()
    focusSoon(root, 'far')
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    await frames(2)
    draw(root, 'far')
    await frames(2)
    expect(document.activeElement).toBe(field)
  })
})
