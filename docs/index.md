# Yantra4D — Platform Documentation

Platform-level documentation for the Yantra4D parametric 3D print design platform.

## Documentation Index

### Architecture
-   [Material looks](./architecture/material-looks.md): what parts are drawn as in the viewer, what they open as, and the manifest field that names a part's real-world material.
-   [Viewer resource ownership](./architecture/viewer-resource-ownership.md): bounded STL retention, per-consumer geometry and GLTF cleanup.
-   [Architecture Audit](./architecture/architecture_audit.md): Deep dive into platform architecture and components.
-   [Database & Analytics](./architecture/database.md): SQLite/PostgreSQL, Alembic migrations, analytics schema.
-   [Engine architecture](./architecture/dual-engine.md): the four render kernels — OpenSCAD, CadQuery, implicit SDF, graph — and B-Rep export.
-   [Tessellation profiles and a mesh gate](./architecture/tessellation-profiles-and-mesh-gate.md): **proposal, awaiting the owner's ruling** — named print and preview tessellation for CadQuery, and a CI gate on mesh quality and resolution.
-   [Authoring graph cartridges](./guides/graph-cartridges.md): node graphs compiled to sandboxed CadQuery — including what the keystone does NOT yet verify about them.
-   [Sim4D extraction record](./architecture/sim4d-extraction.md): what was taken from sim4d and what was left behind.
-   [Cross-ecosystem interventions](./operations/cross-ecosystem-interventions.md): what Yantra4D is owed from other platforms.
-   [Render artifact storage](./operations/render-artifact-storage.md): the artifact store behind renders — filesystem default, S3 backend, migration and rollback.
-   [TypeScript Migration](./architecture/typescript-migration.md): Gradual TS adoption — current progress, phase status, remaining work.
-   [Web Interface](./architecture/web_interface.md): Full-stack architecture (Flask/React), API reference, component structure.

### Guides
-   [Authentication, tiers and rate-limit identity](./AUTH.md): Janua JWT, the `guest | essentials | pro | premium` ladder and the permanent `madfam` alias, `TIER_OVERRIDES`, `HARNESS_TIER`, the private-project gate, and the WebSocket read matrix.
-   [Verification Suite](./guides/verification.md): the two verification systems — the pinned keystone that gates CI, and the in-repo manifest-driven STL checks (watertightness, body count, assembly fit).
-   [Developer Experience Guide](./guides/devx-guide.md): Onboarding external SCAD projects, CLI tool, and analyzer.
-   [Browser rendering and render placement](./guides/wasm-mode.md): the browser is the DEFAULT placement — the 11-rule precedence table, the capability probe, the wasm bundle, limitations and browser support.
-   [Multi-Project Platform](./guides/multi-project.md): Multi-project setup, project switching, and Docker configuration.
-   [AI Features](./guides/ai-features.md): AI Configurator, Code Editor, and Synthesizer — setup, API reference, session management, tier access.
-   [Physics Simulation](./guides/physics-simulation.md): PPF Contact Solver pipeline (the physics endpoint answers 501 `physics_solver_unavailable` until a solver backend is registered), a labeled geometry-derived stress estimate, a heuristic parameter estimate — architecture, REST API, local development.
-   [Implicit SDF Engine](./guides/implicit-engine.md): TPMS lattice rendering, `engine: "implicit"` manifest usage, Digital Twin phase simulation.
-   [MQTT Telemetry](./guides/mqtt-telemetry.md): Real-time sensor data injection for 4D hyperobjects — MQTT client, parameter merging, SSE streaming.
-   [Rate Limiting](./guides/rate-limiting.md): Flask-Limiter, per-tier render limits, why a browser render costs no quota, production Redis setup.
-   [White-Labeling](./guides/white-labeling.md): Deploying branded instances — env vars, Docker Compose override, Kubernetes pattern, license key enforcement.
-   [Troubleshooting](./guides/troubleshooting.md): Common issues — render timeouts, CORS, Docker.
-   [Landing models pipeline](./guides/landing-models-pipeline.md): how the commons cartridges become the meshopt-compressed LOD GLBs and `manifest.json` (v2) the landing streams — budgets, the manifest contract, the local run, the prerender workflow.

