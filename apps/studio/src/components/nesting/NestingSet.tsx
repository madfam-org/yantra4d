import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft, ArrowUpRight, ChevronRight, Download, Minus, Plus,
  RotateCcw, RotateCw, SlidersHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/contexts/system/LanguageProvider'
import { useMediaQuery } from '@/hooks/system/useMediaQuery'
import { asset, figures, gaps, preset, source, type Choice, type Part, type View } from './layout'
import type { Viewer } from './viewer'
import CaseKit from './CaseKit'
import './nesting.css'

const views: View[] = ['plate', 'inspect', 'family', 'section']
const controls = [
  ['closer', Plus, (scene: Viewer) => scene.zoom(1.25)],
  ['farther', Minus, (scene: Viewer) => scene.zoom(0.8)],
  ['turn', RotateCw, (scene: Viewer) => scene.rotate()],
  ['reset', RotateCcw, (scene: Viewer) => scene.reset()],
] as const

export default function NestingSet({ showKit = false }: { showKit?: boolean }) {
  return showKit ? <CaseKit /> : <DollSet />
}

function DollSet() {
  const { t } = useLanguage()
  const [selected, setSelected] = useState(0)
  const [view, setView] = useState<View>('plate')
  const [part, setPart] = useState<Part>('both')
  const [gap, setGap] = useState(30)
  const rings = view === 'plate' && part === 'rings'
  const [saving, setSaving] = useState<'idle' | 'stl' | 'paint' | 'error'>('idle')
  const [painted, setPainted] = useState(true)
  const [fraction, setFraction] = useState(0.35)
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading')
  const host = useRef<HTMLDivElement>(null)
  const viewer = useRef<Viewer | undefined>(undefined)
  const choice = useRef<Choice | undefined>(undefined)
  const current = figures[selected]
  const name = (id: string) => t('nest.' + id)
  const d = current.diameter
  const lift = Math.round(d * fraction * 10) / 10
  const busy = saving === 'stl' || saving === 'paint'
  async function download(format: 'stl' | 'paint') {
    setSaving(format)
    try {
      const { downloadPlate } = await import('./download')
      await downloadPlate(current, part, gap, format === 'paint')
      setSaving('idle')
    } catch {
      setSaving('error')
    }
  }
  const inspect = (index: number) => { setSelected(index); setView('inspect') }

  useEffect(() => {
    let alive = true
    const fail = () => {
      if (!alive) return
      viewer.current?.dispose()
      viewer.current = undefined
      setStatus('fallback')
    }
    void import('./viewer').then(({ createViewer }) => {
      if (!host.current || !alive) return
      viewer.current = createViewer(host.current, () => setStatus('ready'), fail, inspect)
      if (choice.current) viewer.current.set(choice.current)
    }).catch(fail)
    return () => {
      alive = false
      viewer.current?.dispose()
      viewer.current = undefined
    }
  }, [])
  useEffect(() => {
    choice.current = { view, selected, lift, painted, part, gap }
    viewer.current?.set(choice.current)
  }, [view, selected, lift, painted, part, gap])

  const fallback = status === 'fallback'
  const flatPlate = view === 'plate' && !rings
  const visible = view === 'family' ? figures : view === 'section' ? figures.slice(0, selected + 1) : [current]
  const description = rings ? t('nest.rings') + ' · Ø ' + d + ' mm' : name(current.id) + ' · Ø ' + d + ' × ' + d * 1.5 + ' mm'
  const singleColumn = useMediaQuery('(max-width: 940px)')
  const inlineFit = singleColumn && view === 'plate'
  const controlsForFit = <>
    <h2 className="text-base font-semibold" aria-live="polite">{description}</h2>
    <label htmlFor="nest-gap" className="flex justify-between items-baseline gap-2">
      <span>{t('nest.gap')}</span><output className="font-mono font-semibold">{(gap / 100).toFixed(2)} mm</output>
    </label>
    <input id="nest-gap" type="range" min={gaps[0]} max={gaps[gaps.length - 1]} step={gaps[1] - gaps[0]}
      value={gap} aria-valuetext={(gap / 100).toFixed(2) + ' mm'} onChange={e => setGap(e.target.valueAsNumber)} />
  </>
  return (
    <section className="nest-set mx-auto max-w-[1560px] px-4 py-4 sm:px-6 lg:px-9" aria-labelledby="nest-title">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-4">
        <Link to="/projects" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft size={16} aria-hidden />{t('nest.catalog')}
        </Link>
        <h1 id="nest-title" className="text-xl font-semibold">{t('nest.title')}</h1>
        <Button asChild variant="outline" className="ms-auto min-h-11 h-auto whitespace-normal">
          <Link to="/projects?set=nesting-vessel&plates=a1">{t('nest.kit')}<ChevronRight aria-hidden /></Link>
        </Button>
      </header>
      <div className="nest-layout">
        <div className="nest-workspace">
          <div role="group" aria-label={t('nest.view')} className="nest-views border-b">
            {views.map(v => (
              <button key={v} aria-pressed={view === v} onClick={() => {
                if (part === 'rings') setPart('both')
                if (v === 'section' && selected === 0) setSelected(figures.length - 1)
                setView(v)
              }}>{name(v)}</button>
            ))}
          </div>
          {view === 'plate' && <div role="group" className="nest-parts border-b" aria-label={t('nest.parts')}>
            {(['both', 'base', 'cap'] as const).map(p => <button key={p} aria-pressed={part === p}
              onClick={() => setPart(p)}>{name(p)}</button>)}
          </div>}
          {inlineFit && <div className="nest-fit nest-inline-fit border-y">{controlsForFit}</div>}
          <div className="nest-plate bg-plate">
            <div className="nest-canvas" role="img" ref={host} hidden={status !== 'ready'}
              aria-label={name(view) + ' · ' + (view === 'plate' ? name(part) + ' · ' : '') + visible.map(f => name(f.id)).join(', ')} />
            {status !== 'ready' && (
              <div className={flatPlate ? 'nest-flat-plate' : 'nest-elevations'} aria-busy={!fallback}>
                {flatPlate ? <img src={asset(current, 'webp')} alt={name('plate') + ' · ' + name(current.id)} /> : visible.map(f => <img key={f.id} src={asset(f, 'svg')} alt={name(f.id)}
                  style={{ flex: String(f.diameter), maxWidth: (100 * f.diameter / visible.reduce((sum, f) => sum + f.diameter, 0)) + '%' }} />)}
              </div>
            )}
            {status === 'ready' && <div className="nest-nav bg-background border shadow-sm" role="group" aria-label={t('nest.view')}>
              {controls.map(([label, Icon, action]) => (
                <Button key={label} size="icon" className="size-11" variant="ghost"
                  onClick={() => { if (viewer.current) action(viewer.current) }}
                  aria-label={name(label)} title={name(label)}><Icon aria-hidden /></Button>
              ))}
            </div>}
          </div>
          <div className="nest-caption border-t">
            <span role="status">{status === 'loading' ? t('ui.loading') : fallback ? t(flatPlate ? 'nest.flat_plate' : 'nest.flat') : rings ? t('nest.ring_help') : name(view + '_help')}</span>
            {!fallback && view !== 'plate' && <label className="inline-flex min-h-11 items-center gap-2 font-medium text-foreground">
              <input type="checkbox" className="size-4 accent-primary" checked={painted} onChange={e => setPainted(e.target.checked)} />
              {t('nest.paint')}
            </label>}
          </div>
          {!rings && <div className="nest-swatches border-t">
            <span>{t('nest.swatches')}</span>
            <ul aria-label={name(current.id)}>
              {current.palette.map(hex => <li key={hex} title={hex}>
                <i aria-hidden style={{ backgroundColor: hex }} /><span>{hex}</span>
              </li>)}
            </ul>
          </div>}
          {view === 'inspect' && !fallback && <label className="nest-lift border-t">
            <span>{t('nest.lift')}</span>
            <input type="range" min="0" max="60" step="1" value={Math.round(fraction * 100)}
              aria-valuetext={lift + ' mm'} onChange={e => setFraction(e.target.valueAsNumber / 100)} />
            <output>{lift} mm</output>
          </label>}
        </div>
        <aside aria-label={t('nest.list')}>
          <div className="nest-fit border-b">
            {!inlineFit && controlsForFit}
            <p className="text-muted-foreground text-sm">{t('nest.fit', { gap: (gap / 50).toFixed(2) })}</p>
            <div className="flex items-center flex-wrap gap-x-3 text-sm">
              <span>{t('nest.rings')}</span>
              {[0, figures.length - 1].map(index => <Button variant={rings && selected === index ? 'secondary' : 'outline'}
                key={index} size="sm" className="min-h-11" aria-pressed={rings && selected === index}
                onClick={() => { setView('plate'); setSelected(index); setPart('rings') }}>{figures[index].diameter} mm</Button>)}
            </div>
          </div>
          <h2 className="font-semibold text-base">{view === 'section' ? t('nest.outer') : t('nest.list')}</h2>
          <ol className="nest-list">
            {figures.map((f, i) => (
              <li key={f.id}>
                <button aria-pressed={i === selected} onClick={() => {
                  setSelected(i)
                  if (part === 'rings') setPart('both')
                  if (view === 'family') setView('inspect')
                }}>
                  <img src={asset(f, 'svg')} alt="" width="32" height="48" />
                  <span>{name(f.id)}</span>
                  <span className="font-mono text-xs text-muted-foreground">{f.diameter} × {1.5 * f.diameter}</span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
          <div className="nest-tools">
            <Button asChild className="min-h-11 h-auto whitespace-normal">
              <Link to={preset(current, gap, rings)}><SlidersHorizontal aria-hidden />{t(rings ? 'nest.configure_rings' : 'nest.configure')}</Link>
            </Button>
            {view === 'plate' && <div className="flex gap-2 flex-wrap">
              <Button variant="outline" className="min-h-11 h-auto flex-auto whitespace-normal px-2"
                disabled={busy} onClick={() => download('stl')} data-action="save-stl">
                <Download aria-hidden />{saving === 'stl' ? t('ui.loading') : t('nest.stl') + ' · ' + name(part)}
              </Button>
              {!rings && <Button variant="outline" className="min-h-11 h-auto flex-auto whitespace-normal px-2"
                disabled={busy} onClick={() => download('paint')} data-action="save-paint">
                <Download aria-hidden />{saving === 'paint' ? t('ui.loading') : t('nest.painted_file')}
              </Button>}
            </div>}
            {saving === 'error' && <p role="alert">{t('nest.unavailable')}</p>}
            <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal">
              <a href={asset(current, 'svg')} download={current.id + '-front.svg'}><Download aria-hidden />{t('nest.guide')}</a>
            </Button>
          </div>
        </aside>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-x-4 py-3 text-sm text-muted-foreground">
        <p>{t('nest.note')}</p>
        <a className="inline-flex items-center min-h-11 gap-1 underline underline-offset-4" href={source}>
          {t('nest.source')} <ArrowUpRight size={14} aria-hidden />
        </a>
      </footer>
    </section>
  )
}
