/**
 * Build-time only. The first page and both JSON lists must name the same
 * bytes, even on a return visit with an immutable image in the HTTP cache.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PROJECTS } from '../data/projects';
import type { GalleryItem } from './gallery';

function stillUrl(path: string): string {
  if (!/^\/projects\/[a-z0-9][a-z0-9_-]*\.(webp|svg)$/.test(path)) {
    throw new Error(`Unexpected gallery image path: ${path}`);
  }
  const bytes = readFileSync('public' + path);
  return path + '?v=' + createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

export function commonsItems(lang: 'es' | 'en'): GalleryItem[] {
  return PROJECTS.map((p) => ({
    slug: p.slug,
    name: p.name,
    description: lang === 'es' ? p.descriptionEs : p.description,
    category: p.category,
    thumbnail: stillUrl(p.thumbnail),
    isHyperobject: Boolean(p.isHyperobject),
    domain: p.domain ?? '',
  }));
}
