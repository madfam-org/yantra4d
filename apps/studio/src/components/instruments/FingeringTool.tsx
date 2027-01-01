import { useLanguage } from '@/contexts/system/LanguageProvider'
import { selectedStop, type Fingering } from './controls'
import { text, type Pack, type Selection } from './inspection'

type Props = {
  pack: Pack
  selection: Selection
  inspect: (part: string, finger: number) => void
}

/** This diagram inspects a fixed fingering. Only the playing position
 * selector changes the note. The numbers are the graph's control order. */
export default function FingeringTool({ pack, selection, inspect }: Props) {
  const { language,t } = useLanguage()
  const { guide } = selection
  if (!guide || !('stops' in guide)) return null
  const valve = guide.kind === 'valves'
  const current = selectedStop(selection)
  const partial = guide.stops.find(s => s.state === 'partial')
  const full = valve ? t('instrument.pressed') : t('instrument.covered')
  const empty = valve ? t('instrument.released') : t('instrument.openHole')
  function state(s: Fingering) {
    if (s.state === 'partial') {
      const percent = (s.area*100).toLocaleString(language,{ maximumFractionDigits:2 })
      return t('instrument.openArea',{ percent })
    }
    return s.state === 'pressed' || s.state === 'closed' ? full : empty
  }
  return (
    <div className="instrument-fingering" role="group" aria-labelledby="instrument-stops">
      <div className="instrument-key">
        <strong id="instrument-stops">{t(valve ? 'instrument.valves' : 'instrument.toneHoles')}</strong>
        <span><i aria-hidden data-state="closed" /> {full}</span>
        <span><i aria-hidden data-state="open" /> {empty}</span>
        {partial && <span><i aria-hidden data-state="partial" /> {partial.number} · {state(partial)}</span>}
      </div>
      <div className="instrument-stops">
        {guide.stops.map(s => {
          const part = pack.parts.get(s.control.node)!
          const label = [s.number,text(part.label,language),state(s)].join(' · ')
          return (
            <button key={s.number} type="button" title={label} aria-label={label}
              aria-current={current?.number === s.number ? 'true' : undefined}
              onClick={() => inspect(part.id,s.number)}>
              <i aria-hidden data-state={s.state} />{s.number}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function ControlReadings({ pack, selection }: Omit<Props,'inspect'>) {
  const { language,t } = useLanguage()
  const { guide } = selection
  const { controls } = pack.inspection.positions[selection.port]
  const stop = selectedStop(selection)
  const size = (x: number) => x.toLocaleString(language,{ maximumFractionDigits:3 })
  const extra = guide?.kind === 'valves' ? guide.extra : guide?.kind === 'slide' ? 2*guide.mm : null
  return <>
    {guide?.kind === 'field' && <div>
      <span>{t('instrument.pitchGap')}</span>
      <strong>{size(guide.mm)} mm{guide.sweep &&
        <> → {size(guide.sweep.mm)} mm · {size(guide.sweep.ms)} ms</>}</strong>
    </div>}
    {guide?.kind === 'slide' && <div>
      <span>{t('instrument.slideTravel')}</span><strong>{size(guide.mm)} mm</strong>
    </div>}
    {stop && 'mm' in stop && <div>
      <span>{t('instrument.buttonTravel')} · {stop.number}</span><strong>{size(stop.mm)} mm</strong>
    </div>}
    {extra !== null && <div>
      <span>{t('instrument.addedPath')}</span><strong>{size(extra)} mm</strong>
    </div>}
    {controls.register > 0 && <div>
      <span>{t('instrument.register')}</span><strong>{size(controls.register)}</strong>
    </div>}
    {controls.partial > 0 && controls.formant_hz > 0 && <>
      <div><span>{t('instrument.harmonic')}</span><strong>{size(controls.partial)}</strong></div>
      <div><span>{t('instrument.formant')}</span><strong>{size(controls.formant_hz)} Hz</strong></div>
    </>}
  </>
}
