import { useRef, useState } from 'react'

interface Measure {
  id: string
  label: string
  // Integer positions keep the slider, native fit catalogue and file keys in sync.
  precision: 1 | 2
  min: number
  max: number
  step: number
  value: number
  change: (value: number) => void
}

export default function MillimetreControl({ id, label, precision, min, max, step, value, change }: Measure) {
  const [draft, setDraft] = useState<string | null>(null)
  const initial = useRef(value)
  const scale = 10 ** precision
  const mm = (n: number) => (n / scale).toFixed(precision)

  function commit(input: HTMLInputElement) {
    const entered = input.valueAsNumber
    const snapped = min + step * Math.round((entered * scale - min) / step)
    const result = Number.isFinite(entered) ? Math.max(min, Math.min(max, snapped)) : initial.current
    setDraft(null)
    if (value !== result) change(result)
  }

  return <div className="nest-measure">
    <label htmlFor={id}>{label}</label>
    <input id={id} type="range" min={min} max={max} step={step} value={value}
      aria-valuetext={mm(value) + ' mm'} onChange={e => change(e.currentTarget.valueAsNumber)} />
    <span className="nest-value font-mono">
      <input type="number" inputMode="decimal" min={mm(min)} max={mm(max)} step={mm(step)}
        aria-label={label + ' (mm)'} title={mm(min) + '–' + mm(max) + ' mm · Δ ' + mm(step) + ' mm'}
        value={draft ?? mm(value)}
        onFocus={e => { initial.current = value; e.currentTarget.select() }}
        onChange={e => {
          const input = e.currentTarget
          setDraft(input.value)
          // Partial numbers remain editable. Never request an unavailable mesh.
          if (input.value && input.validity.valid) change(Math.round(input.valueAsNumber * scale))
        }}
        onBlur={e => commit(e.currentTarget)}
        onKeyDown={e => {
          if (e.key !== 'Escape' && e.key !== 'Enter') return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Escape') e.currentTarget.value = mm(initial.current)
          e.currentTarget.blur()
        }} />
      <span aria-hidden>mm</span>
    </span>
  </div>
}
