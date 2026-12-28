import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useUndoRedo } from './useUndoRedo'

describe('useUndoRedo', () => {
  it('initializes with given value', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))
    const [value] = result.current
    expect(value).toEqual({ x: 1 })
  })

  it('initializes with lazy initializer function', () => {
    const { result } = renderHook(() => useUndoRedo(() => ({ x: 42 })))
    const [value] = result.current
    expect(value).toEqual({ x: 42 })
  })

  it('starts with canUndo=false and canRedo=false', () => {
    const { result } = renderHook(() => useUndoRedo({ a: 1 }))
    const [, , { canUndo, canRedo }] = result.current
    expect(canUndo).toBe(false)
    expect(canRedo).toBe(false)
  })

  it('tracks changes and enables undo', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    act(() => { result.current[1]({ x: 2 }) })

    const [value, , { canUndo }] = result.current
    expect(value).toEqual({ x: 2 })
    expect(canUndo).toBe(true)
  })

  it('undo restores previous value', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    act(() => { result.current[1]({ x: 2 }) })
    act(() => { result.current[2].undo() })

    expect(result.current[0]).toEqual({ x: 1 })
  })

  it('redo re-applies undone change', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    act(() => { result.current[1]({ x: 2 }) })
    act(() => { result.current[2].undo() })
    act(() => { result.current[2].redo() })

    expect(result.current[0]).toEqual({ x: 2 })
  })

  it('undo on empty history is a no-op', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))
    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 1 })
  })

  it('redo with nothing to redo is a no-op', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))
    act(() => { result.current[2].redo() })
    expect(result.current[0]).toEqual({ x: 1 })
  })

  it('new change after undo truncates redo history', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    // Build history: x:1 -> x:2 -> x:3
    act(() => { result.current[1]({ x: 2 }) })
    act(() => { result.current[1]({ x: 3 }) })

    // Undo to x:2
    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 2 })

    // New change from x:2 should truncate the x:3 redo entry
    act(() => { result.current[1]({ x: 99 }) })

    expect(result.current[0]).toEqual({ x: 99 })

    // Undo should go back to x:2 (not x:3) — proving truncation worked
    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 2 })
  })

  it('supports functional updater', () => {
    const { result } = renderHook(() => useUndoRedo({ count: 0 }))

    act(() => {
      result.current[1](prev => ({ count: prev.count + 1 }))
    })

    expect(result.current[0]).toEqual({ count: 1 })
  })

  it('skips duplicate values (no-op if unchanged)', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    act(() => { result.current[1]({ x: 1 }) })

    expect(result.current[2].canUndo).toBe(false)
  })

  it('saves a full slider drag as one step even when the commit repeats the last preview', () => {
    const { result } = renderHook(() => useUndoRedo({ thickness: 5.08 }), { reactStrictMode: true })
    const update = (thickness, history) => {
      result.current[1](p => ({ ...p, thickness }), { history })
    }

    act(() => { update(5.1, false) })
    act(() => { update(5.09, false) })
    expect(result.current[0].thickness).toBe(5.09)
    expect(result.current[2].canUndo).toBe(false)
    act(() => { update(5.09, true) })
    expect(result.current[2].canUndo).toBe(true)
    act(() => { result.current[2].undo() })
    expect(result.current[0].thickness).toBe(5.08)
    expect(result.current[2].canUndo).toBe(false)
    act(() => { result.current[2].redo() })
    expect(result.current[0].thickness).toBe(5.09)
  })

  it('commits consecutive keyboard steps once each and replaces a discarded redo branch', () => {
    const { result } = renderHook(() => useUndoRedo({ width: 10 }), { reactStrictMode: true })
    const step = width => act(() => {
      result.current[1]({ width }, { history: false })
      result.current[1]({ width }, { history: true })
    })
    step(11)
    step(12)
    act(() => { result.current[2].undo() })
    expect(result.current[0].width).toBe(11)
    expect(result.current[2].canRedo).toBe(true)
    step(10)
    expect(result.current[2].canRedo).toBe(false)
    act(() => { result.current[2].undo() })
    expect(result.current[0].width).toBe(11)
    act(() => { result.current[2].undo() })
    expect(result.current[0].width).toBe(10)
  })

  it('restores the original value without consuming redo when a drag ends at its starting point', () => {
    const { result } = renderHook(() => useUndoRedo({ width: 10 }))
    act(() => { result.current[1]({ width: 12 }) })
    act(() => { result.current[2].undo() })
    act(() => { result.current[1]({ width: 11 }, { history: false }) })
    act(() => { result.current[1]({ width: 10 }) })
    expect(result.current[0].width).toBe(10)
    expect(result.current[2].canUndo).toBe(false)
    expect(result.current[2].canRedo).toBe(true)
    act(() => { result.current[2].redo() })
    expect(result.current[0].width).toBe(12)
  })

  it('handles multiple undo steps', () => {
    const { result } = renderHook(() => useUndoRedo({ x: 1 }))

    act(() => { result.current[1]({ x: 2 }) })
    act(() => { result.current[1]({ x: 3 }) })
    act(() => { result.current[1]({ x: 4 }) })

    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 3 })
    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 2 })
    act(() => { result.current[2].undo() })
    expect(result.current[0]).toEqual({ x: 1 })
    expect(result.current[2].canUndo).toBe(false)
  })
})
