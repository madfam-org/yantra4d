# Authentication — Janua Integration

Yantra4D authenticates users through Janua, a self-hosted OIDC provider in the MADFAM ecosystem. This document covers the Flask middleware layer, decorator-based access control, and configuration.

---

## Architecture

```
Browser / API Client
  |
  |  Bearer token in Authorization header
  v
Flask Application
  |
  |  auth.py middleware
  |  (JWKS validation, role/tier checks)
  v
Route Handler (authenticated request context)
```

Janua issues RS256-signed JWTs. The Flask middleware validates tokens using Janua's JWKS endpoint. Decorators on route handlers enforce authentication, role, and subscription tier requirements.

---

## Middleware

The auth middleware lives at `apps/api/middleware/auth.py` and provides four decorators:

### `@require_auth`

Enforces authentication. Extracts the Bearer token from the `Authorization` header, validates it against the Janua JWKS endpoint, and injects the decoded token payload into the request context.

Returns HTTP 401 if no token is present or if validation fails.

```python
@app.route("/api/projects")
@require_auth
def list_projects():
    user_id = g.auth_payload["sub"]
    # ...
```

### `@require_platform_admin`

Requires a platform administrator: the verified token's boolean `is_admin`
claim, exactly `true` (`middleware.auth.is_platform_admin`). Includes
`@require_auth`. Returns HTTP 403 otherwise.

The `roles` claim is not consulted. Janua puts the caller's organization
membership roles there (`owner`, `admin`, `member`, or a name the organization
chose), so a role string describes the caller's standing in their own
organization, not on this platform.

```python
@app.route("/api/admin/users")
@require_platform_admin
def admin_list_users():
    # ...
```

### `@require_tier(min_tier)`

Requires a minimum subscription tier. Tier values are compared numerically. Returns HTTP 403 if the user's tier is below the minimum.

```python
@app.route("/api/export/step")
@require_auth
@require_tier("pro")
def export_step_file():
    # ...
```

#### Tier names, and the one that was renamed

| Tier | Rank | Who | Deprecated names still accepted |
|---|:--:|---|---|
| `guest` | 0 | anonymous visitors | — |
| `essentials` | 1 | signed in, no subscription | `basic` |
| `pro` | 2 | paid | — |
| `premium` | 3 | paid (sold as Studio, plan `yantra4d_studio`), staff and operator grants; no ecosystem bundle is sold (2026-11-26) | **`madfam`** |

Per [ADR-006](https://github.com/madfam-org/internal-devops/blob/main/decisions/adr-006-entitlement-claim-and-tier-naming.md)
Decision 4 the top tier is `premium`; `madfam` was a company name doing duty as
a tier name on a MADFAM product.

**The alias is permanent, not a migration window.** Janua still synthesises the
literal `yantra4d_tier: "madfam"` for machine clients holding a `yantra4d:`
scope, and an operator's `TIER_OVERRIDES` Secret may still say `madfam`.
Every *input* accepts either name — the JWT claim, `TIER_OVERRIDES` values, and
both arguments of `has_tier` — and `_normalize_tier`
(`apps/api/services/core/tier_service.py`) maps it forward at the single funnel
`resolve_tier` goes through. A deprecation note is logged **once per process
per alias**, not once per request.

Every *output* is canonical: `/api/me` (`tier` and `entitlement.resolved_tier`),
`X-RateLimit-Tier`, `/api/tiers`, and the 403 upsell copy all say `premium`.
The one deliberate exception is the **checkout plan id**: the top tier is sold
as `yantra4d_studio` in Dhanam's catalogue (2026-11-26; the old
`yantra4d_madfam` id is retired), the plan id lives in that catalogue rather
than in this repo, and `apps/studio/src/lib/billing.ts` maps tier to plan id through
an explicit table rather than deriving one from the other (ADR-006 Decision 5 —
never pass the plan id as the tier).

The local-dev unlock names the top tier by constant for the same reason.
`effective_tier()` (`apps/api/middleware/auth.py`), shared by the render-time
and download-time export-format gates, returns `TOP_TIER` — not a spelled-out
name — when `AUTH_ENABLED` is false **and** Flask debug is on. A literal there
is the one place a rename can half-land in silence: the gates would keep
passing, because `get_tier_limits`/`check_feature` normalise their argument,
while the same string went out verbatim as `X-RateLimit-Tier` and ranked `0`
(guest) in any hierarchy comparison.

> **Cross-product hazard.** `essentials` is a *free* tier here and a *paid* tier
> on dhanam. Any dhanam→Janua mapping must be an explicit table, never a
> pass-through of the tier string.

### `@optional_auth`

Decodes and validates the token if present, but does not reject the request if no token is provided. Useful for endpoints that behave differently for authenticated and anonymous users.

```python
@app.route("/api/models/<id>")
@optional_auth
def get_model(id):
    if g.auth_payload:
        # Return full model with edit permissions
    else:
        # Return read-only public view
```

### `@require_render_scope`

Requires the `yantra4d:render` scope — **on machine tokens only**. Layer it directly
below `@optional_auth`, which must already have populated `request.auth_claims`.

```python
@render_bp.route('/api/render', methods=['POST'])
@optional_auth
@require_render_scope
def render_stl():
    # ...
```

