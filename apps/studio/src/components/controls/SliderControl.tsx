import { useState } from 'react'
import { MM_PER_INCH } from '../../hooks/system/useUnitSystem'
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Tooltip } from "@/components/ui/tooltip"
import { Star } from 'lucide-react'

const MAX_TICK_MARK_STEPS = 30
/** For a manifest that gives no step: what a number input does without one. */
const DEFAULT_STEP = 1

interface SliderParam {
    id: string
    type: string
    min: number
    max: number
    /** Optional in the manifest schema. */
    step?: number
    default: number
    star?: number
    disabled?: boolean
    description?: string
    label?: Record<string, string>
    [key: string]: unknown
}

interface UnitSystemValue {
    unit: string
    convert: (mmValue: number) => number
}

interface SliderControlProps {
    param: SliderParam
    value: number | undefined
    onSliderChange: (name: string, valArray: number[], commit?: boolean) => void
    getLabel: (obj: Record<string, unknown> | null | undefined, key: string, lang: string) => string
    language: string
    t: (key: string) => string
    unitSystem?: UnitSystemValue
}

// Ignore binary arithmetic noise in generated bounds (11.200000000000001)
// while retaining small steps and fractional grid origins.
function decimalPlaces(value: number) {
    const [coefficient, exponent = '0'] = String(Number(value.toPrecision(14))).split('e')
    return Math.max(0, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent))
}

