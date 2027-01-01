import { useEffect, useState, type ChangeEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, ChevronDown, Download, FileDown, Layers, Network, Waves } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { encodeParams } from '@/hooks/project/useShareableUrl'
import { useLanguage } from '@/contexts/system/LanguageProvider'
import {
  link, loadPack, models, nuit, resolve, target, text, vibes,
  type Model, type Pack, type Part, type Selection, type Visibility,
} from './inspection'
import Viewport from './Viewport'
import FingeringTool, { ControlReadings } from './FingeringTool'
import { drive } from './handoff'
import { crossings, displaySelection, playingCredit } from './playing'
import './instruments.css'

function retrieve(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url),30000)
}

function studioPart(part: Part) {
  const encoded = encodeParams(part.parameters,{})
  const mode = part.mode ? '/' + part.mode : ''
  return '/project/' + part.slug + mode + (encoded ? '?p=' + encoded : '')
}

function PartDetails({ part, pack }: { part: Part; pack: Pack }) {
  const { t,language } = useLanguage()
  const mm = (value: number) => value.toLocaleString(language,{ maximumFractionDigits: 3 })
  const cartridge = part.type === 'cartridge'
  const values = Object.entries(part.parameters)
  return (
    <div className="instrument-part">
      <h2>{text(part.label,language)}</h2>
      <span className="instrument-id">{part.id}</span>
      <p>{t('instrument.dimensions')}</p>
      <dl className="instrument-dims">
        {part.mm.map((n,i) => <div key={i}>
          <dt>{['X','Y','Z'][i]}</dt><dd>{mm(n)} <span>mm</span></dd>
        </div>)}
      </dl>
      <dl className="instrument-measures">
        <div><dt>{t('instrument.area')}</dt><dd>≈ {mm(part.area_mm2)} mm²</dd></div>
        <div><dt>{t('instrument.volume')}</dt><dd>≈ {mm(part.volume_mm3)} mm³</dd></div>
      </dl>
      <div className="instrument-source">
        <a href={part.source} target="_blank" rel="noreferrer">
          {cartridge ? t('instrument.source') : t('instrument.standard')}
          <ArrowUpRight aria-hidden />
        </a>
        <span className="instrument-id">{part.slug}</span>
      </div>
      {cartridge && <Link className="instrument-configure" to={studioPart(part)}>
        {t('instrument.configure')}<ArrowUpRight aria-hidden />
      </Link>}
      {values.length > 0 && <details>
        <summary>{t('instrument.inputs')}</summary>
        <dl className="instrument-parameters">
          {values.map(([key,val]) => <div key={key}><dt>{key}</dt><dd>{String(val)}</dd></div>)}
        </dl>
      </details>}
      <details>
        <summary>{t('instrument.provenance')}</summary>
        <dl className="instrument-parameters">
          <div><dt>{t('instrument.preset')}</dt><dd>{pack.inspection.instrument.preset}</dd></div>
          <div><dt>{t('instrument.triangles')}</dt><dd>{part.triangles.toLocaleString(language)}</dd></div>
          <div><dt>{t('instrument.revision')}</dt><dd>{pack.inspection.instrument.commit.slice(0,12)}</dd></div>
        </dl>
        <a href={pack.inspection.source} target="_blank" rel="noreferrer">
          {t('instrument.assembly')}<ArrowUpRight aria-hidden />
        </a>
        <p>{t('instrument.precision')}</p>
        <p lang="en">sound-hyperobjects · MIT<br />{playingCredit}</p>
      </details>
    </div>
  )
}

type PositionProps = {
  model: Model
  port: number
  params: URLSearchParams
  onPosition: (port: number, settings: URLSearchParams) => void
}

