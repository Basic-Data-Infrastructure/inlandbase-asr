# asr-participant-portal

The ASR portal frontend: a standalone Quarkus + Quinoa deployable that builds
and serves a Vue 3 + TypeScript single-page app. Governed by
[ADR-00028](../bdi-core/docs/arc42/09-decisions/00028-asr-portal-frontend-stack.md).

This module is the **Phase 1 scaffold** (COMP-233): the proven Vue/Quinoa frame
stood up with a green build, nothing more.

## Stack

| Slot | Choice |
|------|--------|
| Runtime / build | Quarkus 3.36, Java 25, Maven (`./mvnw`) |
| SPA toolchain | Quinoa (pins the Node toolchain), Vite |
| UI framework | Vue 3 + TypeScript |
| Components | PrimeVue 4 (stock Aura preset, dark) |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) |
| State | Pinia |
| Unit tests / lint | Vitest + @vue/test-utils, ESLint (flat config) |

The SPA source lives under `src/main/webui/`.

## Build

```
./mvnw verify
```

Quinoa drives the whole frontend pipeline inside the Maven build — it installs a
pinned Node itself (no host Node required), then runs `npm ci`, the `test` script
(ESLint + Vitest) and `vite build`, and bundles the Vite output. `SpaServingIT`
(`@QuarkusIntegrationTest`) then asserts the packaged app serves the SPA at `/`.

No Docker is required for this module (no database/OIDC dev services yet).

Frontend-only commands (run inside `src/main/webui/`):

```
npm ci             # reproducible install from package-lock.json
npm run lint       # eslint
npm run test:unit  # vitest
npm run build      # regenerate API types, then vue-tsc + vite build
npm run dev        # vite dev server (standalone, not via Quarkus)
npm run sync-api      # refresh and split the committed OpenAPI snapshots (see below)
npm run generate:api  # regenerate the Core and the CTN API types from the snapshots
```

## Data seam & API types (TDR-CORE-0010)

All UI data flows through a single seam at `bdi-core/portal-shared/src/data/`, shared by both portals
(ADR-00033, [`bdi-core/portal-shared/README.md`](../bdi-core/portal-shared/README.md))
([TDR-CORE-0010](../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0010-frontend-contract-typed-mock-seam.md)).
The seam interface and its fixtures are typed against the backend's OpenAPI
contract, so contract drift is a compile error rather than runtime breakage.

- `bdi-core/portal-shared/openapi/openapi.json` — a committed snapshot of the Core part of `asr-service`'s
  spec; `openapi/ctn-openapi.json` beside this portal's webui (and the admin portal's) holds the
  CTN part, the `ctn-<country>` endpoints and the schemas they reach. They are checked in (not
  generated at build time) so the frontend build stays hermetic and never depends on an
  `asr-service` build (TDR-INLANDBASE-0004).
- `npm run sync-api` — refreshes and splits (`scripts/splitContract.mjs`) those snapshots from a local `asr-service` build
  (`../asr-service/target/generated/openapi/openapi.json`). Build `asr-service`
  first (e.g. `./mvnw -DskipTests package` in `asr-service`). Refreshing the
  snapshot is a deliberate, reviewed step — the change is visible in the diff of
  the committed spec.
- `bdi-core/portal-shared/src/data/api-types.gen.d.ts` and `src/data/ctn-api-types.gen.d.ts` — TypeScript types generated
  from the two snapshots by `openapi-typescript`; `src/data/ctnOnboarding.ts` is the only reader of the CTN types. It is **generated, never hand-edited** (gitignored),
  and regenerated automatically before every `test` and `build` (the `pretest`
  and `prebuild` npm hooks), so `./mvnw verify` always type-checks against fresh
  types.
- `bdi-core/portal-shared/src/data/mock/` — the mock seam implementation and its fixtures, which
  `satisfies` the generated types (status names are the canonical backend enum
  per ADR-00004). Phase 3 swaps this for an `openapi-fetch` client against the
  BFF `/api/*` proxy without touching screens.

## Deliberately deferred (not in this scaffold)

Tracked as sibling COMP tickets, per ADR-00028 / TDR-CORE-0010:

- The PrimeVue theme preset derived from the Claude Design tokens
  (`design/`); the scaffold uses the stock Aura dark preset.
- The admin-portal screens built on the data seam (TDR-CORE-0010 Phase 2).
- The ADR-00027 BFF: confidential OIDC web-app login and the `/api/*` proxy to
  `asr-service` with bearer propagation (TDR-CORE-0010 Phase 3).

## Layout

- `src/main/webui/` — Vue 3 SPA (Vite project).
- `src/main/resources/application.properties` — Quarkus + Quinoa config.
- `src/test/java/` — `SpaServingIT` (serves-the-SPA integration test).
- `design/` — versioned Claude Design exports (the visual spec).
