# coverage

Test coverage for both modules, and a CRAP ranking built on top of it. All of it is report-only by
default; `-Pcoverage -Dcoverage.check.skip=false` on asr-service fails the build below the committed
minimums (below).

## asr-service (JaCoCo)

```sh
mvn -f asr-service/pom.xml -Pcoverage verify              # all tiers; needs Docker
mvn -f asr-service/pom.xml -Pcoverage -DskipITs=true test jacoco:merge@jacoco-merge jacoco:report   # surefire only, no Docker
```

`-Pcoverage` records coverage with two writers. The `quarkus-jacoco` extension covers every
`@QuarkusTest`, in both tiers, into `target/jacoco-quarkus.exec`. The JaCoCo agent covers the tests
that never boot Quarkus into `target/jacoco-agent.exec`. The agent alone cannot cover the
`@QuarkusTest`s: Quarkus transforms CDI beans and repositories in memory, so the agent either skips
them or records bytes the report cannot match, and about 90 tested classes read 0%.

The `verify` phase merges both files into `target/jacoco.exec` and writes
`target/site/jacoco/index.html`, `jacoco.xml` and `jacoco.csv` from it. A plain `test` run needs
`jacoco:merge@jacoco-merge jacoco:report` added. CI and `testing-support/verify full` run with
`-Prelease,coverage`.

### Minimums

`-Pcoverage -Dcoverage.check.skip=false verify` ends with `jacoco:check` (execution `jacoco-check`)
over the merged `target/jacoco.exec`. Without that flag the check is skipped, so CI's `-Pcoverage`
run stays report-only. With it, the build fails when the bundle-wide covered ratio drops below
`coverage.line.minimum` (0.94) or `coverage.branch.minimum` (0.85), the two properties in
`asr-service/pom.xml`. They are the ratios measured with `-Pci-skip-browser-e2e -Pcoverage` (line
94.04%, branch 85.16%) rounded down to the percent. Raise them when coverage rises; to try a value
without editing the pom, pass `-Dcoverage.line.minimum=0.95`. After a full `-Pcoverage verify`, re-run only the check with
`mvn -f asr-service/pom.xml -Pcoverage -Dcoverage.check.skip=false jacoco:check@jacoco-check`.

### From CI

Each `main` run of `asr-service-ci` uploads `target/site/jacoco/` to the `ci-reports` container of
the `cnclbdicireports` storage account, under `runs/<run-id>/asr-service-jacoco-coverage/`. It is
deleted after 7 days. Pull requests upload nothing. You need **Storage Blob Data Reader** (or
Contributor) on that storage account. Without it, `az` reports a missing data role.

```sh
run=$(gh run list --workflow asr-service-ci.yml --branch main --status success --limit 1 --json databaseId --jq '.[0].databaseId')
az storage blob download-batch --account-name cnclbdicireports --source ci-reports \
  --pattern "runs/$run/asr-service-jacoco-coverage/*" --destination /tmp/cov --auth-mode login
tools/coverage/crap.py /tmp/cov/runs/$run/asr-service-jacoco-coverage/jacoco.xml
```

`crap.py` finds the sources relative to the XML. For a downloaded report it prints methods without
their `file:line`.

## Portals (vitest, v8)

```sh
cd asr-participant-portal/src/main/webui && npm run test:coverage   # or asr-admin-portal/src/main/webui
```

This writes `coverage/index.html` and `coverage/lcov.info`, and prints a summary.

## CRAP

```sh
tools/coverage/crap.py                          # top 25 methods scoring >= 30
tools/coverage/crap.py --top 0 --package org.bdinetwork.asr.onboarding
tools/coverage/crap.py --tsv > crap.tsv         # every method, for a spreadsheet
```

`CRAP = complexity² × (1 − coverage)³ + complexity`, per method, using JaCoCo's cyclomatic
complexity and, by default, its branch coverage (`--coverage line|instruction` to change it). An
untested method with complexity 6 already scores 42; a fully covered one scores its complexity. So
a method above 30 is either untested or too complex for any test to cover comfortably. It needs a
test or a split.

Run it after the **full** `verify`. After a surefire-only run, everything the database tier
exercises reads as uncovered and floats to the top.

## Seeing it in IntelliJ

- **Java:** *Run → Show Coverage Data…* (⌥⌘F6) → **+** → `asr-service/target/jacoco.exec`. Pick the
  `.exec` file, not the XML or HTML. The editor gutters turn green, yellow and red, and the Coverage
  tool window lists per-package percentages.
- **Frontend:** the same dialog accepts `asr-participant-portal/src/main/webui/coverage/lcov.info`.
- **One test class, quickly:** right-click → *Run with Coverage*. This uses IntelliJ's own runner,
  so it covers only that run.

A regenerated file does not refresh an open coverage suite. Re-select it in the dialog.

## Dependency CVE scan (`-Pcve`)

```sh
mvn -f asr-service/pom.xml -Pcve verify -DskipTests              # also asr-admin-portal, asr-participant-portal
```

`-Pcve` writes each module's CycloneDX SBOM (`target/<module>.cdx.json`), then runs Trivy over it at
`verify`. The two portals also scan `src/main/webui/package-lock.json`. Trivy runs as
`docker run aquasec/trivy@<digest>` with the repository root mounted, so the host needs Docker and
no `trivy` install. The digest is the `trivy.image` property, the same in the three poms. The build
fails on any fixed HIGH or CRITICAL finding (`trivy.severity`) that `.trivyignore.yaml` at the
repository root does not allow. Unfixed findings do not fail it.

To allow a finding, add it to `.trivyignore.yaml` with a `statement` (why it does not apply, or what
blocks the fix) and an `expired_at` date. Past that date the finding fails the build again.
`TrivyIgnoreAllowlistTest` rejects an entry without either. `-Pcve` is a local, opt-in gate: no CI
workflow runs it yet.
