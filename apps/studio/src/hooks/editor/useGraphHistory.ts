import { useCallback, useState } from 'react'
import type { BindingMap } from '../../lib/graph/graphBindings'

export interface GraphMoment {
  content: string
  bindings: BindingMap
}

interface Step {
  moment: GraphMoment
  /** Both directions of a card move must skip saving and rendering. */
  layoutOnly: boolean
}

interface Timeline {
  past: Step[]
  future: Step[]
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
export function useGraphHistory(now: GraphMoment, restore: (moment: GraphMoment, layoutOnly: boolean) => void) {
  const [timeline, setTimeline] = useState<Timeline>(EMPTY)

  /** Call before an edit. `about` names what a run of small edits is changing, or null for a step of its own. */
  const record = useCallback((about: string | null, layoutOnly = false) => {
    const at = Date.now()
    setTimeline((t) => {
      const continues = about !== null && t.last?.about === about && at - t.last.at < PAUSE && t.future.length === 0
      return {
        past: continues ? t.past : [...t.past, { moment: now, layoutOnly }].slice(-LIMIT),
        future: [],
        last: about === null ? null : { about, at },
      }
    })
  }, [now])

  const undo = useCallback(() => {
    const step = timeline.past[timeline.past.length - 1]
    if (!step) return
    const reverse = { moment: now, layoutOnly: step.layoutOnly }
    setTimeline({ past: timeline.past.slice(0, -1), future: [reverse, ...timeline.future], last: null })
    restore(step.moment, step.layoutOnly)
  }, [timeline, now, restore])

  const redo = useCallback(() => {
    const step = timeline.future[0]
    if (!step) return
    const reverse = { moment: now, layoutOnly: step.layoutOnly }
    setTimeline({ past: [...timeline.past, reverse], future: timeline.future.slice(1), last: null })
    restore(step.moment, step.layoutOnly)
  }, [timeline, now, restore])

  return { record, undo, redo, canUndo: timeline.past.length > 0, canRedo: timeline.future.length > 0 }
}
