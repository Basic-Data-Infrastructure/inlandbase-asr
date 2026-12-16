# @basic-data-infrastructure/core-ui

This directory is the source of the shared portal UI package (ADR-00033): shared API clients and generated types,
authentication/session helpers, i18n catalogs, components, composables, stores, and design tokens.

## Package contract

- Consumers install `@basic-data-infrastructure/core-ui`; its `exports` map exposes source modules as package subpaths, for example
  `@basic-data-infrastructure/core-ui/components/StatusChip.vue` and `@basic-data-infrastructure/core-ui/theme/tokens.css`.
- Peer dependencies are resolved from the consuming portal so Vue, Pinia, PrimeVue, and the API client have one
  runtime instance. Shared source uses relative imports and never resolves through a portal-specific alias.
- In this monorepo, both portals use a local `file:../../../../portal-shared` dependency for development; validate
  artifact consumption by installing the `npm pack` tarball, not by relying only on the workspace link.
- The portals keep the `@/…` overlay for their existing imports: local portal files win, and unresolved paths fall back
  to `node_modules/@basic-data-infrastructure/core-ui/src`. The Vite resolver and `tsconfig.app.json` paths must stay aligned.
- A portal must not shadow a shared file with the same relative path. Each portal's `sharedSourceBoundary.spec.ts`
  guards the package and this overlay boundary.

## Build and pack

`npm run generate:api` in a portal generates `src/data/api-types.gen.d.ts` from the committed
`openapi/openapi.json` snapshot, which is the Core part of asr-service's contract: an association's own endpoints (its
`<association>-<country>` intake paths) are split off into the portals' own snapshots and types (`npm run sync-api` refreshes and
splits; `OpenApiContractSnapshotTest` pins both parts).
`npm pack` runs the package's `prepack` generator as well, so the generated declarations are present even when they are
ignored by Git. The generator writes to a caller-local `node_modules/.cache` scratch directory and replaces the shared
declaration atomically only when its content changes; this keeps parallel portal builds and repository walkers from
observing a partial file. `generateApiTypes.spec.ts` in the admin portal pins that behavior.

## What remains separate

- **Portal `main.css`** stays byte-identical in both apps because Tailwind scans each assembled app. It imports the
  packaged `theme/tokens.css` and explicitly scans the package source. The Keycloak login theme still consumes the
  in-repository token source until its own packaging work.
- **BFF Java** (`org.bdinetwork.portal.bff`) is a separate `bdi-portal-bff` Maven artifact; `SharedBffSourcesTest` in
  `asr-admin-portal` guards against restoring portal-local copies.
