import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { NODE_TYPES, nodeTypeNames } from '../../../lib/graph/graphDocument'
import { NodeIcon } from './nodeWords'
import type { NodeWords } from './nodeWords'

/** MIME type a palette drag carries, so the canvas ignores unrelated drops. */
export const PALETTE_DRAG_TYPE = 'application/x-yantra4d-graph-node'

interface PaletteGroup {
  key: string
  types: string[]
}

const MOVES = new Set(['translate', 'rotate', 'mirror', 'reflect', 'scale'])
const FINISHES = new Set(['fillet', 'chamfer', 'shell', 'hole'])
const COPIES = /^(pattern_|repeat$)/
/** What decides rather than shapes: a choice between two solids, a limit on the settings. */
const DECISIONS = new Set(['select', 'require'])

/**
 * Which shelf a node type belongs on, read from what it takes and gives. Only
 * a few shelves need a list, because all of them turn solids into one solid;
 * a type the engine adds tomorrow still lands on a shelf with no change here.
 */
function shelfOf(type: string): string {
  const { inputs, output } = NODE_TYPES[type]
  const takes = Object.values(inputs)
  if (DECISIONS.has(type)) return 'decide'
  if (output !== 'solid') return 'profiles'
  if (takes.length === 0) return 'solids'
  if (takes.some((kind) => kind !== 'solid')) return 'make'
  if (takes.length > 1) return 'combine'
  if (COPIES.test(type)) return 'repeat'
  if (MOVES.has(type)) return 'move'
  return FINISHES.has(type) ? 'finish' : 'operations'
}

const SHELVES = ['solids', 'profiles', 'make', 'combine', 'move', 'repeat', 'finish', 'decide', 'operations']

/** The catalog by what a person is trying to do, in the order a model is built. */
export function paletteGroups(): PaletteGroup[] {
  const names = nodeTypeNames()
  return SHELVES
    .map((key) => ({ key, types: names.filter((n) => shelfOf(n) === key) }))
    .filter((g) => g.types.length > 0)
}

interface GraphPaletteProps {
  words: NodeWords
  onAdd: (type: string) => void
  /** It has a column to itself: show every shelf instead of scrolling a short list. */
  tall?: boolean
}

/** Every node that can be added: click to add, or drag to a place on the canvas. */
export default function GraphPalette({ words, onAdd, tall = false }: GraphPaletteProps) {
  const { t } = useLanguage()
  const [filter, setFilter] = useState('')
  const [about, setAbout] = useState<string | null>(null)
  const groups = useMemo(() => paletteGroups(), [])
  const needle = filter.trim().toLowerCase()
  const matches = (type: string) => !needle
    || [type, words.typeName(type), words.does(type) ?? ''].some((text) => text.toLowerCase().includes(needle))
  const shown = groups.map((g) => ({ ...g, types: g.types.filter(matches) })).filter((g) => g.types.length > 0)

  return (
    <div className="shrink-0 border-b border-border text-xs" data-testid="graph-palette">
      <div className="relative px-2 pt-2">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/4 text-muted-foreground" aria-hidden="true" />
        <Input
          value={filter}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)}
          placeholder={t('graph.palette_filter')}
          aria-label={t('graph.palette_filter')}
          className="h-11 pl-7 text-base md:h-8 md:text-xs"
        />
      </div>
      <div className={`space-y-2 px-2 py-2 ${tall ? '' : 'max-h-48 overflow-y-auto'}`}>
        {shown.length === 0 && <p className="text-muted-foreground" role="status">{t('graph.palette_none', { text: filter.trim() })}</p>}
        {shown.map((group) => (
          <div key={group.key} role="group" aria-label={t(`graph.palette_${group.key}`)}>
            <div className="mb-1 font-medium text-muted-foreground">{t(`graph.palette_${group.key}`)}</div>
            <div className="flex flex-wrap gap-1">
              {group.types.map((type) => (
                <button
                  key={type}
                  type="button"
                  draggable
                  onDragStart={(e: React.DragEvent<HTMLButtonElement>) => {
                    e.dataTransfer.setData(PALETTE_DRAG_TYPE, type)
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onClick={() => onAdd(type)}
                  onMouseEnter={() => setAbout(type)}
                  onFocus={() => setAbout(type)}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-md border border-border bg-background px-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none md:min-h-[28px]"
                  aria-label={t('graph.palette_add', { type: words.typeName(type) })}
                  aria-describedby="graph-palette-about"
                  data-testid={`graph-palette-${type}`}
                >
                  <NodeIcon type={type} className="size-3.5 shrink-0 text-muted-foreground" />
                  {words.typeName(type)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {/* Two lines are always kept for it, so pointing along the shelves moves nothing. */}
      <p id="graph-palette-about" className="sticky bottom-0 min-h-[2.75rem] border-t bg-background border-border px-3 py-1.5 leading-4 text-muted-foreground" data-testid="graph-palette-about">
        {!about && t('graph.palette_hint')}
        {about && <><span className="font-medium text-foreground">{words.typeName(about)}.</span> {words.does(about)}</>}
      </p>
    </div>
  )
}