Applied to `/api/render`, `/api/render-stream`, `/api/estimate`, and
`/api/render-cancel`. The generic form is
`require_scope_for_machine_tokens("<scope>")`.

---

## Machine tokens and render scope

Janua mints two token shapes against the `yantra4d-api` audience:

| | Human (`authorization_code` / `refresh`) | Machine (`client_credentials`) |
|---|---|---|
| `sub` | user UUID | `service-account:{client_id}` |
| `token_use` | *(absent)* | `client_credentials` |
| `actor_type` | *(absent)* | `service_account` |
| `client_id` | *(absent)* | the OAuth client id |
| `scope` | *(absent)* | space-delimited, e.g. `yantra4d:render` |
| `yantra4d_tier` | from the user's entitlements | **derived from the `yantra4d:` scope namespace** (`madfam`, an alias of `premium`) |

Source of truth: janua `apps/api/app/routers/v1/oauth_provider.py`
(`_get_client_credentials_claims`, `_handle_client_credentials_grant`).

The last row is why this check exists. Janua synthesises `yantra4d_tier: "madfam"`
for any machine client holding a `yantra4d:`-namespaced scope — the deprecated
name for `premium`, which this API normalises on the way in and never emits back
— but the *specific*
scope was never checked here — so a machine client provisioned for a different
`yantra4d:` capability could render, and the `yantra4d:render` scope Janua mints
for Fashion Cabinet was decorative server-side. Ruled 2026-08-25.

### Semantics

| Caller | `log` mode (default) | `enforce` mode |
|---|---|---|
| Anonymous (no token) | **unchanged** — guest tier, rate-limited | **unchanged** |
| Human token | **unchanged** — `yantra4d_tier` as today | **unchanged** |
| Machine token **with** `yantra4d:render` | **unchanged** — `yantra4d_tier` as today | **unchanged** |
| Machine token **without** the scope | structured warning, request **allowed** | **403** `missing_scope` |

Only the last row ever changes behaviour. Anonymous and human access to the render
routes stays exactly tier/rate-limit driven; a conformant machine token resolves its
tier through the same `resolve_tier` path as before.

Detection keys on the union of `token_use == "client_credentials"`,
`actor_type == "service_account"`, and a `service-account:` prefixed `sub`. Any one
suffices, so a partial claim set fails toward *machine* rather than slipping through
the human path. Human tokens carry none of these markers.

### Observation window

In `log` mode, a non-conformant machine token emits one warning per request on the
`middleware.auth` logger:

```
render.scope_missing client_id=<id> missing_scope=yantra4d:render \
  present_scopes=<a,b> path=/api/render mode=log outcome=allowed
```

The token itself is never logged. Grep `render.scope_missing` to enumerate which
clients would break before flipping the switch.

### Flip playbook

Mirrors the `RENDER_STRICT_PAYLOAD` rollout: ship in `log`, observe, then enforce.

1. Deploy with `RENDER_SCOPE_ENFORCEMENT` unset (defaults to `log`).
2. Watch `render.scope_missing` for a quiet observation window — a full billing
   cycle of machine traffic is the safe minimum, since some service clients run on
   monthly cadences.
3. For each `client_id` that appears, add the `yantra4d:render` scope to that OAuth
   client in Janua and have the consumer re-mint. Service tokens live one hour, so
   a re-mint propagates within the hour with no redeploy.
4. When the window is quiet, set `RENDER_SCOPE_ENFORCEMENT=enforce`.
5. Rollback is a single env flip back to `log` — no code change, no redeploy of
   consumers.

Fashion Cabinet is already conformant: `fashion-cabinet/apps/api/body_render.py`
mints with `scope=yantra4d:render` against `aud=yantra4d-api`, so it passes in both
modes. This is pinned by a test using FC's exact token shape.

---

## WebSocket channels

`apps/api/routes/core/websocket.py` registers three flask-sock routes. They are
not covered by the decorators above — see "Why the decorators do not apply".

Every channel resolves an identity on the upgrade (`resolve_ws_claims`) and then
authorises the **read**. A socket is not a lesser door: an anonymous reader gets
exactly what an anonymous HTTP caller gets, and nothing more.

| Channel | Anonymous may read | Gate for everyone else | Mirrors | Mutates server state |
|---|---|---|---|---|
| `/api/ws/render/<session_id>` | Yes — connect, `ping`/`pong`. Nothing else is disclosed | none | — | No. `cancel` is refused to every caller |
| `/api/ws/printer/<printer_id>` | **No** — `authentication_required` | `pro` tier (`insufficient_tier` below it) | `GET /api/printers/<id>/status`, `@require_tier("pro")` | No |
| `/api/ws/telemetry/<slug>` | **No** — `authentication_required` | signed in, **and** the private-project gate (`project_locked`) | `can_view_project`, the same check the HTTP routes use | No |

A refused connection is answered with one frame and then closed:

```json
{"type": "error", "error": "read not permitted",
 "reason": "authentication_required", "message": "…"}
```

The socket never sees a payload it may not read — no heartbeat, no telemetry,
no queue read — and a refused reader never occupies one of the per-IP connection
slots.

### Why the two broadcast channels are gated

"Read-only" answers *whether a caller can change anything*. It does not answer
*whether a caller may see this*, and those two were being conflated:

