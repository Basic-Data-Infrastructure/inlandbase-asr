# Test-suite speedup analysis — root `verify` run of 2026-07-30

Source: `docs/ai/research/root-verify-full-test-run-2026-07-30.log` (8:34 min total; asr-frontend
50.2 s, asr-service 7:24 min, aggregator 19.2 s — the aggregator FAILURE is unrelated to timing).

## Where the 444 s of `asr-service` actually goes

Sum of all per-class `Time elapsed` in the whole log is **322 s** — but the module takes 444 s, and
most of the 322 s is itself boot cost charged to whichever class happened to trigger a restart.
Counting the infrastructure events directly:

| Event | Count | Unit | Total |
|---|---|---|---|
| Quarkus augmentations (`smallrye-jwt`/OpenAPI marker) | 34 | ~2.7 s | ~92 s |
| Quarkus app boots after augmentation | 21 | ~3.0 s | ~63 s |
| Postgres DevServices container starts | 21 | ~1.4 s | ~29 s |
| Mailpit container starts | 21 | ~0.5 s | ~11 s |
| Ryuk container starts | 42 | ~0.3 s | ~13 s |
| Full Liquibase changelog replay on a virgin DB | 21 | ~1.5 s | ~30 s |
| Keycloak DevServices container starts | 3 | 17.3 / 19.7 / 18.5 s | ~56 s |
| **Infrastructure subtotal** | | | **~294 s (66 %)** |
| Remaining real assertion time | | | ~150 s (of which browser-E2E ≈ 110 s) |

**The driver is one-to-one with `@TestProfile` class count.** Quarkus keys a restart on the profile
*class*, not on the config map it returns. There are **17 distinct profile classes** in
`asr-service/src/test/java` plus the no-profile group, and each group pays augment + boot + fresh
Postgres + fresh Mailpit + 2× Ryuk + full Liquibase ≈ **8–10 s**.

Direct proof from the log: three classes whose profiles return *byte-identical* config each paid a
full restart —

```
Time elapsed:  8.750 s -- TermsAndConditionsResourceTest        (DevContextProfile)
Time elapsed:  8.309 s -- TermsAndConditionsRepositoryTest      (DevContextProfile)
Time elapsed:  8.089 s -- TermsAndConditionsSignedRepositoryTest(DevContextProfile)
```

`asr-service/src/main/resources/application.properties:140` already documents that this restart cost
"dominates the DB test tier" and disables Keycloak DevServices under `%test` for that reason. The
items below are the next steps down that same path.

---

## Ranked recommendations

### 1. Collapse the five identical `DevContextProfile` classes — ~40 s, zero risk

These five inner classes are textually identical (`Map.of("quarkus.liquibase.contexts", "dev")`):

- `asr-service/src/test/java/org/bdinetwork/asr/document/DocumentResourceTest.java`
- `asr-service/src/test/java/org/bdinetwork/asr/model/TermsAndConditionsRepositoryTest.java`
- `asr-service/src/test/java/org/bdinetwork/asr/model/TermsAndConditionsSignedRepositoryTest.java`
- `asr-service/src/test/java/org/bdinetwork/asr/governance/rest/TermsAndConditionsResourceTest.java`
- `asr-service/src/test/java/org/bdinetwork/asr/onboarding/OnboardingEditShellTest.java`

Replace with one shared top-level `DevLiquibaseContextProfile`. Five restarts become one:
4 × ~10 s ≈ **40 s**. No behavioural change whatsoever.

`DevSeedAppliedTest.DevContextProfile` must keep its own — it also overrides
`quarkus.datasource.devservices.db-name`.

### 2. Unify the credential-shaped enricher profiles — ~20 s

Four profiles that differ only in a literal secret value:

