# Provisional home of the ASR Service

All logic of the ASR except database and Keycloak.

Provisional because it might to be split off into a separate repo.

This project uses Quarkus, the Supersonic Subatomic Java Framework.

If you want to learn more about Quarkus, please visit its website: <https://quarkus.io/>.

## First-time setup (once per clone)

```shell script
./.githooks/setup.sh   # run from the repo root
```

Not run automatically on checkout. It enables the Conventional Commits `commit-msg`
hook and configures `git blame` to skip the Spotless formatting baseline. Code
formatting itself is build-enforced (`./mvnw spotless:apply` to fix) — see
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## Running the application in dev mode

You can run your application in dev mode that enables live coding using:

```shell script
./mvnw quarkus:dev
```

> **_NOTE:_**  Quarkus now ships with a Dev UI, which is available in dev mode only at <http://localhost:8080/q/dev/>.

### Seeing the applicant mails (Mailpit)

An invited applicant gets two mails (TDR-CORE-0076): the invitation, sent by this
service, links to the participant portal's `/reset-credentials` hand-off; the
access code that follows is sent by Keycloak. The service's own `%dev` mailer
sends to `localhost:1025`. The dev-services Keycloak
realm is configured to send through SMTP on `mailpit:1025`
(credential-free, see `src/dev-services/keycloak/asr-participant-realm.json`). The
Keycloak Dev Service joins the Compose network Mailpit runs on, so that name
resolves on any Docker engine, Docker Desktop or not. That is why asr-service
must be started **before** the participant and admin portals: a portal started
alone gets a Keycloak outside that network, and in dev mode refuses to start
("start asr-service first").

A [Mailpit](https://github.com/axllent/mailpit) sink that captures those mails
is started automatically in dev mode only via Quarkus **Compose Dev
Services** — see [`compose-devservices.yml`](compose-devservices.yml). No
manual `docker run` needed; `./mvnw quarkus:dev` brings it up and tears it down.

> **_Rancher Desktop Note:_** If you use Rancher Desktop on macOS, ensure you use the **Moby** (docker) runtime.

- `1025` is the SMTP port the realm points at (pinned in the compose file so it
  lines up with the realm's static host).
- `8025` is the web UI / capture REST API — open <http://localhost:8025> to read
  captured invitation and access-code mails.

No SMTP credentials are committed; the sink accepts mail unauthenticated. The
sink runs via Compose Dev Services rather than the `quarkus-mailer` Dev Service
because Keycloak sends mail too — the mailer Dev Service only captures the
Quarkus app's own SMTP client, so one shared sink catches both senders.

## Running tests

```shell script
./mvnw verify                 # Docker host: unit + DB integration + browser e2e tests
./mvnw verify -DskipITs=true  # no Docker: DB + e2e tests are SKIPPED (reported, not green)
```

`@Tag("requires-database")` tests (incl. the real-browser e2e suite,
e.g. `BffLinkStepUpBrowserE2EIT`) run via Maven Failsafe when Docker is available.
A Docker-less run activates the `no-docker` profile, which skips them visibly —
a green `-DskipITs=true` run is **partial**, never full coverage.

The browser e2e uses **Playwright + Chromium**
([ADR-00015](../bdi-core/docs/arc42/09-decisions/00015-e2e-playwright-chromium-failsafe.md));
Chromium is installed automatically on the first Docker-host run. The test boots
its own DevServices Keycloak and the packaged `asr-participant-portal` BFF on dedicated
ports, so it does not conflict with a developer's running `quarkus:dev`. See
[Inlandbase dev-mode demo walkthrough](../inlandbase/docs/arc42/07-deployment/dev-demo-walkthrough.md#run-the-e2e-suite-real-browser).

## Packaging and running the application

The application can be packaged using:

```shell script
./mvnw package
```

It produces the `quarkus-run.jar` file in the `target/quarkus-app/` directory.
Be aware that it’s not an _über-jar_ as the dependencies are copied into the `target/quarkus-app/lib/` directory.

The application is now runnable using `java -jar target/quarkus-app/quarkus-run.jar`.

If you want to build an _über-jar_, execute the following command:

```shell script
./mvnw package -Dquarkus.package.jar.type=uber-jar
```

The application, packaged as an _über-jar_, is now runnable using `java -jar target/*-runner.jar`.

## Creating a native executable

You can create a native executable using:

```shell script
./mvnw package -Dnative
```

Or, if you don't have GraalVM installed, you can run the native executable build in a container using:

```shell script
./mvnw package -Dnative -Dquarkus.native.container-build=true
```

You can then execute your native executable with: `./target/asr-service-1.0.0-SNAPSHOT-runner`

If you want to learn more about building native executables, please consult <https://quarkus.io/guides/maven-tooling>.

## Provided Code

### REST

Easily start your REST Web Services

[Related guide section...](https://quarkus.io/guides/getting-started-reactive#reactive-jax-rs-resources)
