# Yantra4D Agent Operating Guide

> Last Updated: 2026-11-26

> [!IMPORTANT]
> MADFAM-ENCLII-FIRST-LEGACY-RAW v1: This document contains legacy raw infrastructure command examples.
> Routine production operations must use Enclii web, API, or CLI. Treat raw
> `kubectl`, `helm`, SSH, provider CLI/API, `docker exec`, and direct container
> access as platform bootstrap or documented break-glass only, and record any
> missing Enclii adapter gap.


<!-- MADFAM-AGENTS-CANONICAL v1 -->

This is the canonical instruction file for Claude, Codex, and any other LLM
agent working in this repository. `CLAUDE.md` is kept only as a compatibility
redirect and should not become the source of truth again.

## Required operating doctrine

- Read this file before making repo changes.
- Prefer existing repo conventions, scripts, and docs over introducing new
  patterns.
- Preserve user work and never revert unrelated changes.
- Treat production operations as Enclii-first: use Enclii web, API, or CLI for
  provisioning, deployment, observability, domains, secrets, provider
  operations, scaling, rollback, and remediation.
- Use direct `kubectl`, `helm`, SSH, provider CLIs/APIs, `docker exec`, or
  direct container access only for platform bootstrap or documented break-glass
  emergencies when Enclii is unavailable or lacks an implemented adapter.
- Record any missing Enclii adapter gap instead of normalizing raw production
  access in docs or runbooks.

## Repo entrypoints

- `README.md`
- `ECOSYSTEM.md`
- `docs/`
- `infra/`
- `.github/workflows/`

## LLM context files

- `llms.txt` is the compact context index.
- `llms-full.txt` is the durable full-context map and operating contract.
- `AGENTS.md` is canonical for agent instructions.
- `CLAUDE.md` redirects here for Claude compatibility.

## Maintenance

Regenerate or repair these files with
`internal-devops/scripts/sync-agent-docs.py` from the labspace ecosystem.

## Commercial pipeline state (2026-11-26)

What is true for Yantra4D at each stage of MADFAM's commercial pipeline, read
on `main` and against the public hosts on 2026-11-26:

- **Discovery.** `yantra4d.com` serves `robots.txt`, `sitemap.xml` (8 URLs)
  and `llms.txt`. No visitor analytics loads on it.
