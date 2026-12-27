import { describe, it, expect } from 'vitest'
import { CARD_LINE, CARD_WIDTH, COLUMN_GAP, ROW_GAP, buildOrder, layoutGraph, nextFreePosition, socketNames, wiredInputs } from './graphLayout'

const COLUMN = CARD_WIDTH + COLUMN_GAP
const cut = [
  { id: 'base', type: 'box' },
  { id: 'bore', type: 'cylinder' },
  { id: 'moved', type: 'translate', inputs: { shape: 'bore' } },
  { id: 'body', type: 'cut', inputs: { a: 'base', b: 'moved' } },
  { id: 'soft', type: 'fillet', inputs: { shape: 'body' } },
]
const at = (layout, id) => layout.positions.get(id)

describe('buildOrder', () => {
  it('finishes one branch before starting the next, and puts a node after everything it needs', () => {
    expect(buildOrder(cut, ['soft'])).toEqual(['base', 'bore', 'moved', 'body', 'soft'])
  })

  it('starts with the finished parts, then lists what nothing uses', () => {
    const nodes = [{ id: 'loose', type: 'box' }, ...cut]
    expect(buildOrder(nodes, ['soft'])).toEqual(['base', 'bore', 'moved', 'body', 'soft', 'loose'])
  })

  it('names a shape used twice once', () => {
    const twice = [{ id: 'a', type: 'box' }, { id: 'b', type: 'rotate', inputs: { shape: 'a' } }, { id: 'c', type: 'union', inputs: { a: 'a', b: 'b' } }]
    expect(buildOrder(twice, ['c'])).toEqual(['a', 'b', 'c'])
  })
})

describe('wiredInputs', () => {
  it('reads sockets in the catalog order and ignores references to nothing', () => {
    const byId = new Map(cut.map((n) => [n.id, n]))
    const node = { id: 'x', type: 'cut', inputs: { b: 'bore', a: 'ghost' } }
    expect(wiredInputs(node, byId)).toEqual([{ socket: 'b', from: 'bore' }])
  })

  it('puts the "yes" side of a choice first', () => {
    expect(socketNames('select')).toEqual(['if_true', 'if_false'])
    expect(socketNames('cut')).toEqual(['a', 'b'])
  })
})

describe('layoutGraph', () => {
  it('reads from top to bottom: the body down the left, what is cut from it beside it', () => {
    const layout = layoutGraph(cut, { roots: ['soft'] })
    for (const id of ['base', 'body', 'soft']) expect(at(layout, id).x).toBe(0)
    for (const id of ['bore', 'moved']) expect(at(layout, id).x).toBe(COLUMN)
    expect(at(layout, 'base').y).toBeLessThan(at(layout, 'body').y)
    expect(at(layout, 'moved').y).toBeLessThan(at(layout, 'body').y)
    expect(at(layout, 'soft').y).toBe(at(layout, 'body').y + CARD_LINE + ROW_GAP)
  })

  it('joins a run of single steps into one stack when asked to', () => {
    const layout = layoutGraph(cut, { roots: ['soft'], stacked: true })
    expect(layout.stack.get('bore')).toBe('first')
    expect(layout.stack.get('moved')).toBe('last')
    expect(at(layout, 'moved').y).toBe(at(layout, 'bore').y + CARD_LINE)
    expect(layout.stack.get('base')).toBe('single')
  })

  it('never lets two cards overlap, nor puts a card above what it is made from', () => {
    const bars = Array.from({ length: 6 }, (_, i) => [
      { id: `bar${i}`, type: 'box' },
      { id: `placed${i}`, type: 'translate', inputs: { shape: `bar${i}` } },
    ]).flat()
    const joins = Array.from({ length: 5 }, (_, i) => ({
      id: `join${i}`, type: 'union', inputs: { a: i === 0 ? 'placed0' : `join${i - 1}`, b: `placed${i + 1}` },
    }))
    const nodes = [...bars, ...joins, { id: 'shared', type: 'union', inputs: { a: 'join4', b: 'placed2' } }]
    const heightOf = (n) => (n.type === 'union' ? 90 : CARD_LINE)
    for (const shape of ['tall', 'wide']) {
      for (const stacked of [true, false]) {
        const layout = layoutGraph(nodes, { roots: ['shared'], heightOf, stacked, shape })
        const cards = nodes.map((n) => ({ ...at(layout, n.id), h: heightOf(n), n }))
        for (const p of cards) {
          for (const q of cards) {
            if (p === q || p.x !== q.x) continue
            expect(p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true)
          }
          for (const from of Object.values(p.n.inputs ?? {})) {
            const above = cards.find((c) => c.n.id === from)
            expect(above.y + above.h).toBeLessThanOrEqual(p.y)
          }
        }
      }
    }
  })

  it('puts what no finished part uses to the right of the parts', () => {
    const layout = layoutGraph([{ id: 'loose', type: 'sphere' }, ...cut, { id: 'other', type: 'box' }], { roots: ['soft'] })
    expect(at(layout, 'loose').x).toBe(2 * COLUMN)
    expect(at(layout, 'other').x).toBe(3 * COLUMN)
  })

  it('keeps a position the author stored in meta, and ignores a malformed one', () => {
    const nodes = structuredClone(cut)
    nodes[3].meta = { position: { x: 900, y: -40 } }
    nodes[0].meta = { position: { x: 'left', y: 3 } }
    nodes[1].meta = { position: { x: Infinity, y: 3 } }
    const layout = layoutGraph(nodes, { roots: ['soft'] })
    expect(at(layout, 'body')).toEqual({ x: 900, y: -40 })
    expect(at(layout, 'soft').x).toBe(0)
  })

  it('keeps a card without a position beside the one it goes into, wherever that was moved', () => {
    const before = layoutGraph(cut, { roots: ['soft'] })
    const nodes = structuredClone(cut)
    nodes[3].meta = { position: { x: 900, y: -40 } }
    const after = layoutGraph(nodes, { roots: ['soft'] })
    const beside = (layout, id) => ({ x: at(layout, id).x - at(layout, 'body').x, y: at(layout, id).y - at(layout, 'body').y })
    for (const id of ['base', 'bore']) expect(beside(after, id)).toEqual(beside(before, id))
  })

  it('still draws a graph with a loop, so the author can see it to break it', () => {
    const loop = [
      { id: 'a', type: 'translate', inputs: { shape: 'b' } },
      { id: 'b', type: 'translate', inputs: { shape: 'a' } },
    ]
    const { positions } = layoutGraph(loop)
    expect(positions.size).toBe(2)
    expect(positions.get('a')).not.toEqual(positions.get('b'))
  })

  it('has nothing to place in an empty graph', () => {
    expect(layoutGraph([])).toMatchObject({ width: 0, height: 0 })
  })
})

describe('nextFreePosition', () => {
  it('starts at the origin on an empty canvas', () => {
    expect(nextFreePosition([])).toEqual({ x: 0, y: 0 })
  })

  it('goes right of everything, level with the lowest node', () => {
    expect(nextFreePosition([{ x: 0, y: 0 }, { x: 400, y: 240 }])).toEqual({ x: 400 + COLUMN, y: 240 })
  })
})
