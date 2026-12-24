/**
 * useSimulationEstimates — the two estimates offered over the viewer: the
 * stress map and the heuristic parameter estimate.
 *
 * Both are requests to the server (Pro and above). They keep a busy state of
 * their own and never touch the render's `loading`: useRender owns that one, and
 * clearing it from here would end a real render's progress on screen.
 *
 * A stress map belongs to the parts it was computed from. It is held together
 * with them, so a new render drops it without anything having to clear it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { apiFetch } from '../../services/core/apiClient'
import { getApiBase } from '../../services/core/backendDetection'
import { isParameterInMode, type ModeScoped } from '../../lib/parameterModes'
import { renderFileName, stressMapFrom, type StressMap } from '../../lib/stressMap'
import { useTier } from '../system/useTier'
import { useUpgradePrompt } from '../system/useUpgradePrompt'

const POLL_INTERVAL_MS = 750
/** A job takes about a second; past this it is not coming back. */
const POLL_LIMIT_MS = 30_000

interface StagePart {
  type: string
  url?: string
}

interface EstimateParameter extends ModeScoped {
  id: string
  type: string
  min?: number
  max?: number
  step?: number
}

type Values = Record<string, unknown>

interface UseSimulationEstimatesOptions {
  projectSlug: string | null | undefined
  mode: string
  /** What the stage shows. */
  parts: StagePart[]
  params: Values
  parameters: EstimateParameter[]
  setParams: (update: (prev: Values) => Values) => void
  labelOf: (parameter: EstimateParameter) => string
  t: (key: string, params?: Record<string, string | number>) => string
}

export interface ParameterEstimateProgress {
  progress: number
  logs: string[]
}

export interface SimulationEstimates {
  /** The visitor's plan does not include the estimates: the buttons offer the upgrade. */
  estimatesLocked: boolean
  stressMap: StressMap | null
  stressPending: boolean
  showStressMap: () => Promise<void>
  hideStressMap: () => void
  /** Set while a parameter estimate runs. */
  parameterEstimate: ParameterEstimateProgress | null
  runParameterEstimate: () => Promise<void>
}

/** Why an estimate gave no result. Each has its own words (`report`). */
type Refusal = 'forbidden' | 'no_render' | 'rate_limited' | 'failed'

class EstimateError extends Error {
  constructor(public refusal: Refusal) {
    super(refusal)
    this.name = 'EstimateError'
  }
}

async function requestJson(path: string, init: RequestInit): Promise<Values> {
  const response = await apiFetch(`${getApiBase()}${path}`, init)
  const body = await response.json().catch(() => null) as Values | null
  if (response.ok && body) return body
  // A private project's 403 is about access, not about the plan.
  if (response.status === 403 && body?.error_code !== 'project_locked') throw new EstimateError('forbidden')
  if (response.status === 409) throw new EstimateError('no_render')
  if (response.status === 429) throw new EstimateError('rate_limited')
  throw new EstimateError('failed')
}

const postJson = (path: string, body: unknown, signal: AbortSignal) => requestJson(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
})

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })
}

/** The nearest value the parameter's slider can hold. */
function onSlider({ min, max, step = 1 }: EstimateParameter, value: number): number {
  const low = min ?? -Infinity
  const high = max ?? Infinity
  const base = min ?? 0
  const stepped = step > 0 ? base + Math.round((value - base) / step) * step : value
  // Drops the float noise of the multiplication (0.1 * 3).
  return Number(Math.min(Math.max(stepped, low), high).toFixed(6))
}

