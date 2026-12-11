---
name: friendly-release-notes
description: Turn a CNCL-BDI GitHub Release whose body is only a bare list of COMP-<n> keys (what scripts/release/release-notes.sh writes) into readable, grouped release notes, and on approval put them on the GitHub Release. Use when the user asks for (friendly/readable) release notes for a CNCL-BDI version such as v1.0.2, or says a release "did not get release notes".
---

# Friendly release notes (CNCL-BDI)

This repository (GitHub `Basic-Data-Infrastructure/CNCL-BDI`, Jira project COMP).
Use `acli-comp`, never bare `acli`. Jira and git are read-only here; the only write is `gh release edit`, and only after the user says yes.

Input: the version, e.g. `1.0.2`. The previous version is the tag before it (`git tag --sort=-creatordate`), e.g. `v1.0.1`.

## 1. Collect (run in parallel, from the repository root)

```bash
git fetch --tags -q
gh release view v$NEW --json tagName,name,body,createdAt,author,targetCommitish,isDraft,url
scripts/release/release-notes.sh v$PREV v$NEW            # the authoritative key list
git log --first-parent --format=%h%x09%s v$PREV..v$NEW
git log --first-parent --merges --format=%s%n%b%x1e v$PREV..v$NEW   # PR titles = readable text
acli-comp jira workitem search --jql 'key in (COMP-a,COMP-b,...) ORDER BY key ASC' \
  --fields key,summary,status,issuetype --limit 100 --json
```

- The release body normally holds only `v<version> (<short sha>)` plus bare keys. Confirm the script over `v$PREV..v$NEW` gives the same keys.
- For a key with no PR of its own: `git log --format=%h%x09%s -E --grep 'COMP-<n>([^0-9]|$)' v$PREV..v$NEW`.
- Search refuses `parent`; don't request it.

## 2. Write

Format (Markdown, for the GitHub Release body):

```
v<version> (<short sha>): changes since v<prev>

## Product
- **COMP-n**: <one sentence, what changed for a user / operator, plain language>

## Infrastructure & security
## Release & supply chain
## Build, test & CI (not user-visible)
## Documentation
```

Rules:
- Keep the first line as the script wrote it (version + short sha), adding only ": changes since v<prev>".
- Every key from the script appears **exactly once**. Related keys may share one bullet (`**COMP-2382 / COMP-2403**`). Check this mechanically before showing the notes.
- Text comes from the Jira summary and the merged PR title; rewrite into a short past/present-tense sentence a PO can read ("German organisations now show their register court and number in the login picker, instead of the EUID."). No internal jargon without a hint of what it is (e.g. "VIES (the EU VAT check)").
- Sections by judgement, not commit type: user-visible behaviour → Product; ingress/cluster/CVE → Infrastructure & security; release scripts, SBOM, promotion → Release & supply chain; tests, CI, tooling → Build, test & CI; refactors and groundwork with no visible effect → Internal improvements (not user-visible); docs/TDR/checklists → Documentation. Drop empty sections.
- Docs-only PRs without a key may be added as a bullet naming the PR (`(PR #1289)`).
- Note (to the user, not in the notes) keys that already appeared in the previous release's notes.

## 3. Show, then publish on approval

- Save to the session scratchpad as `v<version>-release-notes.md`; show the notes and the path in the reply.
- Ask before publishing. On yes:
  `gh release edit v<version> --notes-file <path>`, then read back `gh release view v<version> --json body,isDraft,isLatest` and confirm the body matches the file and draft/Latest flags are unchanged.
- `--notes-file` only replaces the description; tag, assets (SBOMs) and Latest stay.
