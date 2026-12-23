/**
 * The exact text a surface puts in <head>, before any stylesheet that reads
 * `data-tier`: `core.js` with its `export ` keywords stripped (so it is a classic
 * script), the storage key, then the `bootstrap.js` IIFE. Built here, once, so a
 * surface and the parity tests cannot drift apart.
 *
 * The sources are embedded by `scripts/generate-sources.mjs`
 * (`sources.generated.ts`) rather than read with a bundler's `?raw`, so the same
 * function works in Next.js, Astro, Vite and a vendored copy alike; a test fails
 * when the embedded text no longer matches the files.
 *
 * Next.js (App Router), in the root layout:
 *   <html data-tier="still" suppressHydrationWarning>
 *     <head><script dangerouslySetInnerHTML={{ __html: buildSceneTierBootstrap() }} /></head>
 * `suppressHydrationWarning` because the bootstrap changes <html>'s attributes
 * before React hydrates.
 */
import { DEFAULT_STORAGE_KEY } from './core';
import { BOOTSTRAP_SOURCE, CORE_SOURCE } from './sources.generated';

/** A key is written into an inline script, so it is held to a plain alphabet. */
const KEY_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export interface BootstrapOptions {
  /** The surface's localStorage key; must match the one given to `settleTier`. */
  readonly storageKey?: string;
}

/**
 * The sources without their comments and blank lines: the documentation stays in
 * the files, and every page's <head> carries only the code. Conservative on
 * purpose (block comments, and lines that are only a line comment); the parity
 * tests run the stripped text, so a strip that broke the code would fail them.
 */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('//'))
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n');
}

export function buildSceneTierBootstrap(options: BootstrapOptions = {}): string {
  const key = options.storageKey ?? DEFAULT_STORAGE_KEY;
  if (!KEY_RE.test(key)) throw new Error(`scene-tier: storage key must match ${KEY_RE} (got ${JSON.stringify(key)})`);
  const classic = stripComments(CORE_SOURCE).replace(/^export\s+/gm, '');
  return `var SCENE_TIER_STORAGE_KEY = ${JSON.stringify(key)};\n${classic}\n${stripComments(BOOTSTRAP_SOURCE)}`;
}
