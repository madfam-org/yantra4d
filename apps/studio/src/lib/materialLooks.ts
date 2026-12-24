/**
 * Material looks: what a part's surface is drawn as in the 3D viewer. A look is
 * appearance only. It never changes the geometry, the render, the print estimate
 * or the "Material Target" the tolerances are worked out for, and a part's colour
 * tints every one of them. The patterns live in ./lookShaders.
 */

/** 'plain' is the untextured surface every part had before looks existed. */
export const MATERIAL_LOOKS = ['plain', 'print', 'metal', 'wood', 'clear', 'fabric'] as const
export type MaterialLook = (typeof MATERIAL_LOOKS)[number]

/** How the plain surface takes light, whichever file format a part arrives in. */
export const PLAIN_SURFACE = { roughness: 0.5, metalness: 0.1 } as const

export function isMaterialLook(value: unknown): value is MaterialLook {
  return MATERIAL_LOOKS.includes(value as MaterialLook)
}

/** Which way grain and brushing run: along the part's longest side, or along each side of a frame lying flat. */
export type LookGrain = 'longest' | 'frame'

/** What a cartridge's manifest says about how a part is drawn (`parts[]`, hyperobjects-spec). */
export interface LookPart {
  id: string
  look?: unknown
  look_grain?: unknown
  /** The older way to say `look: "clear"`. */
  glass?: unknown
}

/**
 * The looks a cartridge opens with: the real-world material where its manifest names one,
 * and printed plastic everywhere else, because every cartridge is made to be printed.
 * A name this build does not know is printed plastic too, so the Commons can add one first.
 */
export function defaultLooks(parts: ReadonlyArray<LookPart> | null | undefined): Record<string, MaterialLook> {
  return Object.fromEntries((parts ?? []).map(({ id, look, glass }) =>
    [id, isMaterialLook(look) ? look : look === undefined && glass === true ? 'clear' : 'print']))
}

/** A picture frame is four boards that meet at the corners, not one board with a hole in it. */
export function partGrain(parts: ReadonlyArray<LookPart> | null | undefined, partId: string): LookGrain {
  return parts?.find(part => part.id === partId)?.look_grain === 'frame' ? 'frame' : 'longest'
}

/** Saved looks with anything this build does not know dropped. */
export function parseSavedLooks(value: unknown): Record<string, MaterialLook> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([, look]) => isMaterialLook(look))) as Record<string, MaterialLook>
}
