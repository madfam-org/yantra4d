import { describe, expect, it } from 'vitest'
import { FOLD_FROM, foldNode, foldTree, foldedView, isFoldedSocket, openNode, openedAtFirst, reveal } from './graphFold'

const n = (id, type = 'box', inputs = {}, label = id) => ({ id, type, inputs, meta: { label } })

/** A plate with a hole; the drill's outline is only the hole's business, the plate is used twice. */
const SMALL = [
  n('plate'), n('ring', 'profile_circle'), n('drill', 'extrude', { profile: 'ring' }),
  n('drilled', 'cut', { a: 'plate', b: 'drill' }), n('copy', 'translate', { shape: 'plate' }),
  n('part', 'union', { a: 'drilled', b: 'copy' }), n('loose', 'sphere'),
]

describe('what belongs to what', () => {
  it('a step belongs to the node everything made from it goes through', () => {
    const { owner, size } = foldTree(SMALL, ['part'])
    expect(Object.fromEntries(owner)).toEqual({ plate: 'part', ring: 'drill', drill: 'drilled', drilled: 'part', copy: 'part', part: null, loose: null })
    expect(size.get('part')).toBe(5)
    expect(size.get('drilled')).toBe(2)
  })

  it('a finished part never belongs to another one', () => {
    expect(foldTree(SMALL, ['part', 'drilled']).owner.get('drilled')).toBeNull()
  })

  it('a node wired twice into the same one still belongs to it', () => {
    expect(foldTree([n('a'), n('b', 'union', { a: 'a', b: 'a' })], ['b']).owner.get('a')).toBe('b')
  })

  it('a graph with a loop is not folded at all', () => {
    const loop = [n('a', 'translate', { shape: 'b' }), n('b', 'translate', { shape: 'a' })]
    expect(foldTree(loop, ['a'])).toBeNull()
    expect(foldedView(loop, null, new Set()).nodes).toBe(loop)
  })
})

describe('the folded view', () => {
  const tree = foldTree(SMALL, ['part'])

  it('hides what belongs to a closed node, and wires in the shapes it shares', () => {
    const { nodes, folded, cardOf } = foldedView(SMALL, tree, new Set(['part']))
    expect(nodes.map((x) => x.id)).toEqual(['plate', 'drilled', 'copy', 'part', 'loose'])
    expect(folded.get('drilled')).toEqual(['ring', 'drill'])
    expect(cardOf.get('ring')).toBe('drilled')
    const inputs = nodes.find((x) => x.id === 'drilled').inputs
    expect(Object.values(inputs)).toEqual(['plate'])
    expect(Object.keys(inputs).every(isFoldedSocket)).toBe(true)
  })

  it('is the graph itself when everything is open', () => {
    expect(foldedView(SMALL, tree, new Set(tree.steps.keys())).nodes).toBe(SMALL)
  })

  it('opens whatever hides a node, folds it back, and leaves the rest alone', () => {
    const open = reveal(tree, new Set(), 'ring')
    expect([...open].sort()).toEqual(['drill', 'drilled', 'part'])
    expect(reveal(tree, open, 'ring')).toBe(open)
    expect([...foldNode(tree, open, 'drilled')]).toEqual(['part'])
  })
})

describe('how a large graph opens', () => {
  const teeth = [n('t0')]
  for (let i = 1; i <= 60; i += 1) teeth.push(n(`tooth${i}`), n(`row${i}`, 'union', { a: i === 1 ? 't0' : `row${i - 1}`, b: `tooth${i}` }, 'Teeth'))

  it('shows a small one whole', () => {
    const tree = foldTree(SMALL, ['part'])
    expect(foldedView(SMALL, tree, openedAtFirst(tree)).folded.size).toBe(0)
  })

  it('keeps a long row of the same step as one card', () => {
    const doc = [...teeth, ...Array.from({ length: 6 }, (_, i) => n(`side${i}`)),
      ...Array.from({ length: 6 }, (_, i) => n(`add${i}`, 'union', { a: i === 0 ? 'row60' : `add${i - 1}`, b: `side${i}` }, `Side ${i}`))]
    const tree = foldTree(doc, ['add5'])
    const { nodes, folded } = foldedView(doc, tree, openedAtFirst(tree))
    expect(nodes.map((x) => x.id)).toContain('row60')
    expect(folded.get('row60')).toHaveLength(120)
    expect(nodes.length).toBe(13)
  })

  it('shows the end of the row when there is nothing else, and more of it when asked', () => {
    const tree = foldTree(teeth, ['row60'])
    const open = openedAtFirst(tree)
    const cards = foldedView(teeth, tree, open).nodes
    expect(cards.length).toBeGreaterThanOrEqual(7)
    expect(cards.length).toBeLessThanOrEqual(FOLD_FROM)
    const last = cards.find((x) => foldedView(teeth, tree, open).folded.has(x.id)).id
    const after = foldedView(teeth, tree, openNode(tree, open, last)).nodes.length
    expect(after - cards.length).toBeGreaterThanOrEqual(2)
    expect(after - cards.length).toBeLessThanOrEqual(8)
  })
})
