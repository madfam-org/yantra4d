import { useEffect, useState, type RefObject } from 'react'
import { ChevronDown, FlipHorizontal2, Slice } from 'lucide-react'
import { useLanguage } from '@/contexts/system/LanguageProvider'
import { axes } from './inspection'
import type { Axis, Cut } from './section'
import type { Viewer } from './viewer'

/** Scope this control to the visible group. Changing scopes remounts it and
 * removes the old plane, which could otherwise hide the new part entirely. */
export default function SectionTool({ stage }: { stage: RefObject<Viewer | null> }) {
  const { t,language } = useLanguage()
  const [cut,setCut] = useState<Cut | null>(null)
  const [draft,setDraft] = useState<string | null>(null)
  useEffect(() => { stage.current?.section(cut) },[cut,stage])
  function start(axis?: Axis) {
    setDraft(null)
    setCut(stage.current?.initialSection(axis) ?? null)
  }
  function move(value: number, text: string | null) {
    setDraft(text)
    if (cut && value >= cut.min && value <= cut.max) {
      setCut({ ...cut, value: Math.round(value*1000)/1000 })
    }
  }
  return (
    <>
      <button className="instrument-section-button" type="button" aria-pressed={!!cut}
        onClick={() => cut ? setCut(null) : start()}>
        <Slice aria-hidden /> {t('instrument.section')}
      </button>
      {cut && <div className="instrument-section" role="group" aria-label={t('instrument.section')}>
        <label>
          <select aria-label={t('instrument.axis')} value={cut.axis} onChange={e => start(e.target.value as Axis)}>
            {axes.map(axis => <option value={axis} key={axis}>{axis.toUpperCase()}</option>)}
          </select>
          <ChevronDown aria-hidden className="instrument-arrow" />
        </label>
        <input type="range" aria-label={t('instrument.offset')} min={cut.min} max={cut.max}
          step="any" value={cut.value} aria-valuetext={cut.value.toLocaleString(language)+' mm'}
          onChange={e => move(e.target.valueAsNumber,null)} />
        <label className="instrument-offset">
          <input type="number" aria-label={t('instrument.offset')} min={cut.min} max={cut.max} step={0.001}
            value={draft ?? cut.value} onChange={e => move(e.target.valueAsNumber,e.target.value)}
            onBlur={() => setDraft(null)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') setDraft(null) }} />
          mm
        </label>
        <button type="button" onClick={() => setCut({ ...cut, reverse: !cut.reverse })}>
          <FlipHorizontal2 aria-hidden /> {t('instrument.reverse')}
        </button>
      </div>}
    </>
  )
}
