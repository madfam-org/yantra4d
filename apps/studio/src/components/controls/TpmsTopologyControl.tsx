import { useId } from 'react'
import { Label } from "@/components/ui/label"
import { useLanguage } from "../../contexts/system/LanguageProvider"

/** The values are the ones the implicit engine reads. */
const TPMS_OPTIONS = [
    { value: 0, id: 'gyroid' },
    { value: 1, id: 'diamond' },
    { value: 2, id: 'schwarz_p' },
]

interface TpmsParam {
    id: string
    [key: string]: unknown
}

interface TpmsTopologyControlProps {
    param: TpmsParam
    value: number | undefined
    onChange: (name: string, valArray: number[]) => void
    getLabel: (obj: Record<string, unknown> | null | undefined, key: string, lang: string) => string
    language: string
}

export default function TpmsTopologyControl({ param, value, onChange, getLabel, language }: TpmsTopologyControlProps) {
    const { t } = useLanguage()
    const labelId = useId()
    // A label written for a slider lists the codes ("Topology: 0=Gyroid, ..."),
    // which the buttons make redundant.
    const label = getLabel(param as unknown as Record<string, unknown>, 'label', language).replace(/\s*[:：]\s*0\s*=.*$/, '')

    return (
        <div className="space-y-2" role="group" aria-labelledby={labelId}>
            <Label id={labelId} className="text-sm font-medium">{label}</Label>
            <div className="grid grid-cols-3 gap-2">
                {TPMS_OPTIONS.map((opt) => (
                    <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChange(param.id, [opt.value])}
                        className={`flex items-center justify-center p-2 rounded-md border text-xs font-semibold transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === opt.value
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground border-border hover:border-primary/50'
                            }`}
                        aria-pressed={value === opt.value}
                    >
                        {t(`ctrl.tpms.${opt.id}`)}
                    </button>
                ))}
            </div>
            {TPMS_OPTIONS.filter((opt) => opt.value === value).map((opt) => (
                <p key={opt.id} className="text-xs text-muted-foreground">{t(`ctrl.tpms.${opt.id}_desc`)}</p>
            ))}
        </div>
    )
}
