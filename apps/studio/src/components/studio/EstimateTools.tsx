/**
 * EstimateTools — the two estimates offered over the viewer once a model is on
 * the stage: the stress map and the heuristic parameter estimate.
 *
 * The requests and their state live in ProjectProvider (`useSimulationEstimates`).
 * Each control stays the same button through its states, so keyboard focus is not
 * lost when one starts. A plan without the estimates gets the Studio's usual
 * locked control, which opens the upgrade prompt.
 */
import type { ReactNode } from 'react'
import { Loader2, Lock } from 'lucide-react'
import { useProject } from '../../contexts/project/ProjectProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'

interface EstimateButtonProps {
  label: string
  note: string
  locked: boolean
  pending: boolean
  /** Set on a control that stays on (the stress map); its label says how to turn it off. */
  active?: boolean
  onClick: () => void
  children?: ReactNode
}

function EstimateButton({ label, note, locked, pending, active = false, onClick, children }: EstimateButtonProps) {
  const { t } = useLanguage()
  const tone = active
    ? 'bg-primary text-primary-foreground border-primary'
    : `bg-card border-border hover:bg-muted ${locked ? 'text-muted-foreground' : 'text-foreground'}`
  return (
    <button
      type="button"
      onClick={onClick}
      // Not `disabled`: that would drop the keyboard focus of whoever just pressed it.
      // The handlers ignore a press while their request runs.
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      aria-label={locked ? t('sim.locked_label', { label }) : undefined}
      title={locked ? t('tier.pro_required') : note}
      className={`flex min-h-[44px] flex-col justify-center gap-1 rounded-md border px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-progress lg:min-h-9 ${tone}`}
    >
      <span className="flex items-center gap-1.5">
        {pending && <Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
        {locked && <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        {label}
      </span>
      {children}
    </button>
  )
}

export default function EstimateTools() {
  const {
    estimatesLocked: locked,
    stressMap, stressPending, showStressMap, hideStressMap,
    parameterEstimate, runParameterEstimate,
  } = useProject()
  const { t } = useLanguage()

  const stressShown = !!stressMap
  const lastLog = parameterEstimate?.logs[parameterEstimate.logs.length - 1]

  return (
    <>
      {/* Above the controls: the stack hangs from the bottom edge, so the button just
          pressed stays under the pointer when the key appears. */}
      {stressShown && (
        <p className="rounded border border-border bg-card px-2 py-1 text-xs leading-snug text-muted-foreground">
          {t('sim.stress_key')}
        </p>
      )}
      <EstimateButton
        label={t(stressPending ? 'sim.stress_busy' : stressShown ? 'sim.stress_hide' : 'sim.stress_run')}
        note={t('sim.stress_note')}
        locked={locked}
        pending={stressPending}
        active={stressShown}
        onClick={stressShown ? hideStressMap : showStressMap}
      />
      <EstimateButton
        label={parameterEstimate
          ? t('sim.optimize_running', { progress: Math.round(parameterEstimate.progress) })
          : t('sim.optimize_run')}
        note={t('sim.optimize_note')}
        locked={locked}
        pending={!!parameterEstimate}
        onClick={runParameterEstimate}
      >
        {lastLog && <span className="block max-w-full truncate font-normal text-muted-foreground">{lastLog}</span>}
      </EstimateButton>
      <span role="status" className="sr-only">
        {stressPending ? t('sim.stress_busy') : stressShown ? t('sim.stress_active') : ''}
      </span>
    </>
  )
}