- **Conversion.** Dhanam's catalogue sells two Yantra4D tiers, Pro and
  Studio; the landing's pricing section reads the price from that catalogue
  (`apps/landing/src/components/Pricing.astro`) and links to Dhanam's hosted
  checkout with the plan ids in the
  [billing contract](docs/integrations/billing-entitlement-contract.md#2-checkout-url-contract-implemented-in-yantra4d-today).
  Self-serve payment is not yet enabled: the checkout link opens the MADFAM
  booking page.
- **Fulfillment.** Gating reads the `yantra4d_tier` claim; Studio maps to the
  `premium` tier ([docs/AUTH.md](docs/AUTH.md)). The billing-to-identity
  update after a purchase is not retried on failure and has not been observed
  end to end (see "Billing" under Tiered Access Control below).
- **Customer success.** No feedback, NPS or PMF capture is integrated (see
  "Pricing & PMF Anchoring" below).
- **Virality and expansion.** No ecosystem bundle or multi-product plan is
  sold; `premium` is the Studio tier plus staff and operator grants.

Cross-repo source: the
[2026-11-26 business pipeline audit](https://github.com/madfam-org/internal-devops/blob/main/audits/2026-11-26-business-pipeline/README.md)
in `internal-devops` (private). Boundary: [docs/PUBLIC_REPO_BOUNDARY.md](docs/PUBLIC_REPO_BOUNDARY.md).

---

## Legacy CLAUDE.md guidance imported on 2026-05-13

<!-- BEGIN LEGACY_CLAUDE_IMPORT -->

# Yantra4D — Parametric 3D Print Design Platform

Multi-project manifest-driven Flask + React/Vite platform for parametric OpenSCAD models with 3D preview (wireframe/bounding-box), evolving into a **Hyperobjects Commons**.

> **For human developers**: See [`docs/guides/developer-onboarding.md`](docs/guides/developer-onboarding.md) for a concise quickstart guide.

## Pricing & PMF Anchoring

- **Pricing source-of-truth**: `internal-devops/decisions/2026-04-25-tulana-ecosystem-pricing.md`. Yantra4D tiers (Tulana v0.1 recommended, MXN/mo): Creator $0 / Pro 599 / Studio 2,999. Confidence: low — needs validation with real users.
- **PMF measurement**: planned per RFC 0013 (NPS + Sean Ellis + retention via `@madfam/pmf-widget` → Tulana `/v1/pmf/*`). As of 2026-11-26 no widget is integrated in this repo and no NPS or feedback is captured.

## Architecture

```
projects/
  {slug}/project.json  (manifest — single source of truth per project)
  {slug}/*.scad        (OpenSCAD geometry)
  {slug}/exports/      (reference STL exports)
       |
       |---> apps/api/      (Flask API; four render kernels)
       |        |-- routes/  render, verify, health, manifest, config, projects, onboard, editor, git_ops, github, ai, admin, download, bom, datasheet, analytics, user, cotiza_webhook, forgesight_webhook
       |        |-- services/  render_orchestrator, render_cache, render_gc, openscad, cadquery, implicit, graph_engine, scad_analyzer, manifest_generator, ai_provider, ai_configurator, ai_code_editor, ai_session, git_operations, github_import, github_token, tier_service, user_service, mqtt_telemetry, format_converter
       |        |-- models/  analytics, user (User + UserProject)
       |        \-- middleware/  auth (JWT + tier gating + user upsert)
       |
       |---> apps/studio/   (React 19 + Vite + Three.js + Shadcn UI)
       |        |-- contexts/  auth, project, system
       |        |-- hooks/     ai, editor, project, render, system
       |        |-- components/  Controls, Viewer, ProjectSelector, OnboardingWizard, ScadEditor, GitPanel, AiChatPanel, ForkDialog, BomPanel
       |        |-- lib/graph/   graphDocument (client model for .graph.json cartridges)
       |        \-- services/  renderService, verifyService, openscad-worker (WASM)
       |
       |---> apps/landing/  (Astro + React islands -- marketing site)
       |        |-- src/components/  Header, Hero, FeaturesGrid, ProjectGallery, ProjectCarousel3D, ProjectGalleryGrid
       |        \-- public/  static assets
       |
       \---> apps/admin/   (React + Vite + Shadcn UI -- admin dashboard)
                \-- src/  project management, flags, analytics

projects/              ONE git submodule -- madfam-org/solid-hyperobjects
  <slug>/              every published cartridge, at the commons repo's ROOT

private-projects/      the client-private cartridges, their own root
  <slug>/              (two git submodules -- `update = none`, access-controlled)

user-projects/         user-authored cartridges: forks, imports, onboarding
  <slug>/              (gitignored; a persistent volume in a container --
                        docs/operations/user-projects-storage.md)

libs/
  BOSL2/               (git submodule -- BSD-2 -- attachments, rounding, math)
  NopSCADlib/          (git submodule -- GPL-3 -- real-world hardware models)
  Round-Anything/      (git submodule -- MIT -- coordinate-based filleting)

packages/
  schemas/             (JSON Schema for project manifests)
  tokens/              (shared CSS custom properties -- colors, spacing)
```

### Working copies: the commons submodule (RFC 0038 P2)

`projects/` is not this repo's content. It is a pin at
`madfam-org/solid-hyperobjects`, and the rules follow from that:

- **Never author a cartridge here.** A change under `projects/<slug>/` only
  dirties the submodule; it is not committed by this repo and is lost the next
  time the pin moves. Contributions go to `solid-hyperobjects` as PRs, and the
  pin follows (`.github/workflows/bump-commons-pin.yml`, weekly, or by hand --
  see CONTRIBUTING.md).
- **Never `--checkout` the private mounts.** `private-projects/*` are
  `update = none` precisely so a public clone skips them; `--checkout`
  overrides that and tries to clone repos a contributor cannot read.
- **Regenerate after moving the pin.** The fallback manifest, commons catalog,
  COMMONS.md, mating candidates, the value-extraction table and the landing
  gallery are all derived from the cartridge manifests, and their `--check`
  gates are fail-closed in CI.
- **Three cartridge roots resolve.** `Config.PROJECTS_DIR` +
  `Config.PRIVATE_PROJECTS_DIR` + `Config.USER_PROJECTS_DIR`, searched in that
  order by `utils/project_resolver`. The first two are curated and treated as
  read-only; every new cartridge (fork, GitHub import, onboarding, AI
  synthesis) is written into the user root (`project_write_root()`), and a new
  slug must be free in every root (`slug_in_use()`). The user root is never on
  `OPENSCADPATH` or the CadQuery `PYTHONPATH` (`curated_project_roots()`).
  Operator note: `docs/operations/user-projects-storage.md`.

**Domains**: `yantra4d.com` (landing), `app.yantra4d.com` (studio), `api.yantra4d.com` (api), `admin.yantra4d.com` (admin)

## Critical File Map

| Path | Purpose | Modify? |
|------|---------|---------|
| `projects/{slug}/project.json` | Project manifest -- modes, parts, parameters, estimates | **YES** |
| `projects/{slug}/*.scad` | OpenSCAD geometry source files | YES |
| `apps/api/app.py` | Flask entry point, CORS, static serving | RARELY |
| `apps/api/extensions.py` | Flask extensions (rate limiter, SQLAlchemy, Migrate) | RARELY |
| `apps/api/routes/engine/render.py` | Render endpoints (thin route layer -- delegates to orchestrator) | RARELY |
| `apps/api/services/engine/render_orchestrator.py` | Render orchestration: engine selection, caching, format conversion | RARELY |
| `apps/api/services/engine/render_gc.py` | Background render artifact garbage collection (24h TTL) | RARELY |
| `apps/api/routes/verify.py` | STL verification endpoint | RARELY |
| `apps/studio/src/App.tsx` | Main shell, state management | RARELY |
| `apps/studio/src/components/controls/Controls.tsx` | Data-driven param controls (reads manifest) | RARELY |
| `apps/studio/src/components/viewer/Viewer.tsx` | Three.js 3D STL viewer | RARELY |
| `apps/studio/src/contexts/project/ManifestProvider.tsx` | Fetches & provides manifest to app | RARELY |
| `apps/api/routes/projects.py` | Multi-project listing API | RARELY |
| `apps/api/routes/onboard.py` | Project onboarding API | RARELY |
| `apps/api/services/scad_analyzer.py` | SCAD file analysis engine | RARELY |
| `apps/api/services/manifest_generator.py` | Manifest scaffolding from SCAD analysis | RARELY |
| `apps/studio/src/components/project/ProjectSelector.tsx` | Project switcher dropdown | RARELY |
| `apps/studio/src/components/onboarding/OnboardingWizard.tsx` | Web-based project onboarding wizard | RARELY |
| `apps/studio/src/components/export/ExportPanel.tsx` | Accordion-based export hub: geometry, images, documents, print estimate, share & archive | RARELY |
| `apps/studio/src/components/export/PrintEstimateOverlay.tsx` | Print time/filament/cost overlay | RARELY |
| `apps/studio/src/hooks/project/useShareableUrl.js` | Shareable URL generation (base64url params) | RARELY |
| `apps/studio/src/hooks/editor/useUndoRedo.js` | Parameter undo/redo history stack | RARELY |
| `apps/studio/src/lib/printEstimator.js` | Print estimation from STL geometry volume | RARELY |
| `apps/landing/src/pages/index.astro` | Landing page (composes all sections) | RARELY |
| `packages/tokens/colors.css` | Shared CSS custom properties (both apps import) | RARELY |
| `docs/strategy/competitive-landscape.md` | Competitive research & feature roadmap | YES |
| `libs/*` | Global OpenSCAD libraries (git submodules) | **NEVER** |
| `projects/*` | The public commons -- ONE submodule, `madfam-org/solid-hyperobjects`. Cartridge changes are PRs against THAT repo, never edits here; an edit here only dirties the submodule and is lost on the next pin bump | **NEVER** |
| `private-projects/*` | Client-private cartridge submodules (`update = none`) -- same rule, and a normal contributor cannot read them | **NEVER** |
| `apps/studio/src/components/ui/*` | Shadcn primitives | **NEVER** |
| `scripts/cli/yantra4d-init` | CLI tool for onboarding external SCAD projects | RARELY |
| `scripts/prerender-carousel.sh` | Pre-render GLB models for landing carousel + auto-generate `manifest.json` | RARELY |
| `scripts/qa/i18n_audit.py` | i18n key parity + `[UNTRANSLATED]` marker gate + hardcoded string scanner | RARELY |
| `scripts/qa/value_extraction_audit.py` | Recomputes every ratio in `docs/strategy/VALUE-EXTRACTION-AUDIT.md` from the manifests + commons catalog. `--check` (CI, `manifest-validation`) fails on drift, `--write` refreshes the generated table, `--cohorts` splits audit-era vs added-since. Needs the `projects` commons submodule checked out or it aborts | RARELY |
| `docs/strategy/VALUE-EXTRACTION-AUDIT.md` | The audit itself; the ratio table between the `VALUE_EXTRACTION_TABLE` markers is generated -- refresh with the script above (`--write`), never by hand | RARELY |
| `scripts/qa/refresh_fc_consumers.py` | Vendors and checks the Fashion Cabinet consumers back-edge; `--check` fails CI when a parameter rename breaks a garment | RARELY |
| `docs/interfaces/fashion-cabinet-consumers.snapshot.json` | Vendored, commit-pinned copy of Fashion Cabinet's published `yantra4d-consumers.json` -- refresh with the script above, never by hand | **NEVER** |
| `packages/schemas/project-manifest.schema.json` | JSON Schema for project.json | RARELY |
| `apps/api/tests/scripts/verify_design.py` | STL quality checker script | RARELY |
| `apps/api/pyproject.toml` | pytest + coverage config | RARELY |
| `apps/api/tiers.json` | Tier definitions (renders, exports, features per tier) | RARELY |
| `apps/api/middleware/auth.py` | JWT auth + tier gating + post-auth user upsert middleware | RARELY |
| `apps/api/routes/ai.py` | AI chat SSE endpoints (session, chat-stream) | RARELY |
| `apps/api/routes/github.py` | GitHub validate, import, sync endpoints | RARELY |
| `apps/api/routes/git_ops.py` | Git status, diff, log, commit, push, pull, connect-remote | RARELY |
| `apps/api/routes/engine/analysis.py` | Geometry analysis endpoints (wall thickness, overhang angles) | RARELY |
| `apps/api/services/geometry/thickness_analyzer.py` | trimesh-based wall thickness computation | RARELY |
| `apps/api/services/geometry/overhang_analyzer.py` | trimesh-based overhang angle computation | RARELY |
| `apps/api/routes/editor.py` | SCAD file CRUD (list/read/write/create/delete) | RARELY |
| `apps/api/routes/admin.py` | Admin project listing and detail endpoints | RARELY |
| `apps/api/routes/download.py` | STL and SCAD file download endpoints | RARELY |
| `apps/api/routes/bom.py` | Bill of materials API (JSON/CSV) | RARELY |
| `apps/api/routes/datasheet.py` | Project datasheet generation (PDF/HTML) | RARELY |
| `apps/api/routes/analytics.py` | Usage analytics tracking and summaries | RARELY |
| `apps/api/routes/users/user.py` | User tier info, /api/me (returns user + projects), preferences | RARELY |
| `apps/api/models/user.py` | User + UserProject SQLAlchemy models (persistent user storage) | RARELY |
| `apps/api/services/core/user_service.py` | User upsert from JWT claims, project associations | RARELY |
| `apps/api/routes/integrations/cotiza_webhook.py` | Cotiza (digifab-quoting) webhook receiver -- quote lifecycle events | RARELY |
| `apps/api/routes/integrations/forgesight_webhook.py` | Forgesight webhook receiver -- price.updated cache invalidation | RARELY |
| `apps/api/migrations/versions/002_add_users_and_user_projects.py` | Alembic migration for users + user_projects tables | **NEVER** |
| `apps/api/services/ai_configurator.py` | NL -> parameter change mapping | RARELY |
| `apps/api/services/ai_code_editor.py` | NL -> SCAD code edit mapping | RARELY |
| `apps/api/services/github_import.py` | GitHub repo clone and project creation | RARELY |
| `apps/api/services/tier_service.py` | Tier lookup and feature gating | RARELY |
| `apps/api/services/engine/commons_render_quota.py` | Free-tier quota for re-rendering Commons cartridges with CadQuery/graph, plus its burst bounds | RARELY |
| `apps/studio/src/lib/billing.ts` | Dhanam checkout URL generation for tier upgrades | RARELY |
| `apps/studio/src/components/ui/UpgradeModal.tsx` | Tier upgrade modal (links to Dhanam checkout) | RARELY |
| `apps/studio/src/contexts/auth/AuthProvider.tsx` | JWT auth context + login/logout | RARELY |
| `apps/studio/src/contexts/auth/TierProvider.tsx` | User tier context + feature flags | RARELY |
| `apps/studio/src/components/ai/AiChatPanel.tsx` | AI chat UI (configurator + code-editor modes) | RARELY |
| `apps/studio/src/components/editor/GitPanel.tsx` | Git status, diff, commit, push/pull, version history UI | RARELY |
| `apps/studio/src/components/viewer/ModelOrigin.tsx` | Stands the axes and the floor at the model's low corner, so every model shows at positive x, y and z | RARELY |
| `apps/studio/src/components/viewer/ClippingPlane.tsx` | Cross-section clipping plane overlay | RARELY |
| `apps/studio/src/components/viewer/MeasureTool.tsx` | Point-to-point raycaster measurement | RARELY |
| `apps/studio/src/components/viewer/ThicknessOverlay.tsx` | Wall thickness heatmap point cloud | RARELY |
| `apps/studio/src/components/viewer/OverhangOverlay.tsx` | Overhang angle colored point cloud | RARELY |
| `apps/studio/src/components/studio/ModelInfoPanel.tsx` | Model geometry stats (dimensions, volume, triangles) | RARELY |
| `apps/studio/src/components/studio/ShortcutHelpDialog.tsx` | Keyboard shortcut help overlay (? key) | RARELY |
| `apps/studio/src/hooks/system/useUnitSystem.js` | mm<->inches display conversion hook | RARELY |
| `apps/studio/src/components/editor/VersionHistory.tsx` | Git commit history browser | RARELY |
| `apps/studio/src/components/editor/ScadEditor.tsx` | Monaco-based SCAD code editor | RARELY |
| `apps/studio/src/components/project/ForkDialog.tsx` | Fork-to-edit modal for built-in projects | RARELY |
| `audit/*.png` | Browser audit screenshots (mobile, tablet, landscape, desktop) | **NEVER** |
| `docs/audits/*.md` | Internal audits (codebase, usability, deployment) | YES |
| `llms.txt` | LLM-optimized project overview (llmstxt.org spec) | RARELY |
| `llms-full.txt` | Comprehensive LLM context (all docs inlined) | RARELY |
| `docs/*.md` | Deep-dive documentation | YES |

## Core Pattern: Manifest-Driven Design

`projects/{slug}/project.json` controls **everything**: modes, parts, parameters, UI controls, colors, estimates, and optional `hyperobject` metadata (CDG interfaces, domain, material awareness, societal benefit). To add features, **edit the manifest first** -- the UI and backend read it dynamically.

**Rule**: Most new parameters or modes require **zero code changes** -- only manifest edits.

**Fallback**: The studio embeds a fallback manifest (`src/config/fallback-manifest.json`) for offline/WASM-only mode. Keep it in sync after manifest changes.

## Common Workflows

### Multi-project setup
1. Projects live in `projects/` -- each subdirectory with a `project.json` is auto-discovered
2. Set `PROJECTS_DIR` env var to override (default: `projects/` at repo root)
3. Without `PROJECTS_DIR` or `projects/`, falls back to single-project via `SCAD_DIR`

### Onboard an external SCAD project
```bash
tools/yantra4d-init ./path/to/scad-dir --slug my-project --install
```
Or use the web UI: upload `.scad` files -> review analysis -> edit manifest -> save.

### Add a parameter
1. Add entry to `projects/{slug}/project.json` -> `parameters[]` (set name, type, default, min/max, modes)
2. Use `$name` in relevant `.scad` files
3. Update `fallback-manifest.json` if deploying to Pages

### Add a mode
1. Add entry to `projects/{slug}/project.json` -> `modes[]` (set slug, scad_file, parts, estimate)
2. Optionally add `part_quantities` map to the mode (maps part ID -> quantity formula or constant; formulas can reference parameter IDs; parts not listed default to qty 1)
3. Create the `.scad` file in `projects/{slug}/`
4. Update `fallback-manifest.json`

### Classify a project as a Hyperobject
1. Add a TOP-LEVEL `hyperobject` block to `projects/{slug}/project.json` with `domain`, `cdg_interfaces[]`, `material_awareness`, `societal_benefit`, `commons_license`. That block is now a validated property of the manifest schema rather than an unread sibling of `properties`, so a typo in either vocabulary below fails `validate_manifests.py`
2. `domain` is one of household/industrial/medical/commercial/infrastructure/agriculture/construction/energy/wearable/consumer-electronics/soft-robotics/music/hybrid (`consumer`, `electronics` and `play` are legacy one-offs kept for the cartridges that predate the canonical names — do not file new work under them)
3. Each `cdg_interfaces` entry declares: `id`, `label`, `geometry_type` (grid/rail/thread/socket/pocket/snap/bolt_pattern/profile/spline/surface/flange/boss/threaded_socket/seal/hinge/screen/port/engraving/polyhedron/fem_mesh/custom), `standard`, and `parameters[]` (referencing manifest param IDs)
4. Add `hyperobject` and `commons` to `project.tags`
5. Update `projects/{slug}/docs/README.md` with a Hyperobject Profile section
6. See `projects/microscope-slide-holder/project.json` for the reference implementation

### Add a new SCAD project
1. Create `projects/{slug}/project.json` following the manifest schema (see `docs/reference/manifest.md`)
2. Add `.scad` files to `projects/{slug}/`

### Run tests
```bash
# Studio (frontend)
cd apps/studio && npm test              # single run
cd apps/studio && npm run test:watch     # watch mode
cd apps/studio && npm run test:coverage  # with coverage thresholds

# Landing
cd apps/landing && npm run build         # static build check

# Backend
cd apps/api && pytest                 # all backend tests
cd apps/api && pytest --cov           # with coverage report

# QA lanes (repo root, stdlib only unless noted). All need the commons
# submodule: `git submodule update --init projects` (RFC 0038 P2 -- the whole
# public commons is ONE submodule, madfam-org/solid-hyperobjects; the two
# client-private cartridges mount at private-projects/ and are `update = none`,
# so never add --checkout, which overrides that)
python3 scripts/qa/validate_manifests.py            # every manifest schema-validates; an EMPTY `projects` submodule is a failure, not a skip (blocking in CI: manifest-validation)
node   scripts/dev/generate-landing-projects.mjs --check  # apps/landing/src/data/projects.ts still matches the manifests (blocking in CI: manifest-validation)
python3 scripts/qa/value_extraction_audit.py --check # VALUE-EXTRACTION-AUDIT.md table still matches the commons (blocking in CI: manifest-validation)
python3 scripts/qa/refresh_fc_consumers.py --check  # Fashion Cabinet back-edge resolves against our manifests (blocking in CI: manifest-validation)
python3 scripts/qa/derive_mating_candidates.py --check    # docs/interfaces/mating-candidates.json still derives from the declared interfaces (blocking in CI: manifest-sync)
python3 scripts/qa/i18n_audit.py                    # locale key parity (hard) + zero [UNTRANSLATED] markers (hard) + hardcoded-string ratchet (blocking in CI: i18n-audit)
python3 -m pytest scripts/tests -q                  # tests for the scripts/qa lanes (blocking in CI: manifest-validation -- but two modules SKIP there for want of deps and are run again where the deps exist: test_check_openapi.py in openapi-validation, test_verify_parity.py in backend)
./scripts/ci/tests/test_last_successful_deploy_sha.sh     # the deploy change-detection base resolver (blocking in CI: ci-scripts)
./scripts/ci/tests/test_registry_login.sh                # the deploy registry-login retry loop (blocking in CI: ci-scripts)
```

### Local dev
```bash
./scripts/dev.sh          # start backend + studio + landing
./scripts/dev-stop.sh     # stop all dev servers
```

### Docker
```bash
docker compose up --build   # start (backend + studio + landing)
docker compose down         # stop
```

### Verify design
POST `/api/verify` with `{mode}` -- runs `apps/api/tests/scripts/verify_design.py` on rendered STLs.

## API Quick Reference

| Method | Endpoint | Payload | Use Case |
|--------|----------|---------|----------|
| GET | `/api/health` | -- | Health check, OpenSCAD availability |
| GET | `/api/config` | -- | Legacy config (delegates to manifest) |
| GET | `/api/manifest` | -- | Fetch manifest (default project) |
| GET | `/api/projects` | -- | List all projects (append `?stats=1` for analytics) |
| GET | `/api/projects/<slug>/manifest` | -- | Fetch manifest for specific project |
| POST | `/api/projects/<slug>/fork` | -- | Fork project to editable copy (pro+) |
| POST | `/api/projects/analyze` | multipart `.scad` files | Analyze SCAD files, return draft manifest |
| POST | `/api/projects/create` | multipart manifest + files | Create new project in USER_PROJECTS_DIR |
| POST | `/api/estimate` | `{mode, parameters, project?}` | Estimate render time |
| POST | `/api/render` | `{mode, parameters, parts, export_format?, project?}` | Synchronous render (format validated per engine; STL auto-converts to GLB) |
| POST | `/api/render-stream` | `{mode, parameters, parts, export_format?, project?}` | SSE streaming render |
| POST | `/api/render-cancel` | `{request_id}` or `{job_ids:[...]}` (or `{all:true}`, admin) | Cancel the caller's own render. A target is required -- no body is a 400 `cancel_target_required`. Ids come from the `job` SSE event on `/api/render-stream`. See `docs/AUTH.md` (Cancelling a render) |
| POST | `/api/verify` | `{mode, project?}` | Run STL quality checks |
| GET | `/api/projects/<slug>/files` | -- | List SCAD files in project (pro+) |
| GET | `/api/projects/<slug>/files/<path>` | -- | Read SCAD file content (pro+) |
| PUT | `/api/projects/<slug>/files/<path>` | `{content}` | Write SCAD file (pro+) |
| DELETE | `/api/projects/<slug>/files/<path>` | -- | Delete SCAD file (pro+) |
| PUT | `/api/projects/<slug>/manifest/bindings` | `{bindings: {param_id: "node.param" \| ["node.param", ...] \| null}}` | Set/clear graph `binding` on existing manifest parameters. **Fork only**: a commons cartridge gets 403 `read_only_cartridge` (guard), an imported repo 403 `not_a_fork`; validated against every graph source; atomic write (pro+) |
| GET | `/api/projects/<slug>/git/status` | -- | Git working tree status (pro+) |
| GET | `/api/projects/<slug>/git/diff` | -- | Unified diff (pro+) |
| GET | `/api/projects/<slug>/git/log` | `?limit=20` | Recent commit history (pro+) |
| POST | `/api/projects/<slug>/git/commit` | `{message, files?}` | Stage and commit (pro+) |
| POST | `/api/projects/<slug>/git/push` | -- | Push to origin (pro+) |
| POST | `/api/projects/<slug>/git/pull` | -- | Pull from origin (pro+) |
| POST | `/api/projects/<slug>/git/connect-remote` | `{url}` | Set GitHub remote (pro+) |
| POST | `/api/github/validate` | `{url}` | Validate GitHub repo URL (pro+) |
| POST | `/api/github/import` | `{url, slug?, private?}` | Import GitHub repo as project (pro+) |
| POST | `/api/github/sync` | `{slug}` | Sync project with GitHub source (premium) |
| POST | `/api/ai/session` | `{project, mode}` | Create AI chat session (basic+) |
| POST | `/api/ai/chat-stream` | `{session_id, message, current_params}` | SSE streaming AI chat (basic+/pro+) |
| GET | `/api/projects/<slug>/bom` | query params | Bill of materials as JSON/CSV |
| POST | `/api/projects/<slug>/bom/cart` | `{parameter_overrides?}` | BOM-to-cart pricing via ForgeSight (pro+) |
| GET | `/api/pricing/benchmark` | `?material=pla&region=CDMX` | Material price benchmark (p10/p50/p90 from ForgeSight or defaults) |
| GET | `/api/pricing/materials` | -- | List supported materials with ForgeSight category mappings |
| GET | `/api/projects/<slug>/datasheet` | `?format=pdf&lang=en` | Project datasheet (PDF/HTML) |
| GET | `/api/projects/<slug>/download/<file_format>/<file>` | -- | Download artifact by file format (stl, scad, 3mf, obj, off, step, glb, gltf) |
| GET | `/api/projects/<slug>/download/stl/<file>` | -- | Legacy STL download route |
| GET | `/api/projects/<slug>/download/scad/<file>` | -- | Legacy SCAD source download route |
| POST | `/api/analytics/track` | `{event, slug, ...}` | Record analytics event |
| GET | `/api/analytics/<slug>/summary` | `?days=30` | Aggregate analytics for project |
| GET | `/api/tiers` | -- | Public tier definitions |
| GET | `/api/me` | -- | Current user info, tier, associated projects |
| PATCH | `/api/me/preferences` | `{key: value, ...}` | Update current user preferences (partial merge) |
| GET | `/api/config/client` | -- | Client platform branding config |
| GET | `/api/materials` | -- | List material hyperobjects |
| GET | `/api/materials/<slug>` | -- | Material manifest by slug |
| GET | `/api/projects/<slug>/meta` | -- | Project meta.json file |
| GET | `/api/projects/<slug>/graph` | `?mode=<id>` | **Public, read-only** (no tier; private cartridges stay 403): `{mode, path, role, script, content}` -- the `.graph.json` the manifest names for that mode (a graph `scad_file`, else its `graph_file` twin; `role` `twin` names the `script` that still renders). Never a caller-chosen path; 404 `not_a_graph_mode` for a script-only mode. Feeds the Studio's "Inside" graph view (`components/studio/GraphViewFrame.tsx`) |
| GET | `/api/projects/<slug>/parts/<path>` | -- | Serve pre-built STL part files |
| GET | `/api/projects/<slug>/assembly-steps` | -- | Auto-generate assembly steps from BOSL2 |
| POST | `/api/projects/<slug>/assembly-steps/write` | `{merge?}` | Write generated assembly steps to manifest |
| PUT | `/api/projects/<slug>/manifest/assembly-steps` | `{assembly_steps}` | Update assembly steps in manifest |
| GET | `/api/projects/<slug>/storefront` | -- | Storefront-safe manifest (stripped) |
| GET | `/api/projects/<slug>/share/<preset_id>` | -- | Shareable preset configuration URL |
| GET | `/api/catalog/nopscadlib` | -- | NopSCADlib catalog categories |
| GET | `/api/catalog/nopscadlib/<category>` | -- | Components for catalog category |
| POST | `/api/projects/<slug>/git/render-head` | `{mode, parameters, export_format?}` | Render the committed HEAD of the cartridge (pro+); each part is a render-worker job that checks HEAD out into its own temp dir |
| POST | `/api/projects/<slug>/animations/<id>/render` | `{parameters?, request_id?}` | SSE flipbook (pro+): `job`, `frame_done` per frame, `complete`; every frame part is a render-worker job |
| POST | `/api/ai/synthesize` | `{prompt, ...}` | SSE streaming AI project synthesis (pro+) |
| POST | `/api/projects/<slug>/analyze/thickness` | `{sample_count?}` | Wall thickness analysis on latest render (pro+) |
| POST | `/api/projects/<slug>/analyze/overhang` | `{threshold_deg?, sample_count?}` | Overhang angle analysis on latest render (pro+) |
| GET | `/api/admin/projects` | -- | Admin: all projects with metadata (admin) |
| GET | `/api/admin/projects/<slug>` | -- | Admin: detailed project info (admin) |
| PATCH | `/api/admin/projects/<slug>/flags` | `{is_demo?, is_hyperobject?, unlisted?}` | Toggle project flags (admin) |
| POST | `/api/webhooks/cotiza` | `{event_type, quote_id, project_slug, ...}` | Cotiza webhook: quote.completed/approved/cancelled (HMAC-signed) |
| POST | `/api/webhooks/forgesight` | `{event, data?}` | Forgesight webhook: price.updated cache invalidation (HMAC-signed) |

## Tiered Access Control

Access is gated by user tier. Tier definitions live in `apps/api/tiers.json`; enforcement is in `middleware/auth.py`.

| Tier | Server renders/hr | Projects | Export | Engines | GitHub | AI Config | AI Code | AI Req/hr |
|------|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| guest | 10 | 0 | STL | openscad, implicit; cadquery, graph on Commons cartridges 3/day | -- | -- | -- | 0 |
| essentials | 30 | 5 | STL/3MF/OBJ | openscad, implicit; cadquery, graph on Commons cartridges 10/day | -- | Yes | -- | 20 |
| pro | 150 | unlimited | STL/3MF/OFF/STEP/GLB/GLTF/OBJ | + cadquery, graph | import, editor, private | Yes | Yes | 100 |
| premium | unlimited | unlimited | STL/3MF/OFF/STEP/GLB/GLTF/OBJ | + cadquery, graph | import, sync, editor, private | Yes | Yes | unlimited |

The `cadquery_engine` and `graph_engine` keys gate the two B-Rep kernels
outright (pro and premium). Guest and essentials may still re-render a
**Commons** cartridge with them through `/api/render*` under
`commons_brep_renders_per_day` (3 / 10 a day; render-cache hits are free), with
an hourly budget of computed parts across all free visitors, refunds for renders
that fail on our side, and one free B-Rep render using the worker at a time: `services/engine/commons_render_quota.py`,
`docs/guides/rate-limiting.md`. Forks, imports, private cartridges, STEP,
analysis and print dispatch stay pro.

> **Note**: WASM (browser) rendering is unlimited at all tiers. Server render limits apply only to `/api/render*` endpoints.

Key files: `apps/api/tiers.json`, `apps/api/middleware/auth.py`, `apps/api/services/tier_service.py`, `apps/studio/src/contexts/auth/AuthProvider.tsx`, `apps/studio/src/contexts/auth/TierProvider.tsx`.

**Note**: Set `AUTH_ENABLED=false` to bypass auth in development (all users get the top `premium` tier).

**Billing**: Tier upgrades via external Dhanam platform (`apps/studio/src/lib/billing.ts` generates checkout URLs, `UpgradeModal.tsx` presents upgrade flow). Gating reads the JWT `yantra4d_tier` claim; checkout plan ids are `yantra4d_pro` and `yantra4d_studio` ([billing contract](docs/integrations/billing-entitlement-contract.md)). As of 2026-11-26 self-serve payment is not yet enabled (the checkout link opens the MADFAM booking page), and the billing-to-identity update after a purchase is not retried on failure and has not been observed end to end.

## User Persistence

Authenticated users are automatically persisted to the database via a post-auth upsert hook in `middleware/auth.py`. On every authenticated request, `_sync_user_from_claims()` calls `upsert_user_from_claims()` to create or update the user record from JWT claims (sub, email, name, tier). The resulting `User` object is stored on `request.current_user` for downstream route handlers.

Key files: `apps/api/models/user.py`, `apps/api/services/core/user_service.py`, `apps/api/middleware/auth.py`, `apps/api/routes/users/user.py`.

| Model | Table | Purpose |
|-------|-------|---------|
| `User` | `users` | Persistent user record (janua_sub, email, display_name, tier, preferences) |
| `UserProject` | `user_projects` | Junction table linking users to projects with role-based access |

Env vars: `DATABASE_URL` (PostgreSQL) or SQLite fallback. Migration: `002_add_users_and_user_projects.py`.

## Webhook Integrations

Two inbound webhook endpoints receive HMAC-SHA256-signed events from ecosystem services:

| Endpoint | Source | Events | Secret Env Var |
|----------|--------|--------|----------------|
| `POST /api/webhooks/cotiza` | Cotiza (digifab-quoting) | quote.completed, quote.approved, quote.cancelled | `COTIZA_WEBHOOK_SECRET` |
| `POST /api/webhooks/forgesight` | Forgesight pricing feed | price.updated | `FORGESIGHT_WEBHOOK_SECRET` |

**Cotiza webhook**: Logs quote lifecycle events associated with a project. Persistence deferred to future release.

**Forgesight webhook**: Invalidates the in-memory ForgeSight benchmark price cache (`_benchmark_cache`) so the next pricing request fetches fresh data. Supports material-specific invalidation when `data.material` is present.

Key files: `apps/api/routes/integrations/cotiza_webhook.py`, `apps/api/routes/integrations/forgesight_webhook.py`.

## AI Features

Two AI-powered features use LLMs to assist with parametric design:

- **AI Configurator** (basic+): Chat-based parameter adjustment -- describe what you want and the AI adjusts slider values. Lives in `AiChatPanel.tsx` (mode: configurator) + `services/ai_configurator.py`.
- **AI Code Editor** (pro+): Natural language SCAD editing -- describe changes and the AI generates search/replace edits. Lives in `ScadEditor.tsx` + `services/ai_code_editor.py`.

Both stream responses via SSE. Env vars: `AI_PROVIDER` (anthropic|openai), `AI_API_KEY` (required), `AI_MODEL` (optional override). Sessions are in-memory, expire after 1 hour.

See [`docs/guides/ai-features.md`](docs/guides/ai-features.md) for full API reference and SSE event format.

## GitHub Integration

GitHub features are tier-gated:

| Endpoint | Method | Tier | Purpose |
|----------|--------|------|---------|
| `/api/github/validate` | POST | pro+ | Validate GitHub repo URL, detect SCAD files |
| `/api/github/import` | POST | pro+ | Clone repo as new project |
| `/api/github/sync` | POST | premium | Sync imported project with upstream |
| `/api/projects/<slug>/git/*` | GET/POST | pro+ | Git status, diff, commit, push, pull, connect-remote |
| `/api/projects/<slug>/files/*` | GET/PUT/DELETE | pro+ | SCAD file CRUD with auto git-init |
| `/api/projects/<slug>/manifest/bindings` | PUT | pro+ | Graph editor: manifest `binding` edits, fork only |

Key files: `routes/github.py`, `routes/git_ops.py`, `routes/editor.py`, `services/github_import.py`, `services/github_token.py`, `services/git_operations.py`. Frontend: `GitPanel.tsx`, `ForkDialog.tsx`, `ScadEditor.tsx`.

**Who may write a cartridge through the API.** Every route that writes into an existing cartridge -- `PUT`/`POST`/`DELETE` `/files` (the SCAD editor autosave), `PUT /manifest/assembly-steps`, `POST /assembly-steps/write`, `git/connect-remote`, `git/commit`, `git/pull`, `git/push`, `PUT /manifest/bindings` (graph editor, fork-only by its own check as well), the admin flags `PATCH` -- carries `@require_writable_cartridge` (`routes/editor/editor.py`); `POST /api/github/sync` calls `check_writable_cartridge` for its body slug. One decision, `cartridge_write_refusal`: a built-in commons cartridge (no `project.meta.json` `source.type` of `fork`/`github`) answers 403 `read_only_cartridge` for everyone, admins included; a fork or import is writable by the account that created it or by a platform admin (the token's `is_admin` claim), anyone else gets 403 `not_cartridge_owner`; a fork or import with no recorded creator is platform-admin-only. With auth off, only local dev mode (auth off AND the Flask debugger on, the same unlock as private projects) opens forks and imports. The creator's `sub` (and a timestamp, nothing else) is recorded at fork/import time in `<write root>/.owners/<slug>.json` (`services/core/cartridge_ownership.py`) -- outside the cartridge, so it never enters git, a push, a download or `GET /meta`. `GET /api/projects/<slug>/meta` adds the caller's `can_write` / `is_owner` (never anyone's `sub`); the Studio uses `can_write` for "Fork to edit" and for showing "Edit assembly". Decorator order: below `@require_project_access` (privacy answers first), above `@require_project(auto_git=True)`. A new route that writes into a cartridge must carry it. Fork and import reserve the new slug with an exclusive `mkdir` before copying or cloning; a concurrent creation of the same slug gets 409 `slug_in_use` and never touches the winner's directory.

## Code Conventions

| Area | Convention |
|------|-----------|
| Python | PEP 8, type hints, Flask blueprints |
| JS/JSX | ESLint, functional components, hooks, ES modules |
| Astro | `.astro` components, React islands via `client:visible` |
| OpenSCAD | `snake_case`, `render_mode` variable selects part |
| CSS | Tailwind utility classes, shared tokens from `packages/tokens/` |
| Tests | Co-located (`*.test.js`/`*.test.jsx`), Vitest + RTL |
| Linting | ESLint + jsx-a11y (studio), ruff (backend) -- **pinned to `0.17.8` in two places**, `ci.yml`'s `backend` job and `apps/api/requirements-dev.txt`, so a developer's ruff is the one CI runs; `scripts/tests/test_ruff_pin.py` fails when the two disagree, so bump both together (#111). `apps/api/pyproject.toml` pins the RULES, the version pins the ENGINE that reads them |
| Naming | `camelCase` JS, `snake_case` Python/SCAD |
| Render engines | Engines (OpenSCAD, CadQuery, graph, implicit) run on the **render worker only**. A route that renders queues the job -- `render_orchestrator` for `/api/render*`, `services/engine/worker_dispatch.py` for single-part jobs (animations, git `render-head`) -- and relays its events; it never calls an engine. `tests/unit/test_engine_guard.py` fails if any API module imports the CadQuery engine or its pool, or if `create_app()` loads them, and `engine_guard.worker_only` makes the CadQuery entry points raise inside a request |
| Render source | What a mode renders is decided in ONE place, `services/engine/render_source.py::render_source_for_mode`, and every render path asks it (`/api/render*`, git `render-head`, animation frames). In a **user cartridge** (`project.meta.json` `source.type` `fork`/`github`) a mode's declared `graph_file` is the render source, rendered with the `graph` engine; commons and private cartridges render `scad_file` (D5). A user cartridge's invalid or missing `graph_file` is a 400, never a fallback to the script. The cache keys on the resolved source (plus the binding map for a graph), and `X-Render-Revision` carries a digest of a user cartridge's sources. Never resolve `scad_file` directly in a render path (see `docs/guides/graph-cartridges.md`) |

## Testing Standards

- **Studio unit**: Vitest + RTL, coverage thresholds (80% statements/lines, 80% branches, 80% functions), jest-axe accessibility audits
- **Studio E2E**: Playwright -- 23 test suites in `apps/studio/e2e/tests/`, page object pattern, mock API via `api-mocker.js`. Suite `23-browser-audit/` is the exception -- 95 tests, no mocks, against a REAL backend (OpenSCAD + Redis + `apps/api` on :5000 + the render worker, started directly on the machine; **no Docker** since PR #76) -- run with `--project=audit`; conventions and local setup in `apps/studio/e2e/tests/23-browser-audit/README.md`. **The sidebar root publishes `data-render-state="rendering|idle"`** (`StudioSidebar.tsx`, derived from the `useProject()` `loading` flag that already renders Processing.../Cancel -- it adds no state of its own). It is a TEST CONTRACT in shipping markup: the page object's `waitForRenderOutput`, `waitForRenderState` and `cancelRenderAndWaitForIdle` wait on the app REPORTING itself idle rather than inferring it from whichever ActionDock button happens to be mounted, and `editSliderValue` converges on the value the app actually commits (clamped, step-rounded, display-rounded, inches path mirrored). Deleting the attribute re-flakes the webkit shards it was added to fix (#114)
- **Studio E2E — the viewer page object**: `apps/studio/e2e/page-objects/studio-viewer.page.js` carries two contracts worth knowing before touching a viewer spec. (1) **`waitForRenderIdle()` THROWS on timeout.** It waits on `[data-testid="viewer-root"]` reaching `data-render-state="idle"` — the app's own signal, the same `loading` prop that decides whether `LoadingOverlay` mounts. An earlier version ended in `.catch(() => {})`, so a viewer that never went idle resolved anyway and the caller clicked into the overlay; the failure then surfaced far downstream as an attribute that never changed. A readiness helper that cannot fail is not one. It caps the whole wait in ONE `toHaveAttribute` assertion with no separate attach cap, because `StudioMainView` mounts the viewer tree from the responsive `isDesktop` hook and a layout settle under load remounts the whole `<Viewer>` — a 15 s attach cap inside a 90 s budget could not ride that out. (2) **Viewer controls are clicked by DOM dispatch, not by the mouse.** `clickViewerControl()` calls `waitForRenderIdle()`, waits for visibility, then `locator.evaluate(el => el.click())`. Viewer controls float over an R3F `<canvas>` that repaints every frame, and headless firefox stalls in the actuation itself — `locator.click` reaches "visible, enabled and stable", prints "performing click action", then hangs until the budget expires (5 of 8 failures in a 10x run; `force: true` does not help, because the part that stalls is not the actionability check it skips). `element.click()` dispatches the same real bubbling cancelable click React bound. What this trades away is hit-testing, and that is paid for explicitly *before* the dispatch: `waitForRenderIdle()` throws unless the app reports idle, which is exactly when the overlay's `inset-0 z-50` pointer-blocking sheet is unmounted. Do not "fix" a viewer flake by reaching for `page.mouse` or `force: true`
- **Studio E2E — the one Firefox skip**: `04-viewer/viewer.spec.js:101` skips grid-animation coverage on firefox with a stated reason, not a `fixme`. Headless firefox cannot run the studio's WASM render path at all (`[FALLBACK] Browser render failed (init-error)`, plus `WebGL context was lost` / `Context Restored.` cycling for the life of the page), so grid mode never produces `parts`; `<AnimatedGrid>` is gated on `parts.length > 0` in `Viewer.tsx`, so it never mounts, so neither `onReady` nor `onError` can fire and `data-anim-state` sits at `preparing` forever. Accepting `preparing` as passing was considered and rejected — it is the signature of the viewer hanging behind its "Preparing…" overlay. chromium and webkit still cover the behaviour. This is an app limitation stated in the suite, and the rule it illustrates is general: **state a skip with its cause; never widen an assertion to swallow one**
- **`AnimatedGrid` settling**: `apps/studio/src/components/viewer/AnimatedGrid.tsx` takes `onReady?: () => void` and `onError?: (message: string) => void`, and publishes its state to the e2e suite as `data-anim-state`. The invariant the specs depend on is that the component **always settles** — every path out of the fetch must call exactly one of the two callbacks, or `data-anim-state` sits at `preparing` and any test waiting on it burns its whole budget rather than failing with a useful message. Geometry comes from `services/domain/assemblyFetcher.ts`, which parses STL in a **singleton** worker (`stlWorker.js`) keyed by a random task id and caches by parameter hash. A singleton worker is the reason settling is a contract rather than a detail: one unsettled parse leaves the shared worker's message handler attached for the life of the page. Since #138 the contract is wider and tested: the fetch effect owns an `AbortController` and passes its signal through `fetchAssemblyGeometries(params, keys, project, { signal })` to `apiFetch` and to `parseSTLWithWorker(fullUrl, signal)`, which settles on **every** outcome — the matching `message`, worker `error`, `messageerror`, the abort, or the `STL_PARSE_TIMEOUT_MS` (120 s) timer — detaching its listeners each time; a worker that died is discarded and the next parse gets a fresh one; an aborted result is never cached. The component takes a third callback, `onCancelled?: () => void`, and **exactly one** of `onReady` / `onError` / `onCancelled` fires per mount: an unmount before settling aborts the fetch and calls `onCancelled` instead of leaving the parent's `preparing` state dangling; `Viewer.tsx` wires it to reset `animReady`/`animating`. `hooks/render/useWorkerLoader.ts` applies the same settling (error, messageerror, 120 s timeout) to the main render worker. Tests: `assemblyFetcher.test.js` (abort, worker death + fresh worker, messageerror, fake-timer timeout, no-cache-on-abort), `AnimatedGrid.test.jsx` (the signal reaches the fetcher; the `onCancelled` contract) and `Viewer.test.jsx` (the wiring)
- **Landing**: `npm run build` (Astro static build)
- **Backend**: pytest + pytest-cov, coverage threshold 80%, tests in `apps/api/tests/` directory
- **Pre-commit**: Husky runs `lint-staged` -> ESLint fix + Vitest on changed files
- **CI**: `.github/workflows/ci.yml` -- `changes` (the no-code path filter, first; classifies pushes as well as pull requests), studio (lint+test+coverage), landing (build), admin (lint+build+test), sdk (typecheck+test+build, then loads both built files), backend (lint+test+coverage, **and `ruff check --config apps/api/pyproject.toml apps/worker`** -- the render worker has no packaging files of its own and was linted by nothing before #106), e2e (ten-shard Playwright matrix) + e2e-report, test-geometric-parity, manifest-sync, manifest-validation, ci-scripts, i18n-audit, spec-conformance, metadata-consistency, openapi-validation, ai-integration (pushes to main only), and `ci-success`. Budgets: the checkout-heavy lanes went to 10 min (`manifest-validation`, `metadata-consistency`) and `studio` to 20 min in #106, after a stalled cache restore ate a lane; the whole workflow sets `SEGMENT_DOWNLOAD_TIMEOUT_MINS: "2"` so a stalled actions-cache segment becomes a cheap miss instead of a ten-minute wait
- **CI path filter**: a `changes` job classifies every pull request **and every push** first. **no-code** -- every changed file is `*.md`, `docs/**`, `apps/docs/**`, `runbooks/**`, `.github/*.md` or `k8s/production/kustomization.yaml` -- skips the ten-shard browser matrix, the three app builds, the backend suite and geometric parity. A change that touches one of those **and** code is code and runs everything. **Pushes are classified too, since 2026-09-02**: they were not, so every merge to main ran the full 22-job matrix twice -- once for the merge commit, then again for deploy.yml's `deploy(yantra4d): update digests` push, which writes only `k8s/production/kustomization.yaml` and which no job in `ci.yml` reads (deploy.yml already excludes that path from its own triggers for the same reason). A pull request is diffed through the REST API against its base; a push is diffed with git against `github.event.before`, which needs the `if: github.event_name == 'push'` checkout in that job. It fails **closed**: an all-zero `before` (a new branch or first push), a `before` no longer reachable after a force push, an empty filter output, or any event that is neither `pull_request` nor `push` all classify as code. `scripts/tests/test_ci_changes_classification.py` executes the job's own shell to pin that. The manifest, spec-conformance, metadata/licence, OpenAPI, i18n and `ci-scripts` checks run on every PR either way -- `ci-scripts` deliberately included, because it guards the deploy change-detection resolver that the skipping itself relies on
- **CI gate**: `ci-success` is the single required check. It runs with `if: ${{ !cancelled() }}` -- not `always()` -- and fails when any job in its `needs` reports `failure` or `cancelled`, counting `skipped` as passing. Counting `skipped` as passing is what lets the path filter skip jobs without turning a red run green, and running at all is what stops a failed job from leaving the required check merely *skipped* (which branch protection reads as passing). `!cancelled()` rather than `always()` is the #106 form: an `always()` aggregator on a run the concurrency group cancelled still queues on the shared pool and holds the group while the superseding head waits. `e2e-report` carries the same condition for the same reason
- **Value-extraction audit**: the ratio table in `docs/strategy/VALUE-EXTRACTION-AUDIT.md` is generated from the commons, so a PR touching anything it measures -- `projects/*/project.json`, a cartridge README's "Fashion Cabinet bridge" section, `docs/commons-catalog.json`, `apps/studio/src/locales/*.json`, `apps/landing/src/data/projects.ts`, or the CDG family patterns in `apps/api/services/core/compatibility_graph.py` -- must run `python3 scripts/qa/value_extraction_audit.py --write` and commit the refreshed table before pushing. It needs the `projects` commons submodule checked out (`git submodule update --init projects` -- never add `--checkout`, which would override the `update = none` that keeps the two client-private mounts under `private-projects/` empty); over a partial commons it aborts rather than under-count. CI's `manifest-validation` job runs `--check` and fails on drift. **The generated table is gated; the prose around it is not.** That asymmetry has bitten twice (the quadrilingual paragraph claimed 110 markers per locale for two days after #133 translated them to zero; two hand-written priority rows claimed 1/500 animations and 9/500 verification blocks against a generated table reading 20 and 498). The convention when you correct such a statement is a **drift ledger entry** -- an italic `_Drift ledger -- <lane>, <date>._` note stating what the text used to say, the cause, and why the generated gate did not catch it -- rather than a silent edit. Numbers a reader can check against a gated table are worth more than numbers that merely look current
- **Deploy**: Enclii PaaS -- auto-deploy on push to main (deploy.yml builds Docker images -> GHCR -> K8s via ArgoCD). Every deploy job takes its runner from `${{ vars.DEPLOY_RUNNER_LABEL != '' && vars.DEPLOY_RUNNER_LABEL || 'madfam-runners-blue' }}`, so the operator can move deploys onto a dedicated runner set by setting one repository variable -- no change to the workflow (ADR-010 form). **Change detection diffs against the last SUCCESSFUL deploy**, not against the newest push: `scripts/ci/last_successful_deploy_sha.sh` resolves that base and every non-zero exit means *build every service* (the serial concurrency group keeps one pending run, so a third push replaces the queued second and its commits are never examined by any path filter). Pinned by `scripts/ci/tests/test_last_successful_deploy_sha.sh` in the `ci-scripts` job. **Both registry logins in all four build jobs are a `run:` step calling `scripts/ci/registry_login.sh`, not `docker/login-action`**: the action has no retry of its own and one GHCR TLS-handshake timeout killed two build jobs of the same deploy on 2026-09-02, which kills the deploy because Commit Image Digests needs all four. The script feeds the password on stdin under `set +x`, retries five times with a 10/20/30/40 s backoff, and exits 2 at once when a credential arrives empty (an unset `secrets.*` reaches a step as an empty string, which `set -u` cannot catch). Introduced inline by #107, extracted and pinned by `scripts/ci/tests/test_registry_login.sh` in the `ci-scripts` job
- **Studio i18n is at 100%**: six locales (`en`, `es`, `pt`, `fr`, `de`, `zh`) in `apps/studio/src/locales/`, **370 keys each, zero `[UNTRANSLATED]` markers**. The marker convention is gone from the locale files; do not reintroduce it. If you add a key, add it to all six -- `resolveTranslation` in `apps/studio/src/contexts/system/LanguageProvider.tsx:25` is `locales[lang]?.[key] || locales.en?.[key] || key`, so it falls back to English on a MISSING key but renders a placeholder string verbatim when one is present and truthy (which is exactly why `"[UNTRANSLATED] ..."` used to reach users). Key parity alone cannot see a placeholder, so `check_untranslated_markers()` was added to the same lane (2026-09-06): a hard gate, no ratchet, failing on any `[UNTRANSLATED]` substring at any nesting depth and naming the key. The hardcoded-string scanner is separately ratcheted against `scripts/qa/i18n_baseline.json`
- **The keystone pin is a two-file invariant**: `.github/workflows/ci.yml` (`spec-conformance`) and `.github/workflows/spec-nightly.yml` both install `hyperobjects-spec` at commit `3d7e5ca6e16f62cd55ca50760d870ec8d8178c58` -- never a floating tag, and never one file without the other. It tracks the accepted `SPEC_PIN` in `solid-hyperobjects`; the soft commons owns its independent adoption and render gate. Per-PR the spec runs `y4d-spec check projects/*/` structurally over the whole commons and `y4d-spec check --render --parity -v` over **only the cartridges the PR touched** (a full sweep is hours at 15-25 s/part); the nightly carries the rest. `--parity`'s policy object (`enabled`, `tolerance`, `reason`, `placement`) is owned by the keystone's schema, not by `packages/schemas/` -- an exemption must carry a written reason. `scripts/qa/check_render_env.py` additionally pins the runner image's OpenSCAD to `y4d_spec.render_environment`; it stands down with a one-line notice if the pinned spec is too old to carry that module, but a module that is present and broken still fails. **`y4d-spec` renders `.py`/`.cq`/`.scad` and `.graph.json` cartridges**; the graph-vendor guard requires its transpiler and schemas to match this platform. Successful OpenSCAD renders retain bounded compiler warnings/errors as contextual notes; existing geometry failures still fail. (see `docs/guides/graph-cartridges.md` and the Node-Based Geometry Programme in `ROADMAP.md`)
- **The nightly reports to ONE tracking issue**: `spec-nightly.yml` turns a red sweep into a single issue that it opens or updates, and **closes when the sweep goes green** -- deliberately, because a permanently open issue trains everyone to ignore it. The reporter itself is exercised in CI against a committed fixture log, so the open/update/close path is tested without spending hours of render time. When a nightly goes red, update that issue; do not open a second one
- **Accessibility**: `eslint-plugin-jsx-a11y` enforces a11y rules; jest-axe audits in component tests

## Known Gotchas

| Issue | Detail |
|-------|--------|
| CI path filter | `ci.yml`'s `changes` job classifies each pull request AND each push no-code vs code with `dorny/paths-filter` (SHA-pinned) under **`predicate-quantifier: every`**. That input is load-bearing: each list entry compiles to its own matcher, so under the default `some` quantifier every file would match `'**'`, the `!docs` negations would be inert and the filter would never fire. A push is diffed against `github.event.before` and needs that job's push-only checkout; anything unresolvable classifies as code. Two rules when editing `ci.yml`: a new **heavy** job must be gated on `needs.changes.outputs.code == 'true'` or docs-only PRs pay for it again, and a new **always-run** job must be added to `ci-success`'s `needs` or it cannot block a merge |
| DB migrations | Alembic migrations must be idempotent -- use `sa.inspect(bind).get_table_names()` guard before `create_table`. The Dockerfile runs `flask db upgrade` at startup; non-idempotent migrations crash the pod on persistent volumes |
| Manifest sync | After editing `project.json`, update `fallback-manifest.json` for Pages mode |
| URL format | Path-based routing: `/project/slug/mode/preset`, or `/project/slug/mode` when no preset has an identity. The mode is ALWAYS in the path: `useProjectParams` navigates on every switch and `useHashNavigation` follows the path only after a navigation or a new manifest, never on a re-render (doing so looped 41 projects into React error #185). Legacy hash URLs (`#/...`) keep their segments and auto-redirect via pre-mount script in `main.tsx` |
| Shadcn UI | **Never** hand-edit `components/ui/*` -- use shadcn CLI to regenerate |
| Verify false positives | Verification needs rendered STLs to exist first; render before verifying |
| Render timeouts | Complex grid renders (high rows x cols) can exceed default timeout; Docker uses 300s |
| Render cache | Two-level LRU: L1 in-memory (per-process, 1hr TTL, 200 max) + L2 Redis DB 2 (shared, 24hr TTL). Set `REDIS_URL` to enable L2; falls back gracefully to L1-only. **The cache key includes the geometry backend + OpenSCAD version** (`RenderCache._engine_signature`) so Manifold and CGAL artifacts can never be served for one another; switching backend or upgrading OpenSCAD partitions the cache rather than corrupting it |
| OpenSCAD geometry backend | OpenSCAD 2023+ offers a Manifold kernel via `--backend=`; it is dramatically faster than CGAL on the boolean/thread-heavy cartridges that dominate this commons (measured on `projects/faircap-filter` with OpenSCAD 2026.02.13: CGAL 47.4s vs Manifold 6.6s, both watertight). `services/engine/openscad.py` probes the installed binary's `--help` **once** (cached — a probe per render would spend the win) and passes `--backend=Manifold` when supported. Control with `YANTRA4D_OPENSCAD_BACKEND=auto\|manifold\|cgal` (default `auto`). Binaries without the flag behave exactly as before -- no flag is passed. An explicit request is ignored with a warning on a binary that lacks the flag, since passing it would abort every render |
| CadQuery warm pool | `import cadquery` (OCCT) costs 1-3s and used to be paid on **every** render. `services/engine/cq_pool.py` keeps persistent `cq_runner.py --serve` workers that import once and serve jobs over JSON lines (measured: 9.7s cold spawn vs 0.23s warm, same geometry). Size via `YANTRA4D_CQ_WORKERS` (default 2, `0` disables); recycle after `YANTRA4D_CQ_WORKER_MAX_JOBS` (default 50, `0` = never); kill switch `YANTRA4D_CQ_POOL_ENABLED=0`. Workers are still separate killable subprocesses running the **same** `commons_sandbox` validation -- the security boundary is unchanged. A pool that cannot start logs a warning and falls back to per-render spawn; it never fails a render closed |
| CadQuery render environment | The render subprocess (and the warm pool) runs in a **minimal environment** (`cadquery_engine._cadquery_env`): only the Python, locale, fontconfig and OCCT/CadQuery variables it needs, a writable `HOME`, and `PYTHONPATH` set to the curated cartridge roots only -- not the parent's env, which carries application configuration a cartridge has no need for. The runner enforces an import **allowlist** (`services/engine/cq_sandbox.py`, `ALLOWED_IMPORTS` + sibling cartridges on the curated roots handed down via `YANTRA4D_CURATED_ROOTS`) as defence in depth over the shared `commons_sandbox` denylist, kept in Yantra4D's runner layer so the vendored, hash-locked core is untouched (the allowlist was derived from every commons CadQuery script; all still render). The processes that spawn CadQuery children (render worker, API) call `utils/process_hardening.set_process_nondumpable()` on Linux so a same-UID child cannot read the parent's `/proc` memory. The render log returned to clients is bounded and credential-scrubbed (`services/engine/render_log.py`); the full log still reaches the server's own logs. Manifest file references (`scad_file`, `cq_file`, `graph_file`, `static_stl`) must be relative paths inside the cartridge with no control characters or `..` segments; user-authored cartridges (outside the curated roots, or `project.meta.json` source `fork`/`github` -- `manifest.is_user_authored`) must also use `[A-Za-z0-9_./-]` (`manifest.validate_manifest_file_name` / `resolve_within_dir`). A mode with any other reference is dropped and its render answers 400. This is defence in depth -- the boundary remains the killable subprocess with OS-level isolation |
| Render artifact storage | Finished renders go through an `ArtifactStore` (`apps/api/services/storage/`) rather than straight to disk. `RENDER_ARTIFACT_STORE=fs` (default) **is** today's static directory -- publishing a file already at its final path is a `samefile` no-op, and the read path stays on `send_from_directory`/`send_file`, so paths and headers are byte-for-byte unchanged. `s3` puts artifacts in an S3-compatible bucket (path-style addressing; `RENDER_ARTIFACT_S3_ENDPOINT/_BUCKET/_REGION/_PREFIX`, credentials from the standard `AWS_*` env vars only) and **fails closed at startup** if the bucket is unreachable. URLs never change shape on either backend, which is what keeps #78's private-artifact gate and the download access checks applying unchanged -- both parse the artifact *name*. Artifacts are always **streamed through the API**, never redirected to a bucket URL, or those gates would be bypassed. The render cache records store **keys**, not absolute paths, and a key missing from the store is a cache miss -- which is what makes flipping the flag safe in both directions. Reads go through it too: the artifact GC lists and deletes through the store, `services/engine/render_artifacts.py` replaced the three per-route `glob`s for "the latest render", and `services.storage.local_artifact()` hands a real file to the callers that need one (the artifact's own path under `fs`, a temporary download under `s3`). The streamed path answers `Range` and conditional revalidation, so the two backends send identical headers. See [`docs/operations/render-artifact-storage.md`](docs/operations/render-artifact-storage.md) |
| Mesh oracle (geom-core) | Mesh numbers — integrity verdict, quote volume, surface area, bbox — go through `apps/api/services/engine/mesh_metrics.py` (`MeshOracle`). `MESH_ORACLE=trimesh` (default) **is** today's code (`mesh_integrity.assess` + trimesh `volume`/`area`/`bounds`); `geomcore` uses the geom-core wheel (`geom_core_py`) when installed; `both` returns trimesh's numbers, logs a `mesh_oracle_parity` JSON record per metric and counts disagreements in `mesh_oracle_parity_mismatch_total{metric}`. A missing wheel or an unknown value logs an error and runs on trimesh. Wired into the Cotiza quote export and, under a geom-core mode only, render completion in the worker (observation, never a rejection). The wheel is installed only via the Dockerfile build args `GEOM_CORE_WHEEL_URL` + `GEOM_CORE_WHEEL_SHA256` (needs a cp312 wheel for the 3.12 image). `mesh_integrity.py` stays until the flip plan's last step. See [`docs/guides/production-checklist.md`](docs/guides/production-checklist.md) "Mesh oracle (geom-core)" |
| One rule answers `/static` | It used to be two. `Flask(__name__)` registers a built-in `static` endpoint for `/static/<path>` **and** `app.py` registered its own `serve_static` view for the same URL; Werkzeug breaks the tie by registration order, so the built-in rule won and `serve_static` never ran -- which is why the `Cache-Control` it set never applied. That was harmless while both read one directory and not harmless once artifacts can live in a bucket, so the app is now built with `static_folder=None` and the single `serve_static` view reads through the artifact store on **both** backends (under `fs` it delegates to the same `send_from_directory` the built-in rule used, so nothing moved). Anything that must apply to `/static` regardless still belongs in the `before_request` hook -- that is where #78's private-artifact gate lives, and it runs ahead of the view for conditional and ranged requests too |
| Env vars | Backend reads `OPENSCAD_PATH`, `SCAD_DIR`, `VERIFY_SCRIPT` -- set in Docker or `.env`. Render performance: `YANTRA4D_OPENSCAD_BACKEND`, `YANTRA4D_CQ_WORKERS`, `YANTRA4D_CQ_WORKER_MAX_JOBS`, `YANTRA4D_CQ_POOL_ENABLED` (see the two rows above) |
| CORS origins | Backend restricts CORS via `CORS_ORIGINS` env var; add your domain when deploying |
| Global SCAD libs | `libs/` are git submodules -- run `git submodule update --init projects libs` after clone (`--recursive` also works and still skips the `update = none` private mounts; never add `--checkout`) |
| Client-side WASM | `openscad-worker.ts` runs in a Web Worker; cannot access DOM. It mounts a **wasm-bundle** (`GET /api/projects/<slug>/wasm-bundle`) at `/projects/<slug>/…` + `/libs/…`, so `include <../../libs/BOSL2/std.scad>` resolves; sets `OPENSCADPATH=/libs:/libs/dotSCAD/src:/projects` so search-path includes resolve identically to the server; and writes the cartridge's fonts at their own virtual paths plus the API's `fonts.conf` **verbatim** with `FONTCONFIG_FILE` set, so `text()` renders. **The mount runs in Emscripten's `preRun`**: `OPENSCADPATH` is read via `getenv()` and the environment is materialised at startup, so a late `ENV` assignment is silently ignored (measured: `include <BOSL2/std.scad>` fails with "Can't open include file" set late, renders set in `preRun`). This replaces the old `/scad/<file>` fetch, which in production hit nginx's `try_files … /index.html` and wrote **HTML at 200 OK** into the virtual FS as SCAD -- and never carried libraries or fonts at all. Fresh WASM instance per render (`callMain` is not re-entrant); the 120 s timeout is enforced by the MAIN thread via `terminate()`, because `callMain` is synchronous and blocks the worker's own event loop |
| Backend outage resilience | `isBackendAvailable()` (`/api/health`, TTL cache: 30 s negative, 5 min positive) answers exactly one question: is a SERVER placement possible? A **soft** server decision flips back to the browser when it is not; a **hard** one does not, so the failure names the unreachable server instead of blaming the visitor's machine. `?render=backend` is exempt -- support hands it out when the browser is what broke. `renderParts()` falls back **both ways**: server→browser on network / HTTP 429 / `render_worker_unavailable`, and browser→server on `init-error` / `oom` / `timeout` -- but NEVER on a `scad-error`, which the server would reject identically for the price of one rate-limit unit. A browser failure is recorded per slug so the next render skips the known failure. ProjectsView shows Retry + Open Demo buttons on error |
| Device capability probe | `services/engine/renderCapability.ts` classifies a device `capable\|limited\|incapable` from static signals (WebAssembly, SIMD, `hardwareConcurrency`, `deviceMemory`, mobile, `crossOriginIsolated`, Save-Data) **plus** a one-shot micro-benchmark run in the worker (instantiate + `$fn=64; cube(10);`), cached in `localStorage` under a versioned key and re-probed after 7 days. A signal the browser withholds reads as **unknown** and neither promotes nor demotes -- the old `navigator.deviceMemory \|\| 4` invented a value for every Firefox and Safari visitor. Thresholds (600 ms / 2500 ms) are calibrated against the shipped `openscad-wasm@0.0.4`: 42 ms median instantiate + 3 ms tiny render on a warm server-class host |
| Render placement | The **browser is the default**: rendering there is free for us and unmetered for the visitor. `decideRenderPlacement()` (`services/engine/renderPlacement.ts`) is a PURE function with an 11-rule precedence table -- hard rules first (the MODE's engine is `cadquery`/`graph`/`implicit`, manifest `render.server_only`, a bundle with `unsupported` or `unresolved` entries, and an `export_format` the browser kernel cannot emit), then `?render=`/`VITE_RENDER_MODE`, the visitor's `render_placement_preference`, capability tier, this session's browser failures for the slug, the estimate threshold (capable 45 s / limited 15 s), the SOFT `force_backend` hint (only on a `limited` device), and finally **browser**. The old `if (API_BASE) return 'backend'` server pin is GONE: production always sets `VITE_API_BASE`, so every heuristic below it was dead code and every render was billed to us and metered to the visitor. The sticky module-global `_hardwareMode` is gone too -- placement is keyed per slug. Engine is resolved PER MODE by `effectiveModeEngine()`, mirroring `ProjectManifest.mode_engine()`: 8 of the 31 OpenSCAD-capable cartridges are dual-engine (gridfinity is `project.engine: cadquery` with 3 explicit `openscad` modes), and reading the project engine alone would keep every one of those modes on the metered path. **Export format is the fourth HARD rule and it is per REQUEST, not per cartridge**: the worker writes one file, `/output.stl`, and has no converter, so any `export_format` but `stl` pins the server -- above `?render=wasm` and above the visitor's preference, because those choose a placement and cannot make the kernel emit STEP. `useRender` forwards the export panel's format on EVERY render, so without that rule a cartridge set to `step` rendered STL in the browser and `handleDownloadStl` saved it as `.step`; it also skipped both of #87's tier gates, which only sit on the server's generation and retrieval paths |
| Rate limiting | Backend endpoints are rate-limited via Flask-Limiter (`extensions.py`). Render: per-tier (see tier table above), Estimate: 200/hr, Verify: 50/hr. **Browser renders are never limited** and never show a quota -- limits protect our CPU, and a browser render does not use it; since the browser is the default placement, the common case consumes no quota at all. Projects can declare `guest_render_limit` in `project.json` to override the guest tier limit (e.g., for client demos) |
| Tier names (`madfam` is an alias, forever) | The top tier is `premium` (ADR-006 D4). `madfam` is a **permanent** alias, not a migration window: Janua's machine-token claim builder still emits the literal `"madfam"` and an operator's `TIER_OVERRIDES` Secret may still say it, so deleting the entry from `LEGACY_TIER_MAP` (`services/core/tier_service.py`) seats every service client in `essentials` — silently, because `resolve_tier` fails closed. Aliases are resolved in `_normalize_tier` only, which every input path funnels through (`yantra4d_tier` claim, `TIER_OVERRIDES` values, both sides of `has_tier`); the deprecation note is logged once per process per alias, not per request. Outputs are always canonical — `/api/me`, `/api/tiers`, `X-RateLimit-Tier`, 403 upsell copy. Never compare a tier string by hand: Python uses `TOP_TIER` / `has_tier`, the Studio uses `tierAtLeast` from `src/lib/tiers.ts`. **The checkout SKU is the deliberate exception**: the top tier checks out as `plan=yantra4d_studio` (2026-11-26; the old `yantra4d_madfam` id is retired) because the plan id is Dhanam catalogue data, and `billing.ts` maps tier→plan id through an explicit table rather than deriving it (ADR-006 D5: never pass the plan id as the tier) |
| CSP headers | Production nginx adds Content-Security-Policy; requires `wasm-unsafe-eval` for OpenSCAD WASM |
| WebSocket channels | `routes/core/websocket.py` registers three flask-sock routes (`/api/ws/render/<session_id>`, `/api/ws/printer/<printer_id>`, `/api/ws/telemetry/<slug>`). **Every channel resolves an identity on the upgrade and authorises the READ** (#98): `render` stays anonymous (ping/pong only), `printer` requires the `pro` tier its HTTP twin `GET /api/printers/<id>/status` requires, and `telemetry` requires a signed-in caller **plus** the private-project gate (`services.core.project_access.project_view_denied_reason`, the response-free sibling of `check_project_access`, so the HTTP and WS answers cannot drift). A refused reader gets one `error` frame and is closed before any payload and without occupying a per-IP connection slot; `AUTH_ENABLED=false` short-circuits both gates exactly as `@require_tier` does. They must stay **read-only** -- the render channel's `cancel` action used to call a cancel-everything orchestrator alias with no auth, no scope check and no rate limit, letting any anonymous client kill every in-flight render on the single backend replica. `cancel` is now always refused and the alias is deleted; `POST /api/render-cancel` is the supported cancel path, and it is scoped -- it cancels only the `request_id`/`job_ids` the caller was handed on its own render stream, with `{all:true}` behind the platform-admin claim (`is_admin`). Flask-Limiter cannot decorate a WS handler (one "request" per socket lifetime), so the guards are a per-IP connection cap (`WS_MAX_CONNECTIONS_PER_IP`) and a per-connection message budget (`WS_MAX_MESSAGES_PER_MINUTE`). `@require_auth`/`@optional_auth` cannot decorate these handlers either -- they return responses and never read the `?token=` query param a browser must use; call `middleware.auth.resolve_ws_claims()` instead. Any new action that mutates state must resolve an identity first. See `docs/AUTH.md` (WebSocket channels) |
| Bundle splitting | Vite splits vendor chunks (react, three, r3f, radix-ui); `ProjectsView` and `OnboardingWizard` are lazy-loaded |
| Shareable URLs | `?p=` query param encodes non-default params as base64url JSON diff; shared links use path-based format `/project/slug/mode?p=...` (older `/project/slug/share/mode` links still open). Legacy hash-based shared links auto-redirect via `main.tsx` |
| Auto-render vs. explicit Generate | The studio renders on load and after every parameter change (the debounced effect in `hooks/project/useProjectParams.ts`) as well as when the user asks. `handleGenerate(force?, overridePayload?, options?)` in `hooks/render/useRender.ts` tells the two apart through `GenerateOptions.automatic`, and **only the debounced effect passes `{ automatic: true }`** -- the Generate button, Force re-render, Ctrl+Enter, the editor's save-and-render, the storefront and the optimizer follow-up all take the default. Above `estimate_constants.warning_threshold_seconds` (default 60) the two diverge: a **user-initiated** render still opens `ConfirmRenderDialog`, the blocking Radix alertdialog, exactly as before; an **automatic** one renders nothing and opens nothing -- it raises a non-blocking sonner toast (`toast.auto_render_skipped`, on one fixed id so a run of slider edits replaces the notice instead of stacking it) and the render waits for an explicit Generate. `pendingEstimate` is recorded either way. Below the threshold an automatic render is untouched: it renders silently. Why: gridfinity's cadquery `bin` default estimates ~2 min, so every visit to that project used to open a modal the visitor never asked for and froze the UI until answered -- and cancelling left the same empty viewer a skip produces. A new caller that is not a direct response to a user action must pass `{ automatic: true }` |
| Undo/Redo | Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z for parameter undo/redo; 50-entry history stack. Any `setParams()` call with `history: true` (default) truncates the redo stack |
| Viewer shortcuts | `O` toggle orthographic camera, `C` toggle clipping plane, `M` toggle measure tool, `?` toggle keyboard shortcut help dialog, `[` toggle sidebar show/hide, `]` toggle console show/hide. Non-modifier keys, ignored when focus is on text inputs |
| AM viewer tools | Cross-section clipping (axis selector + position slider), point-to-point measurement (two-click raycaster), wall thickness heatmap (backend trimesh analysis, pro+), overhang angle visualization (backend face normal analysis, color ramp green->yellow->red, configurable threshold, pro+), exploded view (displacement slider, multi-part only), adjustable lighting (brightness + environment preset), model info panel (dimensions, volume, triangle count, part count), unit system toggle (mm<->inches, display-only conversion), version history browser (git log), keyboard shortcut help overlay (`?` key), resizable sidebar and console panels (desktop, drag handle + `[`/`]` keyboard shortcuts, sizes persisted to localStorage), parameter geometry preview (hover parameter controls to see directional arrows + range labels for dimensional params, amber glow on affected parts for all params; disabled during assembly/diff/loading; auto-infers axis from label or uses explicit `preview_hint` in manifest; cached geometry ghost overlay shows semi-transparent purple ghost meshes at min/max values when IDB-cached variants exist, with breathing animation respecting prefers-reduced-motion) |
| E2E test patterns | Use Playwright's `toHaveText`/`toBeEnabled` assertions instead of `waitForTimeout` + `textContent()`. Auto-render caches results -- change a param to bust cache before testing slow/error mocks. `editSliderValue` commits via Enter key. Native `<input type="color">` cannot be programmatically set in Playwright. Landing E2E tests in `12-responsive/` require `LANDING_URL` env var (skipped otherwise). Browser audit tests in `23-browser-audit/` run against a REAL backend with no API mocks, and **no Docker** (PR #76 -- the old `docker compose` stack never once came up on `madfam-runners-blue`): `.github/workflows/e2e-audit.yml` (nightly 03:00 UTC) apt-installs OpenSCAD + Redis and starts `python app.py` on :5000 plus `apps/worker/render_worker.py` directly on the runner -- the API never renders inline, it enqueues to the worker over Redis and answers 503 without its heartbeat -- and Playwright's own `webServer` serves the built Studio with `vite preview` on :5173, whose `/api` + `/static` proxy to :5000 is inherited from `server.proxy` in `vite.config.js`. Run with `npx playwright test --project=audit` (serial, 180 s per test); locally you must bring up backend + Redis + worker yourself -- `dev.sh` starts neither Redis nor the worker. Skips are per GROUP and per TEST: `skipIfNoBackend(request, testInfo, requiredSlugs = PUBLIC_AUDIT_SLUGS)` skips a describe when the backend is unreachable, `checks.openscad.ok` is false, or a required cartridge is not served; `hasProject()`/`skipUnlessProject()` skip one test with a stated reason -- so a client-private cartridge (an `update = none` submodule under `private-projects/`, absent from a normal checkout) reports SKIPPED instead of failing, and is only present when the workflow is dispatched with `include_private_projects=true` (MADFAM_BOT_PAT). Conventions: name the project from `project.json` in a `PROJECT_NAME` const per spec (gridfinity is "Gridfinity", not "Gridfinity Extended"); `goToRealProject()` registers `autoCancelRenderWarning()` -- a `page.addLocatorHandler()` that cancels the Long Render Warning before every action, because one-shot dismissals could not hold (the modal returns on every param/preset settle); a test that WANTS that dialog calls `expectRenderWarning()` first, which `clickGenerateWithWarning()` and `triggerAndWaitRender()` already do. Since #82 an automatic render is skipped with a toast and opens no modal at all, so the handler is a no-op for those and only user-initiated Generates raise one; reach a mode whose id is not in its label with `sidebar.selectModeByLabel()` (gridfinity `baseplate_scad` is labelled "Baseplate (OpenSCAD Extended)"); `triggerAndWaitRender()` proves a render by EVIDENCE -- Generate observed disabled, or the render console text changing -- confirms the dialog when one appears, clicks Generate explicitly when the app started no render on its own, and throws when neither signal was ever seen, so it can never pass on a render that did not happen. **Assert what is on screen**: keep `.filter({ visible: true })` on every tab/canvas count -- it states what the assertion means, and the mobile controls sheet still mounts a second copy of the sidebar's contents while open (before #81 it was load-bearing: both layout trees were mounted at once and a phone had four canvases, three of them `display:none`). Mode tabs also need the `[role="tablist"][aria-label="Mode selection"]` scope (the sidebar's Design/View/BOM/Export tablist comes first in the DOM). **The harness needs a tier that can render**: auth-off alone does not unlock CadQuery, so the workflow sets `HARNESS_TIER=premium` (docs/AUTH.md) -- it must name a tier in `tiers.json` (the deprecated `madfam` still normalises to `premium`), because an unknown value is dropped with only a log line and the job silently runs as `guest` again; the upsell dialog is never auto-dismissed -- `assertNoUpgradePrompt()` fails fast instead, as does `assertStudioLoaded()` for the manifest error screen. **Find a project by searching**: the commons is 500+ cartridges paged at 60, so fill the projects searchbox with the slug rather than scrolling the pager. **Drain the render queue between groups**: one worker serves the suite and the Studio never cancels an in-flight render when a page goes away, so `drainRenderQueue()` runs in each spec's `afterAll` and after any failed test, and `waitForRenderDone()` reports the worker's queue depth in its timeout message (run #171 starved a gridfinity render behind another group's abandoned work). Full conventions: `apps/studio/e2e/tests/23-browser-audit/README.md`. Default browser projects (chromium/firefox/webkit) exclude the audit suite via `testIgnore` |
| Export formats | `export_format` validated per engine (OpenSCAD: stl/3mf/off native + obj/glb/gltf via trimesh conversion; CadQuery: stl/step/glb/gltf/3mf/obj/vrml/amf; Implicit: stl native + obj/glb/gltf/3mf/off via trimesh). Dual-engine fallback routes OpenSCAD/Implicit to CadQuery for STEP/GLB/GLTF when `cq_file` present. Static STL parts converted on-demand. All STL renders auto-convert to GLB for web delivery. Non-GLB downloads trigger a dedicated `renderParts()` call with `exportFormat` to generate the target format on-demand; the 3D viewer always displays GLB from auto-render cache. Format selector only visible when manifest declares `export_formats`. Format buttons use `flex-wrap` to prevent overflow on narrow screens with 7 formats |
| Print estimation | Overlay computes volume from Three.js geometry; estimates are heuristic approximations, not slicer-accurate |
| Shared tokens | Both apps import `packages/tokens/colors.css` -- edit tokens there, not in individual app CSS |
| Embed mode | `?embed=true` hides studio header/banners for iframe embedding. Production nginx must allow `frame-ancestors` for embedding domains |
| Responsive hooks | `useIsMobile()` / `useIsTablet()` / `useIsDesktop()` / `useIsLandscape()` from `hooks/system/useMediaQuery.js`. Uses `window.matchMedia`; in tests, `setup.js` defaults to `matches: false` (desktop mode). Call `globalThis.__setMediaQuery(query, true)` to simulate mobile/tablet, `__resetMediaQueries()` to reset. Camera view buttons render as both `<select>` (mobile) and `<button>` (desktop) -- use `getAllByText` in tests |
| Mobile layout | Studio mobile (<768px): header overflow DropdownMenu with 44px menu items, mobile "Projects" link in header, editor as bottom Sheet with drag handle indicator (landscape capped at 75dvh), AI dismiss backdrop with `phone-landscape:top-10` + `phone-landscape:max-h-[calc(100dvh-2.5rem)]`, console expand/collapse bar. `StudioSidebar` accepts a `variant` prop (`desktop`/`mobile`/undefined): `variant="desktop"` renders only the desktop panel, `variant="mobile"` renders only the mobile bar, undefined renders both (backward compat -- `App` always passes an explicit variant, so only `StudioSidebar.test.jsx` reaches that path). **Exactly one layout tree is mounted.** `App.tsx` and `StudioMainView.tsx` each choose their subtree with `useIsDesktop()` -- `(min-width: 1024px)`, i.e. Tailwind's `lg`, the same breakpoint as the `hidden lg:flex` / `lg:hidden` classes, which are kept so CSS and JS agree but are no longer what does the hiding. Consequences to rely on: one `<canvas>` and one WebGL render loop per page (it was four -- both App halves handed the same `viewerContent` to a StudioMainView that split again, three of them inside `display:none`); `viewerRef` always points at the viewer on screen (it used to be claimed by whichever `<Viewer>` mounted last, the hidden mobile one); a single `#main-content` skip target instead of a duplicate id; and no hidden second copy of Generate, the console `role="log"` panel, `SidebarContent` or the hamburger, so e2e locators resolve to one element without `:visible` disambiguation. Crossing 1024px remounts the tree -- the viewer re-creates its canvas, while params, parts and render results live in `ProjectProvider` above it and survive untouched. Desktop layout in `App.jsx` uses `ResizablePanelGroup` (horizontal) wrapping sidebar + viewer; sidebar has a collapse button (`onCollapse` prop) and a floating expand button when collapsed. Mobile layout is the bottom bar + Sheet described above, now mounted only below `lg`. Panel sizes persisted via `usePanelLayout` hook (localStorage, debounced). `overscroll-behavior: contain` on body prevents pull-to-refresh during 3D viewer interaction. All layout containers use `h-dvh` (not `h-screen`) to respect mobile dynamic browser chrome. "Powered by" byline uses `hidden xl:block` (1280px+, not `lg:`) to avoid header cramping at 1024px tablet landscape. StorefrontView and PresetGallery use Tailwind (not BEM) with responsive grid (`grid-cols-1 xs:2 sm:3`). SynthesisModal uses `p-4 sm:p-6` padding, `min-h-[100px] sm:min-h-[150px]` textarea. ForkDialog has `max-h-[90dvh] overflow-y-auto` for landscape phones. OnboardingWizard uses `p-4 sm:p-6`. EditStep mode inputs stack vertically on mobile (`flex-col sm:flex-row`); parameter table inputs use `min-h-[44px] md:min-h-0` with wider mobile widths (`w-20/w-18`). Sidebar action buttons use `grid-cols-2 sm:grid-cols-1 phone-landscape:grid-cols-2` for mobile 2-col layout. Landing mobile: carousel at `h-[60vh]` with FOV reactive via matchMedia listener, ContactShadows skipped, dpr capped 1.5, carousel uses `phone-landscape:h-[70vh]` with truncated project titles; carousel loads `manifest.json` (auto-generated by `prerender-carousel.sh`) to gate GLB fetches -- only projects listed in the manifest attempt model loading (avoids 404 console noise). Landing ES and EN pages have content parity: Hero, ProjectGallery, BeforeAfter, ForMakers, ForCreators, HowItWorks, OpenSource, CallToAction (ES also has "Choose Your Adventure" cards). Landing header Escape key closes mobile menu; mobile menu uses `overflow-y-auto` with `mt-12 phone-landscape:mt-8`. Hero uses `text-2xl xs:text-3xl` for 320px screens, `phone-landscape:min-h-[80vh]` with landscape text scaling. Hero "Launch Studio" CTA has `min-h-[44px]`. Hero animations prefixed with `motion-safe:`. Landing `scroll-margin-top: 3.5rem` (reduced from 5rem). Landing concept pages use `pt-24 sm:pt-20` for notched devices, `py-12 sm:py-24 space-y-12 sm:space-y-24` for tighter mobile spacing. Landing sections (ProjectGallery, HowItWorks) use `py-16 sm:py-24` + `mb-8 sm:mb-12`. CallToAction uses `py-16 sm:py-24 px-4 sm:px-6` + `text-2xl xs:text-3xl sm:text-4xl`. OpenSource stats cards use `gap-3 sm:gap-6` + `px-4 sm:px-6 py-2 sm:py-3`. ProjectGalleryGrid card titles use `min-w-0` for truncation in flex; descriptions use `line-clamp-2`. Landing feature cards have `group-active:` touch feedback alongside hover. Admin sidebar slides in as mobile overlay with backdrop |
| Safe areas | Studio + Landing + Admin use `viewport-fit=cover` and `env(safe-area-inset-*)` CSS utilities (`pb-safe`, `pt-safe`, `px-safe`, `pl-safe`, `pr-safe`) for notched devices. Applied to: studio PrintEstimateOverlay (both inline and overlay variants), AI panel (`pr-safe` for landscape), StudioSidebar bottom sheet, admin sidebar (`pl-safe`), landing header, mobile menu, footer. Tailwind `xs: 360px` and `phone-landscape` custom screen variants in all three app configs (studio, landing, admin). The phone-landscape key must NOT be named `landscape` -- that collides with Tailwind's built-in `landscape` variant, which wins and drops the `max-width: 1023px` guard |
| Touch targets | All interactive elements enforce WCAG 2.5.8 minimum 44px touch targets on mobile/tablet via `min-h-[44px] min-w-[44px]`. Touch targets persist through `md:` (768px) breakpoint -- `sm:` (640px) is too early for touch-primary small tablets. **IMPORTANT**: Do NOT combine explicit `h-X` with `min-h-[44px]` -- in Tailwind, `h-7` (28px) overrides `min-height: 44px`. Use `min-h-[44px] md:h-X md:min-h-0` pattern instead. Inputs use `text-base` on mobile to prevent iOS Safari auto-zoom (global rule in `index.css` forces 16px on `select/input/textarea` below 768px); text size resets use `md:text-sm`/`md:text-xs` (not `sm:`). AI chat input uses `text-base md:text-xs` to prevent iOS zoom. SynthesisModal textarea uses `text-base md:text-sm`. Slider numeric inputs have `inputMode="decimal"` for mobile number pad. 3D viewer container has `touch-action: none` to prevent browser gesture conflicts with Three.js OrbitControls. Focus-visible rings are 3px/4px offset on coarse pointer devices. Onboarding wizard inputs (EditStep, UploadStep) enforce 44px touch targets and mobile-friendly padding; SaveStep buttons use `flex-wrap` + `min-h-[44px]`. PrintEstimateOverlay selects use `py-2 md:py-0.5` + `min-h-[44px] md:min-h-0`. ComponentPicker and grid preset buttons use `min-h-[44px] md:min-h-0` with `flex-wrap`. TpmsTopologyControl buttons enforce `min-h-[44px]`. EnergySliderControl range thumb enlarged to 44px via webkit/moz pseudo-element selectors; track uses `h-3 md:h-2` (12px on mobile). AuthButton OAuth dropdown items use `py-3 md:py-1.5` + `min-h-[44px] md:min-h-0`. GitPanel file checkboxes, diff summary, and 3D diff button use `min-h-[44px] md:min-h-0`. ColorGradientControl inputs use `h-11 md:h-8` + `min-h-[44px] md:min-h-0`. Controls color input uses `h-11 min-h-[44px]`. ProjectSelector uses `h-11 min-h-[44px] text-base md:text-sm`. StudioHeader "Projects" links use `min-h-[44px]`; share toast and language dropdown use `max-w-[calc(100vw-2rem)]` to prevent overflow; "Powered by" uses `text-xs` (WCAG AA minimum). App.jsx projects view icon buttons use `min-h-[44px] min-w-[44px]`. BomPanel rows use `py-2.5 md:py-1.5` with supplier links `flex md:inline-flex min-h-[44px] md:min-h-0` for full-width tap. ExportPanel accordion triggers, download buttons, and format buttons use `min-h-[44px]`/`min-w-[44px]`. ScadEditor file tree items, delete buttons (always visible on mobile), tab close buttons, new file button, and AI toggle use `min-h-[44px] md:min-h-0`. AiChatPanel buttons use `min-h-[44px] md:h-X md:min-h-0` pattern (not `h-X min-h-[44px]`). Landing CTA buttons use `min-h-[44px] inline-flex items-center justify-center`. Hero "Launch Studio" link uses `min-h-[44px]`. Landing footer links use `min-h-[44px] inline-flex items-center`. Landing carousel selects use `text-base md:text-sm` for iOS zoom prevention. Custom tooltip component supports touch devices via `onPointerDown` toggle with 2s auto-dismiss. Viewer GizmoHelper uses responsive margin (`[40,40]` mobile / `[60,60]` desktop); loading overlay text/progress bar responsive (`text-base sm:text-xl`, `w-32 sm:w-48`) |
| Scroll affordances | BomPanel and Controls presets show thin scrollbar on mobile via `.scrollbar-thin` utility (4px, themed). Desktop hides scrollbar on presets (`sm:no-scrollbar`). Gallery category buttons use horizontal `snap-x` scroll on mobile, `flex-wrap` on desktop |
| Admin responsive | AdminShell has collapsible sidebar: `w-48 lg:w-56`, fixed overlay on mobile (<md) with backdrop, relative layout on desktop. Hamburger toggle in mobile header. ProjectList uses stacked card view on mobile (`sm:hidden`), table on desktop (`hidden sm:block`) with `overflow-x-auto` and `min-w-[500px]` |

## Do NOT Edit

- `apps/studio/src/components/ui/*` -- Shadcn managed
- `node_modules/`, `dist/` -- generated artifacts
- `.github/workflows/*` -- change only with explicit CI/CD intent

## Deployment

| Target | Method |
|--------|--------|
| Deploy runners | Every job in `deploy.yml` runs on `${{ vars.DEPLOY_RUNNER_LABEL != '' && vars.DEPLOY_RUNNER_LABEL || 'madfam-runners-blue' }}`. Unset -> the shared pool, exactly as before. Set to a dedicated runner label -> deploys stop queueing behind PR CI on the shared pool. Both arms are MADFAM-operated runners; there is no GitHub-hosted arm (ADR-010) |
| Enclii PaaS | Publish after successful exact-source main CI; manual dispatch uses the same [source gate](docs/operations/release-source-gate.md). Verify serving images and behavior after promotion -- `yantra4d-landing` at yantra4d.com, `yantra4d-studio` at app.yantra4d.com, `yantra4d-backend` at api.yantra4d.com, `yantra4d-admin` at admin.yantra4d.com |
| Docker | `docker compose up` (backend + studio + landing + admin, local) |
| Local | Flask dev server (5000) + Vite dev server (5173) + Astro dev server (4321) + Admin dev server (5174) |

## Further Docs

- [`llms.txt`](llms.txt) -- LLM-optimized project overview (llmstxt.org spec)
- [`llms-full.txt`](llms-full.txt) -- Comprehensive LLM context (all docs inlined)
- [`docs/index.md`](docs/index.md) -- Platform documentation hub
- [`docs/reference/manifest.md`](docs/reference/manifest.md) -- Manifest schema and extension guide
- [`docs/architecture/web_interface.md`](docs/architecture/web_interface.md) -- Full-stack architecture details
- [`docs/guides/graph-cartridges.md`](docs/guides/graph-cartridges.md) -- Authoring node-graph cartridges, graph format 1.1, and editing a fork in the Studio graph editor
- [`docs/operations/user-projects-storage.md`](docs/operations/user-projects-storage.md) -- Where forks, imports and onboarded cartridges are written: the user-projects volume, backup and restore
- [README: Related repositories and contracts](README.md#-related-repositories-and-contracts) -- the keystone, both commons, asset-shells and pravara-mes, each linked at the document that defines its contract
- [`docs/architecture/sim4d-extraction.md`](docs/architecture/sim4d-extraction.md) -- What was taken from sim4d and what was left
- [`docs/operations/cross-ecosystem-interventions.md`](docs/operations/cross-ecosystem-interventions.md) -- Items owed to Yantra4D from other platforms
- [`docs/operations/render-artifact-storage.md`](docs/operations/render-artifact-storage.md) -- Render artifact store: filesystem default, S3 backend, operator flip runbook and rollback
- [`docs/reference/generator-output.md`](docs/reference/generator-output.md) -- GOC-1 `variables.json` sidecars: the per-part `instance_id`/`variables_url` render fields, their gates, and the `RENDER_GENERATOR_OUTPUT` / `RENDER_INJECT_FULL_PARAMS` / `RENDER_MATERIAL_INJECTION` flags
- [`docs/reference/fashion-cabinet-consumers.md`](docs/reference/fashion-cabinet-consumers.md) -- The Fashion Cabinet bridge back-edge: who consumes our cartridges, and what breaks CI
- [`docs/guides/ai-features.md`](docs/guides/ai-features.md) -- AI Configurator and Code Editor
- [`docs/guides/verification.md`](docs/guides/verification.md) -- STL quality verification system
- [`docs/guides/wasm-mode.md`](docs/guides/wasm-mode.md) -- Client-side rendering fallback
- [`docs/guides/devx-guide.md`](docs/guides/devx-guide.md) -- Onboarding external SCAD projects
- [`docs/guides/troubleshooting.md`](docs/guides/troubleshooting.md) -- Common issues and solutions
- [`docs/audits/codebase-audit.md`](docs/audits/codebase-audit.md) -- Full platform assessment
- [`docs/audits/usability-audit.md`](docs/audits/usability-audit.md) -- Browser-based UX testing
- [`docs/audits/browser-audit-2026-03.md`](docs/audits/browser-audit-2026-03.md) -- Responsive/mobile browser audit with screenshots
- [`docs/audits/full-stack-audit.md`](docs/audits/full-stack-audit.md) -- Full-stack architecture audit
- [`docs/audits/enclii-verification-prompt.md`](docs/audits/enclii-verification-prompt.md) -- Deployment verification steps
- [`docs/architecture/typescript-migration.md`](docs/architecture/typescript-migration.md) -- Gradual TypeScript adoption strategy
- [`packages/sdk/README.md`](packages/sdk/README.md) -- Headless SDK API documentation
Per-project docs live in `projects/{slug}/docs/`.

<!-- END LEGACY_CLAUDE_IMPORT -->

## Repository boundary

Read [the public repository boundary](./docs/PUBLIC_REPO_BOUNDARY.md).
Owns the solid-model Studio, render API, render worker and model configuration experience. Solid cartridges are consumed from the pinned solid-hyperobjects commons; schemas and validators belong to hyperobjects-spec.
