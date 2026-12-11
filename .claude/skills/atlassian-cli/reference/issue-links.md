# Issue links, and why `Blocks` is inverted

Read this before creating any `Blocks` dependency link. Short version: `--in` names the
BLOCKER and `--out` the BLOCKED ticket, and you must verify afterwards.

**Prefer the script**, which does both for you and reads the direction back:

```bash
ACLI=$A python3 "$P/jira-publish.py" link KEY --blocks A,B --blocked-by C --apply
# or, while filing:  jira-publish.py create PROJ spec.md … --blocks A --blocked-by C
# plain Relates links, no direction:  … --relates-to D,E
```

The rest of this page is what it does, for when you drive `acli` by hand.

Creating a `Blocks` dependency link is the one `acli` command whose flag names mean
the **opposite** of how they read. Don't reason about it abstractly — use the recipe
and verify. **Verified by testing (2026-07-19; reconfirmed 2026-08-18 on a separate
project — an earlier version of this skill had it backwards):**

```bash
acli jira workitem link create --out X --in Y --type Blocks
```

stores **"Y blocks X"** — i.e. **`--in` names the BLOCKER, `--out` names the BLOCKED
ticket.** This is the reverse of the intuitive reading.

**Recipe — to record "A blocks B" (A is the blocker, B depends on it):**

```bash
acli jira workitem link create --out B --in A --type Blocks --yes
```

**Created it with bare `acli`? ALWAYS verify direction afterwards** (the script's `OK:`
line already did this — no second check needed):

```bash
acli jira workitem view <BLOCKER> --json --fields issuelinks
```

On the blocker ticket, the `Blocks` link's `outwardIssue` is the ticket it blocks. Two
traps make the obvious checks useless here:

- `acli jira workitem link list --key <KEY>` **cannot** confirm direction: it blanks
  the outward key and labels both directions "Blocks".
- `acli jira workitem view <KEY> --json` **without** `--fields issuelinks` omits links
  entirely, so it looks like there are none.

**Other link types available:** `Blocks`, `Cloners`, `Duplicate`, `Issue split`,
`Relates` — only `Blocks` has the inverted-flag problem described here; it's the only
one with blocking semantics. A ticket counts as unblocked once every one of its
blockers reaches `Done`.

If verification shows the link backwards, delete it and recreate with `--out`/`--in`
swapped.

