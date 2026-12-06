// Guards the MADFAM ecosystem banner rules of 2026-12-06 on the Yantra4D landing:
//   - the standing rule (UI-6): the banner never renders inside an app;
//   - owner ruling CS-3 (RFC 0079): the full ticker comes off every landing page
//     too, until a single-offer placement is ruled for this product.
//
// So no layout, page or other component mounts the banner. The banner
// components, their wiring (ecosystem-banner.ts) and the vendored package may
// stay; mounting one again is a product decision that needs the owner's ruling
// on that placement, and this test changes with it.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');
const MOUNTS_BANNER = /\bEcosystemBanner(Client)?\b/;
const BANNER_FILES = new Set([
  'components/EcosystemBanner.astro',
  'components/EcosystemBannerClient.tsx',
  'lib/ecosystem-banner.ts',
]);
const isBannerFile = (file: string) =>
  BANNER_FILES.has(rel(file)) || rel(file).startsWith('components/vendor/ecosystem-banner/');

describe('ecosystem banner stays off the landing (CS-3, 2026-12-06)', () => {
  it('reads the source tree (a guard that read nothing must not pass)', () => {
    const files = walk(SRC).map(rel);
    expect(files).toContain('layouts/BaseLayout.astro');
    expect(files.filter((file) => file.startsWith('pages/') && file.endsWith('.astro')).length).toBeGreaterThan(0);
  });

  it('is mounted by no layout, page or other component', () => {
    const mounting = walk(SRC)
      .filter((file) => /\.(astro|tsx|ts|jsx|js|mdx)$/.test(file))
      .filter((file) => !/\.test\.(ts|tsx)$/.test(file))
      .filter((file) => !isBannerFile(file))
      .filter((file) => MOUNTS_BANNER.test(readFileSync(file, 'utf8')))
      .map(rel);
    expect(mounting).toEqual([]);
  });
});
