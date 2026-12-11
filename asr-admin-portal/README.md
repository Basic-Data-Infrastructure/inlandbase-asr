# asr-admin-portal

The admin portal (ADR-00033): where association administrators review and decide onboarding requests. It is a
Quarkus + Quinoa BFF serving a Vue 3 SPA, the same stack as its sibling [`asr-participant-portal`](../asr-participant-portal/README.md),
the participant portal it was split from. It signs in against the **Admin Realm** (`asr-admin`) only, as the confidential
OIDC client `asr-admin-portal` (ADR-00027), and proxies `/api/*` to `asr-service` with the admin's bearer token.
`asr-service` honours `association-admin` only on tokens that realm issues.

## Run it

```bash
./mvnw quarkus:dev          # http://localhost:8082 — starts (or reuses) the shared dev Keycloak on :8888
```

Sign in as `anneke`, an Admin Realm account; administrators have no Participant Realm account. Run
`asr-service` (`:8181`) beside it for data. Both portals can run at once: the admin portal's session cookie is
`q_session_Default_admin`, so the two portals don't overwrite each other's session on `localhost`.

## What it shares with the participant portal, and how

- **Frontend code** lives in [`portal-shared`](../bdi-core/portal-shared/README.md) and is compiled in through the `@/` overlay.
- **BFF Java** (`org.bdinetwork.portal.bff`) is shared from the [`bdi-portal-bff` module](../bdi-core/bdi-portal-bff/pom.xml), so both
  portals use the same implementation and tests.
- **`main.css`** is an identical copy too, guarded by `mainCssInSync.spec.ts`. The participant portal's design-system
  specs (tokens, Tailwind, e2e test ids) also scan this portal's sources.

## What it does not have, and the one gate it keeps

No route guard waits on the identity or checks a role: `AdminShell` paints first, resolves the caller, and shows an
Admin Realm account without `association-admin` a no-access card with sign-out instead of the routed screens (the
realm grants the role per account, not by default). There is no public intake, no eHerkenning step-up and no Keycloak
organizations: those are participant journeys.