function Inspector({ pack,port,model,params,onPosition }: PositionProps & { pack: Pack }) {
  const { t,language } = useLanguage()
  const settings = drive(pack.inspection,params,port)
  const [choice,setChoice] = useState<Selection>(() => target(pack.inspection,port))
  const position = pack.inspection.positions[port]
  const selected = choice.port === port ? choice : target(pack.inspection,port)
  const display = displaySelection(pack,selected,settings)
  const order = crossings(position,display.contact,settings.get('stroke'))
  const impacts = display.strikes ?? []
  const part = pack.parts.get(selected.part)!
  const related = new Set(position.related)
  const relatedParts = position.related.map(id => pack.parts.get(id)!)
  const names = relatedParts.map(p => text(p.label,language))
  const others = pack.inspection.parts.filter(p => !related.has(p.id))
  const spans = position.spans.filter(s => s.id === selected.part)
  const span = spans[0] ?? (position.spans.length === 1 && related.has(selected.part) ? position.spans[0] : null)
  const scale = pack.parts.get('neck')?.parameters.scale_length
  const size = (x: number) => x.toLocaleString(language,{ maximumFractionDigits: 3 })
  function choosePart(id: string, finger?: number) {
    const view = selected.view === 'related' && !related.has(id) ? 'whole' : selected.view
    setChoice({ port, part: id, view, finger })
  }
  function changeView(view: Visibility) {
    setChoice({ ...selected, view })
  }
  function changePort(e: ChangeEvent<HTMLSelectElement>) {
    const value = resolve(model,e.target.value)
    setChoice(target(pack.inspection,value))
    onPosition(value,drive(pack.inspection,params,value))
  }
  const option = (p: Part) => <option value={p.id} key={p.id}>{text(p.label,language)} · {p.id}</option>
  return (
    <>
      <div className="instrument-work">
        <div className="instrument-setup">
          <label>{t('instrument.position')}
            <select value={port} onChange={changePort}>
              {pack.inspection.positions.map((p,i) => <option key={i} value={i}>{text(p.label,language)}</option>)}
            </select>
            <ChevronDown className="instrument-arrow" aria-hidden />
          </label>
          <div className="instrument-related" role="group" aria-label={t('instrument.linked')}>
            {relatedParts.map((p,i) =>
              <button key={p.id} type="button" aria-pressed={p.id === selected.part}
                onClick={() => choosePart(p.id)}>
                <span>{names[i]}{names.indexOf(names[i]) !== names.lastIndexOf(names[i]) &&
                  <span className="instrument-id">{p.id}</span>}</span>
                <small>{t(p.id === position.primary ? 'instrument.control'
                  : position.resonators.includes(p.id) ? 'instrument.resonator' : 'instrument.linked')}</small>
              </button>)}
          </div>
        </div>
        <div className="instrument-diagram">
          <Viewport pack={pack} selection={display} choosePart={choosePart} changeView={changeView} />
          <FingeringTool pack={pack} selection={display} inspect={choosePart} />
          <div className="instrument-readings" aria-live="polite">
            <ControlReadings pack={pack} selection={display} />
            {order.length > 0 && <div className="instrument-order">
              <span id="instrument-order">{t('instrument.crossings')}</span>
              <ol aria-labelledby="instrument-order">
                {order.map(step => <li key={step.part}>
                  <strong>{step.part}</strong> +{size(step.ms)} ms
                </li>)}
              </ol>
            </div>}
            <div><span>{t('instrument.extent')}</span>
              <strong>{model.mm.map(size).join(' × ')} mm</strong>
            </div>
            {span ? <div><span>{t('instrument.span')}</span><strong>{size(span.mm)} mm</strong></div>
              : <div><span>{t('instrument.components')}</span><strong>{model.components.toLocaleString(language)}</strong></div>}
            {span && display.contact !== undefined && <div><span>{t('instrument.distance')}</span>
              <strong>{size(span.mm*display.contact/100)} mm</strong>
            </div>}
            {impacts.map(s => <div key={s.part}>
              <span>{t(s.kind === 'bar' ? 'instrument.barDistance'
                : s.kind === 'film' ? 'instrument.headRadius' : 'instrument.shellDistance')}
                {impacts.length > 1 && <> · {s.part}</>}
              </span>
              <strong>{size(s.mm)}{s.kind === 'range' && '–'+size(s.max)} mm</strong>
            </div>)}
            <div><span>{t('instrument.triangles')}</span><strong>{model.triangles.toLocaleString(language)}</strong></div>
          </div>
          {impacts.some(s => s.kind === 'range') && <p className="instrument-hint">{t('instrument.effortRange')}</p>}
          {impacts.some(s => s.kind === 'shell' && s.limited) && <p className="instrument-hint">{t('instrument.grip')}</p>}
          {pack.warnings.map(message =>
            <p className="instrument-warning" key={message}>
              {message === "neck: constraint 'scale_length <= 420' does not hold" && typeof scale === 'number'
                ? t('instrument.neckLimit',{ length: size(scale) })
                : t('instrument.warning')+' '+message}
            </p>)}
        </div>
        <div className="instrument-sources">
          <label>{t('instrument.partlist',{ count: pack.parts.size })}
            <select onChange={e => choosePart(e.target.value)} value={selected.part}>
              <optgroup label={t('instrument.linked')}>{relatedParts.map(option)}</optgroup>
              {!!others.length && <optgroup label={t('instrument.remaining')}>{others.map(option)}</optgroup>}
            </select>
            <ChevronDown className="instrument-arrow" aria-hidden />
          </label>
          <PartDetails part={part} pack={pack} />
        </div>
      </div>
      <div className="instrument-handoff">
        <div>
          <a href={vibes(model,port,settings)}><Waves aria-hidden />{t('instrument.lab')}</a>
          <a href={nuit(model,port,settings)}>{t('instrument.play')}<ArrowUpRight aria-hidden /></a>
          <a href={pack.inspection.graph} target="_blank" rel="noreferrer"><Network aria-hidden />{t('instrument.graph')}</a>
        </div>
        <div>
          <Button variant="outline" onClick={() => retrieve(pack.bill,model.slug+'.parts.csv')}>
            <FileDown aria-hidden /> {t('instrument.bill')}
          </Button>
          <Button onClick={() => retrieve(pack.archive,model.slug+'.zip')}>
            <Download aria-hidden /> {t('instrument.download')} · {(model.bytes/1000000).toLocaleString(language,{maximumFractionDigits:2})} MB
          </Button>
        </div>
      </div>
      <p className="instrument-footnote">{t('instrument.includes')}</p>
    </>
  )
}

