import { useCallback, useRef } from 'react'

const DEBOUNCE_MS = 800

/**
 * Debounce edits per project and file. A slow write must finish before its
 * replacement starts, even if the replacement is an explicit keyboard save.
 */
export function useFileSaves(slug: string) {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const writing = useRef(new Map<string, Promise<unknown>>())

  const cancel = useCallback((path?: string) => {
    if (path === undefined) {
      for (const timer of timers.current.values()) clearTimeout(timer)
      timers.current.clear()
      return
    }
    const key = JSON.stringify([slug, path])
    clearTimeout(timers.current.get(key))
    timers.current.delete(key)
  }, [slug])

  const writeNow = useCallback(<T,>(path: string, write: () => Promise<T>): Promise<T> => {
    cancel(path)
    const key = JSON.stringify([slug, path])
    const previous = writing.current.get(key)
    // A rejected earlier save must not prevent the user's correction.
    const next = previous ? previous.then(write, write) : write()
    writing.current.set(key, next)
    const done = () => {
      if (writing.current.get(key) === next) writing.current.delete(key)
    }
    next.then(done, done)
    return next
  }, [cancel, slug])

  const schedule = useCallback((path: string, write: () => Promise<unknown>) => {
    cancel(path)
    timers.current.set(JSON.stringify([slug, path]), setTimeout(() => {
      void writeNow(path, write)
    }, DEBOUNCE_MS))
  }, [cancel, slug, writeNow])

  return { cancel, writeNow, schedule }
}
