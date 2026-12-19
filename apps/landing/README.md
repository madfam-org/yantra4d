# Yantra4D — Landing

Astro marketing site for yantra4d.com, with React islands for the interactive
sections (the 3D carousel and the project gallery).

```bash
npm install
npm run dev       # Astro dev server on http://localhost:4321
npm run build     # Static build to dist/
npm run preview   # Preview the build
npm run lint      # ESLint
npm test          # Vitest
```

## `src/data/projects.ts` is GENERATED — do not edit it by hand

The gallery is driven by `src/data/projects.ts`, which is generated from the
cartridge manifests (`projects/<slug>/project.json`) by
[`scripts/dev/generate-landing-projects.mjs`](../../scripts/dev/generate-landing-projects.mjs)
and committed. Regenerate it with:

```bash
npm run gen:projects        # from apps/landing
```

Two things follow from it being generated rather than maintained:

- **It needs a complete checkout.** The generator refuses to write (exit 2) when
  any public `projects/*` submodule in `.gitmodules` has no `project.json` on
  disk, because a partial checkout is exactly how the committed list went 328
  entries against a 495-cartridge commons. Run
  `git submodule update --init projects/` first. The two `update = none`
  submodules (the client-private pair) are *expected* to be absent and
  never count as an incomplete checkout.
- **Private cartridges are excluded, on both the signals the backend uses** —
  `access_control.view == "private"` in the manifest and the `PRIVATE_PROJECTS`
  env var, the same comma-separated shape the backend Deployment sets. The
  built-in list is a floor, not a default an empty env var can clear.
  `project.unlisted` is untouched: unlisted means "not in API listings but
  reachable by URL", which is not private.

Where it is checked:

| Lane | What it does |
| :-- | :-- |
| `ci.yml` → `manifest-validation` | `--check` fails the PR when the committed file no longer matches the manifests. It is the only job whose checkout is complete enough to judge the file — the `landing` job checks out no submodules at all. |
| `deploy.yml` → `build-landing` | **Regenerates** rather than checks, so the deployed gallery is correct by construction. Fail-closed: no `--allow-partial`, so a bad checkout stops the deploy instead of publishing a truncated commons. |

The committed file is therefore a fallback for local dev and for the
submodule-less landing CI job, not the source of truth.

## Models

`public/models/` holds the 3D models the page streams: one meshopt-compressed
`<slug>.lod1.glb` per cartridge, a `<slug>.lod0.glb` for every cartridge that lod1 decimates,
`<slug>.<animation>.<index>.glb` keyframes, and `manifest.json` (v2) listing
them with their byte and triangle counts. They are produced by
[`scripts/dev/optimize-commons-models.mjs`](../../scripts/dev/optimize-commons-models.mjs)
from raw renders and committed; the per-file budgets are the `meshes` block of
`perf-budgets.json`.

```bash
npm run models:optimize -- --strict --clean --lod0 all    # from apps/landing, over public/models/raw/
npm run models:optimize -- --check                        # drift lane: exit 3 when the committed files are stale
```

The raw renders come from `.github/workflows/prerender-commons.yml`, which
renders every public cartridge through a local API on the runner (never
production) and opens a PR with the refreshed models on request. Everything —
the mesh pipeline, the manifest contract the reader depends on, how to run both
halves locally — is in
[`docs/guides/landing-models-pipeline.md`](../../docs/guides/landing-models-pipeline.md).

## Device tiers, budgets, and the data the page binds

The landing renders one of three experiences, decided **before first paint**:

| Tier | Who gets it | What ships |
|---|---|---|
| `still` | no WebGL2 / software renderer, `prefers-reduced-motion`, Save-Data, crawlers, very small devices, no-JS | posters + HTML; **zero 3D bytes** |
| `lite` | phones, few cores, little memory | one light 3D scene, DPR 1 |
| `full` | everything else (unknown signals never demote) | the 3D stage |

- The decision is the ecosystem's shared `@madfam/scene-tier` (solarpunk-foundry
  `packages/scene-tier`, which began here as `tier-core.js`), vendored unedited in
  `src/vendor/scene-tier/` with a `SOURCE.json` of hashes. Re-run the foundry's
  `scripts/vendor-scene-tier.sh` to update it; never edit the copy.
- Its pure classifier is evaluated **twice on purpose**: as a module (islands, tests) and
  inline in `<head>` (`buildSceneTierBootstrap({ storageKey })`, injected by
  `BaseLayout.astro`). `src/lib/tier.test.ts` pins both evaluations to the same table and
  fails when a vendored file no longer matches its hash.