export default function SliderControl({ param, value, onSliderChange, getLabel, language, t, unitSystem }: SliderControlProps) {
    const [editing, setEditing] = useState<'in' | 'mm' | null>(null)
    const [editValue, setEditValue] = useState('')
    const step = param.step || DEFAULT_STEP
    const decimals = Math.max(...[step, param.min, param.max].map(decimalPlaces))
    const safeValue = Number(value ?? param.default)

    // Detect dimensional params by checking if the English label contains "(mm)"
    const rawLabel = getLabel(param as unknown as Record<string, unknown>, 'label', 'en') || ''
    const isDimensional = rawLabel.includes('(mm)')
    const isInches = isDimensional && unitSystem?.unit === 'in'

    const unit = isInches ? 'in' : 'mm'
    // A unit switch must never reinterpret a pending edit.
    if (editing && editing !== unit) setEditing(null)

    const display = (mm: number) => isInches ? unitSystem.convert(mm) : mm
    const min = display(param.min)
    const max = display(param.max)
    // Two extra places distinguish adjacent mm steps after division by 25.4.
    const rounded = (mm: number) => {
        // Some design defaults are finer than the slider step. Keep enough
        // precision to tell an unchanged default from its neighbouring ticks.
        const places = Math.max(decimals, decimalPlaces(Number(mm.toFixed(decimals + 2))))
        return Number(display(mm).toFixed(places + (isInches ? 2 : 0)))
    }
    const displayValue = rounded(safeValue)
    const editorValue = (mm: number) => String(Math.min(max, Math.max(min, rounded(mm))))
    const nativeLabel = getLabel(param as unknown as Record<string, unknown>, 'label', language)
    const paramLabel = isInches ? nativeLabel.replace('(mm)', '(in)') : nativeLabel

    const beginEdit = () => {
        setEditing(unit)
        setEditValue(editorValue(safeValue))
    }

    const steppedValue = (value: number, offset = 0) => {
        const clamp = (n: number) => Math.min(param.max, Math.max(param.min, n))
        const atMax = value >= max || value === Number(editorValue(param.max))
        const mm = atMax ? param.max : clamp(isInches ? value * MM_PER_INCH : value)
        // Match the slider's grid, anchored at the manifest minimum. Some
        // defaults and end stops (e.g. 60 and 120 with 35 + 2n) are off-grid.
        const position = (mm - param.min) / step
        const nearest = Math.round(position)
        const tick = (index: number) => param.min + index * step
        if (!offset) return Number((atMax ? param.max : clamp(tick(nearest))).toFixed(decimals))

        // A converted tick can round either way. Advance from that tick if
        // displayed, otherwise use the first tick in the requested direction.
        const candidate = Number(tick(nearest).toFixed(decimals))
        const onTick = candidate <= param.max && value === Number(editorValue(candidate))
        const from = onTick ? nearest : offset > 0 ? Math.floor(position) : Math.ceil(position)
        return Number(clamp(tick(from + offset)).toFixed(decimals))
    }

    const commitEdit = () => {
        const num = parseFloat(editValue)
        if (Number.isFinite(num) && num !== Number(editorValue(safeValue))) {
            onSliderChange(param.id, [steppedValue(num)])
        }
        setEditing(null)
    }

    const editKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') commitEdit()
        if (e.key === 'Escape') setEditing(null)
        // Most mm increments repeat indefinitely in inches. An HTML step would
        // reject valid dimensions, so advance by native ticks before converting.
        if (isInches && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            const num = e.currentTarget.valueAsNumber
            if (Number.isFinite(num)) setEditValue(editorValue(steppedValue(num, e.key === 'ArrowUp' ? 1 : -1)))
        }
    }

    const labelId = `param-label-${param.id}`

    const isDisabled = !!param.disabled

    return (
        <div className={`space-y-1 ${isDisabled ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="flex justify-between items-center gap-2">
                <Tooltip content={getLabel(param as unknown as Record<string, unknown>, 'tooltip', language)}>
                    <Label id={labelId} className="flex items-center gap-1 cursor-help flex-1 text-sm truncate" title={paramLabel}>
                        {paramLabel}
                        {/* The slider thumb reports its native mm range and value. */}
                        {isInches && <span className="sr-only">{`: ${displayValue}. ${nativeLabel}`}</span>}
                    </Label>
                </Tooltip>
                <div className={`flex-shrink-0 text-right ${isInches ? 'w-24' : 'w-16'}`}>
                    {editing ? (
                        <input
                            type="number"
                            inputMode="decimal"
                            aria-label={paramLabel}
                            className="w-full text-base md:text-sm font-mono text-right bg-background border border-border rounded px-1 py-1 h-11 lg:h-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            value={editValue}
                            min={min} max={max} step={isInches ? 'any' : step}
                            data-mm-step={isInches ? step : undefined}
                            autoFocus
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditValue(e.target.value)}
                            onBlur={commitEdit}
                            onKeyDown={editKey}
                        />
                    ) : (
                        <span
                            className="font-mono text-sm text-foreground cursor-pointer hover:text-foreground transition-colors border-b border-dashed border-muted-foreground/60 hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:rounded-sm h-11 lg:h-7 inline-flex items-center justify-end w-full"
                            onClick={beginEdit}
                            role="button"
                            tabIndex={0}
                            aria-label={`${paramLabel}: ${displayValue}. ${t('ctrl.click_to_edit')}`}
                            onKeyDown={(e: React.KeyboardEvent<HTMLSpanElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); beginEdit() } }}
                        >
                            {displayValue}
                        </span>
                    )}
                </div>
            </div>
            <Slider
                value={[safeValue]}
                min={param.min} max={param.max} step={step}
                onValueChange={(vals: number[]) => onSliderChange(param.id, vals, false)}
                onValueCommit={(vals: number[]) => onSliderChange(param.id, vals, true)}
                aria-labelledby={labelId}
            />
            {/* Tick marks with default star */}
            <div className="relative w-full h-4 -mt-1" aria-hidden="true">
                {(() => {
                    const stepCount = Math.round((param.max - param.min) / step) + 1
                    const showTicks = stepCount <= MAX_TICK_MARK_STEPS
                    const starValue = param.star ?? param.default
                    const starPct = ((starValue - param.min) / (param.max - param.min)) * 100

                    return (
                        <>
                            {showTicks && Array.from({ length: stepCount }, (_, i) => {
                                const val = param.min + i * step
                                const pct = ((val - param.min) / (param.max - param.min)) * 100
                                const isDefaultTick = Math.abs(val - param.default) < step / 2
                                if (isDefaultTick) return null
                                return (
                                    <div
                                        key={i}
                                        className="absolute top-0 w-px h-2 bg-muted-foreground/50"
                                        style={{ left: `${pct}%` }}
                                    />
                                )
                            })}
                            <div
                                className="absolute top-0 -translate-x-1/2"
                                style={{ left: `${starPct}%` }}
                                data-testid={`default-star-${param.id}`}
                            >
                                <Star className="h-3 w-3 text-muted-foreground fill-current" />
                            </div>
                        </>
                    )
                })()}
            </div>
            {param.description && (
                <p className="text-xs text-muted-foreground">{getLabel(param as unknown as Record<string, unknown>, 'description', language)}</p>
            )}
        </div>
    )
}
