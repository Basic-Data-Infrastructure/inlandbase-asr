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

The application builds on two published BDI versions in [`.mvn/maven.config`](.mvn/maven.config): `bdi-core.version`
and `bdi-marketplace.version`. They are normally equal; a `bdi-marketplace.version` must be one built on the named
`bdi-core.version`, which BDI Marketplace records as `bdi-core.version` in its published parent POM. The asr-service
build fails when they do not fit (Maven Enforcer's dependency convergence on `org.bdinetwork`), unless
`-Dbdi.allow-mismatch=true` is set in the same file for a pair known to work together. Maven reads their
artifacts, and the portals and the Keycloak theme BDI Core's `@basic-data-infrastructure/*` packages, from GitHub
Packages. Their `package.json` files repeat `bdi-core.version`, and a test fails when one differs. To move to another
BDI Core version, change it in all four and update the lockfiles: `npm install` in each portal's `src/main/webui`,
`yarn install --registry https://registry.npmjs.org` in `keycloak-theme`.

Maven asks the GitHub Packages repository only for group `org.bdinetwork` (`.mvn/rrf/groupId-github.txt`); every other
artifact comes from Maven Central alone.

GitHub Packages asks for a token even for public packages. Create a **classic** personal access token with the
`read:packages` scope (GitHub Packages takes no fine-grained token), then:

- for Maven, add a server with id `github` to `~/.m2/settings.xml`:

  ```xml
  <settings>
    <servers>
      <server>
        <id>github</id>
        <username>YOUR_GITHUB_USER</username>
        <password>YOUR_TOKEN</password>
      </server>
    </servers>
  </settings>
  ```

- for npm, export it as `NODE_AUTH_TOKEN`, which the portals' `.npmrc` reads: `export NODE_AUTH_TOKEN=YOUR_TOKEN`.

Then:

```sh
git clone https://github.com/Basic-Data-Infrastructure/inlandbase-asr.git
cd inlandbase-asr && ./mvnw verify
```

### Building against a local BDI Core

For a change that spans BDI Core and this application, build against local checkouts instead. Install both libraries
at their default version, `1.0.0-SNAPSHOT`, and name that version for this build:

```sh
git clone https://github.com/Basic-Data-Infrastructure/bdi-core.git
git clone https://github.com/Basic-Data-Infrastructure/bdi-marketplace.git
(cd bdi-core && ./mvnw -DskipTests install)
(cd bdi-marketplace && ./mvnw -DskipTests install)
cd inlandbase-asr && ./mvnw verify -Dbdi-core.version=1.0.0-SNAPSHOT -Dbdi-marketplace.version=1.0.0-SNAPSHOT
```

A Maven build installs the portals' packages from GitHub Packages again (`npm ci`). To work on a portal against BDI
Core's portal source, link it in that portal's `src/main/webui` and run vite or vitest there, for example:

```sh
npm install --no-save ../../../../../bdi-core/portal-shared ../../../../../bdi-core/portal-admin
npx vitest run
```

When the change is done, BDI Core merges first and publishes a candidate. This application then moves to that
candidate (TDR-CORE-0116).

The integration tests start PostgreSQL and Keycloak in Docker; `-DskipITs` leaves them out.

Inlandbase's deployment material (infrastructure, environment configuration, deployments and the tests that run
against the environments) is kept in a separate private repository. Tests about that material run only where it is
present and are reported as skipped here.

This repository starts as one snapshot of the CNCL-BDI monorepo, the commit named in its first commit's
`Source-Commit` trailer.
