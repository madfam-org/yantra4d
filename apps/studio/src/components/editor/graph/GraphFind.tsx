import { useDeferredValue, useId, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { GraphNode } from '../../../lib/graph/graphDocument'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import { NodeIcon } from './nodeWords'
import type { NodeWords } from './nodeWords'

/** As many as can be looked through; past it, one more letter helps more than a longer list. */
const LISTED = 30

interface Entry {
  node: GraphNode
  name: string
  what: string
  text: string
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The nodes that hold every word typed: those that say them together first, then those whose name starts with them. */
function matching(entries: Entry[], typed: string): Entry[] {
  const wanted = plain(typed).split(/\s+/).filter(Boolean)
  if (wanted.length === 0) return entries
  const together = wanted.join(' ')
  const rank = ({ name, text }: Entry) => {
    const said = plain(name)
    return (`${text} `.includes(`${together} `) ? 0 : text.includes(together) ? 3 : 6)
      + (said.startsWith(wanted[0]) ? 0 : wanted.every((word) => said.includes(word)) ? 1 : 2)
  }
  return entries.filter((e) => wanted.every((word) => e.text.includes(word))).sort((a, b) => rank(a) - rank(b))
}

interface GraphFindProps {
  nodes: GraphNode[]
  words: NodeWords
  valueOf: ValueOf
  onPick: (id: string) => void
}

/**
 * Find a node by what it is called, what it does, its sizes or its id. Many
 * nodes of a large graph share a name, so every result says all four.
 */
export default function GraphFind({ nodes, words, valueOf, onPick }: GraphFindProps) {
  const { t } = useLanguage()
  const list = useId()
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const typedNow = useDeferredValue(typed)

  const entries = useMemo<Entry[]>(() => (open ? nodes.map((node) => {
    const name = words.name(node)
    const what = [words.verb(node.type), words.summary(node, valueOf)].filter(Boolean).join(' ')
    return { node, name, what, text: plain([name, what, words.typeName(node.type), node.type, node.id].join(' ')) }
  }) : []), [open, nodes, words, valueOf])
  const found = useMemo(() => matching(entries, typedNow), [entries, typedNow])
  const shown = found.slice(0, LISTED)
  const at = Math.min(active, shown.length - 1)

  const close = () => { setOpen(false); setActive(0) }
  const pick = (id: string) => {
    close()
    setTyped('')
    input.current?.blur()
    onPick(id)
  }
  const move = (to: number) => {
    setActive(to)
    document.getElementById(`${list}-${to}`)?.scrollIntoView?.({ block: 'nearest' })
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && (open || typed)) { event.stopPropagation(); close(); setTyped(''); return }
    if (event.key === 'Enter' && open && shown[at]) { event.preventDefault(); pick(shown[at].node.id); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!open) { setOpen(true); return }
    if (shown.length > 0) move((at + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length)
  }

  return (
    <div className="relative min-w-0 flex-[2_1_10rem]" data-testid="graph-find">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        ref={input}
        role="combobox"
        data-escape-layer={open || !!typed || undefined}
        aria-expanded={open}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={open && shown.length > 0 ? `${list}-${at}` : undefined}
        aria-label={t('graph.find')}
        placeholder={t('graph.find')}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-11 pl-8 text-base md:h-8 md:text-xs"
        value={typed}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setTyped(e.target.value); setOpen(true); setActive(0) }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      {open && (
        // Pointing at a result must not take the focus off the field first.
        <div className="absolute left-0 top-full z-30 mt-1 w-[min(26rem,calc(100vw-1.5rem))] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
          onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
          <ul id={list} role="listbox" aria-label={t('graph.find')} className="max-h-[min(20rem,50vh)] overflow-y-auto p-1 empty:hidden">
            {shown.map(({ node, name, what }, index) => (
              <li key={node.id} id={`${list}-${index}`} role="option" aria-selected={index === at}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1 text-xs md:min-h-[36px] ${index === at ? 'bg-accent text-accent-foreground' : ''}`}
                onPointerMove={() => { if (index !== at) setActive(index) }} onClick={() => pick(node.id)}>
                <NodeIcon type={node.type} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-[18px]">{name}</span>
                  <span className="block truncate leading-4 text-muted-foreground">{what}</span>
                </span>
                <span className="max-w-[40%] shrink-0 truncate font-mono text-muted-foreground">{node.id}</span>
              </li>
            ))}
          </ul>
          <p role="status" className={found.length === 0 ? 'px-3 py-2.5 text-xs text-muted-foreground' : found.length > shown.length ? 'border-t border-border px-3 py-2 text-xs text-muted-foreground' : 'sr-only'}>
            {found.length === 0 ? t('graph.find_none', { text: typed.trim() })
              : found.length > shown.length ? t('graph.find_more', { count: found.length - shown.length })
                : t(found.length === 1 ? 'graph.find_count_one' : 'graph.find_count', { count: found.length })}
          </p>
        </div>
      )}
    </div>
  )
}
