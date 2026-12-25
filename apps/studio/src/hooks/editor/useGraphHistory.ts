import { useCallback, useState } from 'react'
import type { BindingMap } from '../../lib/graph/graphBindings'

export interface GraphMoment {
  content: string
  bindings: BindingMap
}

interface Timeline {
  past: GraphMoment[]
  future: GraphMoment[]
  /** What the last edit changed and when, so typing one number is one step back. */
  last: { about: string; at: number } | null
}

const EMPTY: Timeline = { past: [], future: [], last: null }
const LIMIT = 100
/** Edits to the same thing closer together than this are one step. */
const PAUSE = 1000

/**
 * Undo for the graph editor: whole documents with the bindings they had, since
 * an edit can change both. `now` is what is on screen; `restore` puts an
 * earlier moment back.
 */
export function useGraphHistory(now: GraphMoment, restore: (moment: GraphMoment) => void) {
  const [timeline, setTimeline] = useState<Timeline>(EMPTY)

  /** Call before an edit. `about` names what a run of small edits is changing, or null for a step of its own. */
  const record = useCallback((about: string | null) => {
    const at = Date.now()
    setTimeline((t) => {
      const continues = about !== null && t.last?.about === about && at - t.last.at < PAUSE && t.future.length === 0
      return {
        past: continues ? t.past : [...t.past, now].slice(-LIMIT),
        future: [],
        last: about === null ? null : { about, at },
      }
    })
  }, [now])

  const undo = useCallback(() => {
    const moment = timeline.past[timeline.past.length - 1]
    if (!moment) return
    setTimeline({ past: timeline.past.slice(0, -1), future: [now, ...timeline.future], last: null })
    restore(moment)
  }, [timeline, now, restore])

  const redo = useCallback(() => {
    const moment = timeline.future[0]
    if (!moment) return
    setTimeline({ past: [...timeline.past, now], future: timeline.future.slice(1), last: null })
    restore(moment)
  }, [timeline, now, restore])

  return { record, undo, redo, canUndo: timeline.past.length > 0, canRedo: timeline.future.length > 0 }
}
