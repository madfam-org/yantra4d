import { Maximize, Minus, Plus } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'

const BUTTON = 'flex size-11 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:size-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

const NOTHING = { bottom: 0, right: 0 }

interface GraphZoomControlsProps {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
  /** How much of the canvas is covered at the bottom and the right. */
  covered?: { bottom: number; right: number }
}

/** Zoom, bottom right: the finished part sits bottom left, so this corner is the emptiest. */
export default function GraphZoomControls({ onZoomIn, onZoomOut, onFit, covered = NOTHING }: GraphZoomControlsProps) {
  const { t } = useLanguage()
  const items = [
    { key: 'inside.zoom_out', icon: Minus, run: onZoomOut, hook: 'react-flow__controls-zoomout' },
    { key: 'inside.zoom_in', icon: Plus, run: onZoomIn, hook: 'react-flow__controls-zoomin' },
    { key: 'inside.zoom_fit', icon: Maximize, run: onFit, hook: 'react-flow__controls-fitview' },
  ]
  return (
    <div role="group" aria-label={t('inside.zoom_controls')}
      style={{ bottom: covered.bottom + 8, right: covered.right + 8 }}
      className="absolute z-10 flex divide-x divide-border overflow-hidden rounded-md border border-border bg-card">
      {items.map(({ key, icon: Icon, run, hook }) => (
        <button key={key} type="button" className={`${BUTTON} ${hook}`} onClick={run} aria-label={t(key)} title={t(key)}>
          <Icon className="size-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