- `src/lib/tier.ts` is the landing's binding: it settles the tier right before any 3D could
  load (WebGL probe with `failIfMajorPerformanceCaveat`; it can only demote) and stores a
  measured or chosen tier in `localStorage['y4d.landing_tier.v1']`. A measurement holds the
  device's capability only; reduced motion, reduced data and crawler status are read live on
  every load. `?tier=still|lite|full` overrides for QA and is never stored. Islands hear a
  change as `madfam:scene-tier-change` (`TIER_CHANGE_EVENT`). `TierToggle.astro` is the
  visible "Lite mode" control.
- `<html data-tier="still">` is the markup default, so no JavaScript means no 3D.

**Budgets** live in `perf-budgets.json` — the one source the CI bundle step, Lighthouse CI,
the Playwright suite and the mesh pipeline read. Vendor chunks are named in
`astro.config.mjs` (`vendor-react`, shared; `vendor-three`, dynamic) so they can be measured.

**Data the page binds but does not own** is committed under `src/data/snapshots/` and read
at build time — the build never calls a network:

```bash
node scripts/dev/generate-landing-projects.mjs --refresh-snapshots   # api.yantra4d.com graph/families + fashioncabi.net catalog
```

`fc-consumers.json` (the FC→Y4D hardware-bridge back-edge) is vendored by hand from the
fashion-cabinet repository; its `_comment` says how. The generator turns the snapshots into
extra `COMMONS_STATS` figures (`softCartridges`, `crossLinks`, …) and `apps/api/tiers.json`
into `TIER_FACTS`; a missing snapshot yields `null` and the component hides that card.

**No figure is typed into copy.** `src/test/locale-figures.test.ts` fails when a locale
string carries a digit that is neither a `{placeholder}` bound to generated data nor an
entry in `src/locales/figure-allowlist.json` with a written reason (standards, dimensions,
file formats). Counts, prices and percentages about the product belong in generated data.

**The gallery** is server-rendered first (`ProjectGallery.astro` + `ProjectCard.astro`, 24
cards). `CommonsGallery.tsx` (client:visible) fetches `/data/<lang>/commons.json` only on the
first search, filter or "show more", and lazy-imports `ProjectCarousel3D` only on tier ≥ lite.
`src/lib/models-manifest.ts` reads `public/models/manifest.json` in its v1 and v2 shapes.

## Quality gates

Phase 1 of the landing revamp is a set of gates, not a feature: three
independent measurements of the built site, every threshold read from
**[`perf-budgets.json`](./perf-budgets.json)** — the one source of truth. A
budget is changed there and nowhere else; the gates cannot disagree with each
other. They fail against today's gallery by design (the initial JavaScript is
roughly nine times its budget); Phase 2 is the gallery that fits them.

| Gate | Command (from `apps/landing`) | What it measures | Reads from `perf-budgets.json` |
| :-- | :-- | :-- | :-- |
| Bundle budget | `npm run build && npm run budget` | Brotli (and gzip) transfer size of every `dist/_astro/*.js`. `initial` = every script the two entry pages request at load — `<script src>`, `<link rel="modulepreload">`, each island's `component-url`/`renderer-url` — plus their **static** import closure; a dynamic `import()` is not an edge. The 3D chunk (`vendor-three.*`) and the post-processing chunk are checked by name; a 3D chunk that is statically reachable counts as initial and is called out with a warning naming its importers. | `transfer.initialJsBytes`, `transfer.threeChunkBytes`, `transfer.postprocessingChunkBytes` |
| Playwright | `npm run build && npm run test:e2e` | In a real Chromium, against `astro preview` of the same dist: the tier contract (`tier.spec.ts`), transfer and runtime budgets (`budget.spec.ts`), axe (`a11y.spec.ts`), still/full parity (`parity.spec.ts`). Three profiles: `desktop-full` (`?tier=full`), `mobile-lite` (Pixel 5, `?tier=lite`), `still` (reduced motion, no override — the page must reach `still` on its own signals). | `transfer.*`, `runtime.maxWebglContexts`, `runtime.maxLongTaskMs` |
| Lighthouse CI | `npm run build && npm run lhci` | Mobile Lighthouse, five runs per URL (`/index.html?tier=full`, `/index.html`, `/en/index.html?tier=full`): the four category scores and the timing budgets (LCP, TBT, CLS) generated from the budgets file at load time (`lighthouserc.cjs`). Performance, LCP and TBT are asserted on the best run — runner contention can only inflate them, and a real regression moves every run; the other categories and CLS on the median run. Bytes are not asserted here — the bundle step and Playwright measure them exactly. CPU throttling is calibrated to the host first (below). | `lighthouse.*`, `vitals.lcpMs.mobile`, `vitals.tbtMs`, `vitals.cls` |

