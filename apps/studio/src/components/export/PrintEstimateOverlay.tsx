import React, { useState, useMemo, useEffect } from 'react'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { estimatePrint, getMaterialProfiles, profileForTargetMaterial, buildMaterialLookup, getInfillPatterns, getNozzleDiameters, fetchMaterialPricing, computeCostRange, formatPrintTime, formatPrintCost } from '../../lib/printEstimator'
import type { CostRange, LivePricing, ManifestMaterial, PrintEstimate } from '../../lib/printEstimator'
import { ChevronDown, ChevronRight } from 'lucide-react'

interface BoundingBox {
  width: number
  depth: number
  height: number
}

interface EstimateRowsProps {
  est: PrintEstimate
  t: (key: string) => string
  costRange?: CostRange | null
}

function EstimateRows({ est, t, costRange }: EstimateRowsProps) {
  return (
    <>
      <div className="flex justify-between">
        <span className="text-muted-foreground">{t('print.time')}:</span>
        <span className="font-medium">{formatPrintTime(est.time)}</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted-foreground">{t('print.weight')}:</span>
        <span className="font-medium">{est.filament.grams}g</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted-foreground">{t('print.length')}:</span>
        <span className="font-medium">{est.filament.meters}m</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted-foreground">{t('print.cost')}:</span>
        <span className="font-medium text-right">{formatPrintCost(est.filament, costRange)}</span>
      </div>
    </>
  )
}

interface MaterialTotalProps {
  material: string
  estimate: PrintEstimate
  showTotal: boolean
  t: (key: string) => string
}

// The parent keys just this summary by material. Changing the material drops
// the old range immediately without remounting controls or losing focus.
function MaterialTotal({ material, estimate, showTotal, t }: MaterialTotalProps) {
  const [livePricing, setLivePricing] = useState<LivePricing | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchMaterialPricing(material, undefined, controller.signal).then((pricing) => {
      if (!controller.signal.aborted) setLivePricing(pricing)
    })
    return () => controller.abort()
  }, [material])

  const costRange = computeCostRange(estimate.filament.grams, livePricing)
  return (
    <>
      {/* Keep the source's currency. There is no exchange rate for relabeling it. */}
      {costRange && (
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{t('print.currency') || 'Currency'}:</span>
          <span className="text-xs font-medium">{costRange.currency}</span>
        </div>
      )}
      <div className="border-t border-border pt-2 space-y-1">
        {showTotal && (
          <div className="text-muted-foreground font-medium mb-1">{t('print.total')}</div>
        )}
        <EstimateRows est={estimate} t={t} costRange={costRange} />
        {costRange?.source === 'forgesight' && (
          <div className="text-xs text-primary-readable mt-1 font-medium">
            {t('print.market_source')}
          </div>
        )}
        <div className="text-xs text-muted-foreground mt-1">
          {costRange ? (t('print.disclaimer_time') || 'Time estimate \u00b130%') : (t('print.disclaimer') || 'Estimate (\u00b130% for typical parts)')}
        </div>
      </div>
    </>
  )
}

interface PrintEstimateOverlayProps {
  volumeMm3?: number
  boundingBox?: BoundingBox | null
  perPartData?: Record<string, { volumeMm3: number; boundingBox: BoundingBox }>
  inline?: boolean
  /** Slug of the material picked for the model, if any. */
  targetMaterial?: string
}