| Profile | Override |
|---|---|
| `NlKvkEnricherRegistrationTest.KvkKeyConfigured` | `kvk.api.key=registration-proof-key` |
| `KvkEnrichmentRunIT.KvkKeyConfigured` | `kvk.api.key=kvk-run-it-key` |
| `BeKboEnricherRegistrationTest.CbeCredentialsConfigured` | `cbe.public-search.*=registration-proof-*` |
| `KboEnrichmentRunIT.CbeCredentialsConfigured` | `cbe.public-search.*=cbe-run-it-*` |

Promote one profile per credential with a shared public constant
for the value, and have both consumers assert against that constant. Four groups → two: **~20 s**.
(The GLEIF-flag profile is already shared across two classes — this is the same pattern. Since COMP-1326 all three
gates ride one `ConditionalEnricherGatesOnProfile`.)

### 3. Delete the failsafe `default` execution's dead 19 s — ~19 s

The `failsafe:integration-test (default)` execution ran from 14:26:09 to 14:26:28 and reported
`Tests run: 4, Failures: 0, Errors: 0, Skipped: 4`. Seven augmentations for **zero executed tests**.
The four classes are `GleifLiveSmokeIT`, `CbeLiveSmokeIT`, `KbodataLiveSmokeIT`, `ViesLiveSmokeIT`,
all gated by a class-level `@EnabledIfSystemProperty(named = "…live.smoke", matches = "true")`.

Fix: tag them `@Tag("live-smoke")` and add `<excludedGroups>requires-database,live-smoke</excludedGroups>`
to that execution in `asr-service/pom.xml:307`. The tier then has nothing to run and skips the
augmentations entirely. No coverage loss — those tests are already never run in a normal build.

### 4. Make Mailpit opt-in instead of global — ~20 s

`MailpitTestResource` has no `restrictToAnnotatedClass`, so it starts for **every** app restart — 21
container starts (+21 Ryuk) for **five** consumers (`SmtpEmailProviderIT`, `EmailLocalizationIT`,
`EHerkenningStepUpBrokerIT`, `KeycloakApplicantAccountProvisionerIT`,
`ActivationSetPasswordBrowserE2EIT`). `EHerkenningStepUpBrokerIT:73` even carries a comment
acknowledging this.

The only thing forcing it global is that `application.properties:151-152` interpolates the keys
unconditionally under `%test`:

```properties
%test.quarkus.mailer.host=${mailpit.smtp.local-host}
%test.quarkus.mailer.port=${mailpit.smtp.port}
```

Give them defaults (`${mailpit.smtp.local-host:localhost}`, `${mailpit.smtp.port:1025}`) and set
`quarkus.mailer.mock=true` as the `%test` default, then flip the resource to
`restrictToAnnotatedClass = true`. The five classes that need a real sink already annotate it and can
set `mock=false` in their own profile. Saves 16 × ~1.4 s ≈ **20 s**.

### 5. Stop recording Playwright traces and video on green runs — ~25 s

`E2EBrowserSupport.runTraced` (`…/keycloak/E2EBrowserSupport.java:65-71`) unconditionally enables

```java
new Browser.NewContextOptions().setLocale("en-US").setRecordVideoDir(artifacts.dir())
…
new Tracing.StartOptions().setScreenshots(true).setSnapshots(true).setSources(true)
```

…then throws all of it away when the scenario passes (`artifacts.discardIfSucceeded`). `setSnapshots(true)`
captures a full DOM snapshot on **every** Playwright action and is by far the most expensive option;
video adds a continuous encode per context.

Gate both on a system property (default off locally, on in CI, or on-first-retry only). Keep the
failure-path screenshot + page HTML + console log — those are cheap and only fire on red. Expect
20–35 % off the ~110 s browser-E2E bucket ≈ **25 s**.

### 6. Share one Playwright/Chromium across the E2E classes — ~10 s

Ten `*BrowserE2EIT` classes each do `Playwright.create()` + `chromium().launch()` in their own
`@BeforeAll`. Hoist into a JUnit extension that stores the browser in the *root* `ExtensionContext`
store as a `CloseableResource`: one launch per JVM instead of ten. ~**10 s**, and it removes ten
copies of the same `@BeforeAll`/`@AfterAll` pair.

