export type LocalizedText = string | Record<string, string>

/** One step of a cartridge's assembly guide. */
export interface AssemblyGuideStep extends Record<string, unknown> {
  step?: number
  label?: LocalizedText
  notes?: LocalizedText
  visible_parts?: string[]
  highlight_parts?: string[]
  camera?: number[] | null
  camera_target?: number[] | null
}

/**
 * The assembly guide's steps in the current format.
 *
 * The manifest schema also allows an older one where a step is only its text,
 * a string or a translation map. Those are numbered by position and name no
 * parts, so they apply to the whole model.
 */
export function assemblySteps(manifest: unknown): AssemblyGuideStep[] {
  const steps = (manifest as Record<string, unknown> | null | undefined)?.assembly_steps
  return ((steps ?? []) as Array<string | AssemblyGuideStep>).map((step, index) => {
    if (typeof step === 'string') return { step: index + 1, label: { en: step } }
    if (typeof step.en === 'string') return { step: index + 1, label: step as Record<string, string> }
    return step
  })
}

/** Whether the guide has something to show for a mode made of these parts. */
export function guideAppliesTo(steps: AssemblyGuideStep[], modeParts: string[]): boolean {
  return steps.some(step => !step.visible_parts || step.visible_parts.some(part => modeParts.includes(part)))
}