* **Printer.** The socket forwards the same shop-floor status that
  `GET /api/printers/<printer_id>/status` proxies, and that route is
  `@require_tier("pro")`. An ungated socket was therefore a tier bypass with a
  different scheme — connect instead of calling the route and the gate is gone.
  `PRINTER_MIN_TIER` in `routes/core/websocket.py` is pinned to the route's tier
  by a test, so the two cannot drift.
* **Telemetry.** A live MQTT sensor stream for one project is not "public
  project status". No HTTP route serves it anonymously — no HTTP route serves it
  at all — so there was never an anonymous surface for it to match. For a
  cartridge in `PRIVATE_PROJECTS` it is exactly the class of event that
  configuration exists to withhold, which is why the second gate is the
  private-project check itself (`project_view_denied_reason`, the response-free
  sibling of `check_project_access`) rather than a second implementation of it.

Anonymous gained no capability here; two channels lost capabilities they should
never have had. Telemetry is not tier-gated because there is no HTTP telemetry
surface to take a tier from — identity plus project entitlement is the honest
gate, and a tier would be an invented one.

`AUTH_ENABLED=false` short-circuits both gates to "allowed", exactly as
`@require_tier` and `@require_auth` do on the HTTP routes. Same escape hatch,
not a wider one.

### Why the decorators do not apply

`@require_auth` and `@require_tier` return a 401/403 *response*, which is
meaningless once a connection has been upgraded, and neither they nor
`@optional_auth` read the `?token=` query parameter — the only place a browser can put a JWT, since browsers cannot set
headers on a WebSocket handshake. `middleware/auth.py::resolve_ws_claims()` is
the WS-shaped equivalent: it accepts a bearer from the `Authorization` header
(preferred; query strings end up in proxy logs) or from `?token=` /
`?access_token=`, populates `request.auth_claims` and `request.current_user`
exactly as `@optional_auth` does, and returns `None` for an anonymous or invalid
caller instead of a response.

The gates are the same shape: `printer_read_denial(claims)` and
`telemetry_read_denial(slug, claims)` in `routes/core/websocket.py` return
`(reason, message)` or `None`, never a response. Any channel added later gets
one of its own — the module has no "default open" path left.

### Why `cancel` was removed from the render channel

The render channel's `cancel` action used to call
`render_orchestrator.cancel_active_render()`, a "backward-compatible alias" for
`cancel_all_renders()`. The route carried no auth decorator, no scope check and
no rate limit, so any anonymous client could cancel every in-flight render for
every user — the backend runs a single replica, so "every render" is literal.

`cancel` is now refused for every caller, with the reason stated in the reply
(`authentication_required` for anonymous, `render_owner_unknown` otherwise), and
the alias has been deleted so the path cannot be reopened by accident. Refusing
even authenticated callers is not conservatism for its own sake: renders carry
no owner. `apps/worker/render_worker.py::_set_active_job` records
job_id/part/engine/project/mode/request_id and nothing identifying the caller,
the active-job set is global, and the `job_id` is never published to the client
— so the channel has no way to cancel *only* the caller's renders, and the only
cancel it could perform is the cancel-everything one being removed.