### Strategy & Planning
-   [Platform Manifesto](./strategy/MANIFESTO.md): Vision and philosophical hyperobject principles.
-   [Value-Extraction Audit](./strategy/VALUE-EXTRACTION-AUDIT.md): every ratio the 2026-08 audit stated, recomputed against today's commons. The table between the `VALUE_EXTRACTION_TABLE` markers is generated — refresh it with `scripts/qa/value_extraction_audit.py --write`, never by hand.
-   [SIXTH-100 strategy](./strategy/SIXTH-100-STRATEGY.md): ranked leverage×demand plan for cartridges 501–600 (**proposed**, not ratified).
-   [CDG mating-rule candidates](./strategy/CDG-MATING-RULES-PROPOSAL.md): rules derived from the declared interfaces and scored against the author-written answer key (**proposed**); the derivation is `scripts/qa/derive_mating_candidates.py`, gated on staleness in CI.
-   [Trim glyphs](./strategy/TRIM-GLYPHS.md): the notion→cartridge→parameter inventory behind Fashion Cabinet flats v2.
-   [Competitive Landscape](./strategy/competitive-landscape.md): Market research, competitor analysis, and feature context.
-   [Roadmap](../ROADMAP.md): Strategic features planned for future implementation.

### Reference
-   [Project Manifest](./reference/manifest.md): Extensible json schema, how the webapp is data-driven, and how to add new projects.
-   [OpenAPI Specification](./reference/openapi.yaml): Endpoint architecture and schema bounds.
-   [Fashion Cabinet consumers](./reference/fashion-cabinet-consumers.md): The bridge back-edge — which garments drive which of our parameters, the pinned snapshot, and the blocking lane that keeps a rename honest.

### LLM Context

-   [llms.txt](../llms.txt): LLM-optimized project overview following [llmstxt.org](https://llmstxt.org/) spec.
-   [llms-full.txt](../llms-full.txt): Comprehensive single-file LLM context with all docs inlined.

### Internal Audits

-   [Codebase Audit](audits/codebase-audit.md): Full platform assessment — stability, coverage, architecture.
-   [Usability Audit](audits/usability-audit.md): Browser-based UX testing results.
-   [Production Verification](audits/enclii-verification-prompt.md): Deployment verification steps.

### Cartridge Projects

-   [Hyperobject Candidates](./cartridges/hyperobject_candidates.md): Three next-generation cartridge candidates leveraging the physics pipeline — Sentinel Gripper, Aegis Kinematic Fabric, Nautilus Continuum Spine.

### Per-Project Docs

Each project carries its own docs in `projects/{slug}/docs/`. The generated
[commons catalog](./commons-catalog.json) records the current pinned cartridge
count; the [README catalog table](../README.md)
is its human-readable projection. The `cq-hyperobject-test` engine fixture lives
under `apps/api/tests/fixtures/cartridges/`; client-private cartridges mount under
`private-projects/` and are served only to authorized identities.

-   [Sentinel Gripper](../projects/sentinel-gripper-hyperobject/README.md) 🤖 — Crown demo: soft-robotics compliant gripper designed for PPF contact simulation (roadmap)
-   [Gridfinity](../projects/gridfinity/) — Modular storage bins (flagship)
-   [Microscope Slide Holder](../projects/microscope-slide-holder/) 🔷 — Microscope slide retention (first hyperobject)
-   [Julia Vase](../projects/julia-vase/) — Fractal-surface vase (dual-engine)
-   Browse all projects under [`projects/`](../projects/)

## Quick Start

### 1. Running Verification
```bash
python3 tests/scripts/verify_design.py
```

### 3. Launching Yantra4D
```bash
./scripts/dev.sh          # start backend + frontend
./scripts/dev-stop.sh     # stop all dev servers
```
Open http://localhost:5173

Or with Docker:
```bash
docker compose up --build   # start
docker compose down         # stop
```
Access: http://localhost:3000

## Architecture Overview

The platform has five layers:

1. **OpenSCAD Models** (`projects/{slug}/`) — Parametric geometry for previews and fast iteration.
2. **CadQuery Models** (`projects/{slug}/`) — Industrial-grade B-Rep mirrors for manufacturing export (STEP, GLB).
3. **Physics Engine** (`apps/api/services/simulation/`) — PPF script generation for a contact solver that is not wired up yet (the physics endpoint answers 501 until one is registered) and a heuristic parameter estimate. The stress map is a geometry-derived estimate, not an FEM solve.
4. **Backend API** (`apps/api/`) — Flask server that invokes all four engines, runs verification, and queues background jobs.
5. **Frontend SPA** (`apps/studio/`) — React app with Three.js viewer, kinematic timeline, and real-time physics heatmap.

All layers are connected through **project manifests** (`projects/{slug}/project.json`), which declare modes, parameters, parts, kinematics, physics targets, and labels. The backend's manifest registry discovers projects at startup; the frontend fetches the active project's manifest via `/api/projects/{slug}/manifest`. See [Project Manifest](./reference/manifest.md) and [Multi-Project Platform](./guides/multi-project.md) for details.
