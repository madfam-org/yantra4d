import React from 'react';
import { CATEGORIES } from '../data/projects';
import { STUDIO_URL } from '../lib/env';
import type { Translations } from '../lib/i18n';
import type { GalleryItem } from '../lib/gallery';

type GridProject = Pick<GalleryItem, 'slug' | 'name' | 'category'> & Partial<GalleryItem> & { descriptionEs?: string };

type Props = {
  lang?: string;
  t?: Translations;
  projects: GridProject[];
  activeCategory: string;
  setActiveCategory: (val: string) => void;
  categoryLabels?: Record<string, string>;
  domainLabels?: Record<string, string>;
  openLabel?: string;
  /** The category tablist; the island hides it while its own toolbar is showing. */
  showTabs?: boolean;
};

const DOMAIN_LABELS: Record<string, { en: string; es: string }> = {
  household: { en: 'Household', es: 'Hogar' },
  industrial: { en: 'Industrial', es: 'Industrial' },
  medical: { en: 'Medical', es: 'Médico' },
  commercial: { en: 'Commercial', es: 'Comercial' },
  hybrid: { en: 'Hybrid', es: 'Híbrido' },
  culture: { en: 'Culture', es: 'Cultura' },
  music: { en: 'Music', es: 'Música' },
};

/**
 * The client-rendered grid: filtered results and pages after the first. The
 * first page is server-rendered by `ProjectCard.astro` — same card, kept in step.
 */
export default function ProjectGalleryGrid({
  lang = 'es',
  t,
  projects,
  activeCategory,
  setActiveCategory,
  categoryLabels: categoryLabelsProp,
  domainLabels: domainLabelsProp,
  openLabel: openLabelProp,
  showTabs = true,
}: Props) {
  const isEs = lang === 'es';

  const categoryLabels: Record<string, string> = categoryLabelsProp ?? {
    all: t?.gallery.categories.all ?? 'Todos',
    commons: (t as any)?.gallery?.categories?.commons ?? 'Commons',
    storage: t?.gallery.categories.storage ?? 'Almacenamiento',
    mechanical: t?.gallery.categories.mechanical ?? 'Mecánico',
    art: t?.gallery.categories.art ?? 'Arte y Generativo',
    tabletop: t?.gallery.categories.tabletop ?? 'Mesa de Juego',
    education: t?.gallery.categories.education ?? 'Educación',
    electronics: t?.gallery.categories.electronics ?? 'Electrónica',
  };
  const domainLabel = (domain: string) =>
    domainLabelsProp?.[domain] ?? (isEs ? DOMAIN_LABELS[domain]?.es : DOMAIN_LABELS[domain]?.en) ?? domain;
  const openLabel = openLabelProp ?? t?.gallery.openInStudio ?? 'Abrir en Studio →';

  return (
    <div>
      {showTabs && (
        <div className="flex overflow-x-auto snap-x gap-2 justify-start sm:justify-center sm:flex-wrap mb-8 pb-1" role="group" aria-label={isEs ? 'Categorías' : 'Categories'}>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={activeCategory === cat}
              onClick={() => setActiveCategory(cat)}
              className={`snap-start shrink-0 px-4 py-2.5 min-h-[44px] text-sm rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                activeCategory === cat
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {categoryLabels[cat] ?? cat}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 phone-landscape:grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {projects.map((project) => {
          const description = isEs ? project.descriptionEs ?? project.description : project.description;
          return (
            <a
              key={project.slug}
              href={`${STUDIO_URL}/project/${project.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="commons-card"
              data-slug={project.slug}
              className="group flex sm:flex-col rounded-lg border border-border bg-card overflow-hidden transition-shadow hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <div className="relative w-28 shrink-0 bg-plate overflow-hidden sm:w-full sm:aspect-video">
                <img
                  src={project.thumbnail}
                  alt={project.name}
                  className="absolute inset-0 w-full h-full object-contain"
                  loading="lazy"
                  decoding="async"
                  width="640"
                  height="360"
                />
              </div>
              <div className="min-w-0 p-3 sm:p-4">
                <h3 className="font-semibold text-sm">{project.name}</h3>
                <p className="mt-0.5 mb-2 text-xs text-muted-foreground">
                  {[project.isHyperobject && project.domain ? domainLabel(project.domain) : null, categoryLabels[project.category] ?? project.category].filter(Boolean).join(' · ')}
                </p>
                {description && <p className="text-xs text-muted-foreground mb-2 line-clamp-2">{description}</p>}
                {/* 12px call-to-action: text-primary measures 3.83:1 on the
                    card surface, under the 4.5:1 small-text floor. */}
                <span className="text-xs text-primary-readable group-hover:underline">{openLabel}</span>
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
}