### 7. Fold `ActivationSetPasswordBrowserE2EProfile` into its parent — ~30 s, medium effort

`ActivationSetPasswordBrowserE2EProfile` extends `EHerkenningBrowserE2EProfile` and adds only:

- `asr.onboarding.keycloak.activation.redirect-base-uri` — inert for the other E2Es, could be set unconditionally
- the `login-theme` alias/mapping — **already identical in the parent**, pure duplication
- `quarkus.arc.exclude-types=…FakeApplicantAccountProvisioner` — the real blocker

That one build-time ARC exclusion costs a whole extra profile group: a third 18.5 s Keycloak
container, a third packaged-BFF subprocess, a third Postgres + Liquibase replay. If
`FakeApplicantAccountProvisioner` becomes a runtime-selected `@Alternative` (chosen off a config
property) rather than a build-time exclusion, the two profiles merge and
`ActivationSetPasswordBrowserE2EIT` — currently **58.85 s for one test** — folds into the existing
group. ~**30 s**.

### 8. Don't wipe the Quinoa build every run — ~8 s of asr-frontend's 50 s

Because the run starts with `clean`, Quinoa logs `Fresh Quinoa build, let's install packages...` and
does a full `npm ci` (478 packages, 4 s) every single time. It then runs `npm run generate:api`
**twice** — once as part of `npm run test`, once as part of `npm run build`. Preserve
`asr-frontend/target/quinoa` (or `node_modules`) across cleans and make `generate:api` a no-op when
its inputs are unchanged.

### 9. Structural lever: parallelise the DB tier

`forkCount` is unset (default 1) and no `-T` is used, so all 366 DB-tier tests are strictly serial.
Each profile group already gets its own throwaway Postgres, so `forkCount=2` on the
`database-integration-tests` execution is semantically safe and would nearly halve the tier. Caveat:
the Docker VM in this run reports **5921 MB total memory**, and the browser-E2E groups each hold a
Keycloak + Postgres + Mailpit + Chromium + a second JVM — 2 is likely the ceiling, and it should be
validated against [[leaked-testcontainers-oom]].

### Note on what *not* to do

`quarkus.datasource.devservices.reuse` / `testcontainers.reuse.enable=true` would erase the 21
Postgres starts and 21 Liquibase replays, but `asr-service/src/test/resources/testcontainers.properties`
disables reuse deliberately and [[leaked-testcontainers-oom]] records why: reused DevServices become
unreapable and pile up until the Docker VM OOMs. Items 1–3 cut the same cost by reducing the number
of groups, which is the safe version of the same win.

---

## Expected total

Items 1–6 are low-risk and mostly mechanical: **~130 s off a 514 s run (≈ 25 %)**, taking the root
`verify` from 8:34 to roughly 6:25. Adding items 7–9 puts ~5:00 in reach.

Sequencing: do 1, 2, 3 first — they are pure deletions of duplicated profile classes and one pom
`excludedGroups` entry, and together account for ~80 s.

---

## Re-baseline after COMP-369 landed (appended 2026-07-30)

Everything above was measured before COMP-369. Two of its conclusions are now known to be wrong;
COMP-370's description carries the corrected version and is the authority. Kept here so the numbers
above are not read as current.

