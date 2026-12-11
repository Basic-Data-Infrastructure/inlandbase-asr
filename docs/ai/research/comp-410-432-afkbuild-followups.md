# COMP-410..432 — what the AfkBuild runs left behind

Written 2026-08-07, after three AfkBuild runs delivered COMP-410, 418, 425, 426, 427, 428,
429, 432 (the 2026086 design-export delta). All eight tickets read `Done`. This file names
what is genuinely finished, what is not, and how to tell the difference. Uncommitted by
intent — delete it once the **must** list is empty.

## The stack

Four branches, **all unpushed, no upstreams**, each merge-based on its parent:

```
feat/COMP-140 (32fc692c, pushed)
  └── feat/COMP-410 (b1e56745)
        └── feat/COMP-418 (768aa0c5)
              └── feat/afk-COMP-425-COMP-426-COMP-427-COMP-428-COMP-429-COMP-432 (bbd7126b)
```

Hartmut ruled **"stack and done"**: the branches stay stacked, nothing merges into
`feat/COMP-140`. Nothing reaches `main` until PRs #300/#301/#305/#308 land — that gate is
upstream of everything here.

Integration head `bbd7126b` is hand-verified green: 623 surefire, 437 failsafe, 8 manifest,
11 `*BrowserE2EIT` suites, spotless 599 clean, frontend 430 vitest + `vue-tsc` clean.

## Phantom green

**Phantom green** is a run that reports success over work that never landed. Run 3 produced
it: all six rework agents shared one worktree, cycled it through six branches within
minutes, and each `git switch` discarded the others' uncommitted edits. Three of five
mustFix findings were lost — one agent wrote and green-tested its fix twice and lost it both
times. Close-out transitioned every ticket to `Done` regardless, because `reworked: true`
means *an agent ran*, not *a fix landed*.

Two habits kill it:

- **Verify every review finding against the code, never against the report.** One grep per
  finding. Done when each mustFix is either present in a commit or reopened as a ticket.
- **Run the gate yourself on the integration head.** The post-rework gate returns a bare
  `{green: true}` with no numbers, and the final report's `verification` block can read
  *poorer* than reality (`browserRan: false` while the journal proves all 11 suites ran).

Recovery, when you find losses: `git stash list` holds them, named `leftover COMP-<n> WIP
before switching to COMP-<m>`. Expect the *test* half to have survived and the *production*
half to be gone. Review recovered fixtures — one seeded pseudo-locale `test-rq` against
`test-rq-XX`, but base-language resolution splits at the **first** hyphen, so a correct
production fix failed its own test.

Gating, mechanically: `cd asr-service && testing-support/verify full` (COMP-622 — the rung script
is the one place the Maven flags live, and it packages the BFF jar for you; the raw equivalent is
`nix-shell -p maven --run "mvn -B -f asr-service/pom.xml -Prelease clean verify"`, plus
`mvn -B -f asr-frontend/pom.xml package -DskipTests` first after any
`asr-frontend` source change, or the browser E2E tests run against a stale bundle). Never gate
beside a live AfkBuild — both bind port 8081 and you get a `BUILD FAILURE` with every test
passing.

## Must address

Each item is a real defect, a legal exposure, or untested data movement. Done conditions are
stated so an agent can close them without asking.

1. **COMP-427 ships a placeholder volmacht template.** The downloadable PDF says in its own
   body that it must be replaced before production use. Download mechanics are E2E-verified,
   so the checklist item is *formally* met and will pass review unnoticed. A human must
   source the legally-reviewed template. Done when the real file replaces
   `asr-frontend/src/main/webui/public/templates/volmacht-template.pdf` and the in-code
   placeholder flag above the download anchor in `StepVerification.vue` is removed.

2. **COMP-425 dropped `address_line1` with a lossy migration and no backout.** Changelog 034
   physically removes the column from `onboarding_request` and `legal_entity`, splitting
   existing rows on a trailing-digit-led token. Free-text addresses have no fixed grammar, so
   some historical rows split wrongly and the original text is gone. Decide whether to
   reconstruct from a backup before this reaches an environment holding real applicant data.
   Done when either a spot-check of production-shaped rows is accepted, or a corrective
   changeset lands.

3. **Acceptance Criterion labels have no translations at all.** `Criterion` mints
   `onboarding.evaluation.criterion.<id>`, and **no** `onboarding.evaluation.*` key exists in
   any locale file. Every criterion therefore renders the English `defaultLabel` hardcoded in
   Java, in all three locales. Same pre-existing gap as check `messageKey`. Done when the
   keys exist in `en-GB`, `nl-NL` and `de-DE`, with the locale-parity spec passing.

4. **Changelog 033's six `UPDATE` statements are untested.** They remap existing onboarding
   rows onto the new status vocabulary; the IT pins constraint *shape* only. A wrong remap
   silently mislabels historical requests. Done when a Liquibase run stopped at a tag asserts
   the six mappings against seeded pre-migration rows.

5. **Criterion ids drift across countries.** NL, BE and DE each built
   `company-registration-confirmed` independently, while the universal floor invents
   `registration-confirmed`. Ids are the grouping key a client reads, so two spellings of one
   concept fragment the admin's checklist. Done when one id is authoritative and the others
   reference it.

6. **NL groups the address check under "KvK number verified".** The check's own code says the
   address rule is not part of that bundle, so the admin sees a criterion answer that its
   member checks do not support. Done when the grouping matches what the checks assert.

## May address

Worth doing, none of them load-bearing:

- **An `Address` record for the five positional Strings.** They now travel positionally
  through 10+ DTOs (`CreateOnboardingReq` is 12 components). This clump already caused a
  silent bug inside its own branch — `c7d0affc` fixes two call sites where
  `countryCode`/`intakeCountry`/`locale` shifted slots. The strongest follow-up here.
- **COMP-429: send the accepted terms id with the edit payload.** Accept transmits only a
  boolean, so a version rotation between reading the modal and submitting records the wrong
  row. The E2E comment claims the signature "links the exact version the applicant read";
  that is true only because nothing rotates during the test.
- **`DocumentPreviewModal` Escape only fires while the wrapper holds focus.** Clicking into
  the PDF iframe — likely, when scrolling — moves focus and Escape stops closing. A
  document-level listener fixes it.
- **`documentId()` falls back to `document.id ?? ''`.** An evidence id is not a document id,
  and the empty string issues a malformed `GET /v1/documents/`. Guard the row instead of
  sending a request known to fail. Same pattern in `StepVerification.vue`.
- **`submitBlockers.ts` maps a dead `addressLine1` key**, and the `addressLine1Present`
  message in all three locales still says only "The registered office address is required."
  while the backend now names four required fields.
- **`BulkUploadView.spec.ts` is named for a component COMP-432 deleted**; it mounts
  `NewRequestView` now.
- **COMP-182: list endpoints compute a Rollup for terminal rows**, so an Approved row can
  read RED. Fix at the list DTO via the `OnboardingLifecycle#openStates` complement; keep
  `rollup()` pure.
- **Three `git stash` entries from the race remain**, two now redundant. Cleanup needs
  Hartmut's nod.

## For whoever fixes the orchestrator

Run 3's root cause is assignable: rework agents were pointed at one shared worktree instead
of one each. The observed damage was silent edit loss, not a crash, and close-out could not
see it. Two changes retire the whole class — give each rework agent its own worktree, and
make close-out re-read each mustFix against the code before it transitions a ticket.
