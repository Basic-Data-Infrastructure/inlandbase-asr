# Inlandbase ASR

The association register (ASR) as Inlandbase runs it: federated identity and onboarding for transport and
logistics organisations, built on [BDI Core](https://github.com/Basic-Data-Infrastructure/bdi-core) and
[BDI Marketplace](https://github.com/Basic-Data-Infrastructure/bdi-marketplace).

| Path | What it holds |
|------|---------------|
| `asr-service/` | The backend (Quarkus, PostgreSQL) |
| `asr-admin-portal/`, `asr-participant-portal/` | The portals (Vue 3 behind a Quarkus BFF) |
| `keycloak/`, `keycloak-theme/` | Keycloak realms, password lists and the login theme |
| `charts/` | Helm charts for the service and Keycloak |
| `docs/`, `scripts/`, `tools/` | Documentation and build tooling |

## Building

The application builds against BDI Core and BDI Marketplace checked out beside it:

```sh
git clone https://github.com/Basic-Data-Infrastructure/bdi-core.git
git clone https://github.com/Basic-Data-Infrastructure/bdi-marketplace.git
git clone https://github.com/Basic-Data-Infrastructure/inlandbase-asr.git
(cd bdi-core && ./mvnw -DskipTests install)
(cd bdi-marketplace && ./mvnw -DskipTests install)
cd inlandbase-asr && ln -s ../bdi-core bdi-core && ln -s ../bdi-marketplace bdi-marketplace
./mvnw verify
```

The integration tests start PostgreSQL and Keycloak in Docker; `-DskipITs` leaves them out.

Inlandbase's deployment material (infrastructure, environment configuration, deployments and the tests that run
against the environments) is kept in a separate private repository. Tests about that material run only where it is
present and are reported as skipped here.

This repository starts as one snapshot of the CNCL-BDI monorepo, the commit named in its first commit's
`Source-Commit` trailer.