**The 8:34 total above is not a clean baseline.** That run included the COMP-322 aggregator failure
(fixed by PR #286) and colder caches. The clean before/after, both measured on the same machine:

| | before 369 | after 369 |
|---|---|---|
| total | **7:03** | **7:30** (+27 s) |
| Mailpit starts | 21 | **5** |
| Ryuk starts | 42 | 25 |
| app boots | 21 | 30 |
| augmentations | 34 | 52 |
| Postgres starts | 21 | 23 |
| Keycloak starts | 3 | **4** |

**"Each restart costs 8–10 s" is wrong — there are two kinds, differing by ~25×.**

- *Profile-keyed* (a `@TestProfile` change): augmentation ~2.7 s + boot ~3.5 s + fresh Postgres
  ~1.4 s + full Liquibase replay ~1.5 s ≈ **9 s**, plus ~17.5 s if the profile carries Keycloak.
- *Class-scoped* (COMP-369's `restrictToAnnotatedClass` → `RESTRICTED_TO_CLASS`): **essentially
  free** — measured boots of 0.306–0.458 s with no container churn, because the running app's
  DevServices are reused.

Proof: boots went 21 → 30 (+9) while Postgres went only 21 → 23 (+2). Postgres tracks *profile
groups*, not boots.

So COMP-369's +27 s is **not** the 9 extra restarts — it is essentially **one extra Keycloak
container** (17.2 s), because `PublicRegistrationBrowserE2EIT` got ordered after the broker ITs and
so split off from the `EHerkenningBrowserE2EProfile` group instead of joining it. Recovering that is
COMP-370 item B0, and Keycloak (4 × ~17.5 s ≈ 70 s) is now the largest single line item in the run.

Tranche A was re-checked and is unaffected: none of its target classes carry a restricted test
resource, so they remain profile-keyed — the expensive kind. A1 revised 40 s → ~36 s, A2 ~20 s → ~18 s.

---

## Implementation findings (COMP-370, appended 2026-07-30)

Measured on `mvn -f asr-service/pom.xml clean verify -DskipITs=false`, same machine as the
re-baseline above. Five of this document's and the ticket's claims turned out to be wrong; they are
corrected here.

| | COMP-369 | +B0 | +A | +B1 |
|---|---|---|---|---|
| total | **7:30** | **6:40** | **5:56** | **5:52** |
| augmentations | 52 | 52 | 44 | 44 |
| app boots | 30 | 30 | 27 | 27 |
| Postgres starts | 23 | 22 | 19 | 19 |
| Keycloak starts | 4 | **3** | 3 | 3 |

Test counts held throughout: surefire 548 → 551 (the three new ordering guards), the
`requires-database` tier 366 with 15 skips, the manifest tier 8 with 1 skip.

### B0's root cause is not what the ticket says

The ticket blamed "Quarkus's profile-aware class orderer groups by `@TestProfile`, but after COMP-369
the restricted classes ALSO need grouping by their test-resource set". In Quarkus 3.36
`QuarkusTestProfileAwareClassOrderer` does not group by `@TestProfile` at all — it groups by
**classloader**, with a comment saying the profile/resource reasoning "has been done elsewhere". Two
consequences the ticket missed:

1. `restrictToAnnotatedClass = true` gives every annotated class its own `QuarkusClassLoader`, so
   each such class is a classloader group of **one** and the orderer's grouping pass does nothing.
   The effective order collapses to the secondary orderer's — by default alphabetical FQCN.
   `PublicRegistrationBrowserE2EIT` sorts after `EHerkenningStepUpBrokerIT`, `EmailLocalizationIT`
   and `KeycloakApplicantAccountProvisionerIT` (P > K > E), which is the whole of the bug.
2. Adjacency matters because a DevService survives a restart only while the *next* application asks
   for the same one. It is a sequential same-as-currently-running check, not a global cache. Any
   foreign profile scheduled between two same-profile classes costs the full container restart.

So the fix is a **secondary** orderer keyed on profile + test-resource set, handed to Quarkus through
the `quarkus.test.class-orderer` system property. It must NOT go in a project
`junit-platform.properties`: `quarkus-junit` ships its own, setting both
`junit.jupiter.testclass.order.default` and `junit.jupiter.extensions.autodetection.enabled`, and
JUnit reads only the first such file on the classpath.

B0 also found **seven** split test stacks, not one. Four of the other six are repaired anyway by the
classloader pass (their classes share a classloader), which is why only the browser-e2e split was
visible in the wall clock.

### A3 saves nothing

The default `failsafe:integration-test` execution ran **16 augmentations before and 16 after** the
`live-smoke` exclusion, taking ~28 s either way. That overhead is the tier's fixed cost, not work the
four `*LiveSmokeIT` classes caused — they were skip-gated at 0.003 s each. The ticket's "~19 s and 7
augmentations to execute ZERO tests" conflated the two. The change is still worth keeping (the tier
now matches nothing rather than reporting four misleading skips) but its wall-clock value is zero.

Addendum: the default execution is now skipped by default and costs 0 augmentations. A live smoke
runs through the opt-in `live-smoke` profile, for example
`mvn -f asr-service/pom.xml -Plive-smoke verify -Dgleif.live.smoke=true`. Without the class's own
system property, each `*LiveSmokeIT` still reports as skipped.

### A2 saves nothing either

`NlKvkEnricherRegistrationTest` and `BeKboEnricherRegistrationTest` carry no
`@Tag("requires-database")`, so they run in **surefire**, while `KvkEnrichmentRunIT` and
`KboEnrichmentRunIT` run in the `requires-database` **failsafe** tier. Each pair never shares a JVM,
so collapsing their profiles eliminates no restart. Kept as a DRY fix only. Also, no test asserted on
the literal credential values, so the ticket's "expose the value as a public constant and assert
against it" step was unnecessary.

The A tranche's whole −44 s is A1.

### B1 is ~4 s, not ~25 s

Gating the trace and video moved the total 5:56 → 5:52, and per-class only ~0.2–0.5 s:

```
                                        trace on   trace off
ActivationSetPasswordBrowserE2EIT         32.60       32.11
ApplicationWizardBrowserE2EIT             29.81       29.32
ApplicationWizardSubmitBlockedBrowserE2EIT 4.275       4.276
BffAppShellBrowserE2EIT                    4.018       4.172
BffApplicantBrowserE2EIT                   3.248       3.073
BffLinkStepUpBrowserE2EIT                  5.065       4.805
BffMyRequestsBrowserE2EIT                  5.810       5.290
PublicRegistrationBrowserE2EIT             2.461       2.383
```

`setSnapshots(true)` is per Playwright *action*, and these scenarios perform few actions — their
seconds are Keycloak and app boot, not browser interaction. Still worth keeping: the cost is real,
scales with any new scenario, and the failure-path diagnostics that make a red run readable are
untouched.

### B2 is worth ~2 s — not done

`Playwright.class` is loaded by the **Base Runtime ClassLoader**, which is shared by every test class
in a profile group (verified: identical classloader identity across three classes in one execution).
So the expensive driver extraction is already paid once per execution, not once per class. Measured
in situ:

```
ApplicationWizardBrowserE2EIT               create=1592ms launch=387ms
ApplicationWizardSubmitBlockedBrowserE2EIT  create= 148ms launch=130ms
BffAppShellBrowserE2EIT                     create= 138ms launch=127ms
```

Across the 7 enabled browser-e2e classes that is ~3.5 s total, of which a shared browser could
recover ~2 s — and it would have to hand a `Browser` across the two base-runtime classloaders the
browser-e2e profiles occupy, whose failure mode is a `ClassCastException`. Not attempted: the ratio
of risk to 2 s is wrong. Standalone timings for reference: first `Playwright.create()` in a JVM is
1669 ms, subsequent ones 143 ms; `chromium().launch()` is 371 ms then ~124 ms.

### C1 — not done, and the suggested mechanism does not work as stated

Confirmed: the login-theme alias and mapping in `ActivationSetPasswordBrowserE2EProfile` are pure
duplication of `KeycloakProvisioningTestProfile` and can be deleted outright, and
`activation.redirect-base-uri` is inert for the other e2e classes. The blocker is real and the
ticket's escape hatch does not hold:

- Quarkus keys the application on the profile **class**, so a config property that differs between
  two profile classes cannot merge them — including a "runtime-selected" one. Merging requires both
  classes to name the *same* profile class, which means the fake/real choice must come from outside
  the profile.
- Simply moving `quarkus.arc.exclude-types` up into `EHerkenningBrowserE2EProfile` would give all six
  other browser-e2e classes the live `KeycloakApplicantAccountProvisioner`.
  `PublicRegistrationBrowserE2EIT` drives an anonymous intake, so it would then ask Keycloak to send
  a real activation mail. The realm's SMTP is patched at runtime by the test that starts
  `MailpitTestResource`, so those six classes would each need Mailpit and that patch — six classes
  changed, and their meaning changed from "fake provisioner" to "live Keycloak account minting", for
  17.5 s.
- The remaining option is a `FakeApplicantAccountProvisioner` that delegates to the live adapter
  behind a JVM-global runtime switch. That works, but it makes the global test double conditionally
  call production code and introduces exactly the cross-class order dependence the suite otherwise
  avoids — if the switch leaks past a crashed `@AfterAll`, later classes silently hit a real
  Keycloak.

Recommendation: keep C1 open as its own ticket with the third option written up, not as a perf change.

### D1 — not done

Two independent halves. `generate:api` genuinely runs twice (`pretest` and `prebuild` both call it)
and could be made a no-op on unchanged inputs, worth ~1 s. The `npm ci` per clean is the other ~4 s,
but `quarkus.quinoa.ci=true` is a documented reproducibility requirement
(`asr-frontend/src/main/resources/application.properties`: "Reproducible install from the committed
lockfile: runs `npm ci`, not install"), and the alternative — preserving `target/quinoa` across
`clean` — trades that reproducibility for the same 4 s. Not changed unilaterally; ~1 s was not worth
the churn on its own.

### C2 — spiked, verdict: not worth it

Two attempts, browser-e2e excluded (`-Pci-skip-browser-e2e`) so the spike could not OOM the 5921 MB
Docker VM:

1. `-Dfailsafe.forkCount=2` — 4:32 → 4:29, and **augmentations, Postgres starts and boots were
   byte-identical (44 / 17 / 19)**. The property is not honoured; nothing forked. Anyone re-running
   this spike should check the counts before believing a timing.
2. `-DforkCount=2` (honoured, but applies to surefire too) — **fails the build in 1:18**. Two forks
   race on the fixed `quarkus.http.test-port`: `Unable to start HTTP server` → `Failed to start
   quarkus`, in `EmailTemplateRenderingTest` and `OnboardingUrlResourceTest`.

So the blocker is a third one the ticket did not list, and it bites before the memory pressure or the
`BffFrontendTestResource` port reservation ever do: the test HTTP port is a single fixed value shared
by every fork. Making it per-fork means threading surefire's `${surefire.forkNumber}` into
`quarkus.http.test-port` — and even then each fork duplicates the *whole* DevServices set, so the
ceiling is far below 2×. Recommendation: leave `forkCount` at 1.

### Browser-e2e validated in isolation

The ticket requires the browser-e2e changes to be proven by a browser-e2e run in isolation, not by a
surefire pass. `mvn -f asr-service/pom.xml clean verify -DskipITs=false -Pci-only-browser-e2e`:
**BUILD SUCCESS in 3:45**, 33 tests run / 15 skipped (the three `@Disabled` demo-frontend classes),
and **2 Keycloak starts** in that tier — one for `ActivationSetPasswordBrowserE2EProfile`, one shared
by all seven `EHerkenningBrowserE2EProfile` classes, with `PublicRegistrationBrowserE2EIT` adjacent to
its siblings at 2.408 s instead of paying its own container. `EHerkenningStepUpBrokerIT`'s known
forked-JVM flake did not appear (that class is not in this tier).

One deviation from the ticket's B1 wording, "off locally, on in CI, or on-retry-only": the gate is off
everywhere. Browser e2e does not run in CI at all — the dedicated `e2e` job was removed and
`-Pci-skip-browser-e2e` is the CI shape — so there is no CI run for it to be on in. A developer
reproducing a red run adds `-De2e.trace=true`.
