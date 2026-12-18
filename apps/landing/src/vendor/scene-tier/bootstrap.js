/* global SCENE_TIER_STORAGE_KEY, readCheapSignals, resolveTier */
/**
 * The <head> bootstrap. Runs INLINE before first paint, after the text of
 * `core.js` (exports stripped) and a `var SCENE_TIER_STORAGE_KEY` line — see
 * `buildSceneTierBootstrap()`. Its only job is to set `data-tier` /
 * `data-tier-source` on <html> from the cheap signals, so the CSS and the 3D
 * islands agree on the tier from the very first frame. The precedence is
 * `resolveTier`'s, the same function the module uses.
 *
 * Fail closed: the markup already carries data-tier="still"; any exception
 * leaves it there and records the reason in data-tier-source.
 */
(function () {
  var root = document.documentElement;
  try {
    var storedRaw = null;
    try {
      storedRaw = window.localStorage.getItem(SCENE_TIER_STORAGE_KEY);
    } catch (_error) {
      storedRaw = null; /* private mode, disabled storage — decide from signals */
    }
    var resolved = resolveTier({
      search: window.location.search,
      storedRaw: storedRaw,
      now: Date.now(),
      signals: readCheapSignals(window),
    });
    root.setAttribute('data-tier', resolved.tier);
    root.setAttribute('data-tier-source', resolved.source);
  } catch (_error) {
    root.setAttribute('data-tier', 'still');
    root.setAttribute('data-tier-source', 'error');
  }
})();
