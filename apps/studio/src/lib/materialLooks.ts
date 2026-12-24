/**
 * Material looks: what a part's surface is drawn as in the 3D viewer. A look is
 * appearance only. It never changes the geometry, the render, the print estimate
 * or the "Material Target" the tolerances are worked out for, and a part's colour
 * tints every one of them. The patterns live in ./lookShaders.
 */

/** 'plain' is the untextured surface every part had before looks existed. */
export const MATERIAL_LOOKS = ['plain', 'print', 'metal', 'wood', 'clear', 'fabric'] as const
export type MaterialLook = (typeof MATERIAL_LOOKS)[number]

export function isMaterialLook(value: unknown): value is MaterialLook {
  return MATERIAL_LOOKS.includes(value as MaterialLook)
}

/**
 * Parts whose real-world material somebody has chosen. That choice belongs to the
 * cartridge, so this table is meant to move to the manifests (`parts[].look`,
 * docs/architecture/material-looks.md) and not to grow here.
 */
const CHOSEN_LOOKS = new Map<string, Readonly<Record<string, MaterialLook>>>([
  ['framing-hyperobject', { frame_assembly: 'wood', back_panel: 'wood', glazing: 'clear' }],
  // Its description: "Steel rails, aluminum frames, and modular polymers".
  ['extrusion-hyperobject', { rail: 'metal', frame: 'metal', module_track: 'print' }],
  ['tpu-pleat-panel', { panel: 'fabric', swatch: 'fabric', pleat: 'fabric' }],
])

/**
 * The looks a cartridge opens with: the real-world material where somebody has chosen
 * one, and printed plastic everywhere else, because every cartridge is made to be printed.
 */
export function defaultLooks(
  slug: string | null | undefined,
  parts: ReadonlyArray<{ id: string; glass?: unknown }> | null | undefined,
): Record<string, MaterialLook> {
  const chosen = new Map(Object.entries(CHOSEN_LOOKS.get(slug ?? '') ?? {}))
  const looks: Record<string, MaterialLook> = {}
  for (const part of parts ?? []) {
    // `glass: true` is the manifest's older way to say the same thing.
    looks[part.id] = chosen.get(part.id) ?? (part.glass === true ? 'clear' : 'print')
  }
  return looks
}

/** Which way grain and brushing run: along the part's longest side, or along each side of a frame lying flat. */
export type LookGrain = 'longest' | 'frame'

/** A picture frame is four boards that meet at the corners, not one board with a hole in it. */
export function partGrain(slug: string | null | undefined, partId: string): LookGrain {
  return slug === 'framing-hyperobject' && partId === 'frame_assembly' ? 'frame' : 'longest'
}

/** Saved looks with anything this build does not know dropped. */
export function parseSavedLooks(value: unknown): Record<string, MaterialLook> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([, look]) => isMaterialLook(look))) as Record<string, MaterialLook>
}
