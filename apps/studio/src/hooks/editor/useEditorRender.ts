/**
 * Manages the debounced save-then-render cycle for the SCAD editor.
 *
 * When a file is edited, it saves via PUT /files/<path>, then triggers
 * the existing handleGenerate() from the render flow. The backend reads
 * the updated .scad from disk on next render — no render pipeline changes needed.
 */
import { useCallback } from 'react'
import { useFileSaves } from './useFileSaves'
import { writeFile } from '../../services/domain/editorService'

interface EditorRenderOptions {
  slug: string
  handleGenerate: () => void
}

interface EditorRenderResult {
  saveAndRender: (path: string, content: string) => Promise<void>
  saveImmediate: (path: string, content: string) => Promise<void>
  cancel: (path?: string) => void
}

export function useEditorRender({ slug, handleGenerate }: EditorRenderOptions): EditorRenderResult {
  const { cancel, writeNow, schedule } = useFileSaves(slug)

  const saveAndRender = useCallback(async (path: string, content: string) => {
    schedule(path, async () => {
      try {
        await writeFile(slug, path, content)
        handleGenerate()
      } catch (e) {
        console.error('Editor save-and-render failed:', e)
      }
    })
  }, [slug, handleGenerate, schedule])

  const saveImmediate = useCallback((path: string, content: string) =>
    writeNow(path, async () => {
      await writeFile(slug, path, content)
    }), [slug, writeNow])

  return { saveAndRender, saveImmediate, cancel }
}
