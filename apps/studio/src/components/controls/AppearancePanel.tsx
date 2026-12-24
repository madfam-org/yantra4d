import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useLanguage } from "../../contexts/system/LanguageProvider"
import { useManifest } from "../../contexts/project/ManifestProvider"
import { MATERIAL_LOOKS, type MaterialLook } from "../../lib/materialLooks"

import SliderControl from './SliderControl'
import ViewerQualityPanel from '../viewer/ViewerQualityPanel'

interface MeasurementPoint {
    x: number
    y: number
    z: number
}

interface AppearancePanelProps {
    mode: string
    colors: Record<string, string>
    setColors: React.Dispatch<React.SetStateAction<Record<string, string>>>
    /** What each part is drawn as, defaults included. */
    looks: Record<string, MaterialLook>
    /** Records what the visitor chose, defaults left out. */
    setLooks: React.Dispatch<React.SetStateAction<Record<string, MaterialLook>>>
    wireframe: boolean
    setWireframe: (val: boolean) => void
    boundingBox: boolean
    setBoundingBox: (val: boolean) => void
    clippingEnabled: boolean
    setClippingEnabled: (val: boolean) => void
    clippingAxis: string
    setClippingAxis: (axis: string) => void
    clippingPosition: number
    setClippingPosition: (val: number) => void
    measureMode: boolean
    setMeasureMode: (val: boolean) => void
    measurements: MeasurementPoint[]
    setMeasurements: (val: MeasurementPoint[]) => void
    explodeFactor: number
    setExplodeFactor: (val: number) => void
    lightIntensity: number
    setLightIntensity: (val: number) => void
    environmentPreset: string
    setEnvironmentPreset: (val: string) => void
    partsCount?: number
    overhangEnabled?: boolean
    setOverhangEnabled?: ((val: boolean) => void) | undefined
    overhangThreshold?: number
    setOverhangThreshold?: ((val: number) => void) | undefined
}

