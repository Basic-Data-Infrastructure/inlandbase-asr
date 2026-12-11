---
name: atlassian-cli
description: Use when working with Jira or Confluence from the command line with acli — authentication, reading a work item's description and comments as plain text, searching with JQL, bulk operations, sprint reports, creating or updating work items, publishing a Markdown file as a description or comment, cross-linking tickets, adding Blocks (blocks / blocked-by) dependency links or Relates (relates to) links, or setting a field acli has no flag for such as priority. Also when a description or comment renders as raw markup instead of formatted text, a ticket key is not clickable, a listing looks suspiciously round or incomplete, or a command reports success but the ticket is wrong.
---

# Atlassian CLI (acli)

`acli` gives command-line access to Jira and Confluence: searching, creating, editing and
transitioning work items, bulk operations, sprint reports, and Confluence spaces.

## acli reports success, not truth

Nearly every trap in this skill is one trap wearing different clothes. The command exits 0,
prints a confirmation, and the stored result is wrong. **A success message is never
evidence that the write did what you meant.**

| You did this | It reported | What is actually true |
|---|---|---|
| Read a list | rows | only the first 30 or 50 of them; no total, no notice — [truncation](#every-list-command-silently-truncates--always---paginate) |
| Put Markdown or wiki markup in a description | updated | stored as literal characters — [formatting](#description--comment-formatting--plain-prose-or-adf-nothing-else) |
| Used the ADF flag from the neighbouring command | updated | stored as literal characters — [which flag](#which-flag-takes-adf--comments-differ-from-descriptions) |
| Wrote `PROJ-123` into a description | updated | dead text, not a link — [cross-links](#cross-links-a-ticket-key-in-adf-is-dead-text-until-you-mark-it) |
| Filed a ticket with `workitem create` | created, and gave you a key | a key proves an item exists, not that it holds what you sent: the description may be stored as literal characters, or empty — [filing](#filing-a-new-work-item) |
| Re-ran a failed `workitem create` | created | a **second** ticket; nothing anywhere will tell you — [filing](#filing-a-new-work-item) |
| Created a `Blocks` link | echoed a direction | the echo has been observed **backwards** — [issue links](reference/issue-links.md) |
| `@`-mentioned someone | created | the mention may have dropped, and no CLI command can show you — [mentions](reference/adf.md) |
| Read a field back with `view --json` | the full-looking issue JSON | only 5 fields are in it; anything else — labels, priority, parent — reads `null` exactly as if unset — [narrow default](#view---json-returns-five-fields-nothing-else) |
| Ran against the wrong site | "does not exist or you do not have permission" | the ticket is fine; the site is wrong — [multiple sites](reference/multiple-sites.md) |
| Called REST with no credential | `404` | not `401` — missing auth is indistinguishable from a deleted ticket — [fields with no flag](reference/fields-without-flags.md) |
| Ran a command that failed outright | exit status **0**, with `✗ Failure:` in the output | read the output text; `$?` will not tell you |
| Published with `jira-publish.py --apply` and saw `---- end ----` | a preview, exactly as on a dry run | that line closes the preview on every path, including a refused write — only the final `OK:` line says it landed ([verdict](#did-it-land--the-last-line-is-the-verdict)) |

Which leaves one habit, applied everywhere:

## Read a work item: one call, plain Markdown

To read a ticket before working on it — its fields, description and every comment —
do not assemble it from `view --json` and `comment list`. The first returns five
fields unless each is named, both return ADF (a JSON tree, 130 KB for a four-comment
ticket), and `comment list` drops whole nodes. One call prints the text:

```bash
ACLI=acli-<alias> python3 ".claude/skills/atlassian-cli/scripts/jira-read.py" PROJ-123 [PROJ-124 …]
#   --no-comments  --no-description  --no-url   (each skips that part)
```

The output is Markdown: a header line, `type · status · priority · labels`, assignee,
reporter, dates, the parent, every issue link worded from this item's side with the
other item's status and summary, the browse URL, then `## Description` and
`## Comments (n)` with `### k. author — date` per comment. ADF is rendered (headings,
lists, code, quotes, panels, tables, links, mentions); a description stored as literal
text is printed as is, so leftover `##` or `**` in it is the tell that it was never
converted. Nothing is written, and the exit code is non-zero only when a key could not
be read. Site pinning works exactly as for `jira-publish.py`.

## Read the value back

Before reporting anything to a user, read it back out of Jira.

**Unless `jira-publish.py` already did.** When the write went through the script, its last
line is the read-back: `OK: … read back: summary, description, type, labels, …` names
each thing it re-read from the ticket and found as sent. Do not repeat those checks.
What is still yours: anything the `OK:` line does not name, anything it lists after
`NOT read back:`, and every write made with bare `acli`
([coverage](#what-the-built-in-read-back-does-and-does-not-cover)).

For those, the check depends on what you wrote, and several are counter-intuitive
(✓ = `jira-publish.py` already checks it):

| You wrote | Read it back with | A correct result looks like |
|---|---|---|
| ✓ A newly filed work item | `acli jira workitem view NEW-KEY --json --fields "summary,description"` | the summary you sent, and a description that is a **dict**. A key on its own proves nothing about either. |
| ✓ Description | `acli jira workitem view KEY --json --fields description` | a **dict** — that is real ADF. A **string** is literal text. |
| ✓ Comment | `acli jira workitem view KEY --json --fields comment` | each body a **dict** (ADF) with no leftover `##`, `**` or `h2.` in its text. **Not** `comment list --json`: it flattens every body to text *and drops whole nodes* — a bullet list simply vanishes (seen 2026-09-28), so a good comment reads as incomplete. |
| A listing you will count or report on | `--count` | a number matching the rows you received. `--count` is the true server-side total. |
| ✓ A `Blocks` link | `acli jira workitem view <BLOCKER> --json --fields issuelinks` | `outwardIssue` on the blocker is the ticket it blocks. `link list` cannot answer this. |
| ✓ (on `create`) Labels | `acli jira workitem view KEY --json --fields labels` | the list you set. **Name the field** — the default `view --json` has no `labels` key at all. |
| ✓ (on `create`) Priority, or another `additionalAttributes` field | `acli jira workitem view KEY --fields "key,priority" --csv` | the value you set |
| An `@`-mention | **nothing works** | the CLI renders a mention as nothing either way. Ask the user to look in a browser; do not claim it worked. |

Most agent-written tickets are literal text, so treat an existing ticket as evidence of
what renders only after checking it this way.

### `view --json` returns five fields, nothing else

`acli jira workitem view KEY --json` looks like the whole issue — it prints `changelog`,
`editmeta`, `schema`, `renderedFields` and a `fields` object. But `fields` holds exactly
**five** keys, and every other field is simply absent. A missing field reads back as
`None` / `null`, which is indistinguishable from a field you failed to set. Verified
2026-08-27 on a work item that demonstrably carries a label:

```bash
acli jira workitem view PROJ-123 --json | jq '.fields | keys'
# ["assignee","description","issuetype","status","summary"]   ← no labels, no priority, no parent
acli jira workitem view PROJ-123 --json | jq '.fields.labels'
# null    ← the ticket HAS a label

acli jira workitem view PROJ-123 --json --fields labels | jq '.fields.labels'
# ["release-notes"]   ← name the field and it is there
```

**Always name the field you are verifying.** Either `--fields labels` on `view`, or read
it out of a search:

```bash
acli jira workitem search --jql "key = PROJ-123" --fields "key,labels" --csv
```

Never conclude a field is unset from a `view --json` that did not ask for it.

`--fields` names *fields*, and `key` is not one of them — it is a member of the document
itself, alongside `id` and `self`. Asking for it prints a bare `null` for the **whole
document**, not a narrower one (verified 2026-09-19):

```bash
acli jira workitem view PROJ-123 --fields key --json      # null
acli jira workitem view PROJ-123 --json | jq '{id, key}'  # {"id":"39617","key":"PROJ-123"}
```

## First steps, every session

1. **Check this project's `AGENTS.md` / `CLAUDE.md`** for a directive naming a required
   `acli` wrapper — look for a heading like "Jira / Confluence access" or the phrase
   "never bare `acli`". Someone already worked out which Atlassian site this project lives
   on; do not re-derive it and do not disagree with it. The wrapper it names applies to:
   - every `acli` command below, in place of bare `acli`;
   - **every call to this plugin's Python scripts**, which shell out to `acli`:
     `ACLI=acli-<alias> python3 .../jira-publish.py …`. On a machine with several sites
     `jira-publish.py` reads the pin out of that same `AGENTS.md`/`CLAUDE.md`, and exits 5
     rather than run bare — but naming it is what makes a dry run preview the right site.

   **If the directive names `acli-<alias>` and that command is not on this machine**
   (`command -v acli-<alias>` finds nothing), the directive is still right and bare `acli`
   is still wrong — the wrapper is simply not created here yet. A project's directive is
   written once, for everyone; whether any given machine needs the *pinning* depends on
   that machine. Create it rather than working around it:

   ```bash
   acli jira auth status               # the site the active account is on
   ".claude/skills/atlassian-cli/scripts/setup-acli-wrapper.sh" <alias> <site-domain>
   ```

   - **One site, and it is the directive's site** — the wrapper is a pass-through here, and
     creating it costs nothing: it makes the project's command name true on this machine,
     so the documented commands, the hooks and every teammate's copy/paste work unchanged.
     Create it and carry on; do not rewrite the project's docs to say bare `acli`.
   - **Several sites** — you *need* it; this is the case [multiple-sites.md](reference/multiple-sites.md)
     exists for. Confirm the site is the directive's before creating it.
   - **The script can't run** (not logged in to that site, no `python3`/`pyyaml`) — stop and
     say which prerequisite is missing. Do not substitute bare `acli`, an ad hoc `HOME`
     override, or a hand-written `exec acli "$@"` shim: on a single-site machine the shim
     works right up until someone logs into a second site, and then it lies exactly like
     bare `acli` does, under a name that promises it doesn't.
2. **Check authentication**, before any other `acli` call:

```bash
acli auth status          # authenticated?
acli auth login           # if not
```

No directive and one site on the machine → bare `acli` is correct; carry on.

**More than one Atlassian site**, or a command failing with *"Issue does not exist or you
do not have permission to see it"* on a ticket that should exist → read
[reference/multiple-sites.md](reference/multiple-sites.md). That error does not mean what
it says; it is the wrong-site symptom, and the fix is a pinned wrapper plus a directive
recorded in the project.

## Quick Reference

**Format:** `acli <product> <entity> <action> [flags]` — e.g.
`acli jira workitem search --jql "..."`. The old `--action` style
(`acli jira --action getIssueList`) was removed and does not work.

`acli <product> --help` and `acli <product> <entity> --help` list the entities and actions
this build actually has — read them there rather than working from a list in this file.
What `--help` will *not* tell you is below:

| Command | What `--help` doesn't say |
|---------|---------------------------|
| `acli jira workitem link create --out <blocked> --in <blocker> --type Blocks` | Direction is inverted — see [Issue links](reference/issue-links.md). Use `jira-publish.py link KEY --blocks/--blocked-by`, which reads the direction back |
| `acli jira workitem comment create --key KEY-1 --body "text"` | Rich text needs ADF, and which flag takes it differs per command — see [Formatting](#description--comment-formatting--plain-prose-or-adf-nothing-else) |
| `acli jira auth status` | Shows the **active** account's site only, and takes no flags (`--list` is `unknown flag`). No command lists every logged-in site non-interactively; bare `auth switch` is an interactive picker — not for an agent |
| `acli jira workitem search --fields "key,parent"` | `field 'parent' is not allowed`. Read it per ticket with `view KEY --json --fields parent`; find children with `--jql "parent = KEY"` |
| `acli jira workitem search --jql "project = TEAM"` | Returns only the first 30 rows, silently — see [SILENTLY TRUNCATES](#every-list-command-silently-truncates--always---paginate) |
| `acli jira workitem create --from-json` | Reaches fields with no flag, via `additionalAttributes` — see [Fields with no flag](reference/fields-without-flags.md) |
| `create --from-json` with `parentIssueId` | Named "Id", and `--generate-json` calls it one, but a numeric id is rejected with *"Please select valid parent issue."* — it takes the **key** (verified 2026-09-19) |
| `acli jira workitem create --summary "…" --project PROJ --type Task` | Files it and verifies nothing: Markdown is stored as characters, ticket keys stay dead, a re-run files a second ticket. Use [`jira-publish.py create`](#filing-a-new-work-item) |
| `acli jira workitem view KEY-1 --json` / `comment list --key KEY-1` | Five fields, ADF trees, dropped nodes. To *read* a ticket, use [`jira-read.py KEY-1`](#read-a-work-item-one-call-plain-markdown); to *verify* a write, name the field |
| `acli jira workitem edit --key KEY-1 --labels "a,b"` | The flag is plural, comma-separated; `--label` is `unknown flag`. Removal is a separate flag, `--remove-labels`. **`create` disagrees**: there the flag is singular `--label` (and `--labels` in `--from-json`) |

## Batch Operations

**Use JQL, filters, or key lists to operate on multiple items:**

```bash
# Edit multiple issues with JQL
acli jira workitem edit --jql "project = MOBILE AND status = 'In Review'" --assignee "user@example.com" --yes

# Transition multiple issues
acli jira workitem transition --jql "assignee = currentUser() AND status = 'To Do'" --status "In Progress" --yes

# Search with filter
acli jira workitem search --filter 10001 --csv

# Multiple keys
acli jira workitem assign --key "KEY-1,KEY-2,KEY-3" --assignee "@me"
```

**Batch flags:**
- `--jql` - JQL query for multiple items
- `--filter` - Filter ID for saved searches
- `--key` - Comma-separated issue keys
- `--yes` / `-y` - Skip confirmation prompts
- `--ignore-errors` - Continue on errors (useful for bulk ops)

## Output Formats

**Choose the right output format for your use case:**

```bash
# CSV for spreadsheets
acli jira workitem search --jql "sprint = 42" --csv

# JSON for scripts/automation
acli jira workitem search --jql "project = API" --json

# Web browser for viewing
acli jira workitem view KEY-123 --web

# Custom fields (default includes key, summary, status, etc.)
acli jira workitem search --jql "..." --fields "key,summary,assignee,priority"
```

**Common flags:**
- `--csv` - CSV output (NOT --outputFormat 999)
- `--json` - JSON output
- `--web` - Open in web browser
- `--fields` - Specify which fields to display (NOT --columns)
- `--count` - Show count only
- `--paginate` - Fetch all results (see below — you almost always need this)

## Every list command SILENTLY TRUNCATES — always `--paginate`

Listing commands return one page and stop — no `total`, no `isLast`, no notice. This is
the easiest way to draw a confidently wrong conclusion from `acli`.

Verified 2026-08-27 against a project with **823** matching work items:

```bash
acli jira workitem search --jql "project = PROJ" --count        # 823
acli jira workitem search --jql "project = PROJ" --json | jq length   # 30  ← silent
acli jira workitem search --jql "project = PROJ" --json --paginate | jq length   # 823
```

Defaults differ per command, which makes the cutoff easy to mistake for a real number:

| Command | Default page | Escape |
|---------|--------------|--------|
| `jira workitem search` | **30** | `--paginate` (or `--limit N`) |
| `jira project list` | **30** | `--paginate` (`--limit` is ignored when set) |
| `jira workitem comment list` | **50** | `--paginate` — then [slurp the pages](#comment-list---paginate-emits-one-json-document-per-page) |
| `jira board search` | **50** | `--paginate` |
| `confluence space list` | **50** | **no `--paginate`** — raise `--limit N` yourself |

**Rules:**

- Add `--paginate` to every read whose result you will count, aggregate, iterate, or
  report on. The only time to leave it off is an intentional peek at the first few rows.
- **Cross-check against `--count`** before quoting any number to the user — see
  [Read the value back](#read-the-value-back).
- A round number — exactly 30 or exactly 50 results — is a **red flag**, not a
  coincidence. Re-run with `--paginate` before believing it.
- `confluence space list` needs an explicit `--limit` above the space count, since it has
  no pagination flag.

### `comment list --paginate` emits one JSON document per page

`acli jira workitem comment list --json --paginate` prints a **separate JSON object per
page** and always fetches one page past the end, so any ticket with a single comment
yields two objects — and their concatenation is not valid JSON. Verified 2026-09-15:

```bash
acli jira workitem comment list --key PROJ-1 --json --paginate | jq '.total'
# 1
# 1                     ← two documents, not one
acli jira workitem comment list --key PROJ-1 --json --paginate \
  | python3 -c 'import json,sys; json.load(sys.stdin)'
# json.decoder.JSONDecodeError: Extra data: line 21 column 1

acli jira workitem comment list --key PROJ-1 --json --paginate \
  | jq -s 'map(.comments) | add | length'     # 1   ← -s slurps the pages
```

So a parse error here is the pagination shape, not a broken read: slurp with `jq -s`, or
drop `--paginate` and raise `--limit N` above the comment count. `jira workitem search`
and `jira project list` merge their pages into one document and need none of this.
`jira-publish.py` merges the pages itself.

## Bulk Creation

**For creating multiple similar issues:**

```bash
# Generate JSON template
acli jira workitem create --generate-json

# Create from JSON file
acli jira workitem create --from-json workitem.json

# Bulk create multiple issues
acli jira workitem create-bulk

# Use file for description
acli jira workitem create --summary "Bug title" --project API --type Bug --from-file description.txt

# Use editor for interactive creation
acli jira workitem create --editor
```

**Don't create bash loops with 10 individual create commands when `create-bulk` or `--from-json` exists.**

## Description / Comment Formatting — plain prose or ADF, nothing else

A description or comment body takes exactly two things: **plain prose, or ADF** (Atlassian
Document Format). `acli` converts neither Markdown nor the old wiki markup — whatever
markup you send is stored as the characters you typed.

```bash
# Plain prose → pass it as a string
acli jira workitem edit --key KEY-1 --description "One or two plain sentences, no markup."

# Headings, lists, bold, inline code, links → ADF from a file
python3 ".claude/skills/atlassian-cli/scripts/md-to-adf.py" spec.md > spec.adf.json
acli jira workitem edit --key KEY-1 --description-file spec.adf.json --yes
```

Markdown is the natural thing to reach for and is stored verbatim, so it is the trap
worth naming once:

```bash
acli jira workitem edit --key KEY-1 --description "## Problem
- **bold** point"          # Jira shows "## " and "**bold**" as characters
```

Wiki markup (`h2.`, `*bold*`, `{{code}}`, `# item`) fails the same way — Jira Cloud
stopped rendering it years ago.

### Don't hand-build ADF — write Markdown and convert it

This skill ships two scripts (`.claude/skills/atlassian-cli/scripts/`, both dependency-free
Python 3) that remove almost every trap in this section:

| Script | Does |
|--------|------|
| `md-to-adf.py FILE.md` | Markdown → ADF JSON on stdout. Headings, **bold**, *italic*, `code`, links, nested lists, blockquotes, rules, fenced code blocks, GFM tables. |
| `jira-publish.py` | Converts **and posts**: handles the size cap, comment chunking, and turns ticket keys into real links. |

```bash
P=".claude/skills/atlassian-cli/scripts"
A=acli-<alias>            # the wrapper this project pins; drop `ACLI=$A` on a single-site machine

# File a NEW work item; the OK: line carries the new key
ACLI=$A python3 "$P/jira-publish.py" create PROJ spec.md --type Task --summary "Short title"
ACLI=$A python3 "$P/jira-publish.py" create PROJ spec.md --type Task --summary "Short title" --apply

# Write the description from a Markdown file (dry run first — always previews)
ACLI=$A python3 "$P/jira-publish.py" description KEY-1 spec.md
ACLI=$A python3 "$P/jira-publish.py" description KEY-1 spec.md --apply

# Post a note as a comment (auto-split into "Shipped (k/N)" if oversized)
ACLI=$A python3 "$P/jira-publish.py" comment KEY-1 shipped.md --label Shipped --apply

# Blocks links, direction proven by read-back, and Relates links (also on create)
ACLI=$A python3 "$P/jira-publish.py" link KEY-1 --blocks KEY-2,KEY-3 --blocked-by KEY-4 --relates-to KEY-5 --apply

# Just the conversion, if you want to drive acli yourself
python3 "$P/md-to-adf.py" spec.md > spec.adf.json
$A jira workitem edit --key KEY-1 --description-file spec.adf.json --yes
```

`ACLI=` is the form to prefer: `--acli acli-<alias>` works too, before or after the
subcommand, but the environment variable cannot be misplaced.

To read ADF back, or to emit a node the converter doesn't cover, see
[reference/adf.md](reference/adf.md) — which also covers `@`-mentions, the one thing that
has to be hand-built.

Every subcommand is a **dry run until `--apply`** — it prints a preview and the size
check first.

#### Did it land? The last line is the verdict

**Read the last line and nothing else.** `---- end ----` merely closes the preview: it is
printed identically on a dry run, a successful write and a refused one, which is how an
unposted comment once passed for a posted one.

| Last line | What it means | Exit |
|---|---|---|
| `OK: …` | written **and** read back out of the ticket; names what it read back, anything it could not (`NOT read back:`), and the site | 0 |
| `DRY-RUN: …` | nothing written — add `--apply` | 0 |
| `NOTHING: …` | the ticket already says this | 0 |
| `REFUSED: …` | a guard stopped the write: already-filled description (4), too large for the field (3), no site pinned on a multi-site machine (5), an open item already has this summary (7), the opposite `Blocks` link already exists (8) | non-zero |
| `FAILED: …` | error, including a write that did not read back (6) | non-zero |

```bash
ACLI=$A python3 "$P/jira-publish.py" comment KEY-1 note.md --apply | tail -1
# OK: KEY-1: posted 1 comment(s), read back: each as ADF, no literal markup [site=acme.atlassian.net via acli-comp]

ACLI=$A python3 "$P/jira-publish.py" create PROJ spec.md --type Task --summary "…" --apply | tail -1
# OK: PROJ-42: created in PROJ (1840 chars of description), read back: summary, description, type, labels [site=… via acli-comp]
#     ^ the new key is the second field: `| tail -1 | cut -d' ' -f2 | tr -d :`
```

An `OK:` line **is** the read-back, and it says what it covered: every name after
`read back:` was re-read from the ticket and matched what was sent. A field it sent but
could not check either way — an assignee whose email Jira hides, an unknown
`--from-json` key — is listed after `NOT read back:` rather than silently claimed. Every
other line means nothing was written.

##### What the built-in read-back does and does not cover

It covers **exactly the writes of `jira-publish.py`'s five subcommands**, field by field:

| Subcommand | Read back before `OK:` |
|---|---|
| `create` | summary; description as ADF, not a string; type; labels; parent; `--from-json` `additionalAttributes` by field name; assignee/reporter when Jira shows enough to match; `Blocks` links with direction; `Relates` links |
| `description` | the description as ADF; the "Original description" backup comment, **before** the old text is overwritten |
| `comment` | each posted body is a *new* comment matching what was sent, stored as ADF — not counted, so someone else's comment cannot stand in for it. When a ticket has more comments than `view` embeds (none seen below 60), it falls back to `comment list`'s flattened text and the `OK:` line says so: `read back: the text left in acli's flattened comment list` — text and literal markup are checked, formatting is not |
| `linkify` | the number of link marks |
| `link` | every `Blocks` link, direction included; every `Relates` link |

For those, an `OK:` line is the verification and no separate check is needed.

Everything else is still yours to verify by hand, per
[Read the value back](#read-the-value-back) — nothing in this plugin checks it:

- every other `acli` command: `transition`, a bare `link create`, any link other than `Blocks`/`Relates`,
  `edit --labels`, `assign`,
  `archive`, `delete`, `comment update`, every Confluence command;
- whatever an `OK:` line lists after `NOT read back:`;
- rendering. The script proves the text arrived as ADF; it does not prove bold stayed
  bold, and nothing in the CLI can show an `@`-mention ([adf.md](reference/adf.md));
- the site-pinning wrappers. `acli-comp`, `acli-first8` and friends are a one-line
  `exec env HOME=… acli "$@"`: they pin the site and **pass everything through
  unchanged**. A write through a wrapper is a bare `acli` write, verified by nothing.
  The wrapper fixes *which site*, never *whether it landed*.

#### Filing a new work item

`create` is the only subcommand that is **not** idempotent. The other three act on a ticket
that already exists, so a re-run after a half-failure is harmless; a re-run of `create`
files a *second* ticket, and no command anywhere will tell you it happened. So it has a
guard of its own:

```bash
ACLI=$A python3 "$P/jira-publish.py" create PROJ spec.md \
  --type Taak --summary "Short title" --labels "a,b" --parent PROJ-10 \
  --blocks PROJ-11 --blocked-by PROJ-9 --relates-to PROJ-12 --apply
```

- **Refuses a duplicate summary.** Before filing it lists the project's **unresolved**
  items and stops if one already carries this summary, ignoring case and spacing —
  `REFUSED: … is already open with this summary`, exit **7**, `--force` to file anyway.
  What it does *not* catch: the same work worded differently, a duplicate that is already
  closed (re-filing a finished ticket's subject is normal), the same work in another
  project, and two runs racing each other — it is a guard against the re-run, not a lock.
  If the project cannot be read it refuses too: "could not check" must not read as "clear".
- **Reads the new item back** — every field it sent, by name (summary, a description that
  is an ADF dict rather than a string, type, labels, parent, `additionalAttributes`) —
  before printing `OK:`, and lists them there. Exit **6** if any does not match.
- **Puts the new key in the `OK:` line**, second field, because that is what the caller
  needs next.
- **Takes about a minute**, longer with `--blocks`/`--relates-to` (it lists the open items, files, links, then reads every write back). Two creates
  chained in one foreground call can exceed a 120 s tool timeout: run more than one in the
  background, and after a timeout search for the summary before re-running — the first may
  have landed.
- `--type` is **passed through, never enforced**. Which types an agent may file is the
  project's call: check its `AGENTS.md` (some projects allow agents only `Taak`/`Subtask`
  and treat Epic/Story/Bug as read-only; others ask for `--type Bug` on defects).
- `--labels` is plural and comma-separated, like `edit`'s. `--label` is **rejected with a
  message** rather than quietly accepted, because that is the spelling that silently does
  nothing on `acli edit`.
- `--from-json FILE` merges extra fields into the create payload — the only route to
  `additionalAttributes` (priority, custom fields), which `edit` cannot reach at all. It
  refuses to set the fields the flags own. `additionalAttributes` are read back by field
  name; any other extra key is named after `NOT read back:` on the `OK:` line.
- `--blocks A,B` / `--blocked-by C` add `Blocks` links once the item is filed — the new
  item blocks A and B, and is blocked by C. Every target is read **before** filing, so a
  mistyped or other-site key stops the run with nothing created. The links are read back
  off the new item, direction included. If linking fails after the item exists, the
  `FAILED:` line says `WAS CREATED` and gives the `link KEY … --apply` command that
  finishes the job — re-running `create` would file a second ticket.
- `--relates-to E,F` adds `Relates` links the same way: targets read before filing, links
  read back off the new item, the same `WAS CREATED` line if they do not land.

#### Adding Blocks and Relates links to an existing item

```bash
ACLI=$A python3 "$P/jira-publish.py" link PROJ-5 --blocks PROJ-6,PROJ-7 --blocked-by PROJ-2 --relates-to PROJ-8
ACLI=$A python3 "$P/jira-publish.py" link PROJ-5 --blocks PROJ-6,PROJ-7 --blocked-by PROJ-2 --relates-to PROJ-8 --apply
```

It hides acli's inverted `--in`/`--out` (see [Issue links](reference/issue-links.md)),
skips links that already exist (`NOTHING:` when all do, so a re-run is safe), refuses a
link whose **reverse** already exists (exit **8** — that is a cycle, or the old link is
wrong; delete it first), and reads every link back from `view --fields issuelinks`. A link
stored the wrong way round is `FAILED: … stored BACKWARDS`, exit **6**. `Relates` has no
direction: one that already exists counts whichever item it was made from, the cycle guard
does not apply, and a link that does not read back is `FAILED:`, exit **6**.

What `jira-publish.py description` does for you beyond converting:

- **Preserves the old description as an "Original description" comment** before
  overwriting — the field is replaced, so without this the previous content is gone. The
  backup is read back first; if it did not land, nothing is overwritten.
- **Refuses to clobber an already-filled ticket**: if ≥50% of the file already appears in
  the description (hand-copied, or an earlier run), it stops and asks for `--force`.
  The guard protects descriptions nobody asked you to replace. A revision the user asked
  for overlaps its old version by design, so `--force` is the expected answer there; on a
  ticket you were not asked to rewrite, stop and ask.
- **Guards both size caps** — ~28000 rendered chars and Jira's hard 32768-byte ADF limit —
  and exits 3 telling you to route the content to comments instead.
- **Prunes empty nodes.** Jira rejects an ADF document containing an empty text node or
  empty container with a generic `INVALID_INPUT` that names nothing.

### Cross-links: a ticket key in ADF is dead text until you mark it

Typing `PROJ-123` into a description does **not** produce a link. Jira only auto-links
keys typed in its own web editor; anything written through the API or `acli` stays plain
characters. Every cross-reference an agent writes is unclickable by default.

A real cross-link is a normal text node carrying a `link` mark:

```json
{"type":"text","text":"PROJ-123",
 "marks":[{"type":"link","attrs":{"href":"https://<site>/browse/PROJ-123"}}]}
```

`jira-publish.py` does this automatically on `description` and `comment` (disable with
`--no-link`). To fix a ticket that's already published:

```bash
python3 "$P/jira-publish.py" linkify KEY-1 --apply
```

It rewrites only the marks, never the words, and is idempotent — keys already linked are
left alone, so re-running is safe. It also skips keys inside code blocks (marks are
illegal there and Jira rejects the whole document if any appear) and won't link the
ticket to itself. The site for the href is read from `acli jira auth status`, so it
follows whichever wrapper you pass.

#### Only keys that exist on the site get linked

A ticket key is just a pattern, and `OTHER-42` from a second site matches it as well as a
local key does. Linking it blindly manufactures a `<this-site>/browse/OTHER-42` href that
404s — the classic multi-site failure, and worse than dead text because it *looks*
navigable. So the script links only projects that actually exist on the authenticated
site (`acli jira project list --paginate --json`, read once per run) and prints what it
left alone:

```
NOT linked — no such project on this site (1): COMP-589
```

That line is a finding, not noise: either the key belongs to another site, or it's a typo,
or the wrapper is wrong. For a real cross-site reference, name the other site and its keys
are linked *there*:

```bash
python3 "$P/jira-publish.py" linkify KEY-1 --projects KEY,COMP=other.atlassian.net --apply
# -> COMP-589 gets https://other.atlassian.net/browse/COMP-589
```

`--projects` replaces the auto-detected list entirely (the ticket's own project is always
included), so it's also the way to link when the project list can't be read. `PROJ` alone
means the authenticated site; `PROJ=host` means that host. Cross-site keys stay plain text
until you pass the tuple — silently correct beats silently broken.

**This is separate from a `Blocks` link.** A linked key in the description is navigation
for humans; the dependency *edge* that tooling reads exists only once
`workitem link create` has run — see [Issue links (Blocks)](reference/issue-links.md).

### Which flag takes ADF — comments differ from descriptions

The flag that accepts ADF is not the same on every command, and the `--help` text overstates
it: `comment update --body-file` advertises ADF and stores it as literal characters. Verified
2026-08-08:

| Command | Flag that takes ADF JSON |
|---------|--------------------------|
| `workitem edit` / `create` (description) | `--description-file` — the *content* decides, so hand it JSON |
| `workitem comment create` | `--body-file` |
| `workitem comment update` | `--body-adf` (its `--body-file` is plain text only) |

`comment create` has no `--body-adf`; `comment update` does, and needs it. Picking the
wrong one of these is not an error — it is a comment full of raw characters.

## Common JQL Patterns

```bash
# Current user's issues
--jql "assignee = currentUser()"

# Specific project and status
--jql "project = TEAM AND status = 'In Progress'"

# Multiple criteria
--jql "project = API AND type = Bug AND status != Done"

# Sprint issues
--jql "project = TEAM AND sprint = 42"

# Recent updates
--jql "project = WEBAPP AND updated >= -7d"
```

## Common Mistakes

| Mistake | Why It's Wrong | Correct Approach |
|---------|---------------|-----------------|
| Skipping auth check | Commands fail without authentication | Always run `acli auth status` first |
| Using `--action` flag | Old syntax doesn't work in modern acli | Use `acli <product> <entity> <action>` |
| `--outputFormat 999` | Wrong flag | Use `--csv` |
| `--columns` parameter | Doesn't exist | Use `--fields` |
| Bash loops for creation | Inefficient, built-in features exist | Use `create-bulk`, `--from-json` |
| One-by-one edits | Slow for bulk operations | Use `--jql` or `--filter` with edit/transition |
| Making up commands | Wastes time | Run `acli <product> <entity> --help` to verify |
| Any markup in a description or comment — wiki (`h2.`, `{{c}}`) or Markdown (`## `, `**b**`) | Neither is converted; both render as raw characters | Plain prose, or `jira-publish.py` / `md-to-adf.py` — see [Formatting](#description--comment-formatting--plain-prose-or-adf-nothing-else) |
| Hand-writing ADF JSON block by block | Slow and easy to get subtly wrong (empty nodes → generic `INVALID_INPUT`) | Write Markdown, convert with the bundled scripts — see [Don't hand-build ADF](#dont-hand-build-adf--write-markdown-and-convert-it) |
| Expecting a `PROJ-123` you wrote to be clickable | Keys only auto-link in Jira's own editor; via API/`acli` they stay dead text | `jira-publish.py` links them automatically; `linkify KEY --apply` fixes an existing ticket — see [Cross-links](#cross-links-a-ticket-key-in-adf-is-dead-text-until-you-mark-it) |
| Linking every `PROJ-123`-shaped string on a multi-site machine | A key from the other site gets a `<this-site>/browse/` href that 404s — a dead link that looks navigable | `jira-publish.py` links only projects that exist on the authenticated site and reports the rest; pass `--projects KEY,OTHER=other.atlassian.net` for a real cross-site reference — see [Cross-links](#cross-links-a-ticket-key-in-adf-is-dead-text-until-you-mark-it) |
| Filing a ticket with bare `acli jira workitem create` | Markdown is stored as characters, ticket keys stay dead text, nothing reads the item back, and a re-run files a duplicate | `jira-publish.py create PROJ spec.md --type T --summary "…" --apply` — see [Filing a new work item](#filing-a-new-work-item) |
| Overwriting a description with no backup | The field is replaced outright; the old text is gone | `jira-publish.py description` saves the old one as an "Original description" comment first |
| Reading a list without `--paginate` | Silently truncated at 30/50; `--json` gives a bare array with no total, so it looks complete | Add `--paginate`, cross-check with `--count` — see [Every list command SILENTLY TRUNCATES](#every-list-command-silently-truncates--always---paginate) |
| Reporting a count straight from a listing | That's the page size, not the total | `--count` is the only trustworthy total |
| Concluding a field is unwritable because no flag exists | `create --from-json` passes arbitrary fields via `additionalAttributes`; only `edit` lacks the hatch | Set it in the create call — see [Fields with no flag](reference/fields-without-flags.md) |
| `edit --label "x"` | No such flag — `✗ Error: unknown flag: --label`, and exit status is still **0** | `--labels "a,b"` (plural, comma-separated); `--remove-labels` to take one off |
| Concluding a field is empty because `view --json` showed `null` | `view --json` returns only assignee, description, issuetype, status, summary; everything else is absent, not empty | Name it: `view KEY --json --fields labels`, or `search --fields "key,labels" --csv` — see [`view --json` returns five fields](#view---json-returns-five-fields-nothing-else) |
| Reading `--out` as "the blocker" on `link create --type Blocks` | INVERTED: `--in` is the blocker, `--out` the blocked ticket (verified) | To record "A blocks B": `--out B --in A`, then verify — or use `jira-publish.py link`, whose `OK:` is that check. See [Issue links (Blocks)](reference/issue-links.md) |

## Red Flags - STOP and Check Skill

The mistakes above are things you can see in a command. These are things you catch
yourself *thinking* — each one is a guess standing in for a check this skill documents:

- "The old syntax probably still works"
- "Wiki markup / Markdown probably renders fine"
- "The success message said it worked, so the formatting is fine"
- "They're probably already authenticated"
- "A bash loop is more flexible than built-in commands"
- "30 results is probably all of them"
- "Not found means I don't have permission"
- "`--json` gives me the whole issue, so a `null` means the field is empty"
- "I'll read the ticket with `view --json` and `comment list` and work out the text myself"

**All of these mean: stop, re-read the relevant section above, and verify instead.**

## Example Workflows

### Sprint Report
```bash
# 1. Check auth
acli auth status

# 2. Get the true total first, so you can prove the report is complete
acli jira workitem search --jql "project = TEAM AND sprint = 42" --count

# 3. Search sprint issues with CSV output — --paginate or you get only the first 30
acli jira workitem search --jql "project = TEAM AND sprint = 42" \
  --fields "key,summary,status,assignee" --csv --paginate > sprint-report.csv

# 4. Confirm the row count matches step 2 (minus the header)
wc -l < sprint-report.csv
```

### Bulk Status Update
```bash
# 1. Check auth
acli auth status

# 2. Verify issues first
acli jira workitem search --jql "project = MOBILE AND status = 'In Review'" --count

# 3. Transition all
acli jira workitem transition --jql "project = MOBILE AND status = 'In Review'" --status "Done" --yes

# 4. Assign all
acli jira workitem assign --jql "project = MOBILE AND status = Done" --assignee "user@example.com" --yes
```

### Create Multiple Issues
```bash
# 1. Check auth
acli auth status

# 2. Generate template
acli jira workitem create --generate-json > template.json

# 3. Edit template.json with your data

# 4. Create from template (repeat for each)
acli jira workitem create --from-json issue1.json
acli jira workitem create --from-json issue2.json

# OR use create-bulk
acli jira workitem create-bulk
```

## Getting Help

`acli <product> <entity> <action> --help` at any depth. Check it before inventing a flag —
but note that `--help` overstates ADF support on `comment update --body-file`, and says
nothing about the traps listed in this skill.
