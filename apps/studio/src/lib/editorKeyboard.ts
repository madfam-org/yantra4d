// Chromium's EditContext can receive Monaco keystrokes on a plain div.
export function isTextEntry(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    !!target.closest('[data-text-editor]')
  )
}

// Radix handles Escape during capture. Give Monaco's open search and
// suggestions or the graph's active layer a chance to dismiss first.
export function keepEditorSheetOpen(event: KeyboardEvent): void {
  const target = event.target
  const graphLayer = target instanceof Element && target.closest('[data-escape-layer]')
  const text = target instanceof Element ? target.closest('[data-text-editor]') : null
  if (event.isComposing || graphLayer || text?.querySelector('.find-widget.visible, .suggest-widget.visible')) {
    event.preventDefault()
  }
}
