---
name: onboard-offline-consumer
description: >-
  Onboard or update AfkBuild in a consumer repository that this machine
  cannot vendor into directly — a genuinely offline/air-gapped box, not
  merely "not checked out here". Packages a self-contained tarball
  (baseline/AfkBuild.js, the vendor/splice scripts and their full dependency
  closure including node_modules/terser, every profile Template, the
  afkbuild-discipline, launch-afkbuild and the four prompt-hook skills, and the consumer-facing
  docs) plus a starting-point .claude/afkbuild-profile.md and a
  scripts/verify.sh scaffold for the target's build tool. Use when asked to
  package, ship, or copy AfkBuild to a remote/offline/air-gapped repo, or
  when a prior tarball for one turned out to be missing pieces. NOT for a
  consumer this machine can reach directly — that is docs/consumer-update.md
  and scripts/vendor-afkbuild.sh run straight against it.
---

# onboard-offline-consumer

## What "offline" means here

Not "the repo isn't checked out on this machine" — clone it, this still
applies to it directly via `docs/consumer-update.md`. This skill is for a
target that genuinely cannot reach this repository or a package registry:
a box with no route to it, so the only way in is a file physically carried
over. The failure this skill fixes: a prior tarball for venuebrain carried
`baseline/AfkBuild.js` alone, with none of the scripts, skills, or profile
that make it runnable — a copy of the runnable with no way to vendor it.

## What a complete kit contains

Everything `scripts/vendor-afkbuild.sh` reads through `$HERE`, plus that
script's own transitive dependencies — not just the file it produces:

- `baseline/AfkBuild.js` — the source `--write` compacts and stamps
- `scripts/vendor-afkbuild.sh`, `compact-afkbuild.mjs`, `splice-profile.mjs`,
  `splice-checks.mjs`, `profile-format.mjs`
- `test/render.mjs`, `pure-core.mjs`, `source-text.mjs` — `splice-checks.mjs`
  imports `render.mjs`, which imports `pure-core.mjs`, which imports
  `source-text.mjs`; miss one and the splice-time checks throw on import
- `node_modules/terser/` — `compact-afkbuild.mjs`'s only non-builtin import;
  without it `--write` cannot compact the source before stamping
- `profiles/*.md` — every Template, so the target can pick or the kit can
  carry an already-authored one under `starting-profile/`
- `skills/afkbuild-discipline/`, `skills/launch-afkbuild/`,
  `skills/afkbuild-night-loop/`, and the four skills
  the script's prompt hooks name (`afkbuild-gate-discipline`,
  `afkbuild-implement-discipline`, `afkbuild-plan-and-review-discipline`,
  `afkbuild-report-honesty`; AFK-416) — the FIRST step
  of the script's own skill lookup is the consuming repo's
  `.claude/skills/`; a kit without these leaves that lookup finding nothing
  on a box with no `$HOME` fallback copy either
- `docs/consumer-update.md`, `consumer-probe.md`, `issue-template.md` —
  the human-facing procedure and how to report a problem with no tracker
  access
- `reference/verify-sh-templates/{maven,npm}.sh` — see below
- `GLOSSARY.md`, `AGENTS.md` — the vocabulary the docs above assume
  (Template/Profile/Slot/Block, the invariant this repo enforces)

Build it with:

```
scripts/package-offline-kit.sh /path/to/afkbuild-offline-kit.tar.gz \
  [--profile profiles/<consumer>.md] --self-test
```

`--self-test` extracts the tarball into a scratch directory and vendors it
into a throwaway git repo from there, proving the kit needs nothing from
this checkout it did not pack — the check a hand-assembled tarball has no
way to get. Run it before handing the file over; a kit that fails it is the
same failure as before, caught before the trip instead of after.

`--profile` is optional. Pass it when a Profile for this consumer already
exists here (authored per `docs/consumer-probe.md`, e.g.
`profiles/venuebrain.md`) — it lands in the kit as a ready starting point.
Without it, the kit still carries every Template for the offline operator
to pick from.

## The verify.sh gap

A Profile's `verifyScriptPath` names a script the harness calls as
`cd {MODULE} && {verifyScriptPath} <rung>`. Naming one that does not
honestly cover what it claims is worse than leaving it `none` — see
venuebrain's own `scripts/verify.sh`, whose backend step is commented out
while its docs rung claims full coverage (`docs/consumer-probe.md` §1). This
skill does not write that script FOR the target repository — nobody can,
without reading its real build config — but the kit carries
`reference/verify-sh-templates/maven.sh` and `npm.sh`: a rung-dispatching
skeleton with every command marked `<TODO>`, so the offline operator fills
in real commands read from their own POM/`package.json` rather than
starting from a blank file or copying another project's bindings verbatim.
Land the filled-in copy at wherever the Profile's `verifyScriptPath` should
point, then set that Slot to it — `none` stays correct until the script is
both written AND each rung has actually been run once.

## Procedure

1. **Decide if this skill even applies.** If you can reach the target
   repository from this machine right now, use `docs/consumer-update.md`
   directly — no tarball needed.
2. **Get (or author) the consumer's Profile.** If `profiles/<name>.md`
   already exists here, use it. If not and there is no way to reach the
   target repo to read its build files from this machine either, the kit
   ships Templates only and the offline operator authors the Profile there,
   following `docs/consumer-probe.md` themselves — say so explicitly when
   handing the kit over; do not claim a Profile exists that was never
   authored.
3. **Build and self-test the kit** with `scripts/package-offline-kit.sh`
   as above.
4. **Hand off the tarball** (the user physically carries it, or you're
   told the mechanism) with the exact `scripts/vendor-afkbuild.sh --write`
   invocation from `README-OFFLINE.md` inside it, `<profile-name>` and
   `<SAMPLE-TICKET-KEY>` filled in for this consumer.
5. **Say that workflows must be switched on there.** The kit vendors the
   script; it does not make it runnable. The target repository has to set
   `"enableWorkflows": true` in its own `.claude/settings.json` or
   `.claude/settings.local.json`, or the operator in their user settings —
   otherwise `/AfkBuild` is an unknown command on that box, with nobody on
   this side to ask why. `README-OFFLINE.md` carries the step, and the vendor
   script prints `NOT RUNNABLE YET` until it is done.
6. **Tell the user what's still open**: whether `verifyScriptPath` is real
   yet, whether the Profile has been proven by an actual run, and whether
   durations in it are measured or `unknown` — the same honesty
   `consumer-probe.md` requires of the Profile itself applies to the kit
   that ships it.