`POST /api/render-cancel` is the supported cancel path, and it is now **scoped**
— see [Cancelling a render](#cancelling-a-render) below. The follow-up that
scoped it also closed the same hole on the HTTP side: that route used to be an
anonymous, bodyless `cancel_all_renders()`.

If a `cancel` action is ever wanted back on the socket,
`routes/core/websocket.py::cancel_refusal_reason` is the single place to relax,
and it must reuse the scoped helpers below rather than re-deriving ownership:
act only on ids the caller was given, and keep `yantra4d:render` enforced on
machine tokens, matching `@require_render_scope` on the HTTP render routes.

### Connection and message limits

Flask-Limiter cannot guard these routes: it counts one hit per request, and a
flask-sock handler is one "request" that lives for the whole life of the socket,
so a decorator would see the connect and nothing after it. Two in-process guards
cover that gap instead — a per-IP concurrent connection cap
(`WS_MAX_CONNECTIONS_PER_IP`, default 8, counted per channel) and a
per-connection inbound message budget (`WS_MAX_MESSAGES_PER_MINUTE`, default
120, a fixed 60s window; exceeding it closes the socket). Both are per-replica,
so neither is ever the only thing standing between a caller and a privileged
action — and on these channels there is no privileged action to reach.

---

## Cancelling a render

| Endpoint | Anonymous | Scope check | What it cancels |
|---|---|---|---|
| `POST /api/render-cancel` `{request_id}` | Yes, with the id | `yantra4d:render` on machine tokens | Every job of that one render request, including its not-yet-queued parts |
| `POST /api/render-cancel` `{job_ids:[…]}` | Yes, with the ids | `yantra4d:render` on machine tokens | Exactly those jobs |
| `POST /api/render-cancel` `{all:true}` | **No** — 401 | `@require_platform_admin` | Every render on the box, for every user |
| `POST /api/render-cancel` with no target | — | — | Nothing: **400** `cancel_target_required` |

### Why a target is required

Renders carry no owner. `apps/worker/render_worker.py::_set_active_job` records
job_id/part/engine/project/mode/request_id and nothing identifying the caller,
and `yantra_render_active_jobs` is one global set. So the route cannot ask "is
this render yours?" — it can only ask "do you know which render you mean?".

Until this change it asked neither. `POST /api/render-cancel` took no body and
called `cancel_all_renders()`, which prunes the shared queue and marks every
active job. `@optional_auth` lets anonymous callers through by design and
`@require_render_scope` only checks machine tokens (and in `log` mode allows
even those), so an anonymous POST over plain HTTP terminated every in-flight
render for every user — the backend runs a single replica, so "every render" is
literal. That is the same capability that was just removed from the WebSocket
channel, one door along.

### What stands in for ownership

`/api/render-stream` now publishes a `job` SSE event carrying
`{request_id, job_ids}` — once when the stream opens, and again as each part is
queued. Possessing one of those identifiers is the entitlement:

* **`job_id`** is a server-minted UUID4, published only on the requesting
  client's own stream. It is unguessable, so it works as a capability.
* **`request_id`** is caller-suppliable (`extract_render_payload` generates a
  UUID4 only when the caller omits it). A caller that picks a *predictable*
  request_id is choosing a predictable cancel handle — that is the caller's
  risk, not a hole in the route, but it is why `job_ids` is the stronger of the
  two. On `/api/render` (synchronous, answers only when the render is done)
  supplying your own `request_id` is the only way to have something to cancel
  with, so make it unguessable.

`request_id` scope exists because job ids alone cannot cover a multi-part
render: parts are queued one at a time, so ids for parts 2..n do not exist yet
when the user presses Cancel. `cancel_request()` sets
`yantra_render_cancel_request:<request_id>`, which the render loop checks before
queueing each part.

### The mechanism

No worker change was needed. `render_worker.py::_is_cancelled(job_id)` already
polled two keys for every job — the global `yantra_render_cancel_all` and the
per-job `yantra_render_cancel_job:<job_id>` — and passes
`lambda: _is_cancelled(job_id)` into each engine as its cancellation poll.
Scoped cancel sets that **second** key, for the jobs it is allowed to touch,
instead of the global one. `cancel_render_jobs()`, `cancel_request()` and
`cancel_all_renders()` are all one predicate over the same sweep
(`_cancel_matching` in `services/engine/render_orchestrator.py`): prune matching
queue entries, mark matching active jobs, publish `cancelled` on their channels.

An active job whose metadata has expired matches nothing but its own job_id — a
request-scoped cancel leaves it alone rather than sweeping up work it can no
longer attribute.

### Cancelling from a page that is going away

A browser that abandons a render — tab closed, back button, an in-app route
change — cannot await a `fetch`. Until this was handled, it simply did not
cancel: nightly run #171 made ~95 navigations in 40 minutes and produced **zero**
`render-cancel` calls, so every abandoned render ran to completion against the
single render worker while a live user's render queued behind it. Starvation,
not waste.

`apps/studio/src/hooks/render/useRender.ts` cancels on `pagehide` and on hook
unmount, through
`renderService.ts::cancelRenderOnUnload` — `navigator.sendBeacon` first (the
only transport a browser promises to deliver after the document is gone), then
`fetch(..., {keepalive: true})`.

A beacon carries no `Authorization` header; it cannot. That is fine, and it is
the capability model doing its job: the beacon cancels only ids the server
itself published on this client's own stream, so an anonymous unload can stop
its own render and nothing else. `{"all": true}` over a beacon is still refused,
by the same `@require_platform_admin` as every other caller.

The endpoint therefore parses the body as JSON regardless of `Content-Type`
(`routes/engine/render.py::_cancel_body`): a beacon's type is whatever Blob it
carries, and the shape that always crosses an origin without a preflight is
`text/plain`. Only the *header* is tolerated — every field is validated exactly
as before, so `text/plain` grants nothing `application/json` would not.
## Identity tier overrides

`resolve_tier()` (`apps/api/services/core/tier_service.py`) is the single funnel
every tier decision goes through, so the override lives there rather than at
each call site.

`TIER_OVERRIDES` is a JSON object mapping a **lower-cased email address** to a
tier name:

```json
{"someone@example.com": "premium"}
```

- Read from the environment at call time (like `RENDER_SCOPE_ENFORCEMENT`), and
  parsed at most once per distinct value — rolling the secret needs no restart.
- Unset, empty, non-JSON, or a non-object value all mean *no overrides*, with a
  warning. A broken map never takes the API down and never grants anything.
- Entries naming an unknown tier are dropped with a warning. A **deprecated**
  name is not unknown: a Secret still saying `{"…": "madfam"}` is normalised to
  `premium` and keeps working. That is exactly what the alias is for, so
  renaming the tier needed no Secret rotation.
- An override is **authoritative**: it applies whether it raises a tier (a staff
  identity to `premium`) or lowers one, and it beats the token's `yantra4d_tier`.
- Email addresses are identities: they are counted in logs, never printed above
  `DEBUG`.

`/api/me` reports `entitlement.source = "tier_override"` when one applied, so a
tier that the token does not carry is never unexplained.

The override map is deployment configuration (a Kubernetes secret). No identity
is ever committed to this repository.

---

## Private projects

A project is *private* when it must render only for identities entitled to it.
Everything else gets one machine-readable refusal:

```http
HTTP/1.1 403 Forbidden
```
```json
{
  "status": "error",
  "error": "This project is private",
  "error_code": "project_locked",
  "auth_required": true,
  "request_id": "…"
}
```

`auth_required` tells the Studio which call to action to show: `true` means
nobody is signed in (offer sign-in), `false` means the caller is signed in and
still not entitled (offer request-access).

### Declaring privacy

| Source | Shape | Notes |
|---|---|---|
| Manifest | `access_control.view: "private"` | The cartridge's own statement; travels with the project. |
| `PRIVATE_PROJECTS` | `"acme-bracket,client-widget"` | Comma-separated slugs forced private **regardless of the manifest**. Fail-closed defence for client cartridges: a regenerated or submodule-bumped manifest cannot re-open them. |

`unlisted` is unchanged and independent: it hides a public project from the
index, privacy withholds the project itself.

### Who may view a private project

Checked in order by `can_view_project()`
(`apps/api/services/core/project_access.py`):

1. the top tier — `resolve_tier(claims) == "premium"` (`TOP_TIER`, derived from
   the hierarchy rather than spelled out), which includes anyone seated there by
   `TIER_OVERRIDES` and anyone whose token still says `madfam`;
2. the platform-admin claim on the token (`is_admin: true`);
3. `PROJECT_ACCESS_GRANTS`, a JSON object mapping slug to allowed emails:
   `{"acme-bracket": ["someone@example.com"]}`.

Anonymous callers never qualify — there is no identity to check.

### What is gated

Project listing (private entries are dropped before the `unlisted` filter),
catalog search and facets (`/api/catalog/search`, `/api/catalog/facets`: private
entries leave the results, the facet counts and `catalog_count`), manifest, meta, parts, storefront and share, downloads and exports, render /
render-stream / render-cancel, verify, bom / datasheet / assembly / animations /
cart, fork, editor and git routes, analysis, simulation, the Cotiza export, the
analytics summary, and `/static/<slug>_preview_*` render artifacts.

Responses that depend on who is asking are never shared-cached: the private
manifest is served `private, no-store` with no ETag, and the project list and
the catalog search and facets drop to `private, no-store` as soon as any project
in the catalogue is private.

The `/static` gate is a `before_request` hook, so it runs ahead of the view on
every request to that prefix — including a conditional or ranged one. An
unentitled caller therefore gets the same 403 whatever headers they send, and
never receives an `ETag`, a `Last-Modified` or a `Content-Range`: those are
fingerprints of content and of when a private project was last rendered, and a
403 that varied with the artifact's existence would be a probe. An entitled
caller gets the artifact with `private, no-store`. All of this holds whichever
artifact backend is configured — `/static` is answered by one store-backed rule
on both — see
[`docs/operations/render-artifact-storage.md`](operations/render-artifact-storage.md).

**Client side.** Because the gate is real, the caller must present the bearer on
these `/static` fetches, not only on API calls. In the Studio those fetches
happen outside the normal API client — a Three.js `GLTFLoader`, an STL Web
Worker, and the IndexedDB render cache — so each attaches the token explicitly
(same-origin only). A viewer that fetches a private artifact unauthenticated
gets the 403 JSON body and then fails with `THREE.GLTFLoader: Unsupported asset`.
See the frontend's [Client authentication](../apps/studio/README.md#client-authentication).

Both env vars are read at call time and both are deployment configuration (a
Kubernetes secret). No identity is ever committed to this repository.

---

## Configuration

Auth settings are defined in `apps/api/config.py`.

| Variable | Default | Description |
|----------|---------|-------------|
| `JANUA_ISSUER` | `https://auth.madfam.io` | The JWT `iss` claim value and base URL for JWKS discovery. |
| `JANUA_AUDIENCE` | `yantra4d-api` | The expected JWT `aud` claim. Must match the audience registered in the Janua seed script. |
| `AUTH_ENABLED` | `true` | Set to `false` to disable all auth checks for local development. |
| `RENDER_SCOPE_ENFORCEMENT` | `log` | `log` warns and allows machine tokens missing `yantra4d:render`; `enforce` returns 403. Read from the environment at call time, not via `Config`. See [Machine tokens and render scope](#machine-tokens-and-render-scope). |
| `WS_MAX_CONNECTIONS_PER_IP` | `8` | Concurrent WebSocket connections allowed per IP per channel. In-process, per-replica. See [WebSocket channels](#websocket-channels). |
| `WS_MAX_MESSAGES_PER_MINUTE` | `120` | Inbound frames allowed per WebSocket connection per 60s window; the socket closes when it is exceeded. |
| `JWKS_CACHE_LIFESPAN` | `3600` | Seconds a fetched JWKS is served before a refresh is attempted. See [JWKS Caching](#jwks-caching). |
| `JWKS_STALE_MAX_AGE` | `86400` | Seconds past the lifespan that a last-known-good JWKS may still be served while the endpoint is unreachable. Past this, token validation fails closed. |
| `JWKS_REFRESH_BACKOFF` | `30` | Seconds a failed JWKS refresh waits before another attempt, so a flapping Janua is not re-dialled once per request. |
| `TIER_OVERRIDES` | *(unset)* | JSON object mapping lower-cased email to tier name, e.g. `{"someone@example.com": "premium"}` (the deprecated `"madfam"` is still accepted). Authoritative — raises or lowers the tier the token claims. Read at call time, not via `Config`. See [Identity tier overrides](#identity-tier-overrides). |
| `PRIVATE_PROJECTS` | *(unset)* | Comma-separated slugs forced private regardless of their manifest. Read at call time. See [Private projects](#private-projects). |
| `PROJECT_ACCESS_GRANTS` | *(unset)* | JSON object mapping slug to a list of emails granted access to that private project, e.g. `{"acme-bracket": ["someone@example.com"]}`. Read at call time. |
| `HARNESS_TIER` | *(empty)* | Tier an **auth-disabled harness** is gated as, e.g. `premium` (the deprecated `madfam` is still accepted). Honoured only while `AUTH_ENABLED` is `false`; ignored (with a warning) when auth is on or when the value is not a known tier. Distinct from `TIER_OVERRIDES`, which keys off a signed identity and therefore needs auth ON. See [Harness tier](#harness-tier). |

When `AUTH_ENABLED` is `false`, all decorators become no-ops. The request context will not contain auth payload data.

### Harness tier

`AUTH_ENABLED=false` does **not** by itself unlock paid features on the render
path. `effective_tier()` in `apps/api/middleware/auth.py` — which the render
routes reach through the one-line `_effective_tier()` wrapper in
`apps/api/routes/engine/render.py` — grants the top tier only when auth is off
**and** Flask debug is on; auth-off with debug off —
the state CI and the whole API test suite run in — stays `guest`, which is what
lets the tier-enforcement tests keep seeing 403s.

That leaves a real harness stuck: the nightly browser audit
(`apps/studio/e2e/tests/23-browser-audit`) exists to drive real renders, and
gridfinity's default `bin` mode is CadQuery, which `guest` may not use outright
(`apps/api/tiers.json`; since 2026-11-20 a guest gets only 3 metered Commons
re-renders a day, see docs/guides/rate-limiting.md). Before this variable every
one of those renders was refused and the studio answered with its upgrade
prompt.

`HARNESS_TIER` is the explicit way to say so:

```bash
AUTH_ENABLED=false HARNESS_TIER=premium python app.py
```

- **Empty by default** — no deployment or test changes behaviour unless it is
  deliberately set.
- **Ignored whenever `AUTH_ENABLED` is `true`**, so it cannot widen
  entitlements in a real deployment even if the variable leaks into one.
- **Ignored unless it names a tier in `tiers.json`**; a bad value logs a
  warning and leaves the request gated rather than failing to boot. Note what
  "gated" costs a harness: the run does not fail, it quietly proceeds as
  `guest` and every CadQuery render 403s, which shows up only as the studio's
  upgrade prompt in a screenshot. Deprecated tier names are *not* bad values —
  the override normalises through `_normalize_tier`, so `HARNESS_TIER=madfam`
  still seats `premium`
  ([Tier names](#tier-names-and-the-one-that-was-renamed)).
- It affects the render gating path only. `/api/me` and `require_tier()`
  already report `premium` whenever auth is off, so setting
  `HARNESS_TIER=premium` makes the server agree with what the client was
  already being told.
- It does **not** overlap [Identity tier overrides](#identity-tier-overrides).
  `TIER_OVERRIDES` maps a signed identity's email to a tier and so applies only
  when auth is ON and a token is present; a harness running with
  `AUTH_ENABLED=false` sends no token and has no identity to match. The two are
  mutually exclusive by construction.

Self-hosting uses the same switch. `docker-compose.yml` runs auth off and sets
`HARNESS_TIER=${SELF_HOST_TIER:-premium}`, so a self-hosted install renders
CadQuery and graph cartridges out of the box (owner ruling C8, 2026-11-22). The
safety rules above are unchanged: it does nothing once `AUTH_ENABLED` is true.
Because an auth-off stack at the top tier runs any cartridge for anyone who can
reach it, the compose file publishes every port on `127.0.0.1` only.
`apps/api/tests/unit/test_self_host_compose.py` pins that the compose default
names a tier with both engines.

Implemented by `harness_tier_override()` in
`apps/api/services/core/tier_service.py`; both directions are pinned by
`apps/api/tests/unit/test_harness_tier.py`.

---

## JWKS Caching

Token validation fetches signing keys from `{JANUA_ISSUER}/.well-known/jwks.json`
(overridable with `JANUA_JWKS_URL`). `PyJWKClient` performs the HTTP fetch, but
its own caching is switched off: `apps/api/middleware/auth.py` owns the cache so
it can serve **stale-while-revalidate**.

- **Initialization**: Lazy. The JWKS client is created on the first request that
  requires authentication, not at application startup.
- **Cache lifespan**: `JWKS_CACHE_LIFESPAN`, default 1 hour. Within it, requests
  are served from the cached key set with no network call.
- **Refresh failure with a warm cache**: the last successfully fetched key set
  keeps being served. The failure is logged at WARNING with the error, the cache
  is marked stale, and the next attempt waits `JWKS_REFRESH_BACKOFF` seconds
  (default 30) so a flapping IdP is not re-dialled once per request. A Janua
  outage therefore no longer takes down authenticated traffic.
- **Stale ceiling**: `JWKS_STALE_MAX_AGE`, default 24 hours, measured from the
  last successful fetch. Past it the middleware fails closed rather than keep
  trusting keys nobody has been able to re-confirm.
- **Unknown `kid`**: a key id absent from the cached set is what a rotation looks
  like from the resource server, so it triggers a refresh attempt (subject to the
  same backoff) before the token is rejected.
- **Refresh failure with an empty cache**: fails closed. With no last-known-good
  set there is nothing safe to fall back to, so `decode_token` raises and the
  request is rejected — 401 from `@require_auth`, and `@optional_auth` continues
  anonymously on the guest tier, exactly as before.
- **Concurrency**: the refresh path is single-flighted under a lock, so a slow
  endpoint is dialled once rather than once per concurrent request.

---

## Audience

The audience claim `yantra4d-api` is aligned with the Janua seed script that pre-registers the OAuth client. This value must be consistent across three locations:

1. The `JANUA_AUDIENCE` environment variable in the Yantra4D API.
2. The audience field in the Janua OAuth client registration.
3. The audience parameter requested during the OAuth flow.

A mismatch in any of these causes token validation to fail with a 401 error.

---

## Sign-in prerequisites: the Studio's Janua client

The Studio signs people in through Janua's **OIDC provider** endpoints —
`GET /api/v1/oauth/authorize` (Janua's hosted login) and then
`POST /api/v1/oauth/token` — as a public client with PKCE (S256). The flow is
implemented in `apps/studio/src/lib/januaSso.ts`, which mirrors the
`getJanuaAuthorizeUrl` / `handleJanuaSSOCallback` helpers that exist in the
`@janua/typescript-sdk` *source* but are not published yet; delete the module
when an SDK release carries them. It deliberately does **not** use the SDK's
`signInWithOAuth(provider)`: that is the social-login proxy
(`/api/v1/auth/oauth/authorize/{provider}`), which Janua serves as POST only
(a browser navigation gets a 405) and for which auth.madfam.io has no
providers configured (`GET /api/v1/auth/oauth/providers` is empty). Until
2026-09-16 every "Sign in" click in production ended on that 405 page.

For the flow to work Janua must hold an **active OAuth client** such that:

| Field | Value | Why |
|---|---|---|
| `client_id` | the pin in `janua.client.yaml` (`spec.client_id`), which `deploy.yml` reads through `scripts/qa/check_janua_client.py` and passes as `VITE_JANUA_CLIENT_ID`. The client is registered and reconciled by the ecosystem provisioner, `enclii secrets provision oidc --platform yantra4d-studio` (enclii `config/ecosystem-oidc-provision.yaml`), under the operator's Enclii admin session; the same id is pinned in that registry entry so a re-run reconciles instead of duplicating | An unknown id answers `400 invalid_client: Unknown client_id` on authorize and `401 invalid_client: Unknown client` on token. That is what the repository secret this replaced (`JANUA_CLIENT_ID`, 2026-04-09) had drifted into by 2026-09-16 |
| `is_confidential` | `false` | The exchange runs in the browser with `code_verifier`, no secret |
| `audience` | `yantra4d-api` | See [Audience](#audience) |
| `allowed_scopes` | `openid profile email` | What the Studio requests |
| `redirect_uris` | the Studio origin **exactly** as the SDK sends it — `https://app.yantra4d.com` (no path, no trailing slash; `VITE_JANUA_REDIRECT_URI`), plus `http://localhost:5173` for local dev. `check_janua_client.py` cross-checks the manifest against `deploy.yml` | Janua matches `redirect_uri` literally, **and** derives its CORS allow-list from the origins of active clients' redirect URIs — so the same registration is what lets the browser read the token response |

Symptoms map one-to-one:

| What you see on "Sign in" | Cause |
|---|---|
| `405 Method Not Allowed` on `/api/v1/auth/oauth/authorize/google` | the SDK's social flow — fixed by `januaSso.ts` |
| `400 invalid_client: Unknown client_id` on `/api/v1/oauth/authorize` | the client id in the Studio build is not registered on this Janua |
| `422 … body.grant_type Field required` on `/api/v1/oauth/token` | a JSON body; the endpoint is form-encoded |
| a CORS error on `/api/v1/oauth/token` | no active client lists the Studio origin among its redirect URIs |
| `invalid_redirect_uri` | the registered URI differs from the one sent (path, slash, scheme) |

### The admin panel's Janua client

`admin.yantra4d.com` signs people in with the same hosted flow and the same
module, as its **own** public client, `yantra4d-admin`. It is declared in
`janua.admin-client.yaml`, checked by the same script, and differs from the
Studio's in one way: the admin handles the return on a path, so its redirect
URIs are `https://admin.yantra4d.com/auth/callback` and
`http://localhost:5174/auth/callback`.

**The client is not registered yet.** To register it: add a `yantra4d-admin`
platform to enclii's `config/ecosystem-oidc-provision.yaml`, run
`enclii secrets provision oidc --platform yantra4d-admin --reason "..."` under
the operator's Enclii admin session, and pin the id it returns as
`spec.client_id` in both files. While the pin is missing the admin's image
build fails, and `deploy.yml` commits no digests when any app's build fails.

Until December 2026 the login page embedded `@janua/ui`'s form. Its Google,
GitHub and Janua buttons opened `/api/v1/auth/oauth/<provider>`, which is a 404;
the client id was unknown to Janua; and the admin's API calls looked for the
token in `sessionStorage` while the SDK keeps it in `localStorage`. The page now
has one button. Google and GitHub appear on Janua's own page if they are ever
configured there, with no change here.

Being signed in is not being an administrator: the API decides that from the
token's `is_admin` claim (see [`@require_platform_admin`](#require_platform_admin)), and the admin
shows its error when a request is refused.

---

## Operator playbook: private projects and tier overrides

0. Make sure the Studio can sign in at all — see
   [Sign-in prerequisites](#sign-in-prerequisites-the-studios-janua-client).
   No entitlement can take effect before a token reaches the API.


1. Put the identities in the `yantra4d-secrets` Secret via Enclii (never in a
   manifest):
   - `TIER_OVERRIDES` — e.g. `{"person@example.com":"premium"}` (an existing
     Secret saying `"madfam"` keeps working — no rotation is required)
   - `PROJECT_ACCESS_GRANTS` — e.g. `{"<private-slug>":["client@example.com"]}` (only
     needed for identities that must see a private project **without** the
     `premium` tier)
2. Confirm `PRIVATE_PROJECTS` in `k8s/production/yantra4d-backend-deployment.yaml`
   lists every client cartridge the backend image carries (the image build
   initialises them explicitly in `deploy.yml › build-backend`).
3. Roll the backend (a new digest pin, or a rollout restart issued through
   Enclii) so the pod reads the new keys — they are read at call time, but the
   Secret is mounted at pod start.
4. Verify without touching a secret (`<private-slug>` is any slug listed in
   `PRIVATE_PROJECTS`): `curl -s -o /dev/null -w '%{http_code}'
   https://api.yantra4d.com/api/projects/<private-slug>/manifest` → `403`
   anonymously; the same request with an authorized bearer → `200`;
   `curl -s 'https://api.yantra4d.com/api/catalog/search?q=<private-slug>'`
   → `"total": 0` anonymously; the Studio
   at `/project/<private-slug>` shows the locked screen anonymously and renders
   after an authorized sign-in.

## Future Work

**JIT User Provisioning (P2)**: Currently, Yantra4D does not create local user records when a user authenticates for the first time. The `sub` claim from the JWT is used directly as the user identifier. A future iteration will provision local user records on first login to support user preferences, project ownership, and usage tracking.

---

## Troubleshooting

### 401 Unauthorized on all requests

**Possible causes**:

- **Audience mismatch**: The `aud` claim in the token does not match `JANUA_AUDIENCE`. Verify the OAuth client in Janua is registered with audience `yantra4d-api`.
- **Issuer mismatch**: The `iss` claim does not match `JANUA_ISSUER`. Check that both the Janua instance and the config point to the same URL.
- **Expired token**: The access token has expired. The client must refresh it.

### 403 Forbidden despite valid authentication

**Cause**: The user's token does not contain the required role or tier claim.

**Fix**:
- Check the user's role assignment in Janua.
- Verify the token includes the expected custom claims (`role`, `tier`).
- Use a JWT decoder (e.g., `jwt.io`) to inspect the token payload.

### A private project's 3D model never renders (`GLTFLoader: Unsupported asset`)

**Symptom**: The project unlocks and the render log says `STL Generado`, but the
viewport stays empty and the console shows `THREE.GLTFLoader: Unsupported asset.
glTF versions >=2.0 are supported.`

**Cause**: The mesh artifact fetch (`/static/<slug>_preview_*.glb|.stl`) went out
**without** the bearer, so the gate returned 403 and the loader tried to parse
that JSON error body as glTF. Confirm by fetching the artifact URL with the
`Authorization: Bearer <token>` header — it returns a valid glTF (magic `glTF`).

**Fix**: Attach the token to the loader / worker / cache fetch (frontend,
same-origin only). If a plain reload keeps failing after that, the IndexedDB
render cache was poisoned by a pre-fix 403 body — force a regeneration (skip the
cache) once. See the frontend
[Client authentication](../apps/studio/README.md#client-authentication).

### Every authenticated request 401s and the logs show a JWKS fetch failure

**Cause**: The JWKS fetch failed with nothing in the cache to fall back on —
either the process has never fetched successfully (the usual case: a cold start
against an unreachable issuer), or the last-known-good key set has aged past
`JWKS_STALE_MAX_AGE`. Both fail closed. A failure with a warm cache inside that
window logs a WARNING and keeps validating tokens, so it will not present this
way. See [JWKS Caching](#jwks-caching).

**Fix**:
- Verify network connectivity to the Janua instance.
- Check that `JANUA_ISSUER` (or `JANUA_JWKS_URL`) is set correctly.
- If running locally, ensure Janua is running and accessible.

### Auth checks active in local development

**Symptom**: Routes require authentication when developing locally without Janua running.

**Fix**: Set `AUTH_ENABLED=false` in your environment and restart the Flask application.

### Token missing role or tier claims

**Symptom**: `@require_platform_admin` or `@require_tier` returns 403 even for users who should have access.

**Cause**: The token does not carry `is_admin: true` (set by Janua for platform administrators only) or the expected tier claim.

**Fix**: Confirm the account is a platform administrator in Janua, and that the OAuth client configuration includes the tier claim.