function Ready(props: PositionProps) {
  const { model } = props
  const { t } = useLanguage()
  const [pack,setPack] = useState<Pack | null>(null)
  const [error,setError] = useState(false)
  const [attempt,retry] = useState(0)
  useEffect(() => {
    const run = new AbortController()
    // Fetch the renderer alongside the archive. The measurements work
    // independently when a device cannot initialise WebGL.
    void import('./viewer').catch(() => undefined)
    loadPack(model,run.signal).then(
      result => { if (!run.signal.aborted) setPack(result) },
      () => { if (!run.signal.aborted) setError(true) },
    )
    return () => run.abort()
  },[model,attempt])
  if (error) return (
    <div className="instrument-message">
      <p role="alert">{t('instrument.error')}</p>
      <Button onClick={() => { setError(false); retry(n => n+1) }}>{t('instrument.retry')}</Button>
    </div>
  )
  if (!pack) return <div className="instrument-message" role="status">{t('instrument.opening')}</div>
  return <Inspector pack={pack} {...props} />
}

export default function InstrumentSet() {
  const { t,language } = useLanguage()
  const [address] = useSearchParams()
  const entry = useLocation()
  const navigate = useNavigate()
  // A held arrow key can exhaust WebKit's history budget. The diagram
  // and player links track every change, but only a settled position
  // replaces the address. Back and Forward invalidate any pending edit.
  const [edit,setEdit] = useState<{ entry: typeof entry; href: string; params: URLSearchParams }>()
  const pending = edit?.entry === entry ? edit : undefined
  const params = pending?.params ?? address
  useEffect(() => {
    if (!pending) return
    const from = window.location.href
    const timer = window.setTimeout(() => {
      // A slow frame can delay this effect's cleanup until after the browser
      // has changed routes. Never replace a newer history entry.
      if (window.location.href === from) navigate(pending.href,{ replace:true })
    },350)
    return () => window.clearTimeout(timer)
  },[pending,navigate])
  const key = params.get('instrument')
  const model = models.find(m => m.slug === key) ?? models[0]
  const port = resolve(model,params.get('port'))
  function onPosition(next: number, settings: URLSearchParams) {
    const href = link(model,next,settings)
    setEdit({ entry, href, params:new URLSearchParams(href.split('?')[1]) })
  }
  function savePosition() {
    // Leaving during a rapid change should restore the last played note
    // when returning to this instrument.
    if (pending) navigate(pending.href,{ replace:true })
  }
  function name(item: Model) {
    const id = 'instrument.name.' + item.slug
    const label = t(id)
    return label === id ? text(item.name,language) : label
  }
  function change(e: ChangeEvent<HTMLSelectElement>) {
    const next = models.find(m => m.slug === e.target.value)
    if (next) {
      savePosition()
      navigate(link(next,next.start))
    }
  }
  return (
    <section className="instrument-set" aria-labelledby="instrument-title" onClickCapture={e => {
      if (e.target instanceof Element && e.target.closest('a')) savePosition()
    }}>
      <Link to="/projects" className="instrument-back"><ArrowLeft aria-hidden />{t('instrument.back')}</Link>
      <header>
        <div>
          <h1 id="instrument-title">{name(model)}</h1>
          <p>{t('instrument.status')}</p>
        </div>
        <label><span><Layers aria-hidden /> {t('instrument.title',{ count: models.length })}</span>
          <select value={model.slug} onChange={change}>
            {[...models].sort((a,b) => name(a).localeCompare(name(b),language))
              .map(m => <option value={m.slug} key={m.slug}>{name(m)}</option>)}
          </select>
          <ChevronDown className="instrument-arrow" aria-hidden />
        </label>
      </header>
      {key && key !== model.slug && <p role="status">{t('instrument.unknown')}</p>}
      <Ready key={model.slug} model={model} port={port} params={params} onPosition={onPosition} />
    </section>
  )
}
