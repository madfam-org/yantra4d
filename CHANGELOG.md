# Changelog

All notable changes to the Yantra4D Platform will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Versioning convention:** This project is pre-1.0. Minor bumps (`0.x.0`)
> mark sprint/phase milestones. Patch bumps (`0.x.y`) are bug-fix-only releases
> within a sprint.

---

## [Unreleased] — Sprints 13–15

### Phase 7: forward kinematics for the live twin (lane W4-P7VIEW)

- `apps/studio/src/lib/kinematics/`: forward kinematics on the keystone's compiled model
  (`hyperobjects.assembly-kinematics` 1.0.0), mirroring `y4d_spec.assembly` operation by
  operation (CPython's compensated `sum`, `math.radians`, the placement walk). It covers
  joint values (driven, followers), the §9 machine bindings and the placement.
- Golden parity: `parity.test.ts` reproduces the keystone's pose goldens for A
  (23 poses), the FPV frame and the kinematic gantry, string for string. The goldens are
  read from the keystone at the pinned SHA (`Y4D_KEYSTONE_DIR`), which the studio CI job
  checks out.
- Pose sources: `PoseSource`, a manual source, and a fetch-based SSE reader for pravara's
  `pravara.machine-motion/1` stream (Authorization header, seq check, latency stats).

### Added
- **Graph core 1.3 in the Studio and renderer.** The graph editor now lists the
  same operations the renderer accepts, including slots, tapered and twisted
  extrusions, sweeps, lofts and repeated parts. Both conformance workflows check
  against the version of Hyperobjects Spec that includes this engine.

- **Material looks in the Studio viewer** (2026-12-24). A part can be drawn as printed plastic with
  layer lines, brushed metal, wood, glass or acrylic, or fabric, tinted by its colour. **Every part
  now opens as printed plastic** unless its manifest names a real-world material (`parts[].look`):
  60 parts in 25 cartridges so far, among them rivets, buckles, picture frames and a microscope
  slide. View → Color and finish has a finish beside each part's colour; the choice is
  saved per project like the colour, "No texture" gives back the old surface, and Reset to Defaults
  clears it. Patterns are computed in the shader, so there are no image files. Parts marked
  `glass: true` use the new clear look, which halves GPU time per frame on `custom-msh` (6.3 to
  3.0 ms). See docs/architecture/material-looks.md.
- **The `music` domain** (2026-12-19), in step with hyperobjects-spec 0.25.0: the manifest
  schema accepts it, and the Studio filter, the landing cards, the placeholder tiles and the
  guides name it. On the landing, `music` cartridges file under the mechanical category.
- **Mesh oracle seam with an optional geom-core backend** (lane G4, 2026-10-18).
  `apps/api/services/engine/mesh_metrics.py` (`MeshOracle`: `TrimeshOracle`,
  `GeomCoreOracle`) now answers the Cotiza quote export's volume/area/bbox and,
  under a geom-core mode, observes integrity at render completion in the worker.
  `MESH_ORACLE=trimesh` (default, unchanged behaviour) | `geomcore` | `both`
  (trimesh numbers returned, `mesh_oracle_parity` log records,
  `mesh_oracle_parity_mismatch_total{metric}`). The geom-core wheel is installed
  only with `--build-arg GEOM_CORE_WHEEL_URL` + `GEOM_CORE_WHEEL_SHA256`; a
  non-required `mesh-oracle-differential` CI job runs the differential suite
  against the v0.1.0 cp311 wheel. See docs/guides/production-checklist.md
  "Mesh oracle (geom-core)".
- **Graph Engine Wave D: Expressions, Select, Reflect, Polyline And Bounded Revolve**
  — graph format 1.1, built as far as the Voron 2.4 assembly A printed parts need
  (lane P8-ENGINE, 2026-10-04).
  - **G-EXPR.** Float, count and condition inputs take `{"expr": "..."}` in the
    safeFormula dialect (`apps/studio/src/lib/safeFormula.ts`), mirrored exactly
    (strict `==`, truncating `%`, eager `&&`/`||`/`?:`). A top-level `parameters`
    object declares the manifest ids a graph reads (default plus an optional
    string→number `map`), and an ordered `derived` list names intermediate values.
    Undeclared or unread names are transpile errors. Expressions are re-emitted from
    their syntax tree, so no document text reaches the generated script.
  - **Nodes:** `select` (a solid chosen by a boolean expression), `reflect` (a pure
    mirror; `mirror` keeps the original), `profile_polyline` (closed line profile,
    expression coordinates) and a **bounded** `revolve`: angle in (0, 360], axis in
    the profile's plane, no axis crossing, reach within 1000 mm, and a valid
    positive-volume result, all checked before or right after the kernel call.
  - **A profile now feeds exactly one node.** A second consumer used to fail at
    render ("No pending wires present"); it is now a validation error.
  - The node catalog gains per-param `expr` flags, `param_kinds`, the `expression`
    contract and the new limits; `graph.schema.json` gains the 1.1 shapes. A 1.0
    graph transpiles byte-for-byte as before.
  - **Landing order:** the keystone re-vendors this engine first, then the pin
    moves, and only then does this change go green on `spec-conformance`.

### Changed
- **Every model shows at positive x, y and z in the Studio** (2026-12-24). The axes and the floor now
  start at the model's lowest corner, and move with it when a parameter changes its size, parts are
  pulled apart or swung open, the grid animation turns, or a parameter sweep plays. Before, they
  stood at the cartridge's own zero, and 619 of 626 published models reached below it. The axis
  numbers moved to the outer side of each axis, where the model does not cover them. Only the
  display changes: downloads, saved cameras and analysis results keep the cartridge's coordinates.
- **`relief` renders on the server by default** (2026-12-24). In the browser, the plaque's opening
  text could take longer than the 120 s limit on a busy computer. Its manifest now sets
  `render.browser_max_estimate_seconds: 10`, so fast devices use the server too. A visitor can
  still pick the browser. The `projects` pin moves by this one commit.
- **Simulation endpoints report only what they computed** (Pro tier).
  - `POST /api/projects/<slug>/simulate/physics` answers **501** with
    `error_code: "physics_solver_unavailable"` and creates no job unless a physics
    solver backend is registered (`configure_physics_solver` in
    `apps/api/tasks/simulation_tasks.py`). Before, it queued a job that waited
    about 3 s and reported 100 frames without running a solver. The PPF script
    generator stays as the solver's input, and a job's frames are now exactly
    what the solver returned.
  - `POST /simulate/optimize` and its status route carry `method: "heuristic"`
    and `approximation: true`. The status route adds `current_score` and the
    log lines read "heuristic score": the number comes from a deterministic
    rule, not from a stress solve. **Deprecated:** `current_sigma` stays in the
    status response for one release as an alias with the same value as
    `current_score`; read `current_score`.
  - `POST /simulate/stress` carries `method: "geometry_proxy"` and
    `approximation: true` next to the existing `stress_proxy_v1` summary.
  - Studio: the physics button disables itself and shows the reason once the
    server refuses; the stress map and the parameter search are labelled as
    estimates (the "FEA" and "AI Topo Optimization" copy is gone), in all six
    locales. The physics request is now actually sent: the handler read a
    `manifest` that was not in scope and threw before the request.
  - Docs: `README.md`, `docs/guides/physics-simulation.md`, `docs/index.md`,
    `docs/cartridges/hyperobject_candidates.md` and `ROADMAP.md` now describe
    this behaviour.
- **Render: User Cartridges Render Their Declared Graph** — in a fork or a
  GitHub import (`project.meta.json` `source.type` `fork`/`github`), a mode that
  declares `graph_file` now renders that graph with the `graph` engine instead of
  its `scad_file` script. A fork's graph is its only editable source, so until
  now a graph edit saved in the Studio was rendered from the unchanged script.
  Commons and private cartridges keep rendering their script (D5: a twin's
  script retires only once parity holds).
  - One resolver, `apps/api/services/engine/render_source.py`, decides the
    render source and engine for every path: `/api/render`, `/api/render-stream`,
    the git HEAD preview and animation frames. The graph executes on the render
    worker through the existing graph → sandboxed CadQuery path; nothing new
    runs in the API process.
  - A user cartridge whose `graph_file` is not a plain relative `*.graph.json`
    path inside the cartridge, or is missing, answers 400 — never a silent
    fallback to the script.
  - The render cache keys on the resolved source's content; for a graph also on
    the manifest's binding map, so a binding-only edit is a new render (this
    closes the graph engine's documented binding cache gap). The worker re-reads
    the manifest for graph tasks, so it renders with the bindings the key was
    computed from.
  - `PUT .../manifest/bindings` validates against a user cartridge's
    `graph_file` graphs too, so binding edits work in a twin's fork.
  - The manifest route's `X-Render-Revision` carries a digest of a user
    cartridge's render sources (`<release>+src.<digest>`).
  - Studio: a graph save bumps a per-project source revision that every client
    render cache key includes, and forces the post-save render, so the preview
    shows the edited geometry instead of cached pre-edit parts.
- **Animation And Git HEAD Renders Run On The Render Worker** — `POST
  /api/projects/<slug>/animations/<id>/render` and `POST
  /api/projects/<slug>/git/render-head` no longer call the render engines from
  the API process. Each frame part, and each HEAD part, is now an ordinary job
  on the render queue, waited on through the same `render:<job_id>` channels as
  `/api/render`. So there is one render path: the worker's cancellation,
  leases, release check and artifact publishing apply, and a gunicorn worker no
  longer runs a kernel for minutes at a time. Both routes keep their request
  and response shapes. Additive: the flipbook stream opens with the `job` event
  (`request_id` + `job_ids`, cancellable with `POST /api/render-cancel`), a
  client that disconnects mid-flipbook cancels its remaining frames, and HEAD
  parts may carry `viewer_url`. Both routes answer 503
  `render_worker_unavailable` without a worker heartbeat, as `/api/render`
  does. A worker without `git` makes render-head answer 503 `git_unavailable`,
  the same as the API's own check. Behaviour fixes that come with the worker
  path:
  - a CadQuery animation renders each part with its own `target_part`;
  - frame base parameters pass the same validation as `/api/render`;
  - a frame's file name carries a digest of its parameters, so two requests no
    longer overwrite each other's frames;
  - the HEAD route renders the cartridge named in its URL, not a `project`
    field in the body;
  - neither route writes the render cache.

  The worker checks HEAD out into a private temporary directory per job and
  removes it when the job ends. The project is resolved from the slug, and the
  entry file must resolve inside the checkout. New task fields:
  `source: {kind: "git_head", entry}` and `payload.cache_write`; see
  `apps/api/services/engine/worker_dispatch.py`. A guard keeps it this way:
  `tests/unit/test_engine_guard.py` fails if an API module imports the CadQuery
  engine or its pool, or if `create_app()` loads them, and
  `services/engine/engine_guard.worker_only` makes the CadQuery entry points
  raise inside a request.
- **Forks And Imports Are Written By Their Creator** — the account that forks a
  cartridge or imports a repository is recorded at creation (its token `sub`
  and a timestamp, kept outside the cartridge in `<write root>/.owners/`, so it
  never enters git, a push or a download). The write routes now accept that
  account or an `admin`; anyone else gets 403 `not_cartridge_owner`. A fork or
  import made before this change has no recorded creator and is admin-only.
  With auth disabled, forks and imports are writable only in local development
  mode (Flask debugger on), the same rule private projects follow. `git/pull`,
  `git/push` and `POST /api/github/sync` are now guarded too, and admin flags apply only to
  writable cartridges (a commons cartridge answers `read_only_cartridge`).
  `GET /api/projects/<slug>/meta` reports the caller's `can_write` and
  `is_owner`. Studio: "Fork to edit" replaces the editor on cartridges you
  cannot write, and assembly editing is shown only on cartridges you can write.
- **A Fork's Manifest Names The Fork** — forking copied `project.json`
  verbatim, so the fork kept its source's `project.slug`: the project listing
  (which keys on that slug) hid the fork, and the Studio, which waits for a
  manifest whose slug matches the URL, stayed on "Loading project..." after
  "Fork & Edit". The fork route now sets `project.slug` to the new slug. A
  GitHub import likewise stores the manifest under the slug it was imported
  as, whatever slug the submitted manifest carried.
- **Fork And Import Reserve Their Slug Atomically** — the new cartridge's
  directory is created with an exclusive `mkdir` before copying or cloning. Of
  two concurrent forks or imports to the same slug, one succeeds and the other
  gets 409 `slug_in_use` without touching the first one's directory (previously
  the failing request's cleanup could remove it). A failed clone removes only
  the directory its own request created.
- **Image: include git for the editor's version-control features; degrade
  cleanly without it** — the API image (used by both the API and the render
  worker) and the dev image now install `git`, which history on first save,
  commit/diff/log, GitHub import/sync and render-HEAD shell out to. On a host
  without it, saves proceed untracked instead of failing, and the git and
  GitHub routes answer 503 `git_unavailable`.
- **Tighter CadQuery render environment** — the CadQuery render subprocess (and
  the warm pool) now runs with a minimal environment rather than a full copy of
  the parent's: only the Python, locale, fontconfig and OCCT/CadQuery variables
  it needs, a writable `HOME`, and `PYTHONPATH` limited to the curated cartridge
  roots. The render runner enforces an import **allowlist** (known-safe packages
  plus sibling cartridges on the curated roots) as defence in depth over the
  shared sandbox's denylist, in Yantra4D's runner layer so the vendored
  `commons_sandbox` core is untouched. The processes that spawn CadQuery children
  (render worker, API) are set non-dumpable on Linux so a same-UID child cannot
  read the parent's `/proc` memory. The render log returned to clients is bounded
  in size and scrubbed of credential-shaped content (the full log still reaches
  the server's own logs). AI synthesis now writes only the file types it is
  designed to emit (OpenSCAD source and manifest). Manifest file references
  (`scad_file`, `cq_file`, `graph_file`, `static_stl`) must be relative paths
  without control characters or `..` segments that resolve inside the cartridge
  directory; in user-authored cartridges they must also use `[A-Za-z0-9_./-]`.
  A mode with any other reference is not renderable (400). New scan derived the
  allowlist from every commons CadQuery script; all of them still render.

- **Persistent writable storage for user projects** — user-authored cartridges
  (forks, GitHub imports, onboarding, AI synthesis) now live in their own root,
  `USER_PROJECTS_DIR` (`/app/user-projects` in the image, a gitignored
  `user-projects/` locally), separate from the release-shipped commons and
  private roots, which stay read-only. It resolves after the curated roots, a
  new slug must be free in every root, and it is kept off `OPENSCADPATH` and the
  CadQuery `PYTHONPATH`. A fork of a read-only source is now itself writable.
  The API logs user cartridges hidden by a later curated slug at startup.
  `docker-compose*.yml` mount a `user_projects` volume. Operator note:
  `docs/operations/user-projects-storage.md`.
- **Read-Only Commons Cartridges, Enforced On The Server** — the API now writes
  only into a cartridge it created for someone: a fork or an imported repository
  (`project.meta.json` `source.type` `fork` or `github`). A built-in commons
  cartridge, or any cartridge with a missing, unreadable or unknown source type,
  answers every write with 403 `read_only_cartridge` and is left untouched — no
  file, no manifest edit, no `.git`. Covered routes: `PUT`/`POST`/`DELETE`
  `/api/projects/<slug>/files` (including the SCAD editor autosave),
  `PUT /manifest/assembly-steps`, `POST /assembly-steps/write`,
  `POST /git/connect-remote` and `POST /git/commit`. The Studio already offered
  "Fork to edit" for these cartridges; the server now applies the same rule.
  Forks and imports behave exactly as before, and privacy (`project_locked`)
  and tier checks still answer first. The Studio assembly-steps editor now
  reports a refused save (any non-2xx) instead of toasting "saved".
- **The Commons Pin Lands At `solid-hyperobjects@b0fa7147` — 500 → 495 Cartridges**
  — the `projects` submodule, verified against a stand-in until now, is pinned at
  the real commons. The content differs from the stand-in in two ruled ways, and
  every generated artifact moved with it rather than being edited by hand.

  **Five cartridges left whole, slugs reserved** (ADR-021: a hyperobject whose
  *origin* licence is not CERN-OHL-W-2.0 leaves the commons and comes back
  clean-room). `keyv2` (GPL-3.0), `stemfie` (GPL-3.0-or-later), `multiboard`
  (CC-BY-NC-SA-4.0), `polydice` (BSD-2-Clause) and `rugged-box` (CC-BY-NC-SA-4.0
  on vendored upstream files). **All 495 remaining cartridges are
  CERN-OHL-W-2.0** — the licence-exception table in `README.md` is gone, replaced
  by the reserved-slug table.

  **`gridfinity` is CadQuery-only.** Its OpenSCAD side (modes `cup`,
  `baseplate_scad`, `lid`, 17 of its 27 parameters, 4 of its 7 presets and the
  `gridfinity_extended` GPL gitlink) left with ADR-021's dead-gitlink cleanup:
  2 modes, 10 parameters, 3 presets remain. `glia-diagnostic` also dropped an
  unreferenced vendored BOSL2 copy (no behaviour change).

  **Counts, all generator-sourced**: cartridges 500 → **495**; with declared CDG
  interfaces 486 → **485**; carrying a licence 500 → **495** (now 495 of 495
  CERN-OHL-W-2.0, was 496 of 500); **dual-engine 21 → 19** — `gridfinity` and
  `stemfie` both left the set, so the drop is two, not one. Distinct external
  standards 317 → 314. Regenerated: `COMMONS.md`, `docs/commons-catalog.json`,
  `docs/interfaces/mating-candidates.json`,
  `docs/strategy/VALUE-EXTRACTION-AUDIT.md`, `apps/landing/src/data/projects.ts`,
  `apps/studio/src/config/fallback-manifest.json`, and the `README.md` counts
  block.

  **Two latent defects surfaced by the swap, both fixed.**
  `ManifestProvider.getDefaultColors()` read only `parts[].default_color`, while
  419 of 495 cartridges spell the field `color` (66 use `default_color`, 6 both).
  It returned undefined for the large majority and nobody noticed, because the
  only test covering it asserted on a `default_color` part that has now left —
  offline/WASM part colours were blank. It reads both spellings now.
  `VERIFIED_PARITY_PROJECTS` in `apps/api/tests/scripts/geometric_regression.py`
  was `{stemfie, gridfinity}` — the two cartridges that just stopped being
  dual-engine — so the geometric-parity gate's blocking half could no longer fire
  on anything. The allowlist is **empty and says so loudly** in the run summary;
  it is deliberately NOT refilled from the 19 surviving dual-engine cartridges,
  because membership asserts *measured* parity and no such measurement exists for
  them.

  **`check_licenses.py` reports a stale acknowledgement instead of dropping it.**
  `KNOWN_NC_EXPOSURE` names `rugged-box`, which no longer exists; the entry is
  kept, and a new non-blocking `STALE` severity prints it every run. Deleting it
  silently is how an acknowledged NC exposure becomes an unacknowledged one when
  the slug returns.

  **Known cross-lane item:** `gridfinity`'s manifest still declares
  `compatible_with: ["multiboard"]`, a reserved slug —
  `mating-candidates.json` now reports `author_declared_links_out_of_scope: 1`.
  That data lives in the commons repo, not here.

- **The Commons Is Consumed At A Pin — `projects/` Is One Submodule** — RFC 0038
  §9 "Topology P2". The 35 public satellite cartridge repos are absorbed into
  `madfam-org/solid-hyperobjects` with full history and archived, so `.gitmodules`
  goes from 43 entries to 9: six `libs/*`, one `projects` (the commons), and the
  two client-private cartridges, which move to their own root at
  `private-projects/` and keep `update = none`. The commons repo holds each
  cartridge at `<slug>/`, so `projects/<slug>` still resolves and no cartridge
  path in the platform changes.

  **Two cartridge roots.** `Config.PRIVATE_PROJECTS_DIR` (env-overridable) joins
  `CARTRIDGES_DIRS`, and `utils/project_resolver` gains the single ordered search
  every read path now goes through — `project_roots()`, `find_project_dir()`,
  `project_write_root()`. The public commons wins a slug collision; writes
  (onboarding, forking, GitHub import) always target the public root but check
  existence across both, so nothing can shadow a private slug. The
  path-traversal guard is written once and applies per root. Access control is
  unchanged and stays slug-based (`PROJECT_ACCESS_GRANTS`, docs/AUTH.md).

  **The engine fixture leaves the commons.** `cq-hyperobject-test` was never a
  Commons object — the catalog and licence audit always excluded it — but it sat
  in `projects/`, which is why the API served one project more than the commons
  held (501 over 500 at the time). It is vendored at
  `apps/api/tests/fixtures/cartridges/` from
  `madfam-org/cq-hyperobject-test@c970dbc`. **The API now serves exactly the
  commons count** — 495 today, plus whatever mounts under `private-projects/`.
  (Verified: `ManifestService.discover_projects()` returns 496 = 495 commons +
  one client-private cartridge.)

  **Every submodule-aware gate re-based.** The "submodule-backed vs vendored"
  distinction (34 cartridges) no longer exists, and four gates would have gone
  silently green rather than failing: the #86 ratchet in `validate_manifests.py`
  is re-targeted to "the `projects` submodule is initialised and non-empty" (and
  cannot fail on the private mounts, which are out of its scope by
  construction); `generate-landing-projects.mjs` gates on the commons carrying at
  least one cartridge; `generate_commons_catalog.py` gives every cartridge one
  `clone` shape pointing at the commons repo, plus `source.repo`;
  `check_licenses.py` drops the "published as its own repo" severity;
  `derive_mating_candidates.py` now reads every cartridge instead of skipping
  the 34 satellites for determinism (495 scanned / 0 out of scope, was 466).
  `value_extraction_audit.py`'s docstring claimed 35 submodule-backed cartridges
  where the truth was 34 and is now 0 — corrected (open item F5).

### Removed
- **The Satellite-Era Bump Machinery** — `update-submodules.yml` (weekly, bumped
  all 43 submodules), `bump-submodule.yml` (a `repository_dispatch` receiver
  that pushed straight to `main`, one per cartridge repo), `project-ci-reusable.yml`
  and `project-ci.yml` (which each cartridge repo called to fire that dispatch),
  and `scripts/propagate_ci.sh` / `scripts/ci/propagate_project_ci.{sh,py}`
  (which pushed a CI template into the `madfam-org/<slug>` repos). One commons
  repo means one pin, so all of it is replaced by a single scheduled
  `bump-commons-pin.yml` that opens a PR when `solid-hyperobjects` main moves.
  Issue #69's dormant 33-repo bump loop is retired by construction rather than
  fixed; its `DISPATCH_TOKEN` / org-toggle guard is carried over verbatim so the
  replacement fails loud, not silent.

- **Top Tier Renamed `madfam` → `premium`, With a Permanent Alias** — ADR-006
  Decision 4: a company name was doing duty as a tier name on a MADFAM product,
  and `premium` is already dhanam's top tier. The ladder is now
  `guest | essentials | pro | premium`, and `premium` is the key in
  `apps/api/tiers.json`, the top of `TIER_HIERARCHY`, and what every output
  emits — `/api/me` (`tier` and `entitlement.resolved_tier`), `/api/tiers`, the
  `X-RateLimit-Tier` header, and the 403 upsell copy.

  **The alias guarantee: `madfam` is accepted forever, on every input path.**
  This is not a deprecation window with an end date. Janua's machine-token claim
  builder still synthesises the literal `yantra4d_tier: "madfam"` for any client
  holding a `yantra4d:`-namespaced scope, and an operator's `TIER_OVERRIDES`
  Secret may still say `madfam` — so the alias is load-bearing in production
  today. A token, a `TIER_OVERRIDES` value, or a `has_tier()` argument carrying
  the old name resolves to `premium` and seats exactly the same entitlements:
  unlimited renders, unlimited AI requests, GitHub sync, every export format,
  and access to private projects. **No Kubernetes Secret needs rotating and no
  consumer needs to re-mint anything.** Removing the alias would silently
  downgrade live callers to `essentials` (`resolve_tier` fails closed), so
  `LEGACY_TIER_MAP` is treated as permanent contract, pinned by tests.

  Aliases resolve in one place, `_normalize_tier`, which is the funnel
  `resolve_tier` and the config parser both go through — no call site knows an
  alias exists. The deprecation note is logged **once per process per alias**
  rather than once per request, because the alias sits on the hot path.

  The local-dev unlock is named by constant, not by string. `effective_tier()`
  (`middleware/auth.py`), which the render-time and download-time export-format
  gates share, returns `TOP_TIER` when auth is off and Flask debug is on. The
  literal it replaced would have survived the rename without a red test — the
  gates normalise their argument — while going out verbatim as
  `X-RateLimit-Tier` and ranking as guest in every hierarchy comparison.

  Studio: one helper (`src/lib/tiers.ts` — `tierAtLeast`, `normalizeTier`,
  `TOP_TIER`) now owns every tier comparison that used to be a hard-coded
  string, so a cached `/api/me` still reporting `madfam` grants what `premium`
  grants instead of gating a paying user out. Tier display names are i18n keys
  (`tier.name_*`) in all six locales, and the cloud-render upsell string is no
  longer hard-coded English. The unlimited rate-limit display from #78 is
  unchanged.

  **Deliberately unchanged: the checkout SKU.** `plan=yantra4d_madfam` still
  goes to dhanam. The SKU slug lives in tulana's catalog, not in this repo, and
  is a different namespace from the tier name; `billing.ts` now maps tier to
  plan id through an explicit table rather than deriving one from the other
  (ADR-006 Decision 5 — writing a plan id into the claim seats a paying
  customer in `essentials` with no error anywhere).

### Added
- **A Writable Graph Editor In Studio (G-EDITOR)** — the Graph view of a
  `.graph.json` source is now an editor, not a picture: a palette driven by
  `graph-node-catalog.json`; drag-to-connect with socket type and loop checks;
  add, delete and disconnect; an inspector where each numeric param is a literal,
  a manifest binding or (when the catalog marks it `"expr": true`) a safeFormula
  expression; a panel for graph 1.1 declared parameters (with option → number
  maps the author enters) and ordered derived values; validation on every edit,
  linked to the node, socket or param at fault; render preview through the
  existing render path; and `.graph.json` export. **Saves go to a fork only** (or
  an imported repository); a commons cartridge is edited in the buffer and offers
  "Fork to save". New route `PUT /api/projects/<slug>/manifest/bindings` sets or
  clears `binding` on existing manifest parameters of a fork, validated against
  every graph source and written atomically. The read-only `GraphCanvas` is
  replaced by `components/editor/graph/`.
- **Derived CDG Mating-Rule Candidates (PROPOSED)** — `scripts/qa/derive_mating_candidates.py`
  reads the CDG interfaces the cartridges already declare, derives the mating rules
  those declarations imply, scores each candidate against the author-written answer
  key, and proposes a ratification order. Output is
  `docs/interfaces/mating-candidates.json` plus the narrative in
  `docs/strategy/CDG-MATING-RULES-PROPOSAL.md`. Nothing is ratified by this: the
  document is explicitly **PROPOSED**, and the only thing CI enforces is that the
  derivation is not stale — `--check` runs in the `manifest-sync` job, so a manifest
  that changes what the interfaces imply cannot leave the proposal describing a
  commons that no longer exists.
- **Rasters for the 174 Cartridges That Had None** — every cartridge that shipped
  only the type-on-flat SVG placeholder now has a real thumbnail: 348 WEBP files
  (two sizes each), wearables first. `docs/strategy/TRIM-GLYPHS.md` lands with them —
  the notion→cartridge→parameter inventory behind Fashion Cabinet flats v2, mapping
  each garment notion to the cartridge that makes it and the parameter that sizes it.
  The landing gallery reads each card's raster from what is on disk, so
  `apps/landing/src/data/projects.ts` was regenerated in the same wave.
- **SIXTH-100 Strategy (proposed)** — `docs/strategy/SIXTH-100-STRATEGY.md` ranks
  candidates for cartridges 501–600 by leverage × demand, computed from
  `docs/commons-catalog.json` at 500 cartridges and from the Fashion Cabinet
  indexes. Proposed, not ratified: it commits nothing and nothing in CI enforces it.
- **Browser-First Render Placement** — The visitor's browser is now the DEFAULT
  place a render runs; the server is the exception. `decideRenderPlacement()`
  (`apps/studio/src/services/engine/renderPlacement.ts`) is a PURE function with
  an 11-rule precedence table: four HARD rules first (the MODE's engine is
  `cadquery`/`graph`/`implicit`, manifest `render.server_only`, a wasm bundle
  that is unavailable or names `unsupported`/`unresolved`, and an `export_format`
  the browser kernel cannot emit), then `?render=` /
  `VITE_RENDER_MODE`, the visitor's placement preference, capability tier, this
  session's browser failures for the slug, the estimate budget, the SOFT
  `force_backend` hint, and finally **browser**. The export-format rule is per
  REQUEST, not per cartridge, and it sits **above** `?render=wasm` and above the
  visitor's own preference: the worker writes one `/output.stl` and has no
  converter, so a placement choice cannot make the kernel emit STEP. `useRender`
  forwards the export panel's format on every render, so without that rule a
  cartridge set to `step` rendered STL in the browser and the download saved it
  as `.step` — and skipped both of #87's tier gates, which sit only on the
  server's generation and retrieval paths. A soft server decision flips
  back to the browser when `/api/health` says the server is unreachable; a hard
  one does not. Engine is resolved PER MODE by `effectiveModeEngine()`, mirroring
  `ProjectManifest.mode_engine()`, so the 8 dual-engine cartridges keep their
  OpenSCAD modes on the free path. New `RenderPlacementControl` in the sidebar
  shows the placement, the deciding rule, and an Auto/Browser/Server choice —
  and never shows a quota next to a browser render.
- **Device Capability Probe** — `services/engine/renderCapability.ts` classifies
  a device `capable | limited | incapable` from static signals (WebAssembly,
  SIMD via a 29-byte `i8x16.splat` module, `hardwareConcurrency`, `deviceMemory`,
  mobile, `crossOriginIsolated`, Save-Data / `prefers-reduced-data`) **plus** a
  one-shot micro-benchmark run in the worker, cached in `localStorage` under a
  versioned key and re-probed after 7 days. A signal the browser withholds reads
  as *unknown* and neither promotes nor demotes. A probe that could not run at
  all is trusted for 1 hour, not a week, so a CDN hiccup cannot pin a device to
  metered renders.
- **`GET /api/projects/<slug>/wasm-bundle`** — Hands the browser worker the whole
  filesystem for a cartridge in one response: the transitively resolved
  `include`/`use` closure (allowlisted to `projects/` and `libs/`), the fonts
  base64'd, and a `fonts.conf` generated by the same `fontconfig_xml()` the
  native renderer uses. Honest about its limits: `unsupported` (`import`,
  `surface`, `unresolved_includes`) and `unresolved` both mean a server render is
  required. Refusals: 400 `engine_not_wasm`, 403 `project_locked`, 404
  `project_not_found`, 413 `bundle_too_large` (24 MiB / 600 files). ETag'd and
  cacheable for public projects, `no-store` for private ones. Never rate limited
  beyond the app-wide default — every request it satisfies is a server render
  that never happens.
- **Manifest `render.*` keys** — `render.server_only` (boolean, the HARD server
  pin) and `render.browser_max_estimate_seconds` (number, a per-cartridge browser
  budget replacing the per-tier default of 45 s capable / 15 s limited), both
  added to `packages/schemas/project-manifest.schema.json`.
- **Render Artifacts Behind a Storage Abstraction (ADR-014)** — Finished renders
  now go through an `ArtifactStore` (`apps/api/services/storage/`) instead of
  straight to a shared directory, with two backends: `fs` (today's static
  directory, **the default**) and `s3` (any S3-compatible endpoint, path-style
  addressing, MinIO-compatible). The point is the coupling this removes: the
  render worker writes artifacts into `/app/backend/static` and the API serves
  them from that same path, so the two can only run in one pod sharing an
  `emptyDir`. Split them and every render succeeds and then 404s on download —
  quietly, with the cache recording the artifact as present. With
  `RENDER_ARTIFACT_STORE=s3` there is no shared filesystem to split.
  **Nothing changes by default.** Under `fs`, publishing an artifact that a
  render already wrote to its final path is an `os.path.samefile` no-op — no
  copy, same inode, same mtime, so a volume with a hard `sizeLimit` does not
  double and the GC's mtime ordering is untouched — and the read path stays on
  `send_from_directory`/`send_file`, so `ETag`, `Last-Modified`,
  `Content-Length`, conditional 304s and range requests are byte-for-byte what
  they were. `tests/e2e/test_artifact_store_serving.py` compares real responses
  against the pre-change Flask calls, header for header.
  URLs are unchanged on both backends (`/static/<slug>_preview_<hash>_<part>.<fmt>`),
  which is what keeps #78's private-project gate and the download route's access
  checks applying with no change — both parse the artifact *name*. Object-store
  artifacts are **streamed through the API**, never redirected to a bucket URL,
  so those gates run on every request; there is deliberately no presigned-URL
  path in the S3 backend. Credentials come from the standard `AWS_*` environment
  variables only and are never held on a config object. `s3` **fails closed and
  loud at startup** (`HeadBucket`) in both the API and the worker rather than
  accepting renders it cannot serve back. The render cache now records store
  **keys** rather than absolute paths and validates entries with
  `ArtifactStore.exists`, so a key missing from the store is simply a cache miss
  — which is what makes flipping the flag safe in both directions, rollback
  included. `/api/health` reports the store kind (kind only: the endpoint and
  bucket stay out of an unauthenticated response). k8s manifests carry the
  settings on both containers with the endpoint and credentials as `optional:
  true` Secret references, so the pod starts without them; the bucket is
  provisioned by the operator through Enclii.
  The **read** side goes through the store too, which is what makes the flag
  actually flippable: the render GC lists and deletes through it (so age expiry
  works against a bucket instead of sweeping an empty scratch directory and
  leaving every artifact in place forever); the three routes that each globbed
  the static directory for "the latest render" — wall-thickness and overhang
  analysis, the FEA stress overlay, the Cotiza quote — share one store lookup;
  and the verifier and printer upload, which need a real file rather than a
  stream, get one from `local_artifact()` — the artifact's own path under `fs`,
  a temporary download removed afterwards under `s3`. The streamed read path
  answers `Range` (206 with `Content-Range`, 416 when unsatisfiable, `If-Range`
  honoured) and `If-None-Match`/`If-Modified-Since` (304), with ranges pushed
  down to the bucket rather than sliced in the API pod. `/static` is now served
  by a single store-backed rule on both backends — Flask's built-in `static`
  endpoint shadowed the app's own view and is no longer registered — so the two
  backends send identical headers, `Cache-Control: no-cache` included, and a
  private project's artifact is `private, no-store` with no validator reaching
  an unentitled caller either way. See
  [`docs/operations/render-artifact-storage.md`](docs/operations/render-artifact-storage.md)
  for the operator flip runbook and the rollback (flip the flag back).
- **Value-Extraction Audit re-measured against the 500-cartridge commons** —
  `docs/strategy/VALUE-EXTRACTION-AUDIT.md` was the last document reasoning in
  `x/326` ratios, a denominator that stopped existing when the commons reached
  500. The 2026-08 findings are preserved verbatim as a dated point-in-time
  record; a new dated 2026-09 section re-measures every one of them. New
  `scripts/qa/value_extraction_audit.py` recomputes each ratio from
  `projects/*/project.json`, `docs/commons-catalog.json`, the studio locale
  files and the CDG family taxonomy in `apps/api` (stdlib only), prints a
  metric/numerator/denominator/ratio/delta table, and offers `--json`,
  `--write` (regenerate the table the document embeds) and `--cohorts` (split
  the commons into the 324 cartridges present at the audit commit and the 176
  added since). Recomputing the 2026-08 rows over that first cohort returns the
  published figures exactly — 300 `engine: cadquery`, 287 with constraints, 310
  with `material_awareness`, 294/30/16 material flags — which is what makes the
  delta column a comparison rather than two unrelated measurements. Figures the
  audit stated that are judgement, frontend import-graph reachability, or
  another QA lane's output are listed as not-recomputable rather than
  approximated with a proxy. Before measuring anything the script asserts the
  on-disk cartridge count against the catalog's `counts.cartridges`: 34
  cartridges are submodules and *every* dual-engine cartridge is one of them, so
  an uninitialised checkout would under-count silently and still print a
  plausible table. `--check` runs as one self-contained step in the existing
  `manifest-validation` CI job, and `scripts/tests/test_value_extraction_audit.py`
  adds 30 tests. What the re-measurement found: constraint coverage down 8.0 pp
  (64.2% on new cartridges vs 88.6% on audit-era ones), quadrilingual
  (de/fr/pt/zh) coverage down 6.6 pp as new keys landed untranslated, the public
  landing gallery stalled at 326 of 500 cartridges, `recycled_material_toggle`
  up from 16 to 98, and the Fashion Cabinet bridge surfaced as 72 wearables /
  49 flange interfaces / 53 bridge READMEs, none of which existed in 2026-08.
- **Fashion Cabinet consumers back-edge (blocking)** — The hardware bridge now
  pins in both directions. Fashion Cabinet vendors a slice of our commons
  catalog and resolves its `hardware_ref` notions against it, so its CI has
  always known when we moved; ours knew nothing, and renaming a parameter here
  went red days later in someone else's repo. Their published
  `yantra4d-consumers.json` (contract `yantra4d_consumers_v1`) is now vendored
  at `docs/interfaces/fashion-cabinet-consumers.snapshot.json`, commit-pinned to
  the fashion-cabinet commit it came from, and
  `scripts/qa/refresh_fc_consumers.py --check` resolves every linked claim in it
  against our own manifests — 87 cartridges consumed, 299 linked consumers, 960
  parameter references. Blocking in the `manifest-validation` CI job: rename a
  parameter a garment drives and the failure names the garment, the cartridge
  and the parameter, in the pull request that makes the change. Unlinked claims
  (their `wanted` list — `hammer-loop` is a solid a garment is waiting on) are
  reported and never enforced. Offline, stdlib-only, no timestamps; `--check`
  also rejects a hand-edited snapshot, and `--check-upstream` (network, not in
  CI) reports drift against the pin. Docs:
  `docs/reference/fashion-cabinet-consumers.md`.
- **Multi-Rack Mode (custom-msh)** — New 6th mode producing 2–5 contiguous
  staining racks joined front-to-back (Y-axis, default) or side-by-side (X-axis).
  Y-axis stacking: racks share diamond grid junction guards at Y boundaries,
  solid end walls at front/back, handle walls on left/right spanning full depth.
  X-axis stacking: racks share solid handle walls (with carry handle) at
  junctions, continuous diamond grid guards on front/back. New `multi_stack_y`
  checkbox (default ON) toggles stacking direction. `multi_rack.scad` refactored
  with axis-aware geometry: `handle_wall()`, `plain_end_wall()`,
  `junction_guard_xz()`, `continuous_side_guards()`, parameterized segment
  positioning. `multi_num_racks` parameter (slider 2–5), preset, and
  `multi_rack_body` part (render_mode 5). 1494/1494 studio tests passing.

### Security
- **Render Cancellation Is Scoped to the Caller's Own Jobs** — the render
  WebSocket channel's `cancel` action called a cancel-everything orchestrator alias
  with no auth, no scope check and no rate limit, so any anonymous client could
  kill every in-flight render on the single backend replica. `cancel` is now always
  refused on the socket and the alias is deleted. `POST /api/render-cancel` is the
  supported path and it is a **capability**: it cancels only the `request_id` /
  `job_ids` the caller was handed on its own render stream. `{"all": true}` still
  reaches `cancel_all_renders()` but sits behind `require_role("admin")`. An empty
  body is refused with 400 `cancel_target_required` rather than silently meaning
  "everything".
- **Every WebSocket Channel Authorises the Read** — #83 gave the WebSocket module
  an identity but left the two broadcast channels anonymous-readable, on the
  reasoning that a read-only stream discloses nothing. It does:
  `/api/ws/printer/<id>` forwards the same shop-floor status that
  `GET /api/printers/<id>/status` serves behind `@require_tier("pro")`, so
  connecting to the socket instead of calling the route skipped the tier gate
  entirely; `/api/ws/telemetry/<slug>` streams live sensor data for one project,
  including cartridges listed in `PRIVATE_PROJECTS`, which no HTTP route serves at
  all. The matrix is now `render` anonymous (ping/pong; `cancel` refused to
  everyone), `printer` at the `pro` tier its HTTP twin requires, and `telemetry`
  signed-in **plus** the private-project gate — resolved through
  `project_access.project_view_denied_reason`, a response-free sibling of
  `check_project_access`, so the HTTP and WS answers cannot drift. A refused reader
  gets one `error` frame and is closed before any payload, before the MQTT queue is
  read, and without occupying a per-IP connection slot. `AUTH_ENABLED=false`
  short-circuits both gates exactly as `@require_tier` does. Anonymous gained no
  capability; two channels lost capabilities they should never have had.
- **Export-Format Downloads Are Gated at Retrieval, Not Only at Generation** — the
  tier check sat on the render that produces a file and not on the route that hands
  it over, so a guest who knew a `step`/`glb` filename got a 200.
  `export_format_allowed(effective_tier(), fmt)` now runs on the download route
  after the access-control check; `scad` stays source-gated, and a missing
  premium-tier artifact answers 403 rather than 404 so the refusal does not depend
  on whether the file happens to exist. `effective_tier()` and
  `export_format_denied_response()` moved to `middleware/auth.py` so the
  render-time and download-time gates share one binding instead of two that can
  drift.
- **Stale JWKS Is Served While a Refresh Is Failing** — `PyJWKClient` is now the
  fetcher only; `middleware/auth.py` owns a stale-while-revalidate cache: fresh →
  serve, expired → refresh and on failure warn, mark stale and keep serving,
  unknown `kid` → one refresh, stale past the ceiling or never fetched → fail
  closed. Single-flighted with backoff. New settings `JWKS_CACHE_LIFESPAN`,
  `JWKS_STALE_MAX_AGE`, `JWKS_REFRESH_BACKOFF`. A Janua blip no longer logs
  everyone out of a running deployment, and an indefinitely unreachable issuer
  still fails closed rather than trusting an ancient key set forever.
- **The Legacy Manifest, Config, Estimate and AI-Session Routes Answer the
  Private-Project Gate** — the private-project check landed on the current routes
  but the older single-project aliases still served a private cartridge's manifest,
  its config, its estimate and an AI session against it. All four now go through
  the same `can_view_project` path as everything else.
- **A Missing Project's 404 Names the Slug, Not the Filesystem** —
  `manifest.py::load_manifest` interpolated the resolved manifest path into its
  error, and every manifest route answers a missing project with
  `{"error": str(e)}`. Because `_resolve_project_dir` falls back to
  `Config.SCAD_DIR` for a slug it cannot resolve, the body disclosed the
  deployment's absolute filesystem path *and* the name of the single-project
  default — in production, `gridfinity`. The message now names the requested slug
  and nothing else; the path is still logged at ERROR, which is the useful half.

### Changed
- **CI Builds, Type-Checks and Tests the SDK** — no job touched `packages/sdk`, so a pull
  request that changed it was green without being tested. The new `sdk` job runs the type
  check, the tests and the build, then loads the CommonJS and ES module files by package
  name and checks the type declarations. `ci-success` requires it.
- **Dependabot's Pull Requests Can Pass CI** — GitHub gives Dependabot's runs no
  repository secrets, so seven jobs stopped at checkout with an empty token whatever
  the update changed. Those checkouts now fall back to the run's own token; the
  submodules they fetch are public. The commons prerender's smoke run does the same.
- **Pushes Are Classified Too — the Deploy's Digest Bump No Longer Reruns the
  Full Matrix** — the `changes` job classified pull requests only, so merging a
  PR ran the whole matrix for the merge commit and then ran it *again* for the
  `deploy(yantra4d): update digests` push that `deploy.yml` makes straight
  afterwards — a push that writes only `k8s/production/kustomization.yaml`, a
  file no job in `ci.yml` reads. That path is now negated in the filter and the
  job classifies `push` events as well: a pull request is diffed through the
  REST API against its base, a push with git against `github.event.before`,
  which is why the job gained a push-only `fetch-depth: 0` checkout and a
  "Resolve the push base" guard. It still fails **closed** — an all-zero
  `before` (new branch, first push), a `before` no longer reachable after a
  force push, an empty filter output, or any other event classifies as code —
  and `scripts/tests/test_ci_changes_classification.py` executes the job's own
  shell to pin exactly that. `deploy.yml` already excluded the kustomization
  from its own triggers for the same reason; this is the other half of the rule.
- **The Registry Login Is a Script, Pinned by Its Own Test** — the retry loop
  #107 introduced was inline YAML duplicated across eight steps in `deploy.yml`'s
  four build jobs, so nothing could run it outside a deploy and its backoff was
  only ever exercised by a real GHCR outage. It is now
  `scripts/ci/registry_login.sh`, called from a `run:` step, and
  `scripts/ci/tests/test_registry_login.sh` covers it in the `ci-scripts` job:
  the suite stubs `docker` and `sleep` on `PATH`, so no registry is contacted and
  the 10/20/30/40 s backoff is asserted as recorded data rather than waited out.
  The script also exits 2 immediately when a credential arrives empty — an unset
  `secrets.*` reaches a step as an empty string, which `set -u` cannot catch.
- **Unit Tests for the QA Lanes That Had None, and a Pinned `ruff`** — eight of
  the `scripts/qa` gates were enforcing the commons in CI while being covered by
  nothing themselves, which is the same "green for the wrong reason" failure
  they exist to catch; `scripts/tests/` now carries suites for the licence,
  OpenAPI, sandbox-sync, compliance, catalog-generation, graph-catalog, i18n and
  fallback-manifest checks. Two of them cannot live only in
  `manifest-validation`, because that job installs neither PyYAML and
  openapi-spec-validator nor trimesh and numpy and the modules would silently
  skip: `test_check_openapi.py` runs again in `openapi-validation` and
  `test_verify_parity.py` in `backend`, where the dependencies already exist.
  `ruff` was installed unpinned, so the rule set CI enforced was whatever ruff
  had released by the time the job started; it is now `0.16.5` in both `ci.yml`
  and `apps/api/requirements-dev.txt`, with `scripts/tests/test_ruff_pin.py`
  failing if the two ever disagree. `apps/api/pyproject.toml` pins the rules; the
  version pins the engine that reads them.
- **`verify_parity` Compares Real Dual-Engine Pairs and Survives a Sandbox
  Rejection** — it resolved a mode's OpenSCAD source from `scad_file` and handed
  that path to OpenSCAD, but CadQuery-only cartridges point `scad_file` at their
  own `.py` as a placeholder, so OpenSCAD was being asked to parse Python and
  every pair "failed". Candidate selection now mirrors
  `generate_commons_catalog::_engine_support`: a real `.scad` plus a real `.py`,
  a placeholder `scad_file` is skipped rather than rendered, a declared-but-absent
  file fails and an inferred-absent sibling skips. A CadQuery sandbox rejection
  (`SystemExit`) no longer kills the whole audit. Measured on the real
  dual-engine set it went from "everything fails" to 10 of 29 pairs passing —
  which is why the docs now call the Geometric Parity Guarantee an **intent**
  rather than an enforced invariant. It is still not a CI lane and wiring it in
  would fail the build on day one.
- **Ten Parity-Fixed Cartridges Pinned; `dual_engine` 22 → 21** — the parity
  triage fixed real geometry defects on both kernels across ten cartridges
  (blind holes, a rail channel cut outside its body, a hollowed housing, doubled
  hook widths, unfilleted pockets, inverted miters, wrong manifest defaults);
  each fix merged in its own cartridge repository and is pinned here at that
  repository's `main`. `implicit-lattice-hyperobject` stopped claiming an
  OpenSCAD kernel it never implemented, so `counts.dual_engine` goes 22 → 21 and
  `counts` OpenSCAD-declaring goes 32 → 31 in `docs/commons-catalog.json`,
  `COMMONS.md`, `README.md` and the value-extraction audit. The studio's offline
  fallback manifest was resynced from the pinned gridfinity manifest (five
  presets `cup_scad` → `cup`). Re-measured, `verify_parity` reports **18 of 28**
  comparable pairs passing, up from 10 of 29.
- **State-Aware E2E Waits Instead of Absent-Button Waits** — webkit shard timing
  flakes on the shared pool came from specs waiting on buttons that are unmounted
  for the whole of a render, or sleeping on mocks. The studio sidebar root now
  publishes `data-render-state="rendering|idle"`, derived from the `loading` flag
  that already renders Processing.../Cancel, so it introduces no state of its
  own; the page object waits on that reported state (`waitForRenderOutput`,
  `waitForRenderState`, `cancelRenderAndWaitForIdle`, held routes) and
  `editSliderValue` converges on the value the app actually commits — clamped,
  step-rounded, display-rounded, with the inches path mirrored — under a shared
  phase budget inside the 60 s test timeout. No test was skipped, disabled or
  weakened.
- **Registry Logins Retry With Backoff Instead of Dying On One Timeout** —
  `docker/login-action@v3` has no retry of its own, so a single transient network
  failure at login killed a whole build job, and because *Commit Image Digests*
  needs all four builds it killed the deploy. Deploy run 33633417615 was lost that
  way twice on 2026-09-02, both times on `net/http: TLS handshake timeout` reaching
  GHCR, while the other build jobs logged in to the same registry seconds later.
  Both logins in all four build jobs are now a `run:` step keeping the exact
  credentials the action used: the password goes in on stdin under `set +x` so
  nothing is echoed, and the login is retried five times with a 10/20/30/40 s
  backoff before the job fails with a message naming the registry. A matching
  `docker logout` runs in an `if: always()` step, mirroring what the action did in
  its post step.
- **CI Bounds `apt-get` and the Cache Restore, Lints `apps/worker`, and Stops
  Cancelled Runs Holding the Concurrency Group** — four unrelated ways CI was
  spending the shared pool badly, all observed on 2026-09-02. (1) An unreachable
  `git-core` PPA hung an e2e shard for 28 minutes until the job timeout, so every
  `apt-get` is now bounded (`timeout 300`, `Acquire::http/https::Timeout=30`,
  `Acquire::Retries=3`) with the offending source removed first. (2) A studio
  npm-cache restore stalled at 87 % for the full `SEGMENT_DOWNLOAD_TIMEOUT_MINS`
  default of ten minutes when a fresh `npm ci` takes twenty seconds; the workflow
  now sets it to `"2"`, turning a stalled restore into a cheap miss. (3)
  `apps/worker` — the process every render actually executes on — was linted by
  nothing, because `backend`'s `ruff check .` runs under
  `working-directory: apps/api` and no other job installs ruff; it now runs
  `ruff check --config apps/api/pyproject.toml apps/worker`, pointing at the API's
  own config rather than copying the rule set into a second file that can drift.
  (4) The `always()` aggregators (`ci-success`, `e2e-report`) still queued on a run
  the concurrency group had cancelled, holding the group while the superseding head
  waited; both now use `!cancelled()`, which reports exactly the same thing for
  every run that was not cancelled. The checkout-heavy budgets were widened to
  match what those checkouts actually cost: `manifest-validation` and
  `metadata-consistency` to 10 minutes, `studio` to 20.
- **Deploys Diff Against the Last SUCCESSFUL Deploy** — deploy change detection
  compared against the newest push, and `deploy.yml`'s concurrency group is serial,
  so GitHub keeps only ONE pending run per group and a third push REPLACES the
  queued second one. The replaced run never executes and its commits are never
  examined by any path filter: on 2026-09-02 merges #541 → #542 → #543 landed back
  to back, the surviving run saw only #543 (backend-only), and the Studio image
  #542 needed was never built. `scripts/ci/last_successful_deploy_sha.sh` now
  resolves the head SHA of the last successful deploy and hands it to
  `dorny/paths-filter` as the base, so a dropped run is harmless — the next run
  still sees every path that changed since the last shipped commit. Every non-zero
  exit means *build every service*; an unresolved base is never read as "nothing
  changed". Pinned against recorded API fixtures by
  `scripts/ci/tests/test_last_successful_deploy_sha.sh` in the `ci-scripts` job,
  which runs on docs-only pull requests too because it guards the machinery that
  skipping relies on. Single-service rollouts are health-checked rather than
  assumed.
- **Quality Ratchets: Uninitialised Submodules Fail, i18n Parity Is Gated, the axe
  Gate Widens to Serious** — three checks that could pass for the wrong reason.
  `scripts/qa/validate_manifests.py` now treats a `projects/<slug>` submodule that
  checked out empty as a FAILURE rather than a skip, and the local escape hatch
  `--allow-uninitialised-submodules` is never set in CI — a partial checkout must
  not be able to pass the job whose whole point is judging the commons. Locale key
  parity became a hard gate in its own `i18n-audit` job (a missing key ships
  untranslated UI), with the hardcoded-string count ratcheted against
  `scripts/qa/i18n_baseline.json` so the existing backlog does not block unrelated
  work but adding to it does. The accessibility gate widened from `critical` to
  `serious`, and the #59 click workaround was retired.
- **CI Skips the Browser Matrix on Documentation-Only PRs** — every job in
  `ci.yml` ran on every pull request, so a README-only change queued the full
  ten-shard Playwright matrix — ten jobs with a 30 minute cap each — on the same
  shared self-hosted pool a production deploy waits in. A new `changes` job now
  classifies each pull request first: **docs-only** (every changed file is a
  `*.md`, or under `docs/`, `apps/docs/`, `runbooks/`, or `.github/*.md`) skips
  the browser matrix and its report, the studio, landing and admin builds, the
  backend suite and the geometric parity check; **anything else is code** and
  runs exactly what it ran before. A pull request touching documentation *and*
  code is code, and (until #113 below) a push to `main` always ran everything.
  The classification
  uses `dorny/paths-filter` pinned to a commit, with
  `predicate-quantifier: every` so a file counts as code unless every
  documentation pattern excludes it, and the decision step fails closed: only a
  filter that ran and answered exactly `false` skips anything. No test was
  skipped, disabled or quarantined — the suite a code change runs is unchanged.
- **`ci-success` Can Now Actually Fail** — the single required check depended on
  nine jobs with the default `if: success()`, which meant a dependency that was
  skipped *or failed* left `ci-success` itself skipped, and a skipped required
  check is treated as passing. It now runs unconditionally and inspects
  every dependency's result: `failure` or `cancelled` anywhere fails it,
  `skipped` counts as passing. (The condition shipped as `if: always()` and was
  narrowed to `if: ${{ !cancelled() }}` in #106 — see *CI Stops Cancelled Runs
  Holding the Concurrency Group* below — which changes nothing about what it
  reports and stops a cancelled run's aggregator queueing on the pool.) `cancelled` matters because of the per-PR
  concurrency group added in #84 — a superseded run must not report green.
  `manifest-sync` and `spec-conformance` were added to its `needs`: both already
  ran on every pull request and spec-conformance documents itself as blocking,
  but neither was wired into the one required check, so neither could block a
  merge.
- **Deploy Jobs Take Their Runner From a Repository Variable** — all eight jobs
  in `deploy.yml` were hard-pinned to the shared pool, so a production deploy
  queued behind whatever pull request CI happened to be running: deploy #540's
  Build Studio sat queued from 04:01Z past 04:30Z behind roughly a hundred PR
  shard jobs, and deploy #542 waited behind #540 in the serial deploy
  concurrency group. Each job now resolves
  `${{ vars.DEPLOY_RUNNER_LABEL != '' && vars.DEPLOY_RUNNER_LABEL || 'madfam-runners-blue' }}`,
  the operator-override form ADR-010 already permits, so deploys can be moved to
  a dedicated runner set by setting one repository variable. Unset, the
  expression resolves to the shared pool and behaviour is byte-for-byte what it
  was. Both arms are MADFAM-operated runners; no GitHub-hosted fallback was
  introduced.

### Fixed
- **Solid graph source names.** The script header keeps the graph's file name on
  one line, including names with line breaks. Backslashes and nonprinting characters
  are escaped. Ordinary file names, including spaces and printable Unicode, keep
  their spelling. The same rule applies when rendering a saved graph.

- **The Studio's floor reaches past large models** (2026-12-24). It ended 250 mm from zero, which
  now stands at the model's corner, so it stopped at the edge of a 254 mm vent cover. It also faded
  out 500 mm from the camera, so there was none under a model like the 815 mm `hinged-platform`.
  The floor now stays under the camera, with no edge in sight, and fades out farther away the
  larger the model is. Under models more than 250 mm from corner to corner its squares are 100 mm
  instead of 10 (10 in instead of 1), as small ones ran together into a grey haze. The axes are drawn
  just in front of the floor, whose lines no longer cut through their numbers.
- **Parts generated with CadQuery show at their real size in the Studio** (2026-12-24). The server
  writes those GLBs in metres, as glTF asks, and the viewer read them as millimetres. After
  Generate, a 201 mm paint roller was listed as 0.2 mm with no volume, the floor grid was gone, and
  the print and brushed-metal textures, which are drawn by the millimetre, did not show. The
  viewer now converts them on load. Downloaded files are unchanged.
- **Switching Modes No Longer Crashes or Loops on 41 Projects** (2026-12-24) — on a project with
  no presets, or whose presets have a `slug` and no `id`, clicking a mode tab swapped the old and
  the new mode without end. `gamepad`, `disc-media`, `flange-plate` and
  `clamshell-dual-screen-handheld` ended on the error screen (React error #185); others, such as
  `jewel-case`, kept swapping tens of times a second. The address never named the new mode, and
  the page followed the address after every render instead of only after a navigation. Now the
  address always names the mode, so a reload, Back and a copied address work there too.
  - On every project, a click no longer goes to the new mode, back, and there again. That
    detour also overwrote values: a size the visitor had changed when the new mode needed another
    preset (`custom-msh`), and the grid preset of `portacosas`.
  - Presets named by a `slug` instead of an `id` (202 presets in 14 projects) now count as
    presets everywhere: the address names them and the storefront marks only the active one.
    On those projects a shared link, or a reload, lost its values to the first preset.
    The storefront's share button works for them, and never copies the word "undefined".
  - On a phone, one tap on a mode took two presses of Back to undo.
- **On a phone, notices no longer cover the mode tabs** (2026-12-24). They appeared over the top of the
  page and took the taps meant for the project list, sign-in, the menu, the settings button and the
  first mode tabs, for up to six seconds. They now stand low, above the console or the AI chat's message
  box. While the settings or the code editor is open they stand at the top instead, left of the
  close button, so that Generate stays free. On a tablet they no longer cover the console strip.
- **The Preview Banner No Longer Covers the View Buttons** (2026-12-24) — the "Prerendered preview"
  banner shared the viewer's top row with the camera buttons and hid some of them: "Isometric" on
  `clamshell-dual-screen-handheld` in a 1100 px window, and two buttons on `book-fold-phone` in
  Spanish even at 1440 px. It now has its own row below them. On a phone it also stays clear of the
  play button that `media-caddy` and `portacosas` show in their grid mode.
- **The Sweep's Status Bar No Longer Blocks the Viewer's Buttons** (2026-12-24) — while a parameter
  sweep rendered or played, its bar lay over the camera buttons and took their clicks: two of four on
  `clamshell-dual-screen-handheld` in a 1100 px window, three at 700 px. It now has its own row below
  them. On a phone it also stays clear of the play button in `portacosas`' grid mode, which the
  "Ready" label no longer hides either, and the model's size panel steps aside while the frames
  render.
- **The Storefront's "Download STL" Downloads** (2026-12-24) — on a shared `?mode=storefront` page the
  button started a render, forced past the cache, and delivered no file. It now makes the file for
  the selected configuration and saves it, waits for a render already on its way instead of
  spending a second one, shows its progress, and says so when there is no file. It also asks for a
  sign-in where the design's `access_control.download_stl` does, as the Export tab always did.
- **The Phone's Controls Sheet Has a Close Button You Can Tap** (2026-12-24) — it was 16 x 16 px with
  its lower half under the tab bar; it is 44 x 44 px, in a row of its own, and speaks the page's language.
- **A Project Opens from the Side It Asks For** (2026-12-24) — the Studio framed every part from
  the same corner and ignored the project's own opening view, though its "Isometric" button was
  shown as pressed. 45 of the 626 cartridges opened from another side than their authors chose:
  a gamepad from its far edge, a paint roller from behind. `relief` also looks from the front now,
  so its text is no longer upside down, and its opening text is 10 mm instead of 12 mm, which the
  plate cut at both ends.
- **Three Cartridges Open from Their Useful Side** (2026-12-24) — the Studio now follows each
  project's own opening view, and three of those views were on the wrong side. The clamshell
  handheld and the book-fold phone opened from behind the raised half; they now face the screens.
  The machine guard shows the drum hood's cable slot and the box cover's notch.
- **The Wall Tile Opens from Higher Up** (2026-12-24) — `multiboard` opened from 13° above the
  board, almost edge-on, so its threaded holes were hidden. It now opens at 33°, like
  `gridfinity-baseplate`.
- **The Studio Says Where a Render Runs, and How Far It Is** — the sidebar went on saying
  "Rendering on our server" after the server had refused a render and the browser was doing the
  work, and "in your browser" when it was the other way round. It now follows the render and
  says why it moved, and the text wraps instead of being cut off at "Rendering in your bro…".
  The chip over the model printed the percentage as seconds: "(10s)" meant 10%.
- **An Untextured Part Is No Longer Drawn Nearly Black** — the server sends the viewer its
  parts as GLB files that name no material, and glTF reads that as bare metal. The same part
  arriving as an STL was drawn as light plastic, so a project changed colour with the format
  it came in. Both now share one surface. It showed on every part set to "No texture" and on
  the opening preview of projects whose parts have different finishes.
- **The Selected Card in the 3D Projects View Has a Back** — the card turns all the way round,
  but its picture was a single plane, so it was gone for half of every turn.
- **Choosing a Material No Longer Opens Panels That Say Nothing About the Part** — with the
  material list back in production, choosing one opened "Semantic Ontology (ISO/EMMO)" and
  "Topological Data Analysis (TDA)", fixed values from the material's own card, in English in
  every language, that read as if they described the model. Both are gone from the Studio;
  the cards and `GET /api/materials` still carry the data.
  - The "Energy Simulation (Digital Twin)" slider now shows only on a project whose manifest
    declares `simulated_energy`, and none does: the API drops an undeclared parameter, so the
    slider changed no render. It also could not keep the value it was moved to; it does now.
  - The list names each vendor once ("PolyMaker PolyLite PLA").
- **Browser Renders Get Their Libraries and Their Letters** — in the API image the shared
  libraries and typefaces were looked for one folder too high, so 18 of the 28 projects with
  an OpenSCAD mode reached the browser without a library they include, and no project
  received a typeface. Opening `hinge-hyperobject` ended in "The model itself was
  rejected" where the browser rendered it, and `relief` came out as a plate without its
  text and was reported as a success. `LIBS_DIR` and `FONTS_DIR` now point into the image.
  - The browser also receives Liberation Sans, the typeface the server uses, so the two
    set the same letters. The shared folder only had a stencil face.
  - The first browser render now checks what it received. If a library or a typeface is
    missing it goes to the server; before, only the second render did.
  - `fasteners` and `framing-hyperobject` still need the server: they include a file from
    another project's folder, which the browser is not sent.
- **Stress Map and Parameter Estimate Work** (2026-12-24). The two buttons over the viewer did
  nothing: each called a function that does not exist before it asked the server. Behind that, the
  request carried no usable sign-in, a parameter estimate was lost whenever the next request reached
  another API process (9 of 12 checks in a local run with four), and the stress values never matched
  the drawn model. Now the stress map colours the parts on screen, on one scale, until it is hidden or
  the model changes. The parameter estimate moves its slider, says what it changed, and Undo goes back.
  Both show that they are working without touching the render's own progress. Both are Pro features:
  other plans see a lock and the upgrade prompt, and a refusal or error shows a message. The
  stress endpoint accepts `mesh_files`, the renders to read. CI's type check now covers the project
  contexts, where it would have found the missing function. See docs/guides/physics-simulation.md.
- **CI Type-Checks Every Studio Component** (2026-12-24). The check left out most `.tsx` files, so a
  call to a function that does not exist could reach production, as it did for the two buttons above.
  It now covers all of them except tests. Four faults a visitor could meet came out of it:
  - "Copy Share Link" in the Export tab did nothing. It copies the link, or says that it could not.
  - "Print Estimate" in the Export tab opened empty, and "Copy Estimate" copied an empty text. Both
    give the time, weight and cost for the material and infill the project starts with.
  - In a comparison pane, the animation button threw an error and the projection button did nothing.
    The panes no longer offer them.
  - A project that names its materials with `label` and `density_g_cm3`, as the manifest guide shows,
    got a weight of "NaNg" and nameless materials.
- **The Upgrade Message Always Names the Feature** (2026-12-24). Closing it and pressing another
  locked feature within about 0.3 seconds opened a message that read "Upgrade your plan to access: ."
  and had lost its free alternatives. Closing the message no longer clears the text of the next one.
- **The Print Estimate Follows the Material Picked for the Model** (2026-12-25). It kept its own,
  usually PLA, so a model set to TPU showed PLA's weight, time and cost. Another material can still
  be chosen in the estimate to compare; it holds until the model's material changes.
  - Resins, powders and Markforged Onyx have no estimate. The panel says so, and names the material
    its figures are for.
- **The Projects Page No Longer Offers "Adapts tolerances to material"** (2026-12-25). About 510
  projects declare it and three changed with the material when tested, so the filter led to projects
  that do not do it. The API still counts the flag; the filter returns when the manifests are right.
- **The Material List Is No Longer Empty in Production** — the Studio's "Material Target"
  offered only "Theoretical (No Compensations)": the API image did not contain `materials/`,
  and the API looked for it one folder too high there. The folder is now in the image and its
  place is a setting, `MATERIALS_DIR`; a change to a material rebuilds the image, and the API
  logs a warning at startup when it finds no materials.
  - A material now changes a server render that reads it: `microscope-slide-hyperobject` is
    scaled by the material's shrinkage (PolyLite PLA: 76.000 to 76.152 mm long), and the slots
    of `microscope-slide-holder`'s OpenSCAD box and drawer widen by its sliding clearance
    (PolyLite PLA: 0.3 mm each, so the 20-slot box goes from 67.8 to 73.8 mm).
    `implicit-lattice-hyperobject` declares PolyLite PLA as its default, so its usual render
    grows by 0.2%. The other projects of the pinned commons keep their geometry, and so do
    renders made in the browser.
  - The Studio renders again when a material is picked. It used to show the model it already
    had, because its cache ignored a setting the project's manifest does not declare.
- **The API Reference Describes the Materials List as It Is** (2026-12-25). `GET /api/materials`
  answers a plain list; `openapi.yaml`, also served as `/api/openapi.json`, said an object with a
  `materials` key.
  - A change to `packages/commons-sandbox` now redeploys the API, which installs that package. It
    rebuilt the web apps only. A test compares the deploy filter with what the API image copies.
- **Choosing TPU No Longer Distorts the Lattice** — `implicit-lattice-hyperobject` came out stretched
  tenfold along its height with TPU chosen, without anybody asking for heat. The implicit engine
  compared 0 °C with TPU's glass transition, -40 °C, and took the part for molten. A material that is
  rubbery at room temperature now softens at its melting point; the other nine are unchanged.
- **The Clamshell Handheld Has Its D-Pad on the Left** (2026-12-25). Facing the screens, the D-pad was
  under the right thumb and the face buttons under the left, in the default model and in all 15
  presets. The two groups swap sides, and the stored previews are drawn again.
- **`relief` Renders Three Times Faster in the Browser** (2026-12-25). A guest who has used up the
  hourly server renders gets the same model for about 11 s of processor time instead of 30.
- **The Lattice Project Names Its Own Engine** — the Studio said the implicit lattice project ran
  on the "CadQuery engine" and held its renders back as if they counted against the free daily
  CadQuery renders. It read the project's engine from a field the API does not send; it now
  reads `project.engine` too, as the server does.
- **Previews No Longer Show Their Triangles** — a project opens on a ready-made preview, with
  every piece of an assembly in one mesh. Where two pieces share a face, the outline drew
  every triangle in it as white lines across flat faces: 81% of the outline of
  `gear-reducer` and 83% of `trouser-hook-bar`. Seven of the 626 previews change; the
  outline of the others, and of a single piece, is the same as before.
- **A Render That Replaces Another No Longer Looks Cancelled** — changing a setting during a
  render starts a new one and stops the old. The old one's cleanup then ran on the new
  one's state: "Rendering…" and Cancel disappeared within a second and the log ended with
  "Render cancelled", with the new render still running. The same happened to a render
  started within half a second of the previous one finishing. A replaced render now
  changes nothing on the page, and Cancel stops the one that is running.
- **The Model on Screen Belongs to the Selected Settings** — changing a setting and then
  changing it back while the new render ran brought the first model back at once, but the
  render still put its own on screen when it finished: the settings said one size and the
  model was another, and a download could save it. The same happened when switching to a
  mode that waits for Generate. A render that finishes for other settings is now kept in
  memory and shown when they are selected again, without rendering twice.
- **Opening a Project No Longer Spends a Free Render** — the Studio renders by itself when a
  project opens, except with an engine that counts against a free plan's daily renders. It
  decided that before it knew the plan: when the plan's limits answered slowly, the render
  went out and used one of a guest's three for the day. It now waits for the limits when
  the engine depends on the plan, and leaves the render to Generate if they cannot be read.
  A plan that includes the engine renders by itself as soon as the limits arrive, and other
  engines do not wait. Pressing Generate works at any time and is not restarted by them.
- **A Slider Works Without a Step** — `step` is optional in the project manifest, but the
  Studio's slider read it without checking, and a project that leaves it out showed
  "Something went wrong" instead of opening. `implicit-lattice-hyperobject` was the only
  one of the 626 to do so. Such a slider now moves in whole numbers.
- **The View Buttons Move In on Small Parts** — a view button never stood closer than the
  distance written in the manifest, so in 81 of the 626 cartridges a small part was shown
  at less than half the size that fits, in the worst case at a sixth. A button now takes
  only the direction from the manifest and stands where the part fits. It measures the
  parts where they are on screen, so an exploded view or a turning grid is whole too. An
  axis seen end-on hides its numbers, which would otherwise cover the part.
- **The View Buttons Show the Whole Part** — Isometric, Top, Front and the other view
  buttons stood the Studio's camera at a fixed point and aimed it at the origin, whatever
  the part's size or place. In the normal (perspective) view they cut the part off in 103
  of the 626 cartridges, and in the images exported from those views too. A button now
  keeps its side, centres the part and steps back until all of it shows. Views with the
  id `detail` stay the close-ups their authors wrote. A button pressed while the camera
  is still moving is no longer undone by the rest of the move.
- **Hidden Settings Stay Hidden** — six projects mark `target_material` with `hidden: true`,
  because it changes nothing in the model, but the Studio ignored the mark and showed it
  beside its own material picker. A hidden setting now has no control in the Studio, as on
  the storefront; its value is still sent with a render.
- **The Lattice Type Can Be Chosen** — `implicit-lattice-hyperobject` renders as a gyroid,
  diamond or Schwarz P lattice, but the Studio showed no control for it: the manifest asks
  for a `custom` widget, and a setting with a widget the Studio cannot draw was left out
  without a word. The three types now have their own buttons, in all six languages, and any
  other such setting gets the ordinary control for its type.
- **The Opening View and the Size Count Every Piece** — after a render of several pieces the
  Studio took its opening view and the "Size" in Model Info from the largest piece alone. In
  26 of the 37 cartridges that render several pieces the size was too small, and in 4 the
  opening view could cut a piece off. Both now use the box around all of them,
  and the print estimate still uses the largest piece, because pieces are printed side by
  side. The opening distance follows from the lens and the canvas, so it fits on a phone and
  shows a flat or long part larger. Rendering the same size again leaves the camera where
  the user put it; it used to jump back as the pieces came in one by one.
- **The Model Shows Without Its Lighting File** — the 3D view took its light from one 1.5 MB
  file and waited for it before showing anything. When the file did not load, "Something
  went wrong" took the place of the model, and of the whole projects page in its 3D
  preview. Both now show at once under a plain light close to the file's, and change to the
  file's own when it arrives. If it does not, the plain light stays.
- **The SDK Builds Again** — `packages/sdk` calls `String.replaceAll`, which the ES2020 type
  library in its `tsconfig.json` does not declare, so the type check failed and the build
  stopped while writing the type declarations. The library is now ES2021; the syntax
  target and the shipped code are unchanged.
- **The SDK Matches Whole Parameter Names in Rules** — `evaluateConstraints` replaced a
  parameter's name wherever its letters appeared. With a parameter `a`, the rule
  `max(a, 3) <= 4` became unreadable and was skipped without a word, and a rule about
  `wall_count` that names no affected parameters was also reported on `wall`. No
  published cartridge was affected.
- **The SDK Checks Every Constraint** — `evaluateConstraints` read only `rule`, the older
  name of a constraint's formula, and skipped the rest without a word: it checked 59 of
  the 1,456 constraints in the 626 published cartridges. It now reads `expression` and
  `applies_to`, and gives the Studio's result on all of them. **Callers will see
  violations that were never reported before.** 571 of the constraints are only warnings:
  pass `{ errorsOnly: true }` to leave warnings out. Parameters that are not passed count
  with their default value. Formulas are parsed instead of run through `new Function`, and
  `YantraConstraint.rule` is now optional in the types.
- **Admin Panel Sign-In** — `admin.yantra4d.com` could not sign anyone in: its Google,
  GitHub and Janua buttons opened a path Janua does not serve, its client id was unknown
  to Janua, and its API calls looked for the token where nothing stores it. The page now
  has one button that opens Janua's hosted login, as the Studio does. The admin's own
  client is declared in `janua.admin-client.yaml` (`docs/AUTH.md`, "The admin panel's
  Janua client").
- **The Deploy Check Waits Long Enough for a Slow API** — the post-deploy health check gave
  up after 6 minutes, and a deploy whose API took about 7 minutes to switch over was reported
  as failed although it had worked. It now waits up to 15 minutes, and still finishes as
  soon as the new version answers.
- **The Commons Jobs Open Their Pull Requests With the Bot Token** — `bump-commons-pin.yml`
  pushed its branch every week and then failed, because the organisation does not let
  `GITHUB_TOKEN` open pull requests and `DISPATCH_TOKEN` was never provisioned.
  `prerender-commons.yml` had the same gap when asked for a PR. Both now fall back to
  `MADFAM_BOT_PAT`, and a failed run links to the page that opens the PR by hand.
- **Older Parts Lists Are Read Everywhere** — the manifest schema still allows two older
  bill-of-materials formats, and `rugged-box` uses one. `/api/projects/<slug>/bom` and
  `/bom/cart` answered 500 for it, the Studio's BOM tab left its hardware out, and its
  storefront page listed nameless rows. The API and the Studio now each have one reader
  for all three formats. The storefront read only the older ones, so it now also lists the
  hardware of cartridges that use the current format.
- **Older Assembly Steps Are Read Everywhere** — `rugged-box`'s steps are only their text,
  another format the manifest schema still allows. They name no parts, so the Studio never
  offered its assembly guide. The guide now shows them in every mode and leaves the model
  as it is, and the assembly editor, the steps API and the project docs script read them too.
- **PDF Datasheets Work Again** — "Generate Datasheet" answered 500 for every published
  cartridge, because the PDF expected a plain-text description and every manifest
  translates it. The PDF and HTML datasheets now print the description in the requested
  language, read the older bill-of-materials and assembly-step formats the schema still
  allows, print `&` and `<` as text, and wrap long names instead of printing them over
  the next column.
- **Switching Mode Left the Previous Mode's Controls on Screen** — the Studio's
  mode filter read only `visible_in_modes`, but the manifest schema also scopes a
  parameter with `modes`, and 3979 parameters across 465 pinned cartridges use
  `modes` alone. Those rendered in every mode: gridfinity `bin` → `cup` showed the
  bin sliders above the cup ones, with duplicate width/depth/height/wall/floor
  sliders (live, 2026-10-18). `apps/studio/src/lib/parameterModes.ts` now answers
  "is this parameter in this mode" for the Design panel, the mode-switch reset and
  the visibility auto-render gate. The Commons badge title also reads the domain
  from the top-level `hyperobject` block and is omitted, not "Domain: undefined",
  when none is declared.
- **The Landing Gallery Under-Reported the Commons and Listed a Private Cartridge**
  — `apps/landing/src/data/projects.ts` is generated from the manifests and
  committed, and nothing checked it. It had drifted to 328 entries against a
  501-cartridge commons, because the generator needs every submodule present and,
  run in a checkout without them, silently emitted the shorter list and overwrote
  the good one — no lane could see it, since the `landing` CI job checks out no
  submodules and the deploy's Build Landing job did not either. It also carried
  a client-private cartridge the API has hidden from `/api/projects`
  since access control landed, with its description and a link to a Studio page
  that refuses to load. The generator now skips private cartridges on both signals
  the backend uses (`access_control.view == "private"` and the `PRIVATE_PROJECTS`
  env var, with the built-in list a floor rather than a default an empty variable
  can clear), refuses to write when a public `projects/*` submodule has no manifest
  on disk (exit 2) unless `--allow-partial`, and grew a `--check` that reports
  drift and an incomplete checkout as distinct, named failures. `--check` blocks a
  stale commit in `manifest-validation`, the only job whose checkout is complete
  enough to judge the file, and `build-landing` now regenerates at deploy so the
  shipped gallery is correct by construction. Regenerated: **328 → 501 entries**,
  the private entry removed. `project.unlisted` is untouched — unlisted means "not in API
  listings but reachable by URL", which is not private.
- **Active Render Jobs Have a Lease, So the Count Stays Truthful** —
  `yantra_render_active_jobs` was a plain Redis set with no expiry: the worker adds
  a job at start and removes it at finish, both in code that only runs if it
  reaches its `finally`, which a pod roll, an OOM kill or a node eviction never
  does. `/api/health` then reported `active jobs 1` against `queue depth 0`
  forever — observed in production across five samples and two rollouts, the count
  surviving the very restarts that should have cleared it. The fix is a lease, not
  a bigger cleanup: `yantra_render_job_meta:<job_id>` already carries a TTL and is
  already written and deleted alongside every set mutation, so it is exactly the
  expiring per-job key the set lacked. `prune_active_jobs()` drops members whose
  lease is gone or stamped longer ago than any real render can run, the worker
  renews the lease of everything it holds on each heartbeat tick, and
  `reconcile_active_jobs()` runs once at worker start before the first `blpop` so
  health is truthful immediately after a rollout. Redis failures degrade to "leave
  it alone": a blip never sweeps live work, and an unreadable set reports
  `active_jobs: null` rather than `0`.
- **The Studio Cancels the Render a Page Abandons** — nightly run #171 made ~95
  navigations in 40 minutes and produced ZERO `render-cancel` calls, so every
  abandoned render ran to completion against the single render worker while a live
  user's render queued behind it — starvation, not waste. `useRender` now keeps the
  cancellable identity of the render in flight (learned from `/api/render-stream`'s
  `job` event) and cancels it on `pagehide` and on unmount: `pagehide` rather than
  `beforeunload`, which does not fire for a page entering the back/forward cache
  and is unreliable on mobile Safari, with the unmount cleanup covering an in-app
  route change where no page event fires at all. The send is synchronous —
  `navigator.sendBeacon` first, then `fetch(..., {keepalive: true})` — and the
  identity is *taken*, not read, so a cancel cannot fire twice or land on a render
  that already finished. A new render also cancels the one it supersedes, so
  dragging a slider no longer leaves a trail of abandoned renders in front of the
  work the user is waiting for. `POST /api/render-cancel` parses its body as JSON
  regardless of Content-Type, because a beacon's type is whatever Blob it carries;
  every field is validated exactly as before and `{"all": true}` over a beacon is
  still refused by the same admin gate.
- **The Nightly Browser Audit Reconciled With the Shipped Product** — the first
  real results of the nightly (runs #166–#174) were four failures, and every one
  was drift between the suite and what the cartridges and the product actually
  ship: `gridfinity` is named "Gridfinity" with five modes, `custom-msh` gained
  `multi_rack`, a language-toggle click could never land because the Long Render
  Warning's Radix overlay was over it, and `locator('canvas').first()` resolved to
  a hidden canvas in the second layout tree. No product code needed fixing. The
  harness also gained the two things it was missing: `HARNESS_TIER`, so an
  auth-disabled harness can be gated as a real tier (auth-off alone does not unlock
  CadQuery, and an unknown value is dropped with a log line, silently running the
  job as `guest`), and a queue drain between spec groups so one group's abandoned
  work cannot starve the next. The drain posted an empty body to
  `POST /api/render-cancel`, which since #83 answers that with 400
  `cancel_target_required`; it now sends `{"all": true}`, the one form that still
  reaches `cancel_all_renders()`.
- **The Active Preset Is Matched Among the Ones the Mode Offers** — applying a
  preset in `custom-msh`'s assembly mode appeared to do nothing: no button ever
  highlighted, so nothing told the user the preset had landed. `Controls` derives
  the active preset by matching the current params against preset values — which is
  right, because the highlight then drops the moment a value is edited — but it
  searched the WHOLE preset list and took the first full match. Preset value sets
  overlap heavily, so a preset belonging to a *different* mode can win: after
  applying `assembly_rack_slides`, `custom-msh`'s earlier-declared `default_holder`
  is still fully satisfied, and it is not rendered in assembly mode at all
  (`visible_in_modes: ["holder"]`), so the active id pointed at a button that does
  not exist and all three visible ones stayed grey. It now searches
  `visiblePresets`, the list actually rendered. Not `custom-msh`-specific: any
  cartridge whose presets share a common parameter core hits this, and the
  earlier-declared mode always won.
- **Auto-Generate No Longer Opens a Blocking Modal** — The studio renders on
  load and after every parameter change (the debounced effect in
  `useProjectParams.ts`), and `useRender` answered an over-threshold estimate
  the same way no matter who asked: it opened "⚠️ Long Render Warning", a Radix
  alertdialog over a pointer-blocking overlay. gridfinity's cadquery `bin`
  default estimates ~2 minutes against a 60s threshold, so every visit to
  `/project/gridfinity` put up a modal the visitor never asked for and froze the
  UI until they answered it — and cancelling left the empty viewer a skipped
  render produces anyway. `handleGenerate` now takes a third argument,
  `GenerateOptions.automatic`, and **only** the debounced effect passes it; the
  Generate button, Force re-render, Ctrl+Enter, the editor's save-and-render,
  the storefront and the optimizer follow-up keep today's behaviour, modal
  included. An automatic render over the threshold renders nothing and opens
  nothing: it raises a non-blocking `toast.auto_render_skipped` notice on one
  fixed toast id (so a run of slider edits replaces the notice rather than
  stacking it), records `pendingEstimate`, and waits for an explicit Generate.
  Under the threshold an automatic render is untouched. New locale key across
  all six locales (337 keys, parity OK). 11 files, 6 new tests.
- **Download Must Match Viewport (ISSUE-R2-3 follow-up)** — `handleDownloadStl`
  always triggered a fresh backend re-render for non-GLB formats, which could
  produce geometry that didn't match the 3D viewport due to param drift (e.g.,
  `assembly_level` leaking from mode defaults). The viewer's initial render
  already produces both `download_url` (STL) and `url` (GLB), so the re-render
  was redundant. Fixed in three layers: (1) `useProjectActions` checks whether
  viewer parts already have files in the requested format before re-rendering,
  with `pickUrl` helper that selects the URL matching the requested extension;
  (2) `renderCache.ts` now stores the download-format blob (STL) alongside the
  viewer blob (GLB) in IndexedDB, so `download_url` survives L2 cache
  round-trips; (3) `useRender.js` L2 restore path creates `download_url` blob
  URL from the cached download blob. 4 files, 10 new tests, 1489/1489 passing.
- **STL Export Downloads GLB Instead of STL (ISSUE-R2-3)** — Clicking "Download
  STL" served a GLB file due to three interacting bugs: (1) `renderService.ts`
  only set `download_url` when `viewer_url` was present — on cache hits it was
  `undefined`, falling back to the GLB viewer URL; (2) `downloadFile()` used
  `<a download>` which browsers ignore for cross-origin URLs, so the server's
  GLB filename overrode the code-specified `.stl` name; (3) the archive download
  used `part.url` (GLB) instead of `part.download_url` (requested format). Fixed
  by always setting `download_url`, fetching as blob before downloading (cross-
  origin safe), and preferring `download_url` in the archive handler. 4 files,
  4 new tests, 1480/1480 passing.
- **Sidebar Responsiveness (Horizontal Scrollbar)** — The left-hand configuration
  sidebar forced a 352px minimum width (`min-w-[22rem]` + `min-w-[280px]`),
  overriding the ResizablePanel's percentage-based sizing and producing a
  horizontal scrollbar at default 25% width (~320px). Replaced fixed min-widths
  with `min-w-0`, removed `shrink-0`, added `overflow-x-hidden` as defense-in-depth.
  Tightened slider value display (`w-16` → `w-14`), BOM Qty columns (`w-16` → `w-12`),
  and preset container (`max-w-full`). 4 files, 1 new test.
- **Resizable Panels v4 Migration (Crushed Sidebar + Broken Layout)** — After
  the v2→v4 component rename fix (Session 104), the studio layout was broken on
  desktop: sidebar crushed to ~40px, vertical viewer/console split rendered
  side-by-side instead of stacked. Root cause: `react-resizable-panels` v4.7.3
  renamed `direction` → `orientation`, `onLayout` → `onLayoutChanged` (with
  `{[panelId]: number}` signature instead of `number[]`), and removed
  `data-panel-group-direction` data attributes used by CSS selectors. Fixed in 4
  files: `resizable.jsx` (prop-based orientation logic replacing dead data-attr
  selectors), `App.jsx` and `StudioMainView.jsx` (`direction` → `orientation`,
  `onLayout` → `onLayoutChanged`, panel `id` props), `usePanelLayout.js` (bounds
  clamping for corrupted localStorage from the broken layout period). 8 new tests.

### Performance
- **Studio Mounts One Layout Tree, Not Two** — `App.jsx` rendered a desktop tree
  (`hidden lg:flex`) and a mobile tree (`lg:hidden`) at the same time, and the
  `StudioMainView` inside each of them did the same again, handing the identical
  viewer content to both halves. A page load therefore mounted four `<Viewer>`s
  — four `<canvas>` elements and four WebGL render loops — and three of them sat
  inside a `display:none` subtree, spending exactly the client GPU and memory
  the product wants for the model the visitor is looking at. Both files now pick
  the tree with `useIsDesktop()` (`min-width: 1024px`, Tailwind's `lg` — the
  same width the classes already used, so the JS decision and the CSS can never
  disagree); the classes stay, now redundant rather than load-bearing. Behaviour
  is unchanged at every width. Three consequences worth knowing: `viewerRef`
  used to be claimed by whichever `<Viewer>` mounted last (the hidden mobile
  one) and now points at the visible viewer; `#main-content` is in the DOM once,
  so the skip link no longer lands on a hidden element on a phone; and crossing
  1024px remounts the tree, so the viewer re-creates its canvas while params,
  parts and render results — owned by `ProjectProvider` above it — survive
  untouched. 4 files, 8 new tests.

### Added
- **Per-Project CI Template** — `.github/workflows/project-ci.yml` template created and distributed via `propagate_ci.sh` to give all 33 federated project repositories their own independent CI pipelines.
- **Per-Project CI Propagation** — `scripts/ci/propagate_project_ci.sh`: GitHub
  CLI script that installs the reusable Yantra4D CI workflow into all 33
  federated `madfam-org/*` repos, sets `DISPATCH_TOKEN` secrets, and skips
  the client-private repo automatically.
- **MQTT Dev Infrastructure** — `eclipse-mosquitto` service added to
  `docker-compose.dev.yml`; `scripts/dev/mock_telemetry_publisher.py` lets
  developers publish synthetic 4D telemetry locally; integration tests added
  for the full MQTT → `telemetry_cache` → SSE loop.
- **Material Library Expansion** — 8 new material hyperobject definitions:
  `polymaker-polylite-petg`, `polymaker-polyterra-pla`, `bambu-abs-gf`,
  `bambu-tpu-95a`, `sinterit-pa12-smooth`, `markforged-onyx`,
  `elegoo-abs-like-resin`, `formlabs-tough-2000`.
- **Implicit SDF Engine Documentation** — `docs/guides/implicit-engine.md`
  explains the `engine: "implicit"` manifest key, TPMS topologies, and Digital
  Twin phase simulation parameters.
- **White-Labeling Guide** — `docs/guides/white-labeling.md` documents the
  complete `PLATFORM_NAME` / `PLATFORM_LOGO` / `YANTRA4D_LICENSE_KEY`
  deployment pattern with Docker Compose and Kubernetes examples.
- **Sprint 14: Parametric Assembly Animation** — `animations[]` schema block
  in `project.json`; `/api/projects/<slug>/animations/<id>/render` SSE endpoint;
  `AnimationPanel.jsx` Studio UI with flipbook playback and GIF/WebM export.
- **Sprint 15: OctoPrint / Mainsail Integration** — `printer.schema.json`;
  `/api/printers` REST blueprint; `octoprint.py` and `moonraker.py` service
  clients; `PrintPanel.jsx` Studio UI; tier-gated at `pro+`.

### Security
- **Printer path traversal fix** — `_load_printer()` and `dispatch_print()` now
  use `safe_join_path()` to prevent directory traversal via crafted `printer_id`
  or `file_path` values.
- **Printer auth hardening** — All printer endpoints upgraded from `optional_auth`
  to `@require_tier("pro")`; added regex-based `printer_id` validation.
- **NPM token leak** — Removed `ENV NPM_MADFAM_TOKEN` from studio and admin
  Dockerfiles; token stays as build-time `ARG` only, not persisted in image layers.

### Changed
- **`project.force_backend` demoted to a SOFT hint** — 490 of the 501 cartridges
  in the commons set the flag, and among the OpenSCAD ones it almost always
  encoded "WASM cannot load our BOSL2 include or our font" — a client limitation
  the wasm-bundle contract now closes, not a property of the model. It no longer
  pins anything: it wins only on a device measured as `limited`, and it never
  disables the browser fallback after an HTTP 429 or a server outage. Authors who
  genuinely need a server pin write `render.server_only: true`.
- **Browser worker reads the wasm bundle, not `/scad/<file>`** — The old fetch
  could never work in production: nginx's `try_files … /index.html` answers
  `/scad/anything` with the SPA's own HTML at **200 OK**, so the worker wrote a
  page of `<!doctype html>` into its virtual filesystem as SCAD; it fetched only
  the entry file, so `include <../../libs/BOSL2/std.scad>` had nothing to
  resolve; and it mounted no fonts, so `text()` silently rendered nothing at exit
  code 0. The worker now mounts the bundle at `/projects/<slug>/…`, `/libs/…` and
  `/fonts/…` with `OPENSCADPATH` and `FONTCONFIG_FILE` set in Emscripten's
  `preRun`. A `/scad/` fallback survives **dev builds only**, refuses a body
  beginning with `<!doctype`, and warns that it carries no libraries or fonts.
- **Gitmodules Configuration** — Appended `update = none` instruction to the client-private cartridge submodule (then under `projects/`) to automatically exclude it from causing checkout failures during anonymous or unauthed public clones of the overarching application.
- **Project Manifest Schema** — `project.engine` enum extended to include
  `"implicit"` alongside `"openscad"` and `"cadquery"`.
- **CHANGELOG** — Retroactively versioned from `v0.1.0` through `v0.10.0`.
- **Billing tier rename** — `basic` tier renamed to `essentials` across tiers
  and UI; wired tier system to Dhanam billing platform.
- **Gunicorn workers** — Worker count now configurable via `WEB_CONCURRENCY`
  env var (default 4, was hardcoded 2).
- **CI audit enforcement** — Replaced `|| true` with `--audit-level=high` (npm)
  and `--severity high` (pip-audit) to fail CI on high-severity vulnerabilities.

### Fixed
- **Backend Render Cache Collisions** — `render.py` now secures `stl_prefix` file names by hashing the target SCAD parameters (`param_hash`). This perfectly resolves a severe race condition where rendering a sub-component inside a complex assembly mode overwrote the `.glb` cache file of the standalone single-component mode.
- **Frontend Mode Transitions** — `useProjectParams.js` now strictly strips out any URL state attributes that are explicitly restricted by a component's `visible_in_modes` manifest definition when transitioning between 3D UI states, comprehensively eliminating parameter ghosting.
- **JSON error handlers** — Added 405, 413, 429 error handlers to return JSON
  responses instead of Flask's default HTML error pages.
- **Animation tier gating** — Replaced proxy `cadquery_engine` feature check
  with dedicated `animation` flag in `tiers.json` (pro+ only).
- **MQTT default** — Changed `MQTT_ENABLED` default from `"true"` to `"false"`
  so the broker is opt-in rather than silently required.
- **force_deploy** — Consolidated path-filter and force logic into a single
  `decide` step in `deploy.yml` so the `force_deploy` input actually works.
- **Landing build-arg** — Added missing `PUBLIC_STUDIO_URL` to the build-landing
  CI job so the "Launch Studio" link resolves correctly in production.
- **Admin Dockerfile** — Added missing `VITE_JANUA_REDIRECT_URI` env var.
- **Mode Switch Discards User Params (Rack → Assembly)** — When switching from
  `rack`, `base`, or `lid` to `assembly`, the studio applied a fallback assembly
  preset that blindly overwrote all shared params (`num_slots`, `handle`,
  `num_racks`, `wall_thickness`, etc.) back to their preset defaults. Fixed in
  `setMode` (`useProjectParams.js`): the fallback preset is now merged
  selectively — only params the user has NOT explicitly changed from their
  manifest default are taken from the preset; user-modified values are carried
  forward. System-group params (`assembly_level`) are always taken from the
  preset since they control mode-specific rendering behavior. Covered by 4 new
  tests in `useProjectParams.test.js`.
- **STL Download Delivers Corrupt GLB File** — `_post_render_convert` in
  `render_orchestrator.py` was unconditionally replacing the STL file URL with
  the GLB URL it creates for the 3D viewer, causing the "Download STL" button to
  deliver a misnamed GLB binary to the user (un-openable in any slicer). Fixed
  by separating the concerns: the render response now carries `url` (the actual
  requested format, e.g. `.stl`) and `viewer_url` (the GLB for the Three.js
  viewport). `renderService.ts` maps `viewer_url` into `url` for the viewer and
  stores the original format URL as `download_url`. `useProjectActions.js`
  `handleDownloadStl` now resolves the download URL via
  `part.download_url || part.url`. Covered by 2 new frontend tests and 6 new
  Python unit tests (`test_render_orchestrator.py`).
- **Stale Blob URL L1 cache bug** — `useRender.js` now exports `evictCache(key)` to purge a specific entry from the L1 in-memory render cache. `useProjectParams.js` calls `evictCache` inside the blob-revocation cleanup whenever a part's `blob:` URL is revoked. This prevents Three.js from receiving dead blob URLs on L1 cache hits after repeated parameter toggles, fixing the parameter toggle (e.g. "Carry Handle") breaking after ~3 cycles with `ERR_FILE_NOT_FOUND`.

### Infrastructure
- **K8s analytics PVC** — Added 1Gi `ReadWriteOnce` persistent volume for the
  analytics SQLite database; backend deployment mounts at `/app/backend/data`.
- **K8s secrets** — Added `AI_API_KEY` secret ref, explicit `MQTT_ENABLED=false`
  and `RATE_LIMIT_ENABLED=true` env vars to the backend deployment.
- **Docker healthchecks** — Added wget-based healthchecks to studio and admin
  services in `docker-compose.yml`.
- **Post-deploy verification** — `verify-deploy` job in `deploy.yml` checks
  production health endpoint after ArgoCD rollout.
- **Admin CI job** — Added lint, build, audit, and test pipeline for the admin
  app to `ci.yml`.
- **Janua auth gate** — Enabled Janua authentication in admin app production
  builds.

### Documentation
- **OpenAPI spec** — Added 15 previously undocumented endpoints: printer (4),
  animations (2), materials (2), storefront (2), catalog (2), assembly-steps (2),
  client config (1), admin flags PATCH (1).
- **CHANGELOG** — Retroactive entries for billing rename, admin app, responsive
  rounds, all Sprint 13–15 features.

### Testing
- **Printer route tests** — 13 test cases covering list, status, dispatch, cancel,
  path traversal prevention, and auth gating.
- **Animation route tests** — List, render SSE stream, error events, tier gating.
- **Animation utility tests** — Pure function tests for `_ease()` and
  `_interpolate_params()`.
- **Catalog route tests** — NopSCADlib category listing and component lookup.
- **Studio component tests** — AnimationPanel (8), PrintPanel (8),
  ReviewStep (7), SaveStep (9), UpgradeDialog (6), PresetGallery (7),
  CarouselUIOverlay (9), CarouselItem (4), ProjectCarousel3D (4).
- **Admin test bootstrap** — Vitest framework with 50% coverage thresholds;
  App and AuthGuard smoke tests.

### Known Tech Debt
- `--legacy-peer-deps` required in studio Dockerfile because `@janua/react-sdk`
  declares React 18 peer dependency. Will resolve when Janua publishes React 19
  peer support.
- Admin app: ESLint 8→9 and Vite 5→7 upgrades planned. React 18→19 deferred
  until `@janua/react-sdk` compatibility.

---

## [0.10.0] — 2025-Q4 — Quality Lock-In: 80% Coverage Foundation

### Added
- **Strict Coverage Thresholds** — All backend (pytest) and frontend (Vitest)
  suites now enforce >80% minimum coverage in CI via `--cov-fail-under=80`.
- **Branch Coverage Hardening** — Targeted `renderService.js`,
  `verifyService.js`, and `openscad.py` for edge-case branch coverage.
- **Zero-Failure Verification** — 600+ unit tests and 21+ Playwright E2E suites
  passing consistently across Chromium, Firefox, WebKit, and Mobile viewports.

---

## [0.9.0] — 2025-Q4 — Federated Commons: Projects as Independent Repos

### Added
- **33 Independent GitHub Repositories** — All hyperobject projects extracted
  from the monorepo and published under `madfam-org` as individually forkable,
  versionable public repos.
- **CERN-OHL-W-2.0 Licensing** — Every project repo carries the CERN Open
  Hardware Licence Version 2 — Weakly Reciprocal.
- **Git Submodule Architecture** — All `projects/<slug>/` directories registered
  as git submodules in `.gitmodules`; `git clone --recurse-submodules` for full
  checkout.
- **LLM / Agentic Discovery** — `llms.txt` and `llms-full.txt` updated with
  full 33-project catalog, GitHub URLs, and CERN license references.
- **Auto-Bump CI** — `bump-submodule.yml` workflow that bumps submodule SHA in
  the monorepo when a project repo's `main` branch passes CI.

### Removed
- **Stub Projects** — Orphaned `sdk-test` and `slide-holder` stub directories
  removed from the monorepo.

---

## [0.8.0] — 2025-Q3 — Absolute Coherence Meta-Audit

### Added
- **Expanded Playwright E2E Suites** — Added 21+ E2E tests covering Digital Twin
  UI, WASM Circuit Breaker behavior, and Undo/Redo state management.
- **Programmatic System Validation** — `audit_compliance.py` extended to enforce
  thermodynamic, TDA, and semantic ontology manifest structures.

### Changed
- **Documentation Sync** — `ROADMAP.md`, `README.md`, and manifest schemas
  synchronized with live codebase capabilities; redundant `/docs/roadmap.md`
  removed.

---

## [0.7.0] — 2025-Q2 — Nanoscale Material Hyperobjects & Physical Intelligence

### Added
- **`/materials/` Directory** — Material Hyperobject manifests with
  `material-manifest.schema.json` defining shrinkage, clearances, TDA, and
  semantic ontology fields.
- **Poly-Kernel Parameter Injection** — `mat_shrinkage` and `mat_clearance`
  parameters injected from material manifests directly into SCAD/CadQuery
  compilation at render time.
- **Topological Data Analysis (TDA)** — Material structures accept PD1 Diagrams
  (Euler characteristic, Betti numbers) linking microstructure topology to
  geometric compiler behavior.
- **Semantic Material Ontologies** — Manifest alignment with ISO/ASTM 52900
  and EMMO frameworks via `semantic_ontology` block.
- **Implicit SDF Engine** — `services/core/implicit_engine.py`: Numpy + Marching
  Cubes evaluator for Gyroid, Diamond, and Schwarz-P TPMS topologies; wired
  into the main render pipeline.
- **MQTT Telemetry Bridge** — `services/core/mqtt_telemetry.py` for injecting
  continuous temporal sensor data into CAD parameters before each render.
- **Multiscale Digital Twin Visualization** — Temporal phase simulation:
  `simulated_energy` vs `thermo_glass_transition_temp` drives Z-axis structural
  collapse in the SDF field.

---

## [0.6.0] — 2025-Q1 — Ecosystem Standardization & Cartridge Compliance

### Added
- **Universal Compliance Tooling** — `scripts/audit_compliance.py` validates
  all 33 projects against manifest schema and CDG interface requirements.
- **Vendor Eradication** — Flattened all `vendor/` sub-folders into project
  roots for direct path resolution.
- **Ecosystem Attribution** — Credited Zack Freedman, Paulo Kiefe, and
  Keep Making in project manifests.

### Changed
- **Cross-Project Dependency Resolution** — Eliminated all unsafe
  parent-relative paths (`../`) from SCAD `include` statements.

---

## [0.5.0] — 2024-Q4 — Continuous Verification & Deep Integration

### Added
- **Automated Geometric Regression CI** — Pipeline comparing CSG and B-Rep
  meshes against reference STLs with configurable tolerance (`--tolerance 0.05`).
- **Dual-Kernel CDG Interface Compliance** — Verified geometric parity across
  OpenSCAD and CadQuery for all CDG interface zones.
- **Visual "3D Git"** — Real-time mesh diff visualization in the Three.js
  viewport highlighting changed geometry between renders.
- **Core Library Refactoring** — Deduplicated mathematical logic into `libs/`
  (BOSL2, NopSCADlib, dotSCAD, Round-Anything as git submodules).

---

## [0.4.0] — 2024-Q3 — Live 3D Carousel Gallery

### Added
- **Immersive Gallery** — Live 3D Carousel on the landing page with rotating
  per-project GLB previews.
- **Dynamic LOD** — Multi-resolution mesh delivery based on viewport distance
  to keep the gallery performant at 60fps.

---

## [0.3.0] — 2024-Q2 — Hyperobjects Commons & CDG Standardization

### Added
- **CDG Interface Formalization** — Standardized snap, thread, and joint
  geometry interfaces enabling physical interoperability across commons projects.
- **`project.json` Hyperobject Block** — `hyperobject` manifest property
  declaring domain, CDG interfaces, material awareness, and societal benefit.
- **Multi-Project Platform** — `PROJECTS_DIR` discovery: single backend serves
  all 33 projects; white-label mode reads manifest `slug` for routing.

---

## [0.2.0] — 2024-Q1 — glTF 2.0 Pipeline & Monetization

### Added
- **glTF 2.0 / GLB Export** — `cascadio` integration converts CadQuery B-Rep
  output to pristine `.glb`; all STL renders auto-converted to GLB for web
  delivery.
- **Tier Enforcement** — Four user tiers (`guest`, `basic`, `pro`, `madfam`)
  gate export formats, render quotas, AI access, and GitHub integration.
- **Premium Gating** — STEP / GLB / GLTF / 3MF exports locked to Pro+ tier;
  rate limits enforced per-user via Redis.
- **Janua Auth** — OIDC/JWT authentication via `auth.madfam.io`; `middleware/auth.py`
  decodes and validates tokens for every protected endpoint.

---

## [0.1.0] — 2023-Q4 — Core Platform

### Added
- **React 19 Studio** — Vite + Three.js SPA with parametric controls sidebar,
  3D GLB viewport, dark mode, and i18n (en/es).
- **Flask API Backend** — Blueprint-based Python server invoking OpenSCAD CLI
  for server-side parametric rendering.
- **Web Worker Geometry Processing** — Geometry fetching and parsing offloaded
  to a Web Worker; zero main-thread UI freezing during render.
- **WASM Fallback** — `openscad-wasm` client-side rendering when the backend is
  unreachable; intelligent Circuit Breaker routes heavy renders back to Docker.
- **Server-Sent Events (SSE)** — `/api/render-stream` streams per-part render
  progress in real time.
- **Render Cache** — Content-addressable cache keyed on project slug, params,
  and export format; eliminates redundant re-renders.
- **CadQuery B-Rep Engine** — Dual-kernel support: OpenSCAD for CSG previews,
  CadQuery for engineering-grade STEP exports.
- **Astro Landing Page** — Marketing site with React islands for interactive
  project showcase.
- **Docker Compose** — Five-service production stack: `redis`, `backend`,
  `studio`, `landing`, `admin`.
