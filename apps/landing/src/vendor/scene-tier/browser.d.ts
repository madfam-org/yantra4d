/** Types for `browser.js`, which stays plain JavaScript so a page with no build step can import it. */
import type { Tier } from './core';

export type TierSource =
  | 'override'
  | 'user'
  | 'stored'
  | 'signals'
  | 'probe'
  | 'error'
  | 'markup'
  | 'lost'
  | 'preference';

export interface TierState {
  readonly tier: Tier;
  readonly source: TierSource;
}

export interface WebglProbe {
  /** A WebGL2 context could be created. */
  readonly webgl2: boolean;
  /** The only context available is software-rasterized. */
  readonly softwareRenderer: boolean;
  /** Unmasked renderer string when the browser exposes it; null otherwise. */
  readonly renderer: string | null;
}

export interface TierOptions {
  /** localStorage key for the measured or chosen tier. Default `madfam.scene_tier.v1`. */
  readonly storageKey?: string;
  readonly now?: number;
}

/** Fired on `window` whenever the tier on <html> changes; `detail` is the `TierState`. */
export declare const TIER_CHANGE_EVENT: string;
export declare function currentTier(): TierState;
export declare function probeWebgl(doc?: Document): WebglProbe;
export declare function settleTier(options?: TierOptions): TierState;
export declare function demoteTier(tier: Tier, source: 'lost' | 'preference'): TierState;
export declare function watchPreferences(): () => void;
export declare function onTierChange(listener: (state: TierState) => void): () => void;
export declare function setUserTier(tier: Tier | null, options?: TierOptions): void;
export declare function userChoseTier(options?: TierOptions): Tier | null;
