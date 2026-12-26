import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { cardsOf, useGraphView } from './useGraphView'

/** Two parts of `size` drilled holes each, sharing one plate. */
function twoParts(size) {
  const nodes = [{ id: 'plate', type: 'box' }]
  for (const part of ['left', 'right']) {
    for (let i = 0; i < size; i += 1) {
      nodes.push({ id: `${part}_ring${i}`, type: 'profile_circle' }, { id: `${part}_drill${i}`, type: 'extrude', inputs: { profile: `${part}_ring${i}` } })
      nodes.push({ id: `${part}_${i}`, type: 'cut', inputs: { a: i === 0 ? 'plate' : `${part}_${i - 1}`, b: `${part}_drill${i}` }, meta: { label: `Hole ${i} ${part}` } })
    }
  }
  return { version: '1.0.0', nodes, outputs: { left: `left_${size - 1}`, right: `right_${size - 1}` } }
}

const LEFT = ['left']
const setup = (props) => {
  const onSelect = vi.fn()
  const hook = renderHook((given) => useGraphView(given.doc, { shownParts: LEFT, selectedId: null, onSelect, ...given }), { initialProps: props })
  return { ...hook, onSelect, view: () => hook.result.current }
}

describe('what is on screen', () => {
  it('starts on the part of this mode and offers the others and everything', () => {
    const { view, rerender } = setup({ doc: twoParts(3) })
    expect(view().scope).toBe('part:left')
    expect(view().scopes).toEqual(['part:left', 'part:right', 'all'])
    expect(view().within).toHaveLength(10)
    expect(view().large).toBe(false)
    act(() => view().setScope('all'))
    expect(view().within).toHaveLength(19)
    act(() => view().setScope('node:right_1'))
    expect(view().nodes.map((n) => n.id)).toEqual(['plate', 'right_ring0', 'right_drill0', 'right_0', 'right_ring1', 'right_drill1', 'right_1'])
    expect(view().roots).toEqual(['right_1'])
    rerender({ doc: { ...twoParts(1), outputs: { left: 'left_0' } } })
    expect(view().scopes).toEqual(['mode', 'all'])
    expect(view().scope).toBe('mode')
    rerender({ doc: { version: '1.0.0', nodes: [{ id: 'plate', type: 'box' }], outputs: { left: 'plate' } } })
    expect(view().scopes).toEqual(['all'])
  })

  it('decides once the graph is there, however late it loads', () => {
    for (const editing of [false, true]) {
      const { view, rerender } = setup({ doc: null, editing })
      expect(view().nodes).toEqual([])
      rerender({ doc: twoParts(30), editing })
      expect(view().scope).toBe('part:left')
      expect(view().folded.size).toBeGreaterThan(0)
      expect(view().nodes.length).toBeLessThanOrEqual(24)
    }
  })

  it('follows the visitor to another mode, unless they asked for everything', () => {
    const doc = twoParts(3)
    const RIGHT = ['right']
    const { view, rerender } = setup({ doc })
    act(() => view().setScope('node:left_1'))
    rerender({ doc, shownParts: RIGHT })
    expect(view().scope).toBe('part:right')
    act(() => view().setScope('all'))
    rerender({ doc, shownParts: LEFT })
    expect(view().scope).toBe('all')
  })

  it('widens to the whole document for a node outside it, and lets go of one that leaves', () => {
    const doc = twoParts(3)
    const { view, rerender, onSelect } = setup({ doc })
    rerender({ doc, selectedId: 'right_1' })
    expect(view().scope).toBe('all')
    act(() => view().setScope('part:left'))
    expect(onSelect).toHaveBeenCalledWith(null)
  })

  it('keeps what no part uses yet in sight of its author', () => {
    const doc = twoParts(10)
    doc.nodes.push({ id: 'loose', type: 'sphere' })
    expect(setup({ doc }).view().cardOf.has('loose')).toBe(false)
    expect(setup({ doc, editing: true }).view().cardOf.has('loose')).toBe(true)
  })

  it('shows an author the whole of a small document', () => {
    expect(setup({ doc: twoParts(3), editing: true }).view().scope).toBe('all')
    expect(setup({ doc: twoParts(10), editing: true }).view().scope).toBe('part:left')
  })
})

describe('folding', () => {
  const doc = twoParts(30)

  it('opens a large part with a few cards, and says what each one holds', () => {
    const { view } = setup({ doc })
    expect(view().within).toHaveLength(91)
    expect(view().large).toBe(true)
    expect(view().nodes.length).toBeLessThanOrEqual(24)
    const [card, steps] = [...view().folded][0]
    expect(view().stepsOf(card)).toBe(steps.length)
    expect([...cardsOf(view().cardOf, steps)]).toEqual([card])
  })

  it('opens a card, folds it again, and shows every step', () => {
    const { view } = setup({ doc })
    const before = view().nodes.length
    const card = [...view().folded.keys()].at(-1)
    act(() => view().toggle(card))
    expect(view().isOpen(card)).toBe(true)
    expect(view().opened.has(card)).toBe(true)
    expect(view().nodes.length).toBeGreaterThan(before)
    act(() => view().toggle(card))
    expect(view().nodes.length).toBe(before)
    expect(view().opened.size).toBe(0)
    act(() => view().openAll())
    expect(view().nodes).toHaveLength(91)
    act(() => view().foldAll())
    expect(view().nodes.length).toBe(before)
  })

  it('brings a selected node into sight, and selects the card it is folded into again', () => {
    const { view, rerender, onSelect } = setup({ doc })
    const hidden = 'left_ring2'
    expect(view().cardOf.get(hidden)).not.toBe(hidden)
    rerender({ doc, selectedId: hidden })
    expect(view().cardOf.get(hidden)).toBe(hidden)
    act(() => view().toggle('left_2'))
    expect(onSelect).toHaveBeenCalledWith('left_2')
  })

  it('never folds away what the author adds', () => {
    const { view, rerender } = setup({ doc, editing: true })
    const before = view().nodes.length
    const next = { ...doc, nodes: [...doc.nodes, { id: 'moved', type: 'translate', inputs: { shape: 'left_29' } }], outputs: { ...doc.outputs, left: 'moved' } }
    rerender({ doc: next, editing: true })
    expect(view().nodes.length).toBe(before + 1)
  })

  it('leaves a graph its author has laid out in full as it is', () => {
    const placed = { ...doc, nodes: doc.nodes.map((n, i) => ({ ...n, meta: { position: { x: i * 300, y: 0 } } })) }
    expect(setup({ doc: placed, editing: true }).view().folded.size).toBe(0)
  })
})
