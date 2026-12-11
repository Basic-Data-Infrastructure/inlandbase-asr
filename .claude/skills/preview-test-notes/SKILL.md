---
name: preview-test-notes
description: >-
  Release notes for a deploy of main to preview (or dev): a retest list for Shanice (CNCL-BDI tester)
  that pairs every fix with the Bug, comment or reopen that triggered it, and release notes for the PO
  covering what landed and which other features to recheck for regressions, plus the status moves the
  developer makes after a deploy. Use when the user asks for release notes, "what can Shanice (re)test",
  "what's new on preview", what to tell the PO, which tickets go to Ready for Testing QA or Done, or a
  Jira link of the tickets in a deploy.
---

# Preview release notes: Shanice's retest list and the PO's notes

A run produces three outputs from one ticket set:

- **Retest list** (Shanice): each item is something she can test now. Every fix is paired with its **trigger**, the thing that made someone build it.
- **PO release notes**: what landed in user terms, plus the **blast radius** of each change, meaning the other features it touches that the PO may want to recheck.
- **Status lists** (developer): which tickets to move to Ready for Testing QA and which to Done, each with a Jira list URL.

Use Jira read-only (`acli-comp … view` / `search`); the developer makes every status move by hand. Work from the CNCL-BDI checkout.

**Delivery.** The deployer pastes these outputs into documents and chat, so each one is delivered **flush left**: every line starts at the left margin, as an ordinary heading, paragraph, list item or table row.

- Write each output to its own Markdown file in the temp directory (`$CLAUDE_JOB_DIR/tmp` when that variable is set, otherwise `$TMPDIR`): `<env>-<short sha>-retest-list.md`, `-release-notes.md` and `-status-lists.md`.
- Print the same text flush left in your reply, followed by the three file paths.

## 1. Pin the range

- **BASE** is what the environment runs now. Since 2026-11-15 a build reaches an environment only through a release commit on `main` that changes `ctn-deploy/envs/<env>/` (`pin-release.sh`); its body names each image's `revision:`. BASE is the backend's revision in the newest release commit for that environment (`tickets-since.sh` reads it). The release commit body also carries a `Released tickets:` section (a header line, then one key per line), the keys between the environment's previous revision and the new one, written by `pin-release.sh` with the rules of `scripts/release/release-notes.sh`; for a release already made, that section is where the environment's notes are. `tickets-since.sh` is the after-the-fact variant: it reads the same `revision:` block, but adds the merge structure, a dirstat and a Jira URL, and can compare to any HEAD. Before the first release commit, use the newest `<env>/*` tag that the deploy script used to write.
- **HEAD** is what goes out next. Before a release, that is `origin/main`. After a release, it is the revision in the new release commit, so compare the revisions of the two newest release commits.
- `./release.sh --env dev …` deploys **dev**, not preview. Name the target environment in both messages. If you can't tell which environment or which side of the deploy is meant, ask.
- If neither a release commit nor a tag names what runs, follow [reference/inferring-base.md](reference/inferring-base.md).

Done when BASE and HEAD are two short SHAs and you know the environment.

## 2. Extract the tickets

```bash
.claude/skills/preview-test-notes/scripts/tickets-since.sh [BASE] [HEAD]   # ENV=dev for dev
```

The script prints each first-parent merge with its tickets and a dirstat, then the real ticket set and a Jira URL. It excludes the second parent of history-only merges, i.e. merges whose tree equals their first parent. On 10-13, a re-merge of develop after a squash would have inflated 31 tickets to 77. If you build the set by hand, use `git log … --not <M>^2`.

To get one ticket's files: `git log --format= --name-only -E --grep 'COMP-n([^0-9]|$)' BASE..HEAD | sort -u`. Leave out `\b`: macOS git's regex matches nothing with it.

## 3. Classify and find each trigger

Fetch every ticket:
`acli-comp jira workitem view COMP-n --json --fields key,summary,status,issuetype,parent,issuelinks,reporter,comment`

**Testable or not.** A ticket is testable if it changes any of these:

- `asr-participant-portal/`, `asr-admin-portal/` or `bdi-core/portal-shared/` (UI, i18n)
- behaviour in `asr-service/src/main` (API, checks, mails, Keycloak sync)
- the Keycloak realm or theme

Tickets that touch only `src/test`, `test-automation/`, `.github/`, `.claude/`, `docs/`, `tools/` or infra plumbing are not testable. Collect them into one line so Shanice knows they were seen.

**Bundles.** A PR can cover several Bugs at once (e.g. COMP-24 → 1491, 1492, 1519–1522). Read `gh pr view <n> --json body` and split the item into one sub-bullet per behaviour.

**Triggers.** Commits carry only the fix's own key, because agents may create only Taak/Subtask. The Bug Shanice is waiting to close is never named in a commit. Look for three kinds of trigger:

1. **Bug.** An issuetype Bug in `parent` or `issuelinks`, or a Taak whose description says it fixes something reported on preview. A Story parent is context, not a trigger.
2. **Comment.** A comment on the fix, on its parent or on a linked ticket that reports a defect, usually Shanice's or the PO's after a preview test. Cite the author, the date and a link: `https://topsectorlogistiek.atlassian.net/browse/COMP-x?focusedCommentId=<comment id>`.
3. **Reopen.** The ticket or its parent was moved back into development. Find these with one query over the whole set:
   `key in (…) AND status CHANGED FROM ("Done","Testing QA","Ready for Testing QA","Test ready PO") TO ("To Do","Ready for dev","Doing")`
   For each hit, read the comments around the reopen. The reason is the trigger; the reopen alone is not.

