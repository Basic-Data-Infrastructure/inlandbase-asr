# Multiple Atlassian sites on one machine

Read this when `acli` is authenticated to more than one Atlassian site, or when a command
fails with *"Issue does not exist or you do not have permission to see it"* on a ticket
you believe exists.

SKILL.md's first step — read the project's `AGENTS.md` / `CLAUDE.md` for a directive
naming a required wrapper — comes before any of this. If one is there, use it and stop;
someone already worked through the steps below for this project.

One exception, and it is the common one on a teammate's machine: **the directive names
`acli-<alias>` but this machine has no such command.** That is not a wrong directive and
not a reason to fall back to bare `acli` — the project is shared, the wrapper is per
machine. Go straight to [§3](#3-fix-it-once-create-a-pinned-wrapper-then-record-it) and
create it, *including* when only one site is authenticated here: it is a pass-through in
that case, costs one command, and makes every documented command, hook and teammate
copy/paste work unmodified. Skip §3's "record it in the project" half — already done.

## 1. Why it happens

`acli` keeps its active account in `current_profile` inside `~/.config/acli/*_config.yaml`
— one piece of global state shared by every `acli` call on the machine. With one site
authenticated that is invisible and correct. With two, every command silently inherits
whichever site was selected last, by any shell or agent on the machine.

## 2. Detect: watch for the disguised wrong-site symptom

On a machine authenticated to more than one site, a command aimed at the wrong one doesn't
say so — it returns *"Issue does not exist or you do not have permission to see it"*,
which reads as a permissions problem on a ticket that's actually fine. Treat that error, or
any project/search result that looks off, as "possibly wrong site" first:

```bash
acli jira auth status    # the active account's site; --list does not exist
```

`jira-publish.py` detects this for you and refuses rather than guess: with `acli-<alias>`
wrappers on `$PATH` and no wrapper named — by `ACLI=`, by `--acli`, or by a pin it can read
out of the nearest `AGENTS.md`/`CLAUDE.md` — it exits **5** and prints the pinned command
to run instead. Reaching that refusal means step 3 below has not been done for this
project (or you are in a directory the project's docs don't cover).

If this lists more than one site, you're in a multi-site environment. Work out which site
the *current project's* issues live on — try `acli jira project list` against each site
(`acli jira auth login <site>` switches, per the `--list` output) until you find the
project key, or ask the user if it's ambiguous. Don't guess and don't retry blindly.

## 2b. The same trap in cross-links

Writing a description that mentions a ticket from the *other* site is not a wrong-site
error — both keys are legitimate, they just live in different places. `jira-publish.py`
therefore links only keys whose project exists on the authenticated site and reports the
rest (`NOT linked — no such project on this site: COMP-589`). To link those properly,
give it the site they belong to:

```bash
ACLI=acli-<alias> python3 ".claude/skills/atlassian-cli/scripts/jira-publish.py" \
    linkify KEY-1 --projects KEY,COMP=other.atlassian.net --apply
```

See [Cross-links](../SKILL.md#cross-links-a-ticket-key-in-adf-is-dead-text-until-you-mark-it).

## 3. Fix it once: create a pinned wrapper, then record it

`acli jira auth switch` is not a durable fix — it's not atomic (a second shell/agent can
flip it between your switch and your next command), so it needs to be redone every
session and races under concurrent use. Once you've confirmed a project needs a specific
site, pin it instead:

```bash
".claude/skills/atlassian-cli/scripts/setup-acli-wrapper.sh" <alias> <site-domain>
# e.g.: setup-acli-wrapper.sh acme acme.atlassian.net
```

(macOS and Linux — see the script's header for how it works and why. The path above is relative to
this repository's root — run it from there.) This creates `acli-<alias>` on `$PATH`, pinned to that site
regardless of what bare `acli`'s active profile is elsewhere on the machine.

**Then write the directive into the project**, so no future session has to rediscover any
of this — and so `jira-publish.py` can read the pin itself instead of refusing. Add (or update) a section in `AGENTS.md` (or `CLAUDE.md` if that's what the
project uses) along these lines:

```markdown
# Jira / Confluence access

Work is tracked in Jira, project <KEY> (`<site-domain>`), via **`acli-<alias>`** — never
bare `acli`, which is not pinned to this site and fails with a misleading "Issue does not
exist or you do not have permission to see it" instead of a clear wrong-site error.
```

Adjust the wording to the project's own conventions, but keep it findable by future agents
(the heading and the "never bare `acli`" phrase are what SKILL.md's first step looks
for) and keep
the *reason* in it — the disguised-error explanation is what stops a future agent from
"fixing" what looks like a permissions bug the wrong way.

### Platform notes

The wrapper works by pointing `HOME` at a private copy of `~/.config/acli` with
`current_profile` pinned. `acli` honours `$HOME` for its config dir on both platforms and
ignores `XDG_CONFIG_HOME` (verified against acli 1.3.30). What differs is the credential
store, because the OAuth token is never in those yaml files:

| | Token lives in | Reached via | Wrapper needs |
|---|---|---|---|
| **macOS** | login Keychain (`~/Library/Keychains`) | `$HOME` | a `Library` symlink back to the real `~/Library` |
| **Linux** | Secret Service (gnome-keyring, KWallet, KeePassXC…) | `$DBUS_SESSION_BUS_ADDRESS` | nothing — an env var is not a path under `$HOME` |

**Linux needs a running, unlocked Secret Service.** Headless servers, containers, CI and
bare WSL usually have none, and `acli` then has nowhere to keep a token — with or without
a wrapper. This surfaces as another success-shaped lie: a missing or locked keyring reports

```
✗ Error: unauthorized: use 'acli jira auth login' to authenticate
```

which is the identical message you get for genuinely not being logged in. If `acli jira
auth login` appears to succeed but every later command says `unauthorized`, check the
keyring daemon before re-authenticating again.

Windows is not supported by the script. The same pinning idea should work (`acli` uses the
Windows Credential Manager there), but nothing here is verified against it.

**Don't invent a different workaround** (ad hoc `HOME` overrides, editing the yaml by
hand) — the script and the AGENTS.md/CLAUDE.md directive are the whole mechanism; use
them rather than a one-off fix that the next session won't know about.

