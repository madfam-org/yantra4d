import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/contexts/system/LanguageProvider'
import catalog from './figures.json'

type Item = { part: string; x: number; y: number; rotate: number }
type Stock = 'ink' | 'ivory' | 'gold' | 'flex'
type Kit = {
  schema: string; units: string; pin: string; bed: number; window: number; zip_sha256: string
  swatches: Record<Stock, [string, string]>
  plates: { id: string; material: string; colors: Stock[]; items: Item[]; reserve?: [number, number, number] }[]
  parts: Record<string, { width: number; length: number; thickness: number; stock: Stock }>
}
const folder = '/sets/nesting-vessel/fold/'

export default function CaseKit() {
  const { t } = useLanguage()
  const [kit, setKit] = useState<Kit>()
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch(folder + 'case.json?v=' + catalog.pin, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('No kit')
        const data: Kit = await response.json()
        if (data.schema !== 'fold-case/1' || data.pin !== catalog.pin || data.units !== 'mm' ||
          data.bed !== 256 || data.window !== 240 || data.plates.length !== 19 ||
          data.plates.some(p => !p.items.length || !p.colors.length || p.colors.length > 4)) throw new Error('Kit changed')
        setKit(data)
      }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  const plate = kit?.plates[index]
  const reserve = plate?.reserve
  const names = [...new Set(plate?.items.map(o => o.part))]
  const code = String(index + 1).padStart(2, '0')
  const label = (id: string) => {
    if (id.endsWith('cue_es')) return 'ES · ' + t('nest.clues')
    if (id.endsWith('cue_en')) return 'EN · ' + t('nest.clues')
    if (id.includes('trial')) return t('nest.test') + ' · ' + (id.endsWith('rigid') ? 'PLA' : 'TPU')
    return t('nest.' + id.split('-')[1])
  }
  return <section className="nest-set mx-auto max-w-[1440px] p-4 sm:px-6 lg:px-9" aria-labelledby="kit-title">
    <header className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-4">
      <Link className="inline-flex min-h-11 items-center gap-2 text-sm hover:underline" to="/projects?set=nesting-vessel">
        <ArrowLeft size={16} aria-hidden />{t('nest.title')}
      </Link>
      <h1 id="kit-title" className="text-xl font-semibold">{t('nest.kit')}</h1>
    </header>
    {!kit || !plate ? <p role="status">{t(failed ? 'nest.unavailable' : 'ui.loading')}</p> :
      <div className="nest-layout nest-kit">
        <div className="nest-workspace">
          <label className="nest-caption border-b">
            <span className="font-medium text-foreground">{t('nest.plate_no')}</span>
            <select className="min-h-11 min-w-0 rounded-md px-3 text-foreground bg-background border"
              value={index} onChange={e => setIndex(Number(e.target.value))}>
              {kit.plates.map((p, n) => <option key={p.id} value={n}>{p.id.slice(0, 2)} · {label(p.id)}</option>)}
            </select>
          </label>
          <div className="nest-bed bg-plate">
            <svg viewBox="0 0 256 256" role="img" aria-label={t('nest.plate_no') + ' ' + code + ' · ' + plate.material}>
              <rect width="256" height="256" rx="3" fill="#52575a" />
              <rect width="240" height="240" x="8" y="8" fill="none" stroke="#dcdcd8" strokeDasharray="2 2" strokeWidth=".45" />
              {reserve && <g transform={`translate(${reserve[0]} ${256 - reserve[1]})`}>
                <rect x={-reserve[2]/2} y={-reserve[2]/2} width={reserve[2]} height={reserve[2]}
                  fill="none" stroke="#f9db9e" strokeDasharray="3 2" strokeWidth=".65" />
                <text y="2" fill="#fceac7" textAnchor="middle" fontSize="6">{reserve[2]} × {reserve[2]}</text>
              </g>}
              {plate.items.map((item, i) => {
                const p = kit.parts[item.part]
                const w = item.rotate ? p.length : p.width, h = item.rotate ? p.width : p.length
                const y = 256 - item.y
                return <g key={i}>
                  <rect x={item.x - w / 2} y={y - h / 2} width={w} height={h} fill={kit.swatches[p.stock][1]} stroke="#eee0c8" strokeWidth=".35" />
                  <text x={item.x} y={y} fontSize={Math.min(7, h * .55, w / 3)} textAnchor="middle" dominantBaseline="central"
                    fill={['gold', 'ivory'].includes(p.stock) ? '#25231e' : '#f8edda'}>{item.part}</text>
                </g>
              })}
            </svg>
          </div>
          <div className="nest-caption border-t">
            <span>{t('nest.bed_note')}</span>
            <b className="shrink-0 text-foreground">256 × 256 mm</b>
          </div>
        </div>
        <aside aria-live="polite">
          <h2 className="text-lg font-semibold">{code} · {label(plate.id)}</h2>
          <p className="mt-1 mb-4 text-muted-foreground">{plate.material} · {plate.colors.map(k => t('nest.' + k)).join(' + ')}</p>
          <ul className="font-mono mb-4 border-b">
            {names.map(k => {
              const p = kit.parts[k]
              const qty = plate.items.filter(i => i.part === k).length
              return <li key={k} className="flex items-center justify-between py-2 border-t">
                <strong>{k} × {qty}</strong>
                <span>{p.width} × {p.length} × {p.thickness} mm</span>
              </li>
            })}
          </ul>
          <p className="mb-3">{t(index < 2 ? 'nest.corner' : plate.id.includes('cue_') ? 'nest.lettering' : 'nest.order')}</p>
          {reserve && <p className="mb-3">{t('nest.reserve')}</p>}
          <p className="mb-4 text-muted-foreground">{t('nest.spool')}</p>
          <div className="nest-tools">
            {index < 2 && <Button asChild variant="outline" className="min-h-11 h-auto whitespace-normal">
              <a download href={folder + plate.id + '.3mf?v=' + kit.pin}><Download aria-hidden />{code} · {plate.material} · 3MF</a>
            </Button>}
            <Button asChild className="min-h-11 h-auto whitespace-normal">
              <a download href={folder + 'A1-fold-flat.zip?v=' + kit.zip_sha256.slice(0, 12)}><Download aria-hidden />{t('nest.archive')}</a>
            </Button>
          </div>
          <p className="my-3 text-muted-foreground">{t('nest.schedule')}</p>
          <Link to="/project/fold-flat-panel/leaf/coupon" className="inline-flex gap-2 items-center min-h-11 underline underline-offset-4">
            {t('nest.edit_leaf')}<ArrowUpRight size={16} />
          </Link>
        </aside>
      </div>}
  </section>
}
