import { createContext, useMemo } from 'react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { useTheme } from '../../../contexts/system/ThemeProvider'

/**
 * The theme that is on screen. "system" is resolved once, when the app loads,
 * and React Flow resolves it again by itself, so following the system while the
 * page is open would leave a light canvas in a dark app.
 */
export function useCanvasTheme(): 'light' | 'dark' {
  const { theme } = useTheme()
  if (theme === 'dark' || theme === 'light') return theme
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/** What React Flow says to a screen reader, translated and true of this canvas. */
export function useFlowLabels(editable: boolean) {
  const { t } = useLanguage()
  return useMemo(() => {
    const node = t(editable ? 'graph.node_help' : 'inside.node_help')
    return {
      'node.a11yDescription.default': node,
      'node.a11yDescription.keyboardDisabled': node,
      'edge.a11yDescription.default': editable ? t('graph.edge_help') : '',
    }
  }, [t, editable])
}

/**
 * React Flow takes the focus off a node when Escape deselects it. Put it back,
 * so someone working by keyboard goes on from the node they were reading.
 */
export function keepNodeFocus(event: { key: string; target: EventTarget }) {
  if (event.key !== 'Escape' || !(event.target instanceof HTMLElement)) return
  const node = event.target.closest<HTMLElement>('.react-flow__node')
  if (node === event.target) requestAnimationFrame(() => node.focus({ preventScroll: true }))
}

/** How long a node may take to be drawn: the canvas has to travel to it first. */
const DRAWN_WITHIN_MS = 1500

/**
 * Put the focus on a node that is about to be drawn: one that was folded away
 * or off screen a moment ago. Gives up when it does not appear, or when the
 * focus has gone somewhere else meanwhile.
 */
export function focusSoon(root: HTMLElement | null, id: string) {
  const [start, before] = [performance.now(), document.activeElement]
  const attempt = () => {
    const now = document.activeElement
    if (!root || (now !== before && now !== document.body)) return
    const node = root.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"], [data-node="${CSS.escape(id)}"]`)
    if (node) node.focus({ preventScroll: true })
    else if (performance.now() - start < DRAWN_WITHIN_MS) requestAnimationFrame(attempt)
  }
  attempt()
}

/** Opens or folds a card. The cards are drawn by React Flow, so this reaches them as context. */
export const FoldToggle = createContext<(id: string) => void>(() => {})

/** Movement on the canvas, or none for someone who asked for less of it. */
export function moveDuration(): number {
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  return still ? 0 : 220
}

/** From here on a graph is larger than the canvas, and a map of it helps. */
export const MAP_FROM = 30

/** React Flow's own link is too pale to read; the cards' secondary text colour is not. */
export const FLOW_CLASS = '[&_a]:!text-muted-foreground'

/** Small enough to fit every step of the largest graph on one screen. */
export const MIN_ZOOM = 0.02

/** Card text is drawn at 12 px or more; below this scale it would no longer be readable. */
export const READABLE = 0.8
const EDGE = 20
/** The strip the zoom buttons take at the foot, so a card brought into view is not under them. They are larger on a phone. */
export function controlsHeight(): number {
  return window.matchMedia?.('(min-width: 768px)').matches ? 32 : 48
}

/** Keep the lower sockets above both the attribution link and the zoom buttons. */
export function fitPadding(covered = { bottom: 0, right: 0 }) {
  return {
    left: `${EDGE}px`, top: `${EDGE}px`,
    right: `${EDGE + covered.right}px`,
    bottom: `${EDGE + controlsHeight() + covered.bottom}px`,
  } as const
}

interface View { x: number; y: number; zoom: number }
interface Card { x: number; y: number; width: number; height: number }

/** The box around some cards. */
function around(list: Card[]): Card {
  const x = Math.min(...list.map((c) => c.x))
  const y = Math.min(...list.map((c) => c.y))
  return { x, y, width: Math.max(...list.map((c) => c.x + c.width)) - x, height: Math.max(...list.map((c) => c.y + c.height)) - y }
}

/**
 * The view a graph opens with: all of it while that stays readable, otherwise
 * the cards of the part on screen, otherwise that part's finished end (`end`),
 * at the foot of the canvas with what it is made from above it.
 */
export function openingView(size: { width: number; height: number }, all: Card[], part: Card[], end?: Card): View {
  const room = { width: size.width - 2 * EDGE, height: size.height - 2 * EDGE }
  const scaleFor = (box: Card) => Math.min(1, room.width / box.width, room.height / box.height)
  const box = scaleFor(around(all)) >= READABLE || part.length === 0 ? around(all) : around(part)
  const zoom = Math.max(READABLE, scaleFor(box))
  const fitsAcross = box.width * zoom <= room.width
  const fitsDown = box.height * zoom <= room.height
  return {
    x: fitsAcross ? (size.width - box.width * zoom) / 2 - box.x * zoom : EDGE - (end ?? box).x * zoom,
    y: fitsDown ? (size.height - box.height * zoom) / 2 - box.y * zoom : size.height - EDGE - (box.y + box.height) * zoom,
    zoom,
  }
}

/** The view that keeps the first of these cards that is still drawn where it was, when the others move around it. */
export function heldView(view: View, before: Map<string, Card>, after: Map<string, Card>, held: Array<string | null>): View {
  const id = held.find((h) => h !== null && before.has(h) && after.has(h))
  if (!id) return view
  const [was, is] = [before.get(id)!, after.get(id)!]
  return { x: view.x + (was.x - is.x) * view.zoom, y: view.y + (was.y - is.y) * view.zoom, zoom: view.zoom }
}

/**
 * The nearest view that shows these cards, in order of importance: unchanged
 * when they are already in sight, otherwise moved no further than it has to,
 * and made smaller only while the text stays readable.
 */
export function panInto(view: View, size: { width: number; height: number }, cards: Card[]): View {
  if (cards.length === 0) return view
  const room = { width: size.width - 2 * EDGE, height: size.height - 2 * EDGE }
  const scaleFor = (box: { width: number; height: number }) => Math.min(room.width / box.width, room.height / box.height)
  let shown = cards
  while (shown.length > 1 && scaleFor(around(shown)) < READABLE) shown = shown.slice(0, -1)
  const box = around(shown)
  const zoom = Math.min(Math.max(view.zoom, READABLE), Math.max(READABLE, scaleFor(box)))
  // Zooming keeps the middle of the view where it was.
  const about = (at: number, extent: number) => extent / 2 - ((extent / 2 - at) / view.zoom) * zoom
  const into = (at: number, start: number, length: number, extent: number) => {
    const from = start * zoom + at
    const to = from + length * zoom
    if (from >= EDGE && to <= extent - EDGE) return at
    return from < EDGE || length * zoom > extent - 2 * EDGE ? at + EDGE - from : at + extent - EDGE - to
  }
  const x = zoom === view.zoom ? view.x : about(view.x, size.width)
  const y = zoom === view.zoom ? view.y : about(view.y, size.height)
  return { x: into(x, box.x, box.width, size.width), y: into(y, box.y, box.height, size.height), zoom }
}