In CI (`ci.yml` → `landing`) all three run after the build, each one even when
an earlier gate has failed, and the Playwright report and `.lighthouseci/`
are uploaded as artifacts when the job is red.

### Running them locally

```bash
npm run build                 # the gates measure dist/, never the dev server
npm run budget                # exit 1 on a breach; --json out.json, --baseline prev.json for deltas
npm run test:e2e              # starts `astro preview` on 127.0.0.1:4321, or reuses one already running
npx playwright test --project=still e2e/tier.spec.ts   # one profile, one spec
npx playwright show-report    # the HTML report of the last run
npm run lhci                  # writes .lighthouseci/*.html|json; open the .html for the waterfall
```

`npm run lhci` measures the machine first. Lighthouse's default 4× CPU
throttle is written for a high-end desktop (BenchmarkIndex 1500–2000); the CI
pod measured 937–1782 within a single job and total-blocking-time tracked it
run by run for the same build. `scripts/ci/landing-lighthouse-cpu.mjs` runs
Lighthouse's own BenchmarkIndex in the Playwright Chromium, takes the median
of three samples and sets `LH_CPU_MULTIPLIER = 4 × index / 1750`, one decimal,
between 1 and Lighthouse's own 4× — the pod at ~1300 audits at ~3×, anything at
or above the reference host at the standard 4×. The budgets are written
against that standard emulation, and above 4× the linear model overshoots
(a pod at 2650 throttled to 6.1× read 734 ms of TBT for a build that reads
under 200 at 4×), so the gate relaxes on slow hosts and never tightens. The line it prints is in the job log and summary;
`LH_CPU_MULTIPLIER=4 npm run lhci` pins Lighthouse's default instead.

Lighthouse launches its own Chrome. `lighthouserc.cjs` points it at the
Chromium that Playwright installed (`npx playwright install chromium`) when
`CHROME_PATH` is unset; set it explicitly to measure with another build:

```bash
export CHROME_PATH="$(node -e "console.log(require('@playwright/test').chromium.executablePath())")"
```

Playwright starts the preview itself, through `e2e/preview-server.mjs` —
Astro's preview via its JS API, because the Astro 7 CLI daemonises
`astro preview` under an agent shell (Claude Code, Cursor, …) and a daemon is
not a process Playwright's `webServer` can own. It reuses whatever already
answers on the port; if you started `npm run preview` by hand, `astro preview
status` / `astro preview stop` manage that one. Every 3D profile pins `?tier=`
on purpose: headless Chrome is classified `still` by user agent, and the WebGL
probe would demote it again on software rendering.

### Reading a failure

- **Bundle budget** prints a markdown table (file, gzip, brotli, class, note),
  then the three budgets with headroom, then one `::error::` line per breach.
  A `::warning::` (and a `note` in the table) naming the importers of the 3D
  chunk means some load-time script imports it statically, so its bytes count
  as initial — the fix is a dynamic `import()`, not a bigger budget. The same
  table is appended to the GitHub step summary.
- **Playwright** puts the evidence in the assertion message: the transfer
  tests list every offending request with its encoded size (the preview server
  speaks gzip, so figures run ~10 % above the brotli budgets — the strict
  side); the long-task test lists every long task with its start time; the axe
  test lists rule, impact, help URL and the first node targets, and attaches
  minor/moderate findings as annotations instead of failing on them; the
  parity test diffs the h1/h2 text and the digits found in `#hyper-commons`
  and `#cdg-section`. A `scrollThrough: footer not reached` error means the
  page's main thread was too busy to reach the footer in 150 s — a finding in
  itself (a phone viewport of today's un-paged gallery is a 177,000 px page).
- **Lighthouse CI** prints one block per failed assertion (URL, audit id,
  expected vs. actual). `resource-summary:script:size` is the load-time script
  transfer, `largest-contentful-paint` / `total-blocking-time` /
  `cumulative-layout-shift` are the vitals in the budgets file; the category
  scores are the `lighthouse` block. Open the matching `.html` in
  `.lighthouseci/` for the audit details.

## Crawl files

`/robots.txt` and `/sitemap.xml` are built by `src/pages/robots.txt.ts` and
`src/pages/sitemap.xml.ts` from the page list in `src/lib/crawl.ts`;
`/llms.txt` is the static `public/llms.txt`. The sitemap lists only this host's
own pages (the hyperobject configurators live on app.yantra4d.com).
`src/lib/crawl.test.ts` fails when a page is added under `src/pages/` without
updating that list. `nginx.conf` serves `.txt`/`.xml` as files and answers a
missing one with 404 instead of the SPA's `index.html`. llms.txt links the
pricing section and never states prices.

## License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPLv3)**. See the [LICENSE](../../LICENSE) file for more details.
