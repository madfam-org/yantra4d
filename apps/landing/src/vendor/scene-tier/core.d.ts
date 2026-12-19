/** Types for `core.js`, which stays plain JavaScript so it can run inline in <head>. */

export type Tier = 'still' | 'lite' | 'full';

export interface TierSignals {
  /** A WebGL2 context could be created (null = not probed). */
  webgl2: boolean | null;
  /** The context is software-rasterized (null = not probed). */
  softwareRenderer: boolean | null;
  /** prefers-reduced-motion: reduce. */
  reducedMotion: boolean;
  /** prefers-reduced-data: reduce, or connection.saveData. */
  reducedData: boolean;
  /** Crawler or headless user agent. */
  bot: boolean;
  /** navigator.deviceMemory, null when withheld (NOT 4). */
  memoryGb: number | null;
  /** navigator.hardwareConcurrency, null when withheld. */
  cores: number | null;
  /** userAgentData.mobile or a UA fallback, null when unreadable. */
  mobile: boolean | null;
}

export interface StoredTier {
  version: number;
  tier: Tier;
  at: number;
  probed?: boolean;
  user?: boolean;
  renderer?: string | null;
}

export declare const TIER_VERSION: number;
export declare const DEFAULT_STORAGE_KEY: string;
export declare const TIER_TTL_MS: number;
export declare const TIERS: readonly Tier[];
export declare const SOFTWARE_RENDERER_RE: RegExp;
export declare const BOT_UA_RE: RegExp;

export declare function classifyTier(signals: Partial<TierSignals> | undefined): Tier;
export declare function capabilityTier(signals: Partial<TierSignals> | undefined): Tier;
export declare function lowerTier(a: Tier, b: Tier): Tier;
export declare function parseTierOverride(search: string | undefined): Tier | null;
export declare function parseStoredTier(raw: string | null, now: number): StoredTier | null;
export declare function readCheapSignals(win: Window | undefined): TierSignals;
export declare function resolveTier(input: {
  search?: string;
  storedRaw?: string | null;
  now?: number;
  signals?: Partial<TierSignals>;
}): { tier: Tier; source: 'override' | 'user' | 'stored' | 'signals' };
