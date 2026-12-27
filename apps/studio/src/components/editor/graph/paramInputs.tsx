import { useState } from 'react'
import { isExpressionValue } from '../../../lib/graph/graphDocument'

/** 16 px on a phone, or iOS zooms the page into the field. */
export const fieldClass =
  'h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 font-mono text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:h-8 md:text-xs'
/** The same field for words rather than numbers. */
export const wordFieldClass = `${fieldClass} !font-sans`

/** A small action inside the inspector. */
export const TEXT_BUTTON = 'min-h-[44px] rounded-sm text-left text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 md:min-h-[24px]'
export const ICON_BUTTON = 'flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 md:size-8'

export function display(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * What the author is typing ("-", "1.") while the stored value only changes
 * once the text parses. It re-syncs when the stored value changes from outside
 * (undo, text view, reset), adjusted during render, not in an effect.
 */
export function useDraft(value: unknown) {
  const [draft, setDraft] = useState(display(value))
  const [seen, setSeen] = useState(value)
  if (!Object.is(seen, value)) {
    setSeen(value)
    setDraft(display(value))
  }
  return [draft, setDraft] as const
}

export type NumberOrFormula = number | { expr: string }

export const textOfNumber = (value: unknown): string => (isExpressionValue(value) ? value.expr : display(value))

/** What was typed: a number when it reads as one, otherwise a formula; null while there is nothing. */
export function numberOrFormula(text: string): NumberOrFormula | null {
  if (text.trim() === '') return null
  const number = Number(text)
  return Number.isFinite(number) ? number : { expr: text }
}

/** A field that takes a number or a formula, whichever is typed. */
export function NumberOrFormulaInput({ label, value, unit = '', wrong = false, onText, onFocus }: {
  label: string
  value: string
  unit?: string
  wrong?: boolean
  onText: (text: string) => void
  onFocus?: () => void
}) {
  const [draft, setDraft] = useDraft(value)
  return (
    <span className="relative block min-w-0 flex-1">
      <input
        aria-label={label}
        aria-invalid={wrong || undefined}
        type="text"
        autoCapitalize="none"
        spellCheck={false}
        title={draft.length > 8 ? draft : undefined}
        className={`${fieldClass} ${unit ? 'pr-8' : ''} ${wrong ? 'border-destructive-readable' : ''}`}
        value={draft}
        onFocus={onFocus}
        onChange={(e) => { setDraft(e.target.value); onText(e.target.value) }}
      />
      {unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden="true">{unit}</span>}
    </span>
  )
}