export function useSimulationEstimates({
  projectSlug, mode, parts, params, parameters, setParams, labelOf, t,
}: UseSimulationEstimatesOptions): SimulationEstimates {
  const { canAccess, limitsState } = useTier()
  const { triggerUpgradePrompt } = useUpgradePrompt()
  // While the plan is unknown the server decides; its refusal offers the same upgrade.
  const estimatesLocked = limitsState === 'ready' && !canAccess('pro')

  const report = (error: unknown, feature: string) => {
    const refusal = error instanceof EstimateError ? error.refusal : 'failed'
    if (refusal === 'forbidden') triggerUpgradePrompt(feature)
    else if (refusal === 'no_render') toast.error(t('sim.error_no_render'))
    else if (refusal === 'rate_limited') toast.error(t('sim.error_rate_limited'))
    else toast.error(t('sim.error_failed'))
  }

  // --- Stress map ---------------------------------------------------------
  // `map` is null while its request runs.
  const [stress, setStress] = useState<{ parts: StagePart[]; map: StressMap | null } | null>(null)
  const stressRequest = useRef<AbortController | null>(null)
  const shown = stress?.parts === parts ? stress : null
  const stressPending = shown !== null && shown.map === null

  useEffect(() => () => stressRequest.current?.abort(), [parts])

  const showStressMap = async () => {
    if (stressPending) return
    if (estimatesLocked) { triggerUpgradePrompt(t('sim.stress_run')); return }

    const partOfFile = new Map<string, string>()
    for (const part of parts) {
      const file = renderFileName(part.url)
      if (!file) {
        toast.error(t('sim.stress_browser_render', {
          control: t('placement.control.label'), option: t('placement.option.server'),
        }))
        return
      }
      partOfFile.set(file, part.type)
    }

    const request = new AbortController()
    stressRequest.current = request
    setStress({ parts, map: null })
    try {
      const body = await postJson(
        `/api/projects/${projectSlug}/simulate/stress`,
        { force_y: -50.0, mesh_files: [...partOfFile.keys()] },
        request.signal,
      )
      if (request.signal.aborted) return
      const map = stressMapFrom(body, partOfFile)
      if (!map) throw new EstimateError('failed')
      setStress({ parts, map })
    } catch (error) {
      if (request.signal.aborted) return
      setStress(null)
      report(error, t('sim.stress_run'))
    }
  }

  const hideStressMap = useCallback(() => setStress(null), [])

  // --- Heuristic parameter estimate: a fixed rule, not an optimization ------
  const [parameterEstimate, setParameterEstimate] = useState<ParameterEstimateProgress | null>(null)
  const estimateRequest = useRef<AbortController | null>(null)

  useEffect(() => () => estimateRequest.current?.abort(), [mode])

  const pollEstimate = async (jobId: string, signal: AbortSignal): Promise<Values> => {
    const deadline = Date.now() + POLL_LIMIT_MS
    while (Date.now() < deadline) {
      await wait(POLL_INTERVAL_MS, signal)
      const job = await requestJson(`/api/projects/${projectSlug}/simulate/optimize/${jobId}`, { signal })
      if (job.status === 'success') return (job.best_params ?? {}) as Values
      if (job.status !== 'queued' && job.status !== 'running') break
      setParameterEstimate({ progress: Number(job.progress) || 0, logs: Array.isArray(job.logs) ? job.logs as string[] : [] })
    }
    throw new EstimateError('failed')
  }

  /** Put the values that differ from the ones sent on their sliders, and say which. */
  const applyEstimate = (sent: Values, best: Values) => {
    const next: Values = {}
    const changes: string[] = []
    for (const parameter of parameters) {
      const { id } = parameter
      const from = sent[id]
      const estimate = best[id]
      if (typeof from !== 'number' || typeof estimate !== 'number' || !Number.isFinite(estimate) || estimate === from) continue
      const to = onSlider(parameter, estimate)
      if (to === from) continue
      next[id] = to
      changes.push(t('sim.optimize_applied', { label: labelOf(parameter), from, to, undo: t('act.undo') }))
    }
    if (changes.length === 0) {
      toast.info(t('sim.optimize_unchanged'))
      return
    }
    // The Studio renders a parameter change by itself, so there is nothing to start here.
    setParams(prev => ({ ...prev, ...next }))
    toast.success(changes.join(' '))
  }

  const runParameterEstimate = async () => {
    if (parameterEstimate) return
    if (estimatesLocked) { triggerUpgradePrompt(t('sim.optimize_run')); return }

    // Only the sliders of this mode: the rule moves one number, and a checkbox or
    // another mode's parameter would be a number to it too.
    const sent: Values = {}
    for (const parameter of parameters) {
      const value = params[parameter.id]
      if (parameter.type === 'slider' && isParameterInMode(parameter, mode) && typeof value === 'number') sent[parameter.id] = value
    }
    if (Object.keys(sent).length === 0) {
      toast.info(t('sim.optimize_unchanged'))
      return
    }

    const request = new AbortController()
    estimateRequest.current = request
    setParameterEstimate({ progress: 0, logs: [] })
    try {
      const job = await postJson(`/api/projects/${projectSlug}/simulate/optimize`, { params: sent }, request.signal)
      if (typeof job.job_id !== 'string') throw new EstimateError('failed')
      const best = await pollEstimate(job.job_id, request.signal)
      if (!request.signal.aborted) applyEstimate(sent, best)
    } catch (error) {
      if (!request.signal.aborted) report(error, t('sim.optimize_run'))
    } finally {
      setParameterEstimate(null)
    }
  }

  return {
    estimatesLocked,
    stressMap: shown?.map ?? null,
    stressPending,
    showStressMap,
    hideStressMap,
    parameterEstimate,
    runParameterEstimate,
  }
}
