# build-timing

Measures where an `asr-service` verify spends its wall time, and keeps a history across runs.

```sh
# a testing-support/verify rung (fast | standard | full ...)
tools/build-timing/timed-verify.sh standard
# raw Maven arguments, e.g. what a developer types
tools/build-timing/timed-verify.sh -- clean verify
# measure a dedicated worktree instead of this checkout (recommended; see below)
tools/build-timing/timed-verify.sh --repo .claude/worktrees/build-timing-baseline -- clean verify
# analyse reports already in target/ (no timestamped log: per-class numbers only)
tools/build-timing/analyze.py asr-service --rung "label"
```

Output goes to `$BUILD_TIMING_HOME` (default `~/.local/state/cncl-bdi/build-timing`):
`history.jsonl` (one run per line), `classes-<ts>.jsonl` (every test class), and the
timestamped Maven log plus its `.summary.txt` and host snapshots.

## What the numbers mean

- **mojo wall time** comes from the slf4j timestamps `timed-verify.sh` turns on through `MAVEN_OPTS`.
- **augmentations / boots / first class after**, per surefire/failsafe execution: Quarkus
  augments every distinct test application (test profile + restricted resource set) during JUnit
  discovery, *before the first class runs*. That time appears in no test report. It is counted by
  the "OpenAPI json saved" line that every augmentation writes.
- **setup** of a class is its suite time minus the sum of its test cases. It is dominated by
  the Quarkus restart the first class of a new profile pays, and by DevServices containers.
- **host context**, sampled by `timed-verify.sh` just before Maven starts and just after it exits
  (`analyze.py --snapshot`): load average, available RAM, the Docker VM's memory in use, running
  containers (Testcontainers counted per image), and other Maven builds, forked test JVMs and jdtls
  on the host, in any checkout. It tells a slow suite from a contended host. A value that could not
  be read shows as `absent`, never as 0. The snapshots are kept next to the log as
  `*.host-start.json` / `*.host-end.json`.

## Measure in an isolated checkout

A second build (an IDE, a peer agent session, another terminal) compiling into the same
`target/` during the ITs rewrites every `.class` file. A test JVM that lazily loads a class in
that window fails with `NoClassDefFoundError` (typically an `Outer$1` switch-map class), and
the run's timings and results are both worthless. `timed-verify.sh` refuses to start next to
another Maven/Quarkus process in the same checkout, and `analyze.py` flags class files that
changed after the run's last compile. A worktree avoids the problem entirely:

```sh
git worktree add --detach .claude/worktrees/build-timing-baseline origin/main
cp asr-service/src/dev-services/keycloak/keycloak-login-theme.jar \
   .claude/worktrees/build-timing-baseline/asr-service/src/dev-services/keycloak/
(cd .claude/worktrees/build-timing-baseline/asr-participant-portal && mvn -B -q package -DskipTests)  # BFF jar, browser e2e
```
