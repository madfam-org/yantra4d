/**
 * YANTRA4D'S SCENE TIER: the ecosystem's one device check for 3D scenes
 * (`@madfam/scene-tier`, solarpunk-foundry `packages/scene-tier`, vendored
 * unedited in `src/vendor/scene-tier/` with `SOURCE.json`), under the landing's
 * own storage key. The package began here, as `tier-core.js`; this module is
 * now only the landing's binding to it.
 *
 *   still — posters and CSS only, zero 3D bytes: no WebGL2 or only a software
 *           renderer, reduced motion, reduced data or Save-Data, a crawler, a
 *           very small device, or no JavaScript (`<html data-tier="still">`).
 *   lite  — one light 3D scene, device pixel ratio 1, no post-processing.
 *   full  — the 3D stage. Unknown signals never demote.
 *
 * `BaseLayout.astro` inlines `buildSceneTierBootstrap({ storageKey })` in
 * `<head>`, so `<html data-tier>` is right from the first frame. An island
 * calls `settleTier()` right before its 3D chunk would load; the WebGL probe
 * there can only lower the tier. `?tier=still|lite|full` overrides for QA and
 * is never stored.
 *
 * The storage key is the one the origin used, and the record format is the
 * same (version 1), so a visitor's choice and a week-old measurement carry
 * over. What changed: a measurement now stores the device's capability only,
 * and reduced motion, reduced data and crawler status are read live on every
 * load. A stored `full` no longer outlives a visitor turning reduced motion on.
 *
 * Only the plain modules are imported here (`core.js`, `browser.js`), so the
 * islands that import this file never pull in the bootstrap's source text.
 */
import { TIER_VERSION, readCheapSignals } from '../vendor/scene-tier/core.js';
import {
  TIER_CHANGE_EVENT,
  currentTier,
  probeWebgl,
  setUserTier as setSceneUserTier,
  settleTier as settleSceneTier,
  userChoseTier as sceneUserChoseTier,
} from '../vendor/scene-tier/browser.js';
import type { Tier } from '../vendor/scene-tier/core.js';
import type { TierSource, TierState } from '../vendor/scene-tier/browser.js';

/** The origin's key, kept so visitors' saved choices and measurements carry over. */
export const TIER_STORAGE_KEY = 'y4d.landing_tier.v1';

/** The package's options, with the landing's key fixed. */
export interface TierClock {
  readonly now?: number;
}

/** Probe once, right before a 3D chunk would load. Never raises the tier. */
export function settleTier(options: TierClock = {}): TierState {
  return settleSceneTier({ now: options.now, storageKey: TIER_STORAGE_KEY });
}

/** The visitor's explicit choice; `null` returns to automatic. Never expires. */
export function setUserTier(tier: Tier | null, options: TierClock = {}): void {
  setSceneUserTier(tier, { now: options.now, storageKey: TIER_STORAGE_KEY });
}

/** The visitor's choice, when there is one (drives the toggle's label). */
export function userChoseTier(options: TierClock = {}): Tier | null {
  return sceneUserChoseTier({ now: options.now, storageKey: TIER_STORAGE_KEY });
}

// `TIER_CHANGE_EVENT` is the package's `madfam:scene-tier-change`; the origin's
// `y4d:tier-change` is gone, and every listener reads this constant.
export { TIER_CHANGE_EVENT, TIER_VERSION, currentTier, probeWebgl, readCheapSignals };
export type { Tier, TierSource, TierState };