export default function PrintEstimateOverlay({ volumeMm3, boundingBox, perPartData, inline = false, targetMaterial }: PrintEstimateOverlayProps) {
  const { t, language } = useLanguage()
  const { manifest } = useManifest()
  const manifestMaterials = manifest?.materials as ManifestMaterial[] | undefined
  const defaultMaterial = ((manifest as Record<string, unknown>)?.print_estimation as Record<string, unknown> | undefined)?.default_material as string || 'pla'
  // The estimate follows the material picked for the model. Another one can be
  // chosen here to compare, and it holds until the model's material changes.
  const targetProfile = targetMaterial ? profileForTargetMaterial(targetMaterial) : null
  const [compared, setCompared] = useState<{ target?: string; material: string } | null>(null)
  // Forget the comparison on the first target change, even if a later pick
  // returns to the same slug or another target uses the same print profile.
  if (compared && compared.target !== targetMaterial) setCompared(null)
  const material = compared?.material ?? targetProfile ?? defaultMaterial
  const setMaterial = (id: string) => setCompared({ target: targetMaterial, material: id })
  const [infill, setInfill] = useState((manifest as Record<string, unknown>)?.print_estimation ? ((manifest as Record<string, unknown>).print_estimation as Record<string, unknown>)?.default_infill as number ?? 0.20 : 0.20)
  const [infillPattern, setInfillPattern] = useState('grid')
  const [nozzleDiameter, setNozzleDiameter] = useState(0.4)
  const [breakdownOpen, setBreakdownOpen] = useState(false)

  const materials = useMemo(() => getMaterialProfiles(manifestMaterials), [manifestMaterials])
  const materialLookup = useMemo(() => buildMaterialLookup(manifestMaterials), [manifestMaterials])
  const infillPatterns = useMemo(() => getInfillPatterns(), [])
  const nozzleDiameters = useMemo(() => getNozzleDiameters(), [])

  const estimate = useMemo(() => {
    if (!volumeMm3 || volumeMm3 <= 0 || !boundingBox) return null
    return estimatePrint(volumeMm3, boundingBox, material, { infill, infillPattern, nozzleDiameter }, materialLookup)
  }, [volumeMm3, boundingBox, material, infill, infillPattern, nozzleDiameter, materialLookup])

  // Per-part estimates: compute independently for each part using its own bbox height
  const partEstimates = useMemo(() => {
    if (!perPartData || Object.keys(perPartData).length <= 1) return null
    return Object.entries(perPartData).map(([partType, { volumeMm3: pVol, boundingBox: pBox }]) => {
      const partDef = manifest?.parts?.find((p: Record<string, unknown>) => p.id === partType)
      const label = partDef?.label
        ? (typeof partDef.label === 'object' ? ((partDef.label as Record<string, string>)[language] || (partDef.label as Record<string, string>).en || partType) : partDef.label as string)
        : partType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
      const est = pVol > 0 && pBox ? estimatePrint(pVol, pBox, material, { infill, infillPattern, nozzleDiameter }, materialLookup) : null
      return { partType, label, est }
    }).filter(p => p.est !== null) as Array<{ partType: string; label: string; est: PrintEstimate }>
  }, [perPartData, material, infill, infillPattern, nozzleDiameter, materialLookup, manifest, language])

  if (!volumeMm3 || volumeMm3 <= 0) return null
  if (!estimate) return null

  const { time, filament } = estimate
  const noTargetProfile = targetMaterial && !targetProfile
    ? <p className="text-foreground">{t('print.no_target_profile', { material: estimate.material })}</p>
    : null

  if (inline) {
    return (
      <div role="group" aria-label={t('print.title')} className="p-3 text-xs space-y-2 h-full pb-safe">
        <div className="font-semibold text-sm text-foreground">{t('print.title')}</div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <label htmlFor="pe-material-inline" className="text-muted-foreground shrink-0">{t('print.material')}:</label>
          <select
            id="pe-material-inline"
            className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0 flex-1 min-w-0"
            value={material}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setMaterial(e.target.value)}
          >
            {materials.map(m => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
        {noTargetProfile}

        <div className="flex items-center gap-1.5 flex-wrap">
          <label htmlFor="pe-infill-inline" className="text-muted-foreground shrink-0">{t('print.infill')}:</label>
          <select
            id="pe-infill-inline"
            className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0 flex-1 min-w-0"
            value={infill}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setInfill(parseFloat(e.target.value))}
          >
            <option value={0.10}>10%</option>
            <option value={0.15}>15%</option>
            <option value={0.20}>20%</option>
            <option value={0.30}>30%</option>
            <option value={0.50}>50%</option>
            <option value={1.00}>100%</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <label htmlFor="pe-pattern-inline" className="text-muted-foreground shrink-0">{t('print.pattern') || 'Pattern'}:</label>
          <select
            id="pe-pattern-inline"
            className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0 flex-1 min-w-0"
            value={infillPattern}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setInfillPattern(e.target.value)}
          >
            {infillPatterns.map((p: Record<string, unknown>) => (
              <option key={p.id as string} value={p.id as string}>{p.name as string}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <label htmlFor="pe-nozzle-inline" className="text-muted-foreground shrink-0">{t('print.nozzle') || 'Nozzle'}:</label>
          <select
            id="pe-nozzle-inline"
            className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0 flex-1 min-w-0"
            value={nozzleDiameter}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setNozzleDiameter(parseFloat(e.target.value))}
          >
            {nozzleDiameters.map((n: Record<string, unknown>) => (
              <option key={n.value as number} value={n.value as number}>{n.label as string}</option>
            ))}
          </select>
        </div>

        <MaterialTotal key={material} material={material} estimate={estimate} showTotal={!!partEstimates} t={t} />

        {/* Per-part breakdown accordion */}
        {partEstimates && partEstimates.length > 0 && (
          <div className="border-t border-border pt-2">
            <button
              onClick={() => setBreakdownOpen(o => !o)}
              className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors w-full min-h-[44px] lg:min-h-0 font-medium"
              aria-expanded={breakdownOpen}
            >
              {breakdownOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              {t('print.per_part')}
            </button>
            {breakdownOpen && (
              <div className="mt-2 space-y-3">
                {partEstimates.map(({ partType, label, est }) => (
                  <div key={partType} className="space-y-1">
                    <div className="font-medium text-foreground truncate" title={label}>{label}</div>
                    <EstimateRows est={est} t={t} />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // Legacy absolute overlay (kept for backward compat)
  return (
    <div role="group" aria-label={t('print.title')} className="absolute bottom-2 right-2 pb-safe bg-card border border-border rounded-lg p-3 text-xs space-y-2 min-w-[180px] z-10">
      <div className="font-semibold text-sm">{t('print.title')}</div>

      <div className="flex items-center gap-2">
        <label htmlFor="pe-material" className="text-muted-foreground">{t('print.material')}:</label>
        <select
          id="pe-material"
          className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0"
          value={material}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setMaterial(e.target.value)}
        >
          {materials.map(m => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
      </div>
      {noTargetProfile}

      <div className="flex items-center gap-2">
        <label htmlFor="pe-infill" className="text-muted-foreground">{t('print.infill')}:</label>
        <select
          id="pe-infill"
          className="bg-background border border-border rounded px-2 py-2 md:py-0.5 text-base md:text-xs min-h-[44px] md:min-h-0"
          value={infill}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setInfill(parseFloat(e.target.value))}
        >
          <option value={0.10}>10%</option>
          <option value={0.15}>15%</option>
          <option value={0.20}>20%</option>
          <option value={0.30}>30%</option>
          <option value={0.50}>50%</option>
          <option value={1.00}>100%</option>
        </select>
      </div>

      <div className="border-t border-border pt-2 space-y-1">
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t('print.time')}:</span>
          <span className="font-medium">
            {formatPrintTime(time)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t('print.weight')}:</span>
          <span className="font-medium">{filament.grams}g</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t('print.length')}:</span>
          <span className="font-medium">{filament.meters}m</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t('print.cost')}:</span>
          <span className="font-medium">~${filament.cost}</span>
        </div>
      </div>
    </div>
  )
}
