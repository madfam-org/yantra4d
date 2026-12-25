import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { useGraphHistory } from './useGraphHistory'

/** A buffer the way the editor holds one. */
function useBuffer() {
  const [now, setNow] = useState({ content: 'a', bindings: {} })
  const history = useGraphHistory(now, setNow)
  return { now, ...history, edit: (content, about = null) => { history.record(about); setNow({ content, bindings: {} }) } }
}

afterEach(() => vi.useRealTimers())

describe('useGraphHistory', () => {
  it('goes back and forward one edit at a time', () => {
    const { result } = renderHook(useBuffer)
    expect(result.current.canUndo).toBe(false)
    act(() => result.current.edit('b'))
    act(() => result.current.edit('c'))
    act(() => result.current.undo())
    expect(result.current.now.content).toBe('b')
    act(() => result.current.undo())
    expect(result.current.now.content).toBe('a')
    expect(result.current.canUndo).toBe(false)
    act(() => result.current.redo())
    act(() => result.current.redo())
    expect(result.current.now.content).toBe('c')
    expect(result.current.canRedo).toBe(false)
  })

  it('takes typing one number as one step, and a pause as the end of it', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useBuffer)
    act(() => result.current.edit('5', 'values:base'))
    act(() => result.current.edit('55', 'values:base'))
    act(() => { vi.advanceTimersByTime(1500) })
    act(() => result.current.edit('555', 'values:base'))
    act(() => result.current.undo())
    expect(result.current.now.content).toBe('55')
    act(() => result.current.undo())
    expect(result.current.now.content).toBe('a')
  })

  it('a new edit after going back drops what was ahead', () => {
    const { result } = renderHook(useBuffer)
    act(() => result.current.edit('b'))
    act(() => result.current.undo())
    act(() => result.current.edit('d'))
    expect(result.current.canRedo).toBe(false)
    act(() => result.current.redo())
    expect(result.current.now.content).toBe('d')
  })
})