export default function AppearancePanel({ mode, colors, setColors, looks, setLooks, wireframe, setWireframe, boundingBox, setBoundingBox, clippingEnabled, setClippingEnabled, clippingAxis, setClippingAxis, clippingPosition, setClippingPosition, measureMode, setMeasureMode, measurements, setMeasurements, explodeFactor, setExplodeFactor, lightIntensity, setLightIntensity, environmentPreset, setEnvironmentPreset, partsCount = 0, overhangEnabled, setOverhangEnabled, overhangThreshold, setOverhangThreshold }: AppearancePanelProps) {
    const { language, t } = useLanguage()
    const { getPartColors, getLabel } = useManifest()

    const partColors = getPartColors(mode)

    const handleColorChange = (key: string, val: string) => {
        setColors(prev => ({ ...prev, [key]: val }))
    }
    const handleLookChange = (key: string, look: MaterialLook) => {
        setLooks(prev => ({ ...prev, [key]: look }))
    }

    return (
        <div className="flex flex-col gap-6 pt-2">

            {/* Display Modes */}
            <div className="space-y-4">
                <Label className="text-base font-semibold">{t('ctrl.display')}</Label>

                <div className="flex items-center justify-between">
                    <Label htmlFor="wireframe-toggle" className="text-sm">
                        {t('ctrl.wireframe')}
                    </Label>
                    <Switch
                        id="wireframe-toggle"
                        checked={wireframe}
                        onCheckedChange={setWireframe}
                        aria-label={t('ctrl.wireframe')}
                    />
                </div>

                <div className="flex items-center justify-between">
                    <Label htmlFor="bounds-toggle" className="text-sm">
                        {t('ctrl.bounds')}
                    </Label>
                    <Switch
                        id="bounds-toggle"
                        checked={boundingBox}
                        onCheckedChange={setBoundingBox}
                        aria-label={t('ctrl.bounds')}
                    />
                </div>

                {/* Exploded View (only for multi-part) */}
                {partsCount > 1 && (
                    <div className="space-y-2 pt-2 border-t border-border/50">
                        <Label className="text-sm">{t('ctrl.explode')}</Label>
                        <SliderControl
                            param={{ id: 'explode_factor', type: 'slider', min: 0, max: 2, step: 0.1, default: 0, label: { en: t('ctrl.explode_factor') } }}
                            value={explodeFactor}
                            onSliderChange={(_: string, val: number[]) => setExplodeFactor(val[0])}
                            getLabel={getLabel}
                            language={language}
                            t={t}
                        />
                    </div>
                )}
            </div>

            {/* Analysis Tools */}
            <div className="space-y-4 border-t border-border pt-4">
                <Label className="text-base font-semibold">{t('ctrl.analysis_tools')}</Label>

                {/* Cross-Section Clipping */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <Label htmlFor="clipping-toggle" className="text-sm">
                            {t('ctrl.clipping')}
                        </Label>
                        <Switch
                            id="clipping-toggle"
                            checked={clippingEnabled}
                            onCheckedChange={setClippingEnabled}
                            aria-label={t('ctrl.clipping')}
                        />
                    </div>
                    {clippingEnabled && (
                        <div className="space-y-2 pl-2">
                            <div className="flex gap-1">
                                {(['x', 'y', 'z'] as const).map(a => (
                                    <button
                                        key={a}
                                        type="button"
                                        className={`flex-1 px-2 py-1 text-xs rounded border transition-colors min-h-[44px] md:min-h-0 ${clippingAxis === a
                                            ? 'bg-primary text-primary-foreground border-primary'
                                            : 'bg-background border-border hover:border-primary/50'
                                            }`}
                                        onClick={() => setClippingAxis(a)}
                                        aria-pressed={clippingAxis === a}
                                    >
                                        {a.toUpperCase()}
                                    </button>
                                ))}
                            </div>
                            <SliderControl
                                param={{ id: 'clipping_position', type: 'slider', min: 0, max: 1, step: 0.01, default: 0.5, label: { en: t('ctrl.clipping_position') } }}
                                value={clippingPosition}
                                onSliderChange={(_: string, val: number[]) => setClippingPosition(val[0])}
                                getLabel={getLabel}
                                language={language}
                                t={t}
                            />
                        </div>
                    )}
                </div>

                {/* Measure Tool */}
                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                    <Label htmlFor="measure-toggle" className="text-sm">
                        {t('ctrl.measure')}
                    </Label>
                    <div className="flex items-center gap-2">
                        {measureMode && measurements?.length > 0 && (
                            <button
                                type="button"
                                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                                onClick={() => setMeasurements([])}
                            >
                                {t('ctrl.measure_clear')}
                            </button>
                        )}
                        <Switch
                            id="measure-toggle"
                            checked={measureMode}
                            onCheckedChange={setMeasureMode}
                            aria-label={t('ctrl.measure')}
                        />
                    </div>
                </div>

                {/* Overhang Analysis */}
                {setOverhangEnabled && (
                    <div className="space-y-2 pt-2 border-t border-border/50">
                        <div className="flex items-center justify-between">
                            <Label htmlFor="overhang-toggle" className="text-sm">
                                {t('ctrl.overhang')}
                            </Label>
                            <Switch
                                id="overhang-toggle"
                                checked={overhangEnabled}
                                onCheckedChange={setOverhangEnabled}
                                aria-label={t('ctrl.overhang')}
                            />
                        </div>
                        {overhangEnabled && setOverhangThreshold && (
                            <div className="pl-2">
                                <SliderControl
                                    param={{ id: 'overhang_threshold', type: 'slider', min: 20, max: 80, step: 1, default: 45, label: { en: t('ctrl.overhang_threshold') } }}
                                    value={overhangThreshold}
                                    onSliderChange={(_: string, val: number[]) => setOverhangThreshold(val[0])}
                                    getLabel={getLabel}
                                    language={language}
                                    t={t}
                                />
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Lighting Controls */}
            <div className="space-y-2 border-t border-border pt-4">
                <Label className="text-base font-semibold">{t('ctrl.lighting')}</Label>
                <SliderControl
                    param={{ id: 'light_intensity', type: 'slider', min: 0.1, max: 2, step: 0.1, default: 1, label: { en: t('ctrl.brightness') } }}
                    value={lightIntensity}
                    onSliderChange={(_: string, val: number[]) => setLightIntensity(val[0])}
                    getLabel={getLabel}
                    language={language}
                    t={t}
                />
                <div className="space-y-1">
                    <Label htmlFor="env-preset" className="text-xs">{t('ctrl.environment')}</Label>
                    <select
                        id="env-preset"
                        className="w-full px-3 py-2 text-base md:text-sm min-h-[44px] rounded-md border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        value={environmentPreset}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEnvironmentPreset(e.target.value)}
                    >
                        <option value="city">City</option>
                        <option value="warehouse">Warehouse</option>
                        <option value="studio">Studio</option>
                        <option value="sunset">Sunset</option>
                        <option value="night">Night</option>
                    </select>
                </div>
            </div>

            <ViewerQualityPanel />

            {/* Color and finish, per part */}
            {partColors.length > 0 && (
                <div className="space-y-4 border-t border-border pt-4">
                    <div className="space-y-1">
                        <Label className="text-base font-semibold">{t('ctrl.colors')}</Label>
                        <p id="finish-note" className="text-xs text-muted-foreground">{t('ctrl.finish_note')}</p>
                    </div>
                    <div className="grid gap-3">
                        {partColors.map((part) => (
                            <div key={part.id} className="flex flex-col gap-1">
                                <Label htmlFor={`color-${part.id}`} className="text-xs">{getLabel(part as unknown as Record<string, unknown>, 'label', language)}</Label>
                                <div className="flex items-center gap-2">
                                    <input
                                        id={`color-${part.id}`}
                                        type="color"
                                        className="w-14 shrink-0 h-11 min-h-[44px] cursor-pointer"
                                        value={colors[part.id] || part.default_color}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleColorChange(part.id, e.target.value)}
                                    />
                                    <select
                                        id={`finish-${part.id}`}
                                        aria-label={t('ctrl.finish_of', { part: getLabel(part as unknown as Record<string, unknown>, 'label', language) })}
                                        aria-describedby="finish-note"
                                        className="min-w-0 flex-1 px-3 py-2 text-base md:text-sm min-h-[44px] rounded-md border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        value={looks[part.id] ?? 'plain'}
                                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => handleLookChange(part.id, e.target.value as MaterialLook)}
                                    >
                                        {MATERIAL_LOOKS.map(look => (
                                            <option key={look} value={look}>{t(`finish.${look}`)}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}
