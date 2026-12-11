# Concurrent test runs on one host — port isolation proof and repeat procedure (2026-08-07)

COMP-434 and COMP-435 removed the last fixed test ports: `asr-service` now sets
`%test.quarkus.http.test-port=0` and `%test.quarkus.management.test-port=0`, and `asr-frontend`
sets `%test.quarkus.http.test-port=0` (was a fixed, unprefixed `8083`). COMP-436 is the proof that this actually removes
the collision, plus the procedure below so nobody has to rediscover it.

**A single sequential green run proves nothing here.** The old failure — `BindException` on
`8081` / `9001` / `8083` — only appears when two runs overlap in time, which no existing gate
exercises. The evidence that matters is therefore not "the build passed" but *which ports the
overlapping runs actually bound*.

## Scope boundary

This removes **port** contention only. Parallel runs still share one Docker daemon, so container
pile-up and VM OOM remain a live failure mode — tracked separately as **COMP-443**, explicitly
out of scope here. If a concurrent run dies with container-start or memory errors rather than a
bind error, that is the daemon limit, not this.

A second, unrelated bind failure can still legitimately appear: `E2EPorts` reserves-then-releases
free ports for the browser-e2e Keycloak/API/BFF, leaving a reserve-to-bind window a concurrent
run can lose. That surfaces as a `*BrowserE2EIT` failing at startup. It is not the defect COMP-436
covers and is not fixed by it; CI absorbs it with a one-shot rerun of `-Pci-only-browser-e2e`.
It did **not** fire in the run recorded below.

## Repeat procedure

### 1. Two worktrees off the branch under test

Git refuses the same branch in two worktrees, so the second one is detached:

```bash
git worktree add    .claude/worktrees/portcheck-a <branch>
git worktree add --detach .claude/worktrees/portcheck-b <branch>
```

### 2. Precondition: package the BFF jar in **each** worktree

`asr-service`'s browser-e2e tier starts the packaged `asr-frontend` through
`BffFrontendTestResource`. A fresh worktree has no jar, and a jar in another checkout does not
help — this is per-worktree:

```bash
nix-shell -p maven --run "mvn -B -f asr-frontend/pom.xml package -DskipTests"
```

Skipping this fails `ActivationSetPasswordBrowserE2EIT` and `ApplicationWizardBrowserE2EIT` with
`Unable to start ... BffFrontendTestResource`. That is a missing precondition, not a defect.

### 3. Launch the runs so they genuinely overlap

Run each module on its own — `mvn -f <module>/pom.xml` under `nix-shell` — never the root reactor, which would build every module in one run.
Start both detached and capture a log per run; a full `asr-service verify` outlives any single
interactive command, so launch, then block on completion rather than polling.

```bash
cd .claude/worktrees/portcheck-a && nohup nix-shell -p maven \
  --run "mvn -B -f asr-service/pom.xml verify" > /tmp/svc-a.log 2>&1 &
cd .claude/worktrees/portcheck-b && nohup nix-shell -p maven \
  --run "mvn -B -f asr-service/pom.xml verify" > /tmp/svc-b.log 2>&1 &

# wait for both, without polling in a loop of short calls
while pgrep -f "asr-service/pom.xml verify" > /dev/null; do sleep 30; done
```

Same shape with `-f asr-frontend/pom.xml` for the frontend pair, and one of each for the
mixed-module overlap. For the mixed case, start the long `asr-service` run first and the short
`asr-frontend` run a few minutes later, so the frontend run is wholly inside the service window —
otherwise "concurrent" is only an assumption. Check it afterwards against the `Finished at:`
stamps.

### 4. What to look for

Green builds are necessary but not the evidence. Extract the bound ports and prove they are
disjoint:

```bash
ports() { grep -o "Listening on: http[s]*://[^:]*:[0-9]*" "$1" | grep -oE '[0-9]+$' | sort -un; }

ports /tmp/svc-a.log                       # per-run port set
comm -12 <(ports /tmp/svc-a.log) <(ports /tmp/svc-b.log)   # MUST be empty

grep -cE "BindException|Address already in use" /tmp/svc-*.log   # MUST be 0
grep -oE "localhost:(8081|9001|8083)" /tmp/svc-*.log             # see note
```

Three things to know when reading that output:

- **Dedupe per run before comparing.** A port legitimately repeats *within* one log: Quarkus
  restarts per `@TestProfile` and the same JVM re-binds the port it already owns. Only a
  *cross-run* duplicate is a collision.
- **`localhost:8081` hits are not binds.** A lifecycle listener prints the dev-mode hint
  `cd asr-frontend && ./mvnw quarkus:dev -> http://localhost:8081` 32 times per service run.
  Check the surrounding text before treating a hit as evidence.
- **Report surviving non-port flakes, do not retry them away.** A red that is not a bind failure
  is a separate finding and belongs in the ticket.

## Evidence — 2026-08-07

Branch `feat/COMP-435` @ `3e6e1c5c` (COMP-434 `e7bca47f` beneath it). Host: 10-core macOS,
Rancher Desktop VM with 2 vCPU / 5.8 GiB.

| Window | Run | Module | Wall clock | Result |
|---|---|---|---|---|
| 1 | A | asr-frontend | 14:10:42 → 14:12:09 | BUILD SUCCESS — 36 surefire, 1 failsafe |
| 1 | B | asr-frontend | 14:10:42 → 14:12:09 | BUILD SUCCESS — 36 surefire, 1 failsafe |
| 2 | A | asr-service | 14:13:41 → 14:26:18 | BUILD SUCCESS — 595 surefire, 426 + 8 failsafe |
| 2 | B | asr-service | 14:13:41 → 14:26:22 | BUILD SUCCESS — 595 surefire, 426 + 8 failsafe |
| 2 | A | asr-frontend | 14:17:53 → 14:19:23 | BUILD SUCCESS — wholly inside the service window |

Window 2's service runs included the full browser-e2e tier — all ten `*BrowserE2EIT` classes ran
green in **both** concurrent runs, so the `E2EPorts` reserve-window race did not fire either.

Bound ports, deduped per run (`Listening on:` lines):

```
w1 frontend A  49593 49611 49643 49651 49662 49675 49763
w1 frontend B  49592 49609 49639 49647 49661 49670 49761
w2 service  A  50015 50121 50207 50292 50379 50402 50429 50649 50961 51380 51510 51537
               51573 51617 53654 53700 53742 53779 53795 53851 53893 53926 53967
w2 service  B  50110 50226 50295 50384 50405 50433 50472 50659 51016 51419 51541 51583
               51619 51656 53641 53693 53739 53783 53799 53861 53897 53929 53964
w2 frontend A  50902 50912 50928 50932 50940 50945 51423
```

67 distinct ports across the five runs, **zero reused between any two runs**, none of them
`8081` / `9001` / `8083`, and zero `BindException` or `Address already in use` in any log.

Non-port observations from the same window, reported rather than retried:

- **No flakes.** Every run was green first time; nothing was rerun.
- `KubernetesManifestIT` reports `Tests run: 8, Skipped: 1` in both service runs. Pre-existing and
  identical across them, so not concurrency-related.
- Container hygiene held: 18 `testcontainers/ryuk` containers were live at peak with a Postgres
  and a Keycloak per run, and all were reaped on exit — nothing leaked. This is the COMP-443
  boundary being *near*, not crossed; a busier host may not be so lucky.
