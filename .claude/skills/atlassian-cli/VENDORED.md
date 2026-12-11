# Vendored copy — do not edit here

This directory is a **copy** of the `atlassian-cli` plugin skill, vendored
because this repository is shared with people who cannot install it from its
marketplace. Edits made here are lost on the next sync and never reach anyone
else — fix the source instead, then re-run the sync below.

| | |
|---|---|
| Source | `git@ssh.bitbucket.org:first8/claude-marketplace.git` — `plugins/atlassian-cli` |
| Commit | `7cf6e17557cf006804706e1ddf6c6e757bf6ac64` |
| Subject | CLAUDE-1: pr-evidence README credits /human-review, marks work in progress and shows each page |
| Vendored | 2026-11-18 |

## Re-sync, and check for drift

From a checkout of the source repo, pointed at your checkout of this one:

```bash
plugins/atlassian-cli/scripts/vendor-into-repo.sh /path/to/wt-1017
plugins/atlassian-cli/scripts/vendor-into-repo.sh /path/to/wt-1017 --check   # drift only, writes nothing
```

`--check` exits non-zero when this copy differs from that checkout, and prints
the diff. That is the honest answer to "is this behind?" — the stamp above only
says when it was last answered.

## What differs from the installed plugin

`$CLAUDE_PLUGIN_ROOT` exists only for an installed plugin, so every script
path here reads `.claude/skills/atlassian-cli/scripts/…` instead, **relative to the repository
root** — run those commands from there. Nothing else is changed. The plugin's
own test suite is not vendored; it tests the source, and that is where it runs.
