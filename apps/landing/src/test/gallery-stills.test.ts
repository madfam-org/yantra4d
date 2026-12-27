import { createContext } from 'astro/middleware';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROJECTS } from '../data/projects';
import { commonsItems, GET } from '../pages/data/[lang]/commons.json';

describe('cached gallery stills', () => {
  it('ties every locale to the published bytes and preserves the generated source paths', async () => {
    const paths = PROJECTS.map(({ thumbnail }) => thumbnail);
    const expected = paths.map((path) => {
      expect(path).toMatch(/^\/projects\/[\w-]+\.(webp|svg)$/);
      const revision = createHash('sha256').update(readFileSync('public' + path)).digest('hex').slice(0, 12);
      return path + '?v=' + revision;
    });
    for (const lang of ['es', 'en'] as const) {
      const gallery = commonsItems(lang);
      const context = createContext({
        request: new Request(`https://example.test/data/${lang}/commons.json`),
        params: { lang },
        defaultLocale: 'es',
      });
      const response = await GET(context);
      const list = await response.json();
      expect(list.items).toEqual(gallery);
      expect(gallery.map((p) => p.thumbnail)).toEqual(expected);
      expect(gallery.map((p) => p.description)).toEqual(
        PROJECTS.map((p) => (lang === 'es' ? p.descriptionEs : p.description)),
      );
    }
    expect(PROJECTS.map((p) => p.thumbnail)).toEqual(paths);
  });
});
