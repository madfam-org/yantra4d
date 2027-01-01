import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Box, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Focus, Highlighter, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/contexts/system/LanguageProvider'
import { text, type Pack, type Selection, type Visibility } from './inspection'
import type { Viewer } from './viewer'
import { selectedStop } from './controls'
import SectionTool from './SectionTool'

const actions = [
  { key: 'ArrowLeft', label: 'left', Icon: ChevronLeft, run: (viewer: Viewer | null) => viewer?.turn(-1,0) },
  { key: 'ArrowRight', label: 'right', Icon: ChevronRight, run: (viewer: Viewer | null) => viewer?.turn(1,0) },
  { key: 'ArrowUp', label: 'up', Icon: ChevronUp, run: (viewer: Viewer | null) => viewer?.turn(0,1) },
  { key: 'ArrowDown', label: 'down', Icon: ChevronDown, run: (viewer: Viewer | null) => viewer?.turn(0,-1) },
  { key: '-', label: 'out', Icon: Minus, run: (viewer: Viewer | null) => viewer?.zoom(0.8) },
  { key: '+', label: 'in', Icon: Plus, run: (viewer: Viewer | null) => viewer?.zoom(1.25) },
  { key: '0', label: 'plan', Icon: Box, run: (viewer: Viewer | null) => viewer?.fit(false) },
  { key: 'Home', label: 'reset', Icon: Focus, run: (viewer: Viewer | null) => viewer?.fit() },
]

type Props = {
  pack: Pack
  selection: Selection
  choosePart: (id: string) => void
  changeView: (view: Visibility) => void
}

export default function Viewport({ pack, selection, choosePart, changeView }: Props) {
  const { t,language } = useLanguage()
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<Viewer | null>(null)
  const [state,setState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [attempt,retry] = useState(0)
  const [highlight,setHighlight] = useState(true)
  const current = useRef(selection)
  const pick = useRef(choosePart)
  useEffect(() => {
    current.current = selection
    pick.current = choosePart
    stage.current?.set(selection)
  },[selection,choosePart])

  useEffect(() => {
    const controller = new AbortController()
    function fail() {
      if (controller.signal.aborted) return
      stage.current?.dispose()
      stage.current = null
      setState('unavailable')
    }
    async function setup() {
      const { createViewer } = await import('./viewer')
      if (!host.current || controller.signal.aborted) return
      const view = await createViewer(host.current,pack,id => pick.current(id),fail,controller.signal)
      if (controller.signal.aborted) return
      stage.current = view
      view.set(current.current)
      setState('ready')
    }
    void setup().catch(fail)
    return () => {
      controller.abort()
      stage.current = null
    }
  },[pack,attempt])

  useEffect(() => {
    if (state === 'ready') stage.current?.highlight(highlight)
  },[highlight,state])

  function keyboard(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const action = actions.find(a => a.key === (event.key === '=' ? '+' : event.key))
    if (action) {
      event.preventDefault()
      action.run(stage.current)
    }
  }
  const view = selection.view
  const linked = pack.inspection.positions[selection.port].related
  const hidden = view === 'related' && !linked.includes(selection.part)
  const count = view === 'part' ? 1 : view === 'related' ? linked.length : pack.parts.size
  const scope = view === 'whole' ? view : view+':'+(view === 'part' ? selection.part : selection.port)
  const contact = selection.contact
  const guide = selection.guide
  const stop = selectedStop(selection)
  const partVisible = (id: string) => view === 'part' ? selection.part === id : view === 'whole' || linked.includes(id)
  const visible = (id: string) => view === 'part' ? selection.part === id : view === 'related' || linked.includes(selection.part)
  const wire = pack.inspection.positions[selection.port].spans.some(span => visible(span.id))
  const impacts = selection.strikes?.filter(s => visible(s.part)) ?? []
  return (
    <div className="instrument-viewport">
      <div className="instrument-tools">
        <div className="instrument-views" role="group" aria-label={t('instrument.visibility')}>
          {(['whole','related','part'] as const).map(key =>
            <button type="button" key={key} aria-pressed={view === key} onClick={() => changeView(key)}>
              {t(`instrument.${key}`)}
            </button>)}
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {t('instrument.visible',{ count, total: pack.parts.size })}
        </span>
      </div>
      {hidden && <p className="instrument-hidden" role="status">
        {t('instrument.hidden',{ name: text(pack.parts.get(selection.part)!.label,language) })}
      </p>}
      <div className="instrument-plate">
        <div className="instrument-canvas" ref={host}
          role="application" tabIndex={state === 'ready' ? 0 : -1}
          onKeyDown={keyboard} aria-label={t('instrument.canvas',{ name: t('instrument.name.'+pack.inspection.instrument.slug) })}
          aria-describedby="instrument-help" />
        {state === 'loading' && <div className="instrument-message" role="status">{t('instrument.opening')}</div>}
        {state === 'unavailable' && <div className="instrument-message">
          <p role="status">{t('instrument.unavailable')}</p>
          <Button variant="outline" onClick={() => { setState('loading'); retry(n => n+1) }}>{t('instrument.retry')}</Button>
        </div>}
        {state === 'ready' && <div className="instrument-dock">
          <div className="instrument-orbit" role="group" aria-label={t('instrument.orbit')}>
            {actions.map(({ label,Icon,run }) => (
              <Button key={label} type="button" size="icon" variant="ghost" onClick={() => run(stage.current)}
                aria-label={t(`instrument.${label}`)} title={t(`instrument.${label}`)}>
                <Icon aria-hidden />
              </Button>
            ))}
          </div>
          <button type="button" aria-pressed={highlight} onClick={() => setHighlight(show => !show)}>
            <Highlighter aria-hidden /> {t('instrument.highlights')}
          </button>
          <SectionTool stage={stage} key={scope} />
        </div>}
      </div>
      <p className="instrument-hint" id="instrument-help">
        {t('instrument.help')} {t('instrument.finishes')}
        {state === 'ready' && highlight && guide?.kind === 'field' && partVisible(guide.part) &&
          <> {t(guide.sweep ? 'instrument.sweepGuide' : 'instrument.fieldGuide')}</>}
        {state === 'ready' && highlight && (
          (guide?.kind === 'slide' && partVisible(guide.part) && guide.mm > 0) ||
          (stop?.state === 'pressed' && partVisible(selection.part))
        ) && <> {t('instrument.travelGuide')}</>}
        {state === 'ready' && contact != null && wire && highlight &&
          <> {t('instrument.drive',{ percent:contact.toLocaleString(language) })}</>}
        {state === 'ready' && highlight && impacts.length > 0 && <>
          {' '}{t('instrument.restMark')}
          {impacts.some(s => s.kind === 'bar' || (s.kind === 'film' && s.angle === undefined)) &&
            <> {t('instrument.locus')}</>}
          {impacts.some(s => s.kind === 'film' && s.angle !== undefined) && <> {t('instrument.bassPoint')}</>}
          {impacts.some(s => s.kind === 'shell') && <> {t('instrument.shellLine')}</>}
        </>}
      </p>
    </div>
  )
}