Done when **every testable ticket has a trigger line**. It is either `COMP-<trigger> (<bug|comment|reopen>, <who>, <date>) → fixed by COMP-<fix>`, or `trigger: none (new work; looked at parent, links, comments, reopens)`. Also mark how each fix relates to Shanice:

- Her own Bugs and comments are **retests**.
- Someone else's trigger gets the reporter's name, for the deployer.
- If the fix took a different route than the trigger proposed, give the check for the actual fix. Example from 10-22: COMP-1690 asked for a fallback e-mail; COMP-1694 added an account-backed Primary contact instead.
- Mark items that are new since the previous list with **(new)**.

## 4. Map the blast radius

For each testable ticket, compare its files (step 2) with the shared surfaces below. A ticket has blast radius when it changes a surface that features *other than its own* read:

| Changed path | Features to recheck |
|---|---|
| `bdi-core/portal-shared/` (`components`, `stores`, `composables`, `auth`, `router`, `i18n`) | the same screen or flow in **both** portals |
| `asr-service/…/common`, `config`, `error`, `persistence`, `audit` | every API, error messages, the activity log |
| `asr-service/…/onboarding` (checks, evaluator, enrichers) | admission outcomes of all request types: self-registration, invitation, bulk upload |
| `asr-service/src/main/resources/db` (Liquibase) | existing data after the upgrade |
| `asr-service/src/main/resources/messages`, `templates` | every mail and localised message (NL/EN/DE) |
| `keycloak/`, `keycloak-theme/` | login, registration, email-OTP, eHerkenning linking |

If a ticket changes a public Java method or a SPI, list its callers through the `code-navigation` skill and name the features those callers serve.

Done when every blast-radius entry names a **feature a PO can click through**, not a file.

## 5. Write the retest list (Shanice)

```
**Preview update: what to (re)test** (after deploying `main` @ `<short sha>` to <env host>)

**Participant portal**
1. **COMP-<bug> → fixed by COMP-<fix> (retest of your bug): <what changed, in user terms>.** <Steps, languages NL/EN/DE, expected result.>
2. **COMP-n (new): <…>.** <…>

**Admin portal**
6. …

**Possible side effects:** <blast-radius features worth a quick look, one line each>

**No retest needed:** COMP-a, COMP-b, … (tests/CI/docs/tooling only)
```

Put retests of her own triggers first in each portal group. Under the message, add a Jira list URL that holds only the testable fixes, bundle members and their trigger keys:
`https://topsectorlogistiek.atlassian.net/issues/?jql=` followed by the URI-encoded `key in (COMP-…, …) ORDER BY key ASC`. Encode it with `jq -rn --arg q "$jql" '$q|@uri'`, then show the raw JQL under the URL. Say whether you opened the URL or read the keys back.

## 6. Write the PO release notes

```
**Release notes: <env> @ `<short sha>`** (<BASE tag> → <HEAD>)

**Landed**: grouped by parent Story/Epic, each line in user terms with its key and status

**Changed behaviour**: anything that works differently now (a removed check, a new default, new wording)

**Fixed**: trigger → fix pairs from step 3

**Worth a regression check**: per blast-radius entry: <feature> because COMP-n changed <surface, in plain words>

**Not user-visible**: COMP-a, … (one line)
```

Done when every ticket from step 2 appears exactly once across these sections.

## 7. Write the status lists (developer)

Shanice tests and closes the ticket that holds the original complaint. The fix ticket is its **vehicle**. Sort every ticket from step 2 whose code is now deployed:

- **→ Ready for Testing QA**: the trigger Bug of a deployed fix, if the Bug is not already there. If a fix has no Bug and its Taak describes a defect Shanice can see on screen, the Taak itself goes here. Bugs are read-only for agents, so mark each one *(move by hand)*.
- **→ Done**: every vehicle. That is a fix Taak/Subtask whose trigger moves to QA, a change nobody can see on preview (dev mode only, resilience, race hardening, tests, CI, docs), and a ticket whose whole scope has merged. If you are unsure the whole scope merged, add a short check before the developer closes it.
- **Leave as is**: a Bug whose real fix has not landed (name the missing ticket); a ticket with scope still open; anything already with Shanice, already Done, or a read-only Story/Epic/Functie.

```
**→ Ready for Testing QA**
| Ticket | Now | Why | Who moves it |
Jira list: <URL with exactly this table's keys>
`<raw JQL>`
(read back: <n> keys; <status>=<count>, …)

**→ Done**
| Ticket | Now | Vehicle for |
Jira list: <URL with exactly this table's keys>
`<raw JQL>`
(read back: <n> keys; <status>=<count>, …)

**Leave as is**: COMP-n (<reason>), …
```

Each move table ends with its own **Jira list** link, so the developer can open the tickets and move them in bulk. Build the URL as in step 5, from exactly that table's keys. Fill in the read-back line with `acli-comp jira workitem search --jql "$jql" --fields key,status`. A ticket whose current status already equals its target status was moved by someone else: say so, and keep it in the list.

Done when every ticket from step 2 sits in exactly one of the three groups, plus every trigger Bug from step 3.

## 8. Before you deploy (for the deployer, only when HEAD is not yet deployed)

Check `git diff BASE HEAD` for these:

- **Renamed or new config keys and env vars** with no production default. Grep `infrastructure/azure-cluster/` for the key to confirm the target env's overlay sets it; per-env hostnames come from the shared `envs/components/asr` `fieldPaths`. After rollout, read the value back from the `ctn-asr-api` Deployment env. A missing key makes the API crash-loop behind a bare 401.
- **Keycloak realm or theme changes.** These need `--reset --keycloak`, otherwise the live realm keeps its old state. A reset wipes the DB and users, so Shanice needs fresh test data (seeded users: password = username).
- **New Liquibase changesets.**

After the deploy, the new `<env>/*` tag is the next run's BASE.
