/** Places in space: one point, the corners of a solid, and the faces between them. */
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { LIMITS } from '../../../lib/graph/graphDocument'
import type { ParamValue } from '../../../lib/graph/graphDocument'
import { ICON_BUTTON, NumberOrFormulaInput, TEXT_BUTTON, fieldClass, numberOrFormula, textOfNumber } from './paramInputs'
import type { NumberOrFormula } from './paramInputs'

type Place = NumberOrFormula[]
const AXES = ['X', 'Y', 'Z']
const asPlace = (value: unknown): Place => AXES.map((_, axis) => (Array.isArray(value) ? (value[axis] as NumberOrFormula) : undefined) ?? 0)

interface ListInputProps {
  nodeId: string
  name: string
  title: string
  value: unknown
  /** The number a problem is about, such as `[2, 0]`. */
  wrongAt?: Array<string | number>
  onLiteral: (value: ParamValue) => void
}

/** Three numbers in a row, each a number or a formula. */
function PlaceFields({ place, says, wrong, onPlace }: {
  place: Place
  says: (axis: string) => string
  wrong: (axis: number) => boolean
  onPlace: (place: Place) => void
}) {
  return AXES.map((axis, index) => (
    <NumberOrFormulaInput key={axis} label={says(axis)} value={textOfNumber(place[index])} wrong={wrong(index)}
      onText={(text) => {
        const parsed = numberOrFormula(text)
        if (parsed !== null) onPlace(place.map((n, i) => (i === index ? parsed : n)))
      }} />
  ))
}

/** The letters over the three columns. */
const Heads = ({ before, after }: { before: string; after: string }) => (
  <div className="flex gap-1 text-xs text-muted-foreground" aria-hidden="true">
    <span className={before} />{AXES.map((axis) => <span key={axis} className="flex-1 px-2">{axis}</span>)}<span className={after} />
  </div>
)

export function PointInput({ nodeId, name, title, value, wrongAt, onLiteral }: ListInputProps) {
  return (
    <div data-testid={`graph-point-${nodeId}-${name}`}>
      <Heads before="hidden" after="hidden" />
      <div className="flex gap-1">
        <PlaceFields place={asPlace(value)} says={(axis) => `${title}: ${axis}`} wrong={(axis) => wrongAt?.[0] === axis} onPlace={onLiteral} />
      </div>
    </div>
  )
}

/**
 * The corners of a solid, numbered as the faces name them. They are added and
 * removed at the end only: in the middle, every face after them would change.
 */
export function CornersInput({ nodeId, name, value, wrongAt, onLiteral }: ListInputProps) {
  const { t } = useLanguage()
  const corners = (Array.isArray(value) ? value : []).map(asPlace)
  const change = (next: Place[]) => onLiteral(next)
  return (
    <div className="space-y-1" data-testid={`graph-corners-${nodeId}-${name}`}>
      <Heads before="w-5 shrink-0" after="w-11 shrink-0 md:w-8" />
      <ol className="space-y-1">
        {corners.map((place, index) => (
          <li key={index} className="flex items-center gap-1">
            <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">{index + 1}</span>
            <PlaceFields place={place} says={(axis) => t('graph.corner_coordinate', { n: index + 1, axis })}
              wrong={(axis) => wrongAt?.join() === [index, axis].join()} onPlace={(next) => change(corners.map((c, i) => (i === index ? next : c)))} />
            {index === corners.length - 1 && corners.length > 4
              ? (
                <button type="button" className={ICON_BUTTON} onClick={() => change(corners.slice(0, -1))}
                  aria-label={t('graph.corner_remove', { n: index + 1 })} title={t('graph.corner_remove', { n: index + 1 })}>
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )
              : <span className="w-11 shrink-0 md:w-8" aria-hidden="true" />}
          </li>
        ))}
      </ol>
      <button type="button" className={`${TEXT_BUTTON} inline-flex items-center gap-1`} disabled={corners.length >= LIMITS.max_polyline_points} onClick={() => change([...corners, [0, 0, 0]])}>
        <Plus className="size-3.5" aria-hidden="true" />{t('graph.corner_add')}
      </button>
    </div>
  )
}

/** `1, 2, 3` as corner numbers, or null while it is not a list of them. The document counts corners from 0. */
const cornersOf = (text: string): number[] | null => {
  const parts = text.split(/[\s,;]+/).filter(Boolean)
  if (!parts.length || !parts.every((p) => /^[1-9]\d*$/.test(p) && Number.isSafeInteger(Number(p)))) return null
  return parts.map((p) => Number(p) - 1)
}

function FaceField({ face, label, wrong, onFace }: { face: unknown; label: string; wrong: boolean; onFace: (face: number[]) => void }) {
  const written = Array.isArray(face) ? face.map((n) => Number(n) + 1).join(', ') : ''
  const [draft, setDraft] = useState(written)
  const [seen, setSeen] = useState(written)
  if (seen !== written) {
    setSeen(written)
    // Changed from outside, and not by what is being typed here.
    if (cornersOf(draft)?.join() !== cornersOf(written)?.join()) setDraft(written)
  }
  const invalid = wrong || cornersOf(draft) === null
  return (
    <input aria-label={label} aria-invalid={invalid || undefined} type="text" inputMode="text" spellCheck={false}
      className={`${fieldClass} ${invalid ? 'border-destructive-readable' : ''}`} value={draft}
      onBlur={() => {
        // A pasted list can end in a separator. Show exactly what is saved
        // when editing ends, including after an unparseable draft.
        const corners = cornersOf(draft)
        if (corners && corners.join() !== cornersOf(written)?.join()) onFace(corners)
        setDraft(corners ? corners.map((n) => n + 1).join(', ') : written)
      }}
      onChange={(e) => {
        setDraft(e.target.value)
        const corners = cornersOf(e.target.value)
        if (corners && !/[\s,;]$/.test(e.target.value)) onFace(corners)
      }} />
  )
}

/** Each face as the corners it goes round, by the numbers they have in the list of corners. */
export function FacesInput({ nodeId, name, value, wrongAt, onLiteral }: ListInputProps) {
  const { t } = useLanguage()
  const faces = Array.isArray(value) ? value : []
  return (
    <div className="space-y-1" data-testid={`graph-faces-${nodeId}-${name}`}>
      <p className="text-xs text-muted-foreground">{t('graph.faces_hint')}</p>
      <ol className="space-y-1">
        {faces.map((face, index) => (
          <li key={index} className="flex items-center gap-1">
            <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">{index + 1}</span>
            <FaceField face={face} wrong={wrongAt?.[0] === index} label={t('graph.face_corners', { n: index + 1 })} onFace={(next) => onLiteral(faces.map((f, i) => (i === index ? next : f)))} />
            <button type="button" className={ICON_BUTTON} disabled={faces.length <= 4} onClick={() => onLiteral(faces.filter((_, i) => i !== index))}
              aria-label={t('graph.face_remove', { n: index + 1 })} title={t('graph.face_remove', { n: index + 1 })}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className={`${TEXT_BUTTON} inline-flex items-center gap-1`} disabled={faces.length >= LIMITS.max_faces} onClick={() => onLiteral([...faces, [0, 1, 2]])}>
        <Plus className="size-3.5" aria-hidden="true" />{t('graph.face_add')}
      </button>
    </div>
  )
}
