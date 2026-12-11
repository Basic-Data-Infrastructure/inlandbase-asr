#!/usr/bin/env python3
"""jira-publish.py — put well-formatted Markdown onto a Jira work item, and make
every ticket key in it clickable.

Two problems this solves, both of which bite silently:

1. **Markdown is not converted.** `acli` accepts plain text or ADF only. Push raw
   Markdown at a description or comment and Jira renders `##`, `**bold**` and
   backticks as literal characters. The write *succeeds*, so nothing warns you.
   This converts Markdown -> ADF first (via md-to-adf.py, next to this script).

2. **Ticket keys don't auto-link.** A bare `PROJ-123` written into an ADF
   description stays dead text — Jira only linkifies keys typed in its own
   editor. This attaches a link mark to every key it finds, so cross-references
   are actually clickable.

   Only keys whose project exists on the authenticated site get a link. A
   `PROJ-123`-shaped string belonging to another site, another tracker, or a
   project this account cannot see would otherwise be handed a
   `<this-site>/browse/PROJ-123` href that 404s — a manufactured dead link. On a
   machine with several sites that is the normal case, not an edge case. The
   site's project list is read once per run; keys outside it are reported and
   left as plain text.

   For a genuine cross-site reference, name the other site:
   `--projects OTHER=other.atlassian.net` links `OTHER-*` at that host instead.

Subcommands
-----------
  create      PROJ FILE               File a NEW work item with FILE as its
              --type T --summary S    description. Prints the new key in the
                                      OK: line. Refuses when an open item in
                                      PROJ already has this summary (--force).
  description KEY FILE [--heading T]   Overwrite the description with FILE.
                                       The existing description is first preserved
                                       as an "Original description" comment.
  comment     KEY FILE [--label L]     Post FILE as a comment, auto-split into
                                       "L (k/N)" comments if over the size limit.
  linkify     KEY                      Re-write the CURRENT description, adding
                                       link marks to ticket keys. Changes no words.
  link        KEY --blocks A,B         Add `Blocks` dependency links and `Relates`
              --blocked-by C           links to an existing item, then read its
              --relates-to D           links back and prove each one is there
                                       (and, for Blocks, points the right way).

Links (create, link)
--------------------
  --blocks A,B        this item blocks A and B       (A, B depend on it)
  --blocked-by C,D    this item is blocked by C, D   (it depends on them)
  --relates-to E,F    this item relates to E and F   (no direction, no dependency)

acli's `link create` flags read backwards (`--in` names the BLOCKER), so these are
the only form to use. Every target is read first, so a wrong-site or mistyped key
stops the run before anything is written, and every link is read back off the item
afterwards — a link stored the wrong way round is a failure, not a success. A
`Relates` link already there counts whichever item it was made from.

Linking scope (all four)
------------------------
  --projects PROJ[,OTHER=host]  Link only these projects, instead of every project
                                visible on the authenticated site. `PROJ` links at
                                the authenticated site; `PROJ=host` links at that
                                host, for cross-site references.
  --no-link                     Do not link anything (create/description/comment).

All of them default to a dry run: they print a preview and write the ADF to a temp
file. Nothing is sent until you pass --apply.

Site pinning
------------
  ACLI=acli-<alias> jira-publish.py comment KEY FILE --apply

On a machine with more than one Atlassian site, bare `acli` follows whatever site
is selected in acli's shared config, and a write aimed at the wrong site fails with
a misleading "does not exist or you do not have permission". So:

  * With `acli-<alias>` wrappers on PATH and no wrapper chosen, this script REFUSES
    to run (exit 5) unless it can read the required wrapper out of the nearest
    AGENTS.md/CLAUDE.md above the current directory. It never guesses.
  * `--acli acli-<alias>` works before or after the subcommand; `ACLI=` in the
    environment works everywhere and is the form to prefer.
  * `--acli acli` is the explicit escape hatch for "bare acli really is right".

Reading the output
------------------
The LAST line is the verdict, and it is the only line to trust:

  OK: ...       written AND read back from the ticket; names what was read back
                and the site. Anything sent but not checked is listed after
                "NOT read back:" on the same line.
  DRY-RUN: ...  nothing written, by design
  NOTHING: ...  nothing to do, the ticket already says this
  REFUSED: ...  a guard stopped the write (exit non-zero)
  FAILED: ...   error (exit non-zero)

`---- end ----` only closes the preview; it is printed identically whether or not
anything was written. Read the verdict instead: `... --apply | tail -1` shows it.

Exit codes: 0 ok / 1 error / 3 too large for the field (route to comments)
            4 description looks already filled (re-run with --force)
            5 multi-site machine, no site-pinned acli chosen
            6 the write was attempted but did not read back
            7 create: an open work item already has this summary (--force)
            8 link: the opposite Blocks link already exists (a cycle)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from typing import NoReturn

HERE = os.path.dirname(os.path.abspath(__file__))
MD2ADF = os.path.join(HERE, "md-to-adf.py")

# A Jira key: project code (letters/digits, starting with a letter) + number.
KEY_RE = re.compile(r"\b[A-Z][A-Z0-9]*-\d+\b")

TEXT_LIMIT = 28000    # rendered chars; a 31,636-char description was rejected in practice
JSON_LIMIT = 32768    # Jira's hard cap on the serialized ADF payload
SIMILAR = 0.5         # >= this much of FILE already in the description => looks already filled

ACLI = "acli"         # overridden by --acli / $ACLI
_AUTH_SITE: str | None = None   # host acli turned out to be pointed at, once known
_VERDICT = False                # has the last line been printed?

# Exit codes. Anything non-zero means nothing was written.
EXIT_ERROR = 1
EXIT_TOO_LARGE = 3        # does not fit the field — route it to comments
EXIT_ALREADY_FILLED = 4   # description looks hand-written already; --force to override
EXIT_NO_SITE = 5          # multi-site machine, no site-pinned acli chosen
EXIT_NOT_LANDED = 6       # the write was attempted but did not read back
EXIT_DUPLICATE = 7        # create: an open item already has this summary; --force to file anyway
EXIT_LINK_CYCLE = 8       # link: the opposite Blocks link already exists

# stdout is block-buffered when it is a pipe; stderr never is. Without this an
# error lands in a merged `2>&1` stream *before* the stdout it followed, so
# `... 2>&1 | tail -2` shows the tail of the preview and throws the error away.
# That is exactly how a refused comment once read as a clean dry run.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(line_buffering=True)


def where() -> str:
    return f"site={_AUTH_SITE or 'unresolved'} via {ACLI}"


def verdict(status: str, msg: str) -> None:
    """Print the last line of the run. Every exit path goes through here.

    `tail -1` is then a reliable oracle: only `OK:` means something was written and
    read back. Before this existed, the last line of a *failed* --apply was
    `---- end ----` — byte-identical to a dry run's, which is how an unposted
    comment passed for a posted one.

      OK       the write landed and was confirmed by reading it back
      DRY-RUN  nothing written, by design (no --apply)
      NOTHING  nothing to do — the ticket already says this
      REFUSED  a guard stopped the write (exit non-zero)
      FAILED   error (exit non-zero)
    """
    global _VERDICT
    _VERDICT = True
    sys.stdout.write(f"{status}: {msg} [{where()}]\n")
    sys.stdout.flush()


def die(msg, code: int = EXIT_ERROR) -> NoReturn:
    sys.stdout.flush()
    print(f"error: {msg}", file=sys.stderr, flush=True)
    # The first line often ends in ':' introducing acli's output below it, which
    # the verdict leaves out — a dangling colon there reads as a truncated line.
    verdict("FAILED", str(msg).strip().splitlines()[0].rstrip().rstrip(":"))
    sys.exit(code)


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


# --------------------------------------------------------------------- acli plumbing


def acli(*args) -> tuple[bool, str]:
    """Run acli. It exits 0 even when it refuses a write, printing '✗ Failure: …',
    so success has to be read out of the output, not the exit code."""
    proc = subprocess.run([ACLI, *args], capture_output=True, text=True)
    out = ((proc.stdout or "") + (proc.stderr or "")).strip()
    ok = (
        proc.returncode == 0
        and "✗" not in out
        and "Failure:" not in out
        and "CONTENT_LIMIT_EXCEEDED" not in out
    )
    return ok, out


def json_docs(text: str) -> list:
    """Every JSON document in acli's output, in order.

    `--paginate --json` prints one document PER PAGE, concatenated: `{page1}{page2}`
    is not valid JSON, so json.loads() on the whole output fails the moment a read
    spans two pages — the 31st project, the 51st comment. Observed on
    `workitem comment list --json --paginate`. Any banner line before the first
    document is skipped the same way.
    """
    decoder = json.JSONDecoder()
    docs: list = []
    index, end = 0, len(text)
    while index < end:
        if text[index] not in "[{":
            index += 1
            continue
        try:
            doc, index = decoder.raw_decode(text, index)
        except ValueError:
            index += 1
            continue
        docs.append(doc)
    return docs


def merge_pages(docs: list):
    """Fold acli's per-page documents into one payload: lists concatenate."""
    if len(docs) == 1:
        return docs[0]
    if all(isinstance(doc, list) for doc in docs):
        return [row for doc in docs for row in doc]
    merged: dict = {}
    for doc in docs:
        if not isinstance(doc, dict):
            return docs[0]
        for key, value in doc.items():
            merged[key] = (merged.get(key) or []) + value if isinstance(value, list) else value
    return merged


def acli_json(*args) -> tuple[object | None, str]:
    """Run a `--json` read and return (payload, output), pages merged.

    Whether the read worked is decided by whether a payload parsed — not by
    scanning the output for acli's failure markers, because the payload is ticket
    content: a comment or description quoting `✗ Failure:` would otherwise make a
    perfectly good read look like a failed one, and a read that "fails" after a
    write reads as a write that did not land.
    """
    proc = subprocess.run([ACLI, *args], capture_output=True, text=True)
    out = ((proc.stdout or "") + (proc.stderr or "")).strip()
    docs = json_docs(proc.stdout or "")
    return (merge_pages(docs) if docs else None), out


WRAPPER_RE = re.compile(r"acli-[A-Za-z0-9][A-Za-z0-9._-]*")
DOC_NAMES = ("AGENTS.md", "CLAUDE.md", os.path.join(".claude", "CLAUDE.md"))


def wrappers_on_path() -> list[str]:
    """Site-pinned `acli-<alias>` wrappers installed on PATH.

    Their presence is what says this machine has more than one Atlassian site.
    """
    found = set()
    for directory in os.environ.get("PATH", "").split(os.pathsep):
        try:
            entries = os.listdir(directory or ".")
        except OSError:
            continue
        for name in entries:
            if WRAPPER_RE.fullmatch(name) and os.access(os.path.join(directory, name), os.X_OK):
                found.add(name)
    return sorted(found)


def pinned_wrapper(candidates: list[str], start: str | None = None
                   ) -> tuple[list[str], str | None, tuple[list[str], str] | None]:
    """The wrapper this repository mandates, read out of its own AGENTS.md/CLAUDE.md.

    Walks up from `start` (default: cwd) to $HOME inclusive, and returns the names
    from the nearest doc that names an *installed* wrapper, with the doc's path.
    Docs naming only wrappers that are not installed are reported separately
    (third return value) so the refusal can say so, rather than ignoring a
    directive it could not honour.
    """
    directory = os.path.abspath(start or os.getcwd())
    home = os.path.abspath(os.path.expanduser("~"))
    missing: tuple[list[str], str] | None = None
    while True:
        for doc in DOC_NAMES:
            path = os.path.join(directory, doc)
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    text = fh.read()
            except OSError:
                continue
            named = sorted(set(WRAPPER_RE.findall(text)))
            installed = [n for n in named if n in candidates]
            if installed:
                return installed, path, missing
            if named and missing is None:
                missing = (named, path)
        parent = os.path.dirname(directory)
        if parent == directory or directory == home:
            return [], None, missing
        directory = parent


def resolve_acli(explicit: str | None) -> str:
    """Which acli to run — and refuse to guess on a machine with several sites.

    Bare `acli` follows whatever site is selected in acli's shared, mutable config,
    so on a multi-site machine a write can land on the wrong site or fail with a
    misleading "does not exist or you do not have permission". Every version of this
    as a written instruction has been read past, so it is a guard instead: with
    wrappers on PATH and no choice made, this exits non-zero and says what to type.
    """
    if explicit:
        print(f"acli: {explicit} (--acli)")
        return explicit
    from_env = os.environ.get("ACLI")
    if from_env:
        print(f"acli: {from_env} ($ACLI)")
        return from_env

    candidates = wrappers_on_path()
    if not candidates:
        print("acli: acli (no site-pinned wrapper on PATH — single-site machine)")
        return "acli"

    pinned, doc, missing = pinned_wrapper(candidates)
    if len(pinned) == 1:
        print(f"acli: {pinned[0]} (pinned by {doc})")
        return pinned[0]

    lines = ["this machine has more than one Atlassian site and no wrapper was chosen",
             f"  site-pinned wrappers on PATH: {', '.join(candidates)}"]
    if len(pinned) > 1:
        lines.append(f"  {doc} names several ({', '.join(pinned)}) — it cannot be read as a pin")
    elif missing:
        lines.append(f"  {missing[1]} asks for {', '.join(missing[0])}, which is not on PATH")
    else:
        lines.append("  no acli-<alias> is named in any AGENTS.md/CLAUDE.md above the "
                     "current directory")
    lines.append(f"  run it pinned:  ACLI={candidates[0]} {os.path.basename(sys.argv[0])} "
                 f"{' '.join(sys.argv[1:]) or '<args>'}")
    lines.append("  bare acli really is right here?  pass --acli acli explicitly")
    die("\n".join(lines), EXIT_NO_SITE)


def base_url(host: str) -> str:
    """'acme.atlassian.net' / 'https://acme.atlassian.net/' -> 'https://acme.atlassian.net'."""
    host = host.strip().replace("https://", "").replace("http://", "").rstrip("/")
    if not host:
        die("empty site host")
    return f"https://{host}"


def auth_site() -> str:
    """Host acli is authenticated against, read live and cached for the run.

    Read rather than hardcoded, so the same script works on any site and, with a
    wrapper, on the right one — and so every verdict line can name the site a
    write actually went to.
    """
    global _AUTH_SITE
    if _AUTH_SITE is None:
        ok, out = acli("jira", "auth", "status")
        match = re.search(r"Site:\s*(\S+)", out)
        if not ok or not match:
            die(f"could not determine the authenticated site from "
                f"'{ACLI} jira auth status':\n{out}")
        _AUTH_SITE = match.group(1).replace("https://", "").replace("http://", "").rstrip("/")
    return _AUTH_SITE


def site_url() -> str:
    return base_url(auth_site())


def site_projects() -> set[str]:
    """Project keys visible on the authenticated site — the only keys safe to link there.

    A ticket key is just text: `OTHER-42` from a different site matches the pattern
    exactly as well as a local key, and linking it produces a this-site /browse/ URL
    that fails with "does not exist or you do not have permission". Checking the real
    project list is what keeps the link honest.
    """
    data, out = acli_json("jira", "project", "list", "--paginate", "--json")
    if not isinstance(data, list):
        die(f"could not list the projects on the authenticated site "
            f"('{ACLI} jira project list --paginate --json'):\n{out}\n"
            f"Pass --projects PROJ[,OTHER=host] to say which keys may be linked, "
            f"or --no-link to skip linking.")
    keys = {p["key"].upper() for p in data
            if isinstance(p, dict) and isinstance(p.get("key"), str)}
    if not keys:
        die(f"the authenticated site reports no visible projects — wrong site, or wrong "
            f"wrapper? Check '{ACLI} jira auth status'.")
    return keys


def link_bases(args, self_key: str) -> dict[str, str]:
    """Project code -> site base URL to link its keys at.

    Only projects in this map are linked; anything else stays plain text. With
    --projects the map is exactly what was asked for (plus the ticket's own project,
    which is on this site by definition); without it, every project visible on the
    authenticated site.
    """
    this_site = site_url()
    own = {self_key.split("-")[0]: this_site}
    spec = getattr(args, "projects", None)
    if not spec:
        return {**{key: this_site for key in site_projects()}, **own}

    bases: dict[str, str] = {}
    for entry in re.split(r"[,\s]+", spec):
        if not entry:
            continue
        proj, _, host = entry.partition("=")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", proj):
            die(f"--projects: {entry!r} is not PROJ or PROJ=site-host")
        bases[proj.upper()] = base_url(host) if host else this_site
    if not bases:
        die("--projects was empty")
    return {**bases, **own}


def report_skipped(skipped: set[str]) -> None:
    """Say what was left dead, so a wrong-site reference is visible rather than silent."""
    if skipped:
        print(f"NOT linked — no such project on this site ({len(skipped)}): "
              + ", ".join(sorted(skipped)))
        print("  (a real cross-site reference: --projects PROJ=other.atlassian.net)")


def normalize_key(raw: str) -> str:
    """proj-12 / PROJ-12 -> PROJ-12.

    Requires the hyphen. A project code may itself end in a digit (ABC1-22), so a
    hyphen-less 'PROJ123' is genuinely ambiguous between PROJ-123 and PROJ1-23 —
    nothing in the string says which, and guessing would silently link the wrong
    ticket. Only the site's real project list could resolve that, and this is a
    pure string function with no access to it, so it refuses instead of guessing.
    """
    raw = raw.strip()
    match = re.fullmatch(r"([A-Za-z][A-Za-z0-9]*)-(\d+)", raw)
    if not match:
        die(f"not a Jira key: {raw!r} (expected PROJ-123)")
    return f"{match.group(1).upper()}-{match.group(2)}"


def fetch_fields(key: str, fields: str) -> tuple[dict | None, str]:
    """The NAMED fields of KEY, or (None, output) if the item could not be read.

    `view --json` on its own returns five fields and nothing else, so a field that
    was not named reads back as null exactly as if it were unset. Naming them is
    what makes a read-back mean anything.
    """
    data, out = acli_json("jira", "workitem", "view", key, "--fields", fields, "--json")
    if not isinstance(data, dict):
        return None, out
    return (data.get("fields") or {}), out


def fetch_description(key: str) -> list:
    fields, out = fetch_fields(key, "description")
    if fields is None:
        die(f"could not read {key}: {out}")
    desc = fields.get("description")
    return desc.get("content", []) if isinstance(desc, dict) else []


# ------------------------------------------------------------------------ ADF helpers


def md_to_adf(path: str) -> list:
    if not os.path.isfile(path):
        die(f"file not found: {path}")
    proc = subprocess.run([sys.executable, MD2ADF, path], capture_output=True, text=True)
    if proc.returncode != 0:
        die(f"md-to-adf.py failed on {path}: {proc.stderr.strip()}")
    return json.loads(proc.stdout).get("content", [])


def prune(nodes: list) -> list:
    """Drop empty text nodes and empty containers — Jira rejects those with a
    generic INVALID_INPUT that names nothing."""
    kept = []
    for node in nodes:
        if not isinstance(node, dict):
            continue
        ntype = node.get("type")
        if ntype == "text":
            if node.get("text", ""):
                kept.append(node)
            continue
        if "content" in node:
            node = {**node, "content": prune(node["content"] or [])}
            if not node["content"] and ntype not in ("rule", "hardBreak"):
                continue
        kept.append(node)
    return kept


def text_len(nodes: list) -> int:
    total = 0
    for node in nodes:
        if node.get("type") == "text":
            total += len(node.get("text", ""))
        if node.get("content"):
            total += text_len(node["content"])
    return total


def all_text(nodes: list) -> str:
    parts = []
    for node in nodes:
        if node.get("type") == "text":
            parts.append(node.get("text", ""))
        if node.get("content"):
            parts.append(all_text(node["content"]))
    return "".join(parts)


def json_size(nodes: list) -> int:
    return len(json.dumps({"type": "doc", "version": 1, "content": nodes}, separators=(",", ":")))


# ------------------------------------------------------------------------- linkifying


def link_marks(existing: list | None, href: str) -> list:
    return (existing or []) + [{"type": "link", "attrs": {"href": href}}]


def linkify_text_node(node: dict, bases: dict[str, str], self_key: str | None,
                      skipped: set[str] | None = None) -> list:
    """Split one text node so each ticket key carries a link mark.

    `bases` maps a project code to the site its keys live on; a key whose project is
    absent is left as plain text and recorded in `skipped`.
    """
    if any(m.get("type") == "link" for m in node.get("marks") or []):
        return [node]  # already a link — leave it alone
    text = node.get("text", "")
    pieces, cursor = [], 0
    for match in KEY_RE.finditer(text):
        key = match.group(0)
        if key == self_key:
            continue  # a ticket linking to itself is noise
        base = bases.get(key.rsplit("-", 1)[0])
        if base is None:
            if skipped is not None:
                skipped.add(key)
            continue  # not a project on this site — a link here would 404
        if match.start() > cursor:
            pieces.append({**node, "text": text[cursor:match.start()]})
        pieces.append({**node, "text": key,
                       "marks": link_marks(node.get("marks"), f"{base}/browse/{key}")})
        cursor = match.end()
    if not pieces:
        return [node]
    if cursor < len(text):
        pieces.append({**node, "text": text[cursor:]})
    return [p for p in pieces if p.get("text")]


def linkify(node, bases: dict[str, str], self_key: str | None = None,
            skipped: set[str] | None = None):
    """Attach link marks throughout. Code blocks are skipped — marks are illegal
    inside them and Jira rejects the whole document if any appear."""
    if isinstance(node, list):
        out = []
        for child in node:
            if isinstance(child, dict) and child.get("type") == "text":
                out.extend(linkify_text_node(child, bases, self_key, skipped))
            else:
                out.append(linkify(child, bases, self_key, skipped))
        return out
    if isinstance(node, dict):
        if node.get("type") == "codeBlock":
            return node
        if node.get("content") is not None:
            return {**node, "content": linkify(node["content"], bases, self_key, skipped)}
    return node


# --------------------------------------------------------------------------- chunking


def heading(title: str, level: int = 2) -> dict:
    return {"type": "heading", "attrs": {"level": level},
            "content": [{"type": "text", "text": title}]}


def split_block(block: dict, budget: int) -> list:
    """Split one over-budget block at its own internal boundaries."""
    btype = block.get("type")
    if btype in ("bulletList", "orderedList"):
        out, cur, size = [], [], 0
        for item in block.get("content") or []:
            ilen = text_len([item])
            if cur and size + ilen > budget:
                out.append({**block, "content": cur})
                cur, size = [], 0
            cur.append(item)
            size += ilen
        if cur:
            out.append({**block, "content": cur})
        return out
    if btype in ("codeBlock", "paragraph"):
        text = "".join(n.get("text", "") for n in block.get("content") or [])
        out, cur, size = [], [], 0
        for line in text.split("\n"):
            if cur and size + len(line) + 1 > budget:
                out.append({**block, "content": [{"type": "text", "text": "\n".join(cur)}]})
                cur, size = [], 0
            cur.append(line)
            size += len(line) + 1
        if cur:
            out.append({**block, "content": [{"type": "text", "text": "\n".join(cur)}]})
        return out
    return [block]  # unsplittable (e.g. a table) — may still exceed


def chunk_blocks(blocks: list, budget: int) -> list:
    expanded = []
    for block in blocks:
        expanded.extend(split_block(block, budget) if text_len([block]) > budget else [block])
    chunks, cur, size = [], [], 0
    for block in expanded:
        blen = text_len([block])
        if cur and size + blen > budget:
            chunks.append(cur)
            cur, size = [], 0
        cur.append(block)
        size += blen
    if cur:
        chunks.append(cur)
    return chunks


# ---------------------------------------------------------------------------- output


def write_adf(content: list, label: str) -> str:
    fd, path = tempfile.mkstemp(prefix=f"{label}-", suffix=".adf.json")
    with os.fdopen(fd, "w") as fh:
        json.dump({"type": "doc", "version": 1, "content": content}, fh, indent=1)
    return path


def write_json(payload: dict, label: str) -> str:
    fd, path = tempfile.mkstemp(prefix=f"{label}-", suffix=".json")
    with os.fdopen(fd, "w") as fh:
        json.dump(payload, fh, indent=1)
    return path


def inline(nodes: list) -> str:
    return "".join(n.get("text", "") for n in nodes if n.get("type") == "text")


def preview(nodes: list, cap: int = 1200) -> str:
    lines = []
    for node in nodes:
        ntype = node.get("type")
        if ntype == "rule":
            lines.append("-" * 40)
        elif ntype == "heading":
            lines.append("\n" + "#" * node.get("attrs", {}).get("level", 1) + " "
                         + inline(node.get("content") or []))
        elif ntype in ("bulletList", "orderedList"):
            for i, item in enumerate(node.get("content") or [], 1):
                bullet = "-" if ntype == "bulletList" else f"{i}."
                lines.append(f"  {bullet} " + " ".join(
                    inline(c.get("content") or []) for c in item.get("content") or []))
        elif ntype == "codeBlock":
            lines.append("```\n" + inline(node.get("content") or []) + "\n```")
        elif ntype == "table":
            lines.append(f"[table: {len(node.get('content') or [])} rows]")
        else:
            lines.append(inline(node.get("content") or []))
    text = "\n".join(lines)
    return text if len(text) <= cap else text[:cap] + "\n… [preview truncated]"


def _count_new(before: list, after: list) -> int:
    def links(nodes):
        found = 0
        for node in nodes:
            if node.get("type") == "text" and any(
                    m.get("type") == "link" for m in node.get("marks") or []):
                found += 1
            if node.get("content"):
                found += links(node["content"])
        return found
    return links(after) - links(before)


def comment_body(content: list, label: str | None) -> list:
    """The ADF a comment is posted as: `content`, under a `label` heading if given."""
    return prune(([heading(label)] + list(content)) if label else list(content))


def post_comment(key: str, content: list, label: str | None) -> tuple[bool, str]:
    path = write_adf(comment_body(content, label), f"{key}-comment")
    try:
        return acli("jira", "workitem", "comment", "create", "--key", key, "--body-file", path)
    finally:
        os.unlink(path)


# ------------------------------------------------------------------- confirming


def overlap_with(expected: list, got: list) -> float:
    """How much of `expected` is present in `got`, 0.0-1.0."""
    want = shingles(all_text(expected))
    return (len(want & shingles(all_text(got))) / len(want)) if want else 0.0


def comment_list(key: str) -> list[tuple[str, dict | str]] | None:
    """(id, body) of every comment on KEY, oldest first; None if unreadable.

    The body is the real ADF dict when it can be had: `view --fields comment`
    returns each comment's document, the only read that shows what was stored.
    `comment list --json` flattens bodies to text AND drops whole nodes — a bullet
    list vanishes from it (seen 2026-09-28 on AFK-359) — so it is only the
    fallback, used when the embedded page does not hold every comment. Its bodies
    come back as str, which confirm_comments treats as a weaker, text-only read.
    """
    fields, _ = fetch_fields(key, "comment")
    page = (fields or {}).get("comment")
    rows = page.get("comments") if isinstance(page, dict) else None
    if isinstance(rows, list) and page.get("total") == len(rows) \
            and all(isinstance(r, dict) and r.get("id") is not None for r in rows):
        return [(str(r["id"]), r.get("body")) for r in rows]
    data, _ = acli_json("jira", "workitem", "comment", "list", "--key", key,
                        "--json", "--paginate")
    rows = data.get("comments") if isinstance(data, dict) else data
    if not isinstance(rows, list):
        return None
    found = []
    for row in rows:
        if not isinstance(row, dict) or row.get("id") is None:
            return None
        found.append((str(row["id"]), row.get("body") if isinstance(row.get("body"), str) else ""))
    return found


# Markup that survives only when a body was stored as characters rather than ADF.
MARKUP_TELLS = {"##": re.compile(r"##"), "**": re.compile(r"\*\*"),
                "```": re.compile(r"```"), "{{": re.compile(r"\{\{"),
                "h1.-h6.": re.compile(r"(?<![\w.])h[1-6]\. ")}


def literal_markup(sent: str, got: str) -> list[str]:
    """Markup present in the read-back that the sent text does not itself contain."""
    return [name for name, pattern in MARKUP_TELLS.items()
            if len(pattern.findall(got)) > len(pattern.findall(sent))]


def words(text: str) -> str:
    return re.sub(r"\W+", "", text).casefold()


def same_text(sent: str, got: str) -> bool:
    """Is `got` the text of `sent`, allowing for how Jira re-spaces it?"""
    if words(sent) == words(got):
        return True
    want = shingles(sent)
    return bool(want) and len(want & shingles(got)) / len(want) >= 0.9


def tokens(text: str) -> list[str]:
    return re.findall(r"\w+", text.casefold())


def flattened_from(sent: str, got: str) -> bool:
    """Could `got` be acli's flattening of `sent`?

    Flattening drops whole nodes but keeps the order of what is left, so `got` must be
    `sent`'s words in order with some left out — and enough of them that a short
    unrelated comment ("ok", "lgtm") cannot pass for it by appearing somewhere inside.
    """
    have, want = tokens(got), tokens(sent)
    if not have or len(have) < min(8, (len(want) + 1) // 2):
        return False
    rest = iter(want)
    return all(word in rest for word in have)   # a subsequence, in order


def spaced_text(nodes: list) -> str:
    """Like all_text, but with a space between blocks — the way acli flattens a body.

    all_text glues a heading onto the paragraph after it ("Shipped" + "A" reads as
    "ShippedA"), which is harmless when both sides are compared without spaces but
    makes a word-by-word comparison with acli's flattening fail.
    """
    parts = []
    for node in nodes:
        if node.get("type") == "text":
            parts.append(node.get("text", ""))
        elif node.get("content"):
            parts.append(f" {spaced_text(node['content'])} ")
    return "".join(parts)


def body_text(body) -> str:
    return spaced_text(body.get("content") or []) if isinstance(body, dict) else (body or "")


def confirm_comments(key: str, before: list[tuple[str, dict | str]], sent: list[list],
                     context: str = "") -> tuple[str, bool]:
    """Prove every body in `sent` is now a NEW comment on KEY, as ADF. Dies if not.

    A count is not enough: it goes up just the same when someone else comments
    during the run, and it cannot see a comment stored as literal characters. So
    each sent body must match, by its text, a comment that was not there before,
    and that comment must not read back with markup the sent text did not have.

    Returns (read-back line, whether only the text-only fallback was available).
    """
    after = comment_list(key)
    if after is None:
        die(f"{context}{key}: posted {len(sent)} comment(s) but could not read the "
            f"comments back to confirm — check the ticket by hand", EXIT_NOT_LANDED)
    seen = {cid for cid, _ in before}
    new = [(cid, body) for cid, body in after if cid not in seen]
    flat = any(not isinstance(body, dict) for _, body in new)
    for i, nodes in enumerate(sent, 1):
        want = spaced_text(nodes)
        hit = next((row for row in new if same_text(want, body_text(row[1]))
                    or (flat and flattened_from(want, body_text(row[1])))), None)
        if hit is None:
            die(f"{context}{key}: comment {i}/{len(sent)} is not among the {len(new)} new "
                f"comment(s) on the ticket — it did not land as sent", EXIT_NOT_LANDED)
        new.remove(hit)
        tells = literal_markup(want, body_text(hit[1]))
        if tells:
            die(f"{context}{key}: comment {i}/{len(sent)} reads back with literal markup "
                f"({', '.join(tells)}) — stored as characters, not ADF", EXIT_NOT_LANDED)
    how = ("text only — the ticket has more comments than one read returns, and acli's "
           "comment list drops lists and other nodes") if flat else "ADF"
    return (f"readback: {len(sent)} new comment(s) match what was sent ({how}), "
            f"no literal markup"), flat


def confirm_description(key: str, expected: list) -> str:
    """Re-read the description and prove what was sent is there. Dies if it is not.

    A write that acli accepted is not a write that landed: the wrong site, a
    rejected document or a silently truncated field all leave the old text in
    place. Reading it back is one extra call and it is what makes the OK verdict
    worth believing.
    """
    return match_or_die(key, expected, fetch_description(key))


def match_or_die(key: str, expected: list, got: list) -> str:
    """Is `got` (read back from the ticket) what was sent? Dies if it is not."""
    if not got:
        die(f"{key}: the description reads back EMPTY after the write — nothing landed",
            EXIT_NOT_LANDED)
    if squash(all_text(got)) == squash(all_text(expected)):
        return "readback: exact match"
    seen = overlap_with(expected, got)
    if seen < 0.9:
        die(f"{key}: the description reads back only {seen:.0%} of what was sent — "
            f"the write did not land as expected; check the ticket", EXIT_NOT_LANDED)
    return f"readback: {seen:.0%} of the sent text present (Jira normalized the rest)"




def subset(sent, got) -> bool:
    """Does `got` hold everything in `sent`? Jira adds ids and urls to what it echoes."""
    if isinstance(sent, dict):
        return isinstance(got, dict) and all(subset(v, got.get(k)) for k, v in sent.items())
    if isinstance(sent, list):
        return isinstance(got, list) and len(sent) == len(got) \
            and all(subset(a, b) for a, b in zip(sent, got))
    return sent == got


def person_matches(sent: str, got) -> bool | None:
    """Is user field `got` the person `sent` named (email or account id)?

    None when it cannot be told: a user who hides their email reads back with only an
    account id, and an email cannot be compared with that.
    """
    if not isinstance(got, dict):
        return False
    if sent in (got.get("accountId"), got.get("emailAddress")):
        return True
    return None if not got.get("emailAddress") else False


def confirm_fields(key: str, payload: dict, fields: dict) -> tuple[list[str], list[str]]:
    """Every payload field besides summary/description, read back. Dies on a mismatch.

    Returns (proven, unconfirmed): field names read back as sent, and field names
    that were sent but could not be checked either way.
    """
    proven, unconfirmed = ["type"], []
    kind = (fields.get("issuetype") or {}).get("name")
    if not isinstance(kind, str) or kind.casefold() != payload["type"].casefold():
        die(f"{key}: reads back as type {kind!r}, not {payload['type']!r}", EXIT_NOT_LANDED)
    if "labels" in payload:
        got = fields.get("labels")
        missing = sorted(set(payload["labels"]) - set(got if isinstance(got, list) else []))
        if missing:
            die(f"{key}: reads back WITHOUT label(s) {', '.join(missing)} — got {got!r}",
                EXIT_NOT_LANDED)
        proven.append("labels")
    if "parentIssueId" in payload:
        got = (fields.get("parent") or {}).get("key")
        if got != payload["parentIssueId"]:
            die(f"{key}: reads back with parent {got!r}, not {payload['parentIssueId']} — "
                f"it is not filed where it was asked", EXIT_NOT_LANDED)
        proven.append("parent")
    for field in ("assignee", "reporter"):
        if field not in payload:
            continue
        match = person_matches(payload[field], fields.get(field))
        if match is False:
            die(f"{key}: reads back with {field} {fields.get(field)!r}, not "
                f"{payload[field]!r}", EXIT_NOT_LANDED)
        (proven if match else unconfirmed).append(field)
    for field, value in (payload.get("additionalAttributes") or {}).items():
        if not subset(value, fields.get(field)):
            die(f"{key}: reads back with {field} = {fields.get(field)!r}, not {value!r}",
                EXIT_NOT_LANDED)
        proven.append(field)
    known = {"projectKey", "type", "summary", "description", "labels", "parentIssueId",
             "assignee", "reporter", "additionalAttributes"}
    unconfirmed += sorted(set(payload) - known)
    return proven, unconfirmed


def read_back_fields(payload: dict) -> str:
    """The Jira field names to name on `view --fields` for this create payload."""
    names = ["summary", "description", "issuetype"]
    names += ["labels"] if "labels" in payload else []
    names += ["parent"] if "parentIssueId" in payload else []
    names += [f for f in ("assignee", "reporter") if f in payload]
    names += list(payload.get("additionalAttributes") or {})
    return ",".join(names)


def confirm_created(key: str, payload: dict, expected: list
                    ) -> tuple[str, list[str], list[str]]:
    """Prove the new work item holds what was asked for. Dies if it does not.

    The other subcommands confirm a write against a ticket that already existed;
    create has no before-state, so this is the whole check. A key coming back is
    not evidence: acli will happily file an item whose description was stored as
    plain text (a string, not an ADF dict — every `##` then renders as
    characters), or truncated, or dropped. Every field sent is read back by name,
    because `view --json` without --fields returns five fields and reports
    everything else as null.

    Returns (description read-back, proven field names, unconfirmed field names).
    """
    summary = payload["summary"]
    fields, out = fetch_fields(key, read_back_fields(payload))
    if fields is None:
        die(f"{key}: created, but reading it back failed — check it by hand:\n{out}",
            EXIT_NOT_LANDED)
    got = fields.get("summary")
    if not isinstance(got, str) or squash(got) != squash(summary):
        die(f"{key}: reads back with summary {got!r}, not {summary!r} — the item that "
            f"was created is not the one asked for", EXIT_NOT_LANDED)
    desc = fields.get("description")
    if isinstance(desc, str):
        die(f"{key}: the description is stored as a STRING, not ADF — the markup will "
            f"render as literal characters", EXIT_NOT_LANDED)
    if not isinstance(desc, dict):
        die(f"{key}: exists with the right summary but has NO description — the field "
            f"is empty", EXIT_NOT_LANDED)
    readback = match_or_die(key, expected, desc.get("content") or [])
    proven, unconfirmed = confirm_fields(key, payload, fields)
    return readback, ["summary", "description"] + proven, unconfirmed


# ------------------------------------------------------------ creating a work item


def normalize_project(raw: str) -> str:
    """'proj' -> 'PROJ'. A project code, not a key — there is no number yet."""
    raw = raw.strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", raw):
        die(f"not a project key: {raw!r} (expected PROJ)")
    return raw.upper()


def summary_id(text: str) -> str:
    """The normalized form two summaries are compared by: case and spacing ignored."""
    return re.sub(r"\s+", " ", text).strip().casefold()


def open_items(project: str) -> list[tuple[str, str]] | None:
    """(key, summary) for every unresolved work item in PROJECT, or None if unread.

    Listed in full and compared here rather than asked about with `summary ~ "..."`:
    a JQL text match would need the summary escaped into a query language whose text
    search treats + - & | ! ( ) { } [ ] ^ " ~ * ? : \ as operators, and it matches
    on indexed words rather than on the string anyway. --paginate, or the 31st open
    item is invisible and a duplicate slips through.
    """
    data, _ = acli_json("jira", "workitem", "search", "--jql",
                        f"project = {project} AND statusCategory != Done",
                        "--fields", "key,summary", "--json", "--paginate")
    if not isinstance(data, list):
        return None
    rows = []
    for row in data:
        if not isinstance(row, dict):
            return None
        key, summary = row.get("key"), (row.get("fields") or {}).get("summary")
        if isinstance(key, str) and isinstance(summary, str):
            rows.append((key, summary))
    return rows


def created_key(out: str, project: str) -> str | None:
    """The key of the item acli just created, read out of its own output."""
    shape = re.compile(rf"\b{re.escape(project)}-\d+\b")
    for doc in json_docs(out):
        for item in (doc if isinstance(doc, list) else [doc]):
            if isinstance(item, dict) and isinstance(item.get("key"), str) \
                    and shape.fullmatch(item["key"]):
                return item["key"]
    found = {m.group(0) for m in shape.finditer(out)}
    return found.pop() if len(found) == 1 else None


def key_by_summary(project: str, summary: str) -> str | None:
    """The one open item in PROJECT with this summary — the fallback for finding the
    key when acli's create output did not name it. Ambiguous means None: guessing
    which of two identical summaries is the new one would confirm the wrong ticket."""
    same = [key for key, text in (open_items(project) or [])
            if summary_id(text) == summary_id(summary)]
    return same[0] if len(same) == 1 else None


def parent_ref(raw: str) -> str:
    """What acli's `parentIssueId` actually wants: the KEY, not an id.

    The field is named parentIssueId and `create --generate-json` documents it as
    "Parent work item Id" — and the numeric id is rejected outright with "Please
    select valid parent issue.", which names neither the field nor the reason.
    Only the key works. Verified 2026-09-19 filing a Subtask under AFK-345.

    Reading the parent back first also proves it exists on this site before
    anything is filed under it.
    """
    return must_exist(normalize_key(raw), "--parent")


def must_exist(key: str, flag: str) -> str:
    """KEY, once it has been read off this site. Dies if it cannot be."""
    # No --fields: `--fields key` is not a narrower read of the view document, it
    # makes acli print a bare `null` for the whole thing.
    data, out = acli_json("jira", "workitem", "view", key, "--json")
    if not isinstance(data, dict) or not data.get("id"):
        die(f"{flag} {key}: could not read it back — wrong site, or no such work "
            f"item:\n{out}")
    return key


# ------------------------------------------------------ Blocks and Relates links

BLOCKS = "Blocks"
RELATES = "Relates"


def key_list(raw: str | None) -> list[str]:
    """'proj-1, PROJ-2 proj-1' -> ['PROJ-1', 'PROJ-2'] — normalized, in order, once each."""
    keys: list[str] = []
    for entry in re.split(r"[,\s]+", raw or ""):
        if entry and normalize_key(entry) not in keys:
            keys.append(normalize_key(entry))
    return keys


def dependencies(args, self_key: str | None) -> tuple[list[str], list[str], list[str]]:
    """(--blocks, --blocked-by, --relates-to keys), refusing the combinations that make
    no sense.

    `self_key` is None on create: the item has no key yet, so it cannot be named.
    """
    blocks, blocked_by = key_list(args.blocks), key_list(args.blocked_by)
    relates = key_list(args.relates_to)
    both = sorted(set(blocks) & set(blocked_by))
    if both:
        die(f"{', '.join(both)}: named in both --blocks and --blocked-by — that is a cycle")
    if self_key and self_key in blocks + blocked_by:
        die(f"{self_key}: a work item cannot block itself")
    if self_key and self_key in relates:
        die(f"{self_key}: a work item cannot relate to itself")
    return blocks, blocked_by, relates


def require_link_targets(blocks: list[str], blocked_by: list[str], relates: list[str]) -> None:
    """Read every target off this site before anything is written. Dies on the first
    that cannot be read, naming the flag it came from."""
    for flag, keys in (("--blocks", blocks), ("--blocked-by", blocked_by),
                       ("--relates-to", relates)):
        for other in keys:
            must_exist(other, flag)


def blocks_pairs(key: str, blocks: list[str], blocked_by: list[str]) -> list[tuple[str, str]]:
    """(blocker, blocked) for every link asked for."""
    return [(key, other) for other in blocks] + [(other, key) for other in blocked_by]


def describe(pairs) -> str:
    return ", ".join(f"{blocker} blocks {blocked}" for blocker, blocked in pairs)


def describe_relates(key: str, others: list[str]) -> str:
    return ", ".join(f"{key} relates to {other}" for other in others)


def blocks_links(key: str) -> set[tuple[str, str]] | None:
    """Every `Blocks` link on KEY as (blocker, blocked), or None if it could not be read."""
    return typed_links(key, BLOCKS)


def related_keys(key: str) -> set[str] | None:
    """Every item KEY has a `Relates` link with, or None if its links could not be read.

    Relates has no direction worth keeping: "relates to" both ways, so a link made
    from the other item is the same link.
    """
    pairs = typed_links(key, RELATES)
    return None if pairs is None else {b if a == key else a for a, b in pairs}


def typed_links(key: str, kind: str) -> set[tuple[str, str]] | None:
    """Every `kind` link on KEY as (outward side, inward side), or None if unreadable.

    Read off `view --fields issuelinks`, the one read that shows direction:
    `link list` blanks the outward key and labels both directions "Blocks", and
    `view --json` without --fields omits links entirely. On KEY, a link with an
    outwardIssue means KEY is its outward side (for Blocks: KEY blocks it); one with
    an inwardIssue means the other item is (it blocks KEY).
    """
    fields, _ = fetch_fields(key, "issuelinks")
    if fields is None:
        return None
    links = fields.get("issuelinks")
    if links is None:
        return set()
    if not isinstance(links, list):
        return None
    found = set()
    for link in links:
        if not isinstance(link, dict) or (link.get("type") or {}).get("name") != kind:
            continue
        outward, inward = link.get("outwardIssue"), link.get("inwardIssue")
        if isinstance(outward, dict) and isinstance(outward.get("key"), str):
            found.add((key, outward["key"]))
        if isinstance(inward, dict) and isinstance(inward.get("key"), str):
            found.add((inward["key"], key))
    return found


def add_blocks_links(key: str, pairs: list[tuple[str, str]], context: str = "",
                     have: set[tuple[str, str]] | None = None) -> str:
    """Create each missing link, then prove all of them from KEY's side. Dies if not.

    `acli jira workitem link create --out X --in Y --type Blocks` stores "Y blocks
    X": --in names the BLOCKER. That is the reverse of how the flags read, an
    earlier version of the skill had it backwards, and acli's own echo has been
    seen backwards too — so the direction is read back, never trusted.
    `context` is prefixed to a failure, so a create can say its item already exists;
    `have` is KEY's links when the caller has just read them.
    """
    have = blocks_links(key) if have is None else have
    if have is None:
        die(f"{context}{key}: could not read its links to check them", EXIT_NOT_LANDED)
    for blocker, blocked in pairs:
        if (blocker, blocked) in have:
            print(f"already linked: {blocker} blocks {blocked}")
            continue
        ok, out = acli("jira", "workitem", "link", "create", "--out", blocked,
                       "--in", blocker, "--type", BLOCKS, "--yes")
        if not ok:
            die(f"{context}link '{blocker} blocks {blocked}' failed: {out}")
        print(f"linked: {blocker} blocks {blocked}")

    got = blocks_links(key)
    if got is None:
        die(f"{context}{key}: links written but could not be read back — check them by "
            f"hand: {ACLI} jira workitem view {key} --json --fields issuelinks",
            EXIT_NOT_LANDED)
    missing = [pair for pair in pairs if pair not in got]
    if missing:
        backwards = [pair for pair in missing if (pair[1], pair[0]) in got]
        if backwards:
            die(f"{context}{key}: stored BACKWARDS — {describe((b, a) for a, b in backwards)} "
                f"instead of {describe(backwards)}. Delete those links and recreate them",
                EXIT_NOT_LANDED)
        die(f"{context}{key}: does not read back {describe(missing)}", EXIT_NOT_LANDED)
    return f"links: {len(pairs)} Blocks link(s) read back the right way round"


def add_relates_links(key: str, others: list[str], context: str = "",
                      have: set[str] | None = None) -> str:
    """Create each missing `Relates` link, then prove all of them from KEY's side.

    Direction is irrelevant here — acli's `--in`/`--out` only swap which side reads
    "relates to" — so only presence is checked. `context` and `have` as for
    add_blocks_links.
    """
    have = related_keys(key) if have is None else have
    if have is None:
        die(f"{context}{key}: could not read its links to check them", EXIT_NOT_LANDED)
    for other in others:
        if other in have:
            print(f"already linked: {key} relates to {other}")
            continue
        ok, out = acli("jira", "workitem", "link", "create", "--out", other,
                       "--in", key, "--type", RELATES, "--yes")
        if not ok:
            die(f"{context}link '{key} relates to {other}' failed: {out}")
        print(f"linked: {key} relates to {other}")

    got = related_keys(key)
    if got is None:
        die(f"{context}{key}: links written but could not be read back — check them by "
            f"hand: {ACLI} jira workitem view {key} --json --fields issuelinks",
            EXIT_NOT_LANDED)
    missing = [other for other in others if other not in got]
    if missing:
        die(f"{context}{key}: does not read back {describe_relates(key, missing)}",
            EXIT_NOT_LANDED)
    return f"links: {len(others)} Relates link(s) read back"


# Fields this subcommand owns. --from-json may add anything else, but silently
# losing the summary or description it was given is the failure this script exists
# to prevent, so a collision is refused rather than resolved.
OWNED_FIELDS = {"projectKey": "the PROJECT argument", "type": "--type",
                "summary": "--summary", "description": "the FILE argument"}


def extra_fields(path: str | None, args) -> dict:
    """The --from-json hatch: fields acli exposes no flag for, merged into the payload.

    `additionalAttributes` (priority, custom fields) is reachable nowhere else —
    `edit --from-json` rejects it outright — so a create wrapper without this hatch
    sends people back to bare `acli` and loses the read-back with it.
    """
    if not path:
        return {}
    if not os.path.isfile(path):
        die(f"--from-json: file not found: {path}")
    try:
        with open(path, encoding="utf-8") as fh:
            extra = json.load(fh)
    except ValueError as exc:
        die(f"--from-json: {path} is not valid JSON: {exc}")
    if not isinstance(extra, dict):
        die(f"--from-json: {path} must hold a JSON object "
            f"(see '{ACLI} jira workitem create --generate-json')")
    for field, owner in OWNED_FIELDS.items():
        if field in extra:
            die(f"--from-json: {field!r} is set by {owner}, not by {path}")
    if "labels" in extra and args.labels:
        die(f"--from-json: {path} sets 'labels' and --labels was given too — use one")
    if "parentIssueId" in extra and args.parent:
        die(f"--from-json: {path} sets 'parentIssueId' and --parent was given too — use one")
    return extra


# ------------------------------------------------------------------------ subcommands


def shingles(text: str, k: int = 4) -> set:
    words = re.findall(r"\w+", text.lower())
    if len(words) < k:
        return {tuple(words)} if words else set()
    return {tuple(words[i:i + k]) for i in range(len(words) - k + 1)}


def cmd_create(args) -> None:
    if args.label_singular is not None:
        die("--label: the flag is --labels (plural, comma-separated). acli's own `edit` "
            "accepts --label as an 'unknown flag' and still exits 0, which is how a "
            "label silently never gets set — so this refuses it instead of guessing.")

    project = normalize_project(args.project)
    blocks, blocked_by, relates = dependencies(args, None)
    content = prune(md_to_adf(args.file))
    skipped: set[str] = set()
    if not args.no_link:
        # No self-key to suppress: the item does not exist yet. The project is
        # named anyway so its own keys link even under an explicit --projects.
        content = linkify(content, link_bases(args, f"{project}-0"), None, skipped)
    report_skipped(skipped)

    tlen, jlen = text_len(content), json_size(content)
    fits = tlen <= TEXT_LIMIT and jlen <= JSON_LIMIT
    print(f"{project}: {args.type} — {args.summary}")
    print(f"{project}: {tlen} rendered chars (limit ~{TEXT_LIMIT}), "
          f"{jlen} bytes of ADF (limit {JSON_LIMIT}) -> fits={fits}")

    if not duplicate_check(args, project):
        return

    payload = {"projectKey": project, "type": args.type, "summary": args.summary,
               "description": {"type": "doc", "version": 1, "content": content}}
    labels = [label for label in re.split(r"[,\s]+", args.labels or "") if label]
    if labels:
        payload["labels"] = labels
        print(f"labels: {', '.join(labels)}")
    if args.parent:
        payload["parentIssueId"] = parent_ref(args.parent)
        print(f"parent: {payload['parentIssueId']}")
    extra = extra_fields(args.from_json, args)
    if extra:
        payload.update(extra)
        print(f"from {args.from_json}: {', '.join(sorted(extra))}")
    require_link_targets(blocks, blocked_by, relates)
    if blocks or blocked_by or relates:
        print("links: " + ", ".join(filter(None, (
            describe(blocks_pairs('<new>', blocks, blocked_by)),
            describe_relates('<new>', relates)))))

    path = write_json(payload, f"{project}-create")
    print(f"payload: {path}\n---- preview ----\n{preview(content)}\n---- end ----")

    if not fits:
        print(f"\nTOO LARGE for one description field. File it with a shorter description "
              f"and post this as comments:\n"
              f"  {sys.argv[0]} comment <NEW-KEY> {args.file} --label Spec --apply")
        verdict("REFUSED" if args.apply else "DRY-RUN",
                f"{project}: {tlen} chars / {jlen} bytes does not fit a description")
        sys.exit(EXIT_TOO_LARGE if args.apply else 0)

    if not args.apply:
        verdict("DRY-RUN", f"{project}: nothing created — re-run with --apply")
        return

    ok, out = acli("jira", "workitem", "create", "--from-json", path)
    os.unlink(path)
    if not ok:
        die(f"create failed: {out}")

    # acli names the new key in its output; if a future version stops, the item is
    # still findable by the summary nothing else in the project is allowed to share.
    key = created_key(out, project) or key_by_summary(project, args.summary)
    if key is None:
        die(f"{project}: acli reported success but no new key could be found, in its "
            f"output or in the project — an item MAY have been created; check "
            f"{project} by hand before re-running:\n{out}", EXIT_NOT_LANDED)
    readback, proven, unconfirmed = confirm_created(key, payload, content)
    print(readback)
    print(f"{site_url()}/browse/{key}")
    pairs = blocks_pairs(key, blocks, blocked_by)
    # The item exists from here on: a failure must say so, and how to finish, or
    # the obvious re-run of create files a second ticket.
    finish = " ".join(f"--{flag} {','.join(keys)}" for flag, keys
                      in (("blocks", blocks), ("blocked-by", blocked_by),
                          ("relates-to", relates)) if keys)
    unfinished = (f"{key} WAS CREATED, but its links are not all in place "
                  f"(finish with: link {key} {finish} --apply): ")
    if pairs:
        print(add_blocks_links(key, pairs, unfinished))
        proven.append(f"{len(pairs)} Blocks link(s)")
    if relates:
        print(add_relates_links(key, relates, unfinished))
        proven.append(f"{len(relates)} Relates link(s)")
    unread = f"; NOT read back: {', '.join(unconfirmed)}" if unconfirmed else ""
    verdict("OK", f"{key}: created in {project} ({tlen} chars of description), read back: "
                  f"{', '.join(proven)}{unread}")


def duplicate_check(args, project: str) -> bool:
    """Is it safe to file this? Prints and posts the verdict itself when it is not.

    create is the one subcommand that is not idempotent: re-run after a partial
    failure and a SECOND ticket is filed, with nothing anywhere to say so.
    `description` already refuses rather than clobber (EXIT_ALREADY_FILLED); this is
    the analogue for filing.

    The rule: refuse when an unresolved item in the same project has the same
    summary, ignoring case and spacing. What it deliberately does NOT catch —
      * a reworded summary — the same work filed as different words;
      * a duplicate that is already resolved (re-filing the subject of a closed
        ticket is normal, so closed items are not in the way);
      * the same work in a different project;
      * two runs racing each other — the check is not a lock.
    So it is a guard against the re-run, not a guarantee of uniqueness. An
    unreadable project list refuses too: "could not check" must not read as "clear".
    """
    if args.force:
        print(f"--force: not checking whether {project} already has this summary")
        return True
    rows = open_items(project)
    if rows is None:
        print(f"could not read the open work items in {project}, so a duplicate cannot "
              f"be ruled out. Re-run with --force to file anyway.")
        verdict("REFUSED" if args.apply else "DRY-RUN",
                f"{project}: could not check for an existing item with this summary — "
                f"add --force")
        sys.exit(EXIT_DUPLICATE if args.apply else 0)
    same = [key for key, text in rows if summary_id(text) == summary_id(args.summary)]
    if same:
        print(f"ALREADY OPEN with this summary: {', '.join(same)}")
        print("Check it; re-run with --force if this really is a separate item.")
        verdict("REFUSED" if args.apply else "DRY-RUN",
                f"{project}: {', '.join(same)} is already open with this summary — "
                f"add --force")
        sys.exit(EXIT_DUPLICATE if args.apply else 0)
    print(f"no open work item in {project} has this summary ({len(rows)} checked)")
    return True


def cmd_description(args) -> None:
    key = normalize_key(args.key)
    content = md_to_adf(args.file)
    if args.heading:
        content = [heading(args.heading)] + content
    content = prune(content)
    skipped: set[str] = set()
    if not args.no_link:
        content = linkify(content, link_bases(args, key), key, skipped)
    report_skipped(skipped)

    tlen, jlen = text_len(content), json_size(content)
    fits = tlen <= TEXT_LIMIT and jlen <= JSON_LIMIT
    existing = fetch_description(key)

    print(f"{key}: {tlen} rendered chars (limit ~{TEXT_LIMIT}), "
          f"{jlen} bytes of ADF (limit {JSON_LIMIT}) -> fits={fits}")

    if existing and squash(all_text(existing)) == squash(all_text(content)):
        verdict("NOTHING", f"{key}: the description already matches "
                           f"{os.path.basename(args.file)}")
        return

    if existing:
        new_sh, old_sh = shingles(all_text(content)), shingles(all_text(existing))
        overlap = len(new_sh & old_sh) / len(new_sh) if new_sh else 0.0
        if overlap >= SIMILAR and not args.force:
            print(f"LOOKS ALREADY FILLED: {overlap:.0%} of this file already appears in the "
                  f"description — probably hand-copied or written by an earlier run.")
            print("Check the ticket; re-run with --force if it really should be replaced "
                  "(the old description is still saved as a comment first).")
            verdict("REFUSED" if args.apply else "DRY-RUN",
                    f"{key}: not overwriting a description that is {overlap:.0%} this file "
                    f"already — add --force")
            sys.exit(EXIT_ALREADY_FILLED if args.apply else 0)
        if overlap >= SIMILAR:
            print(f"--force: overwriting despite {overlap:.0%} overlap")
        print("existing description will be preserved as an 'Original description' comment")
    else:
        print("no existing description")

    path = write_adf(content, f"{key}-description")
    print(f"ADF: {path}\n---- preview ----\n{preview(content)}\n---- end ----")

    if not fits:
        print(f"\nTOO LARGE for one field. Post it as comments instead:\n"
              f"  {sys.argv[0]} comment {key} {args.file} --label Spec --apply")
        verdict("REFUSED" if args.apply else "DRY-RUN",
                f"{key}: {tlen} chars / {jlen} bytes does not fit a description — "
                f"post it as comments")
        sys.exit(EXIT_TOO_LARGE if args.apply else 0)

    if not args.apply:
        verdict("DRY-RUN", f"{key}: description not written — re-run with --apply")
        return

    proven = ["description"]
    if existing:
        before = comment_list(key)
        if before is None:
            die(f"refusing to overwrite: could not read {key}'s comments, so saving the "
                f"old description first could not be proven")
        ok, out = post_comment(key, existing, "Original description")
        if not ok:
            die(f"refusing to overwrite: could not save the old description first: {out}")
        confirm_comments(key, before, [comment_body(existing, "Original description")],
                         "refusing to overwrite: ")
        print("saved old description as a comment, and read it back")
        proven.append("'Original description' backup comment")
    ok, out = acli("jira", "workitem", "edit", "--key", key, "--description-file", path, "--yes")
    os.unlink(path)
    if not ok:
        if "CONTENT_LIMIT_EXCEEDED" in out:
            print(out)
            verdict("FAILED", f"{key}: Jira rejected the description as too large")
            sys.exit(EXIT_TOO_LARGE)
        die(f"edit failed: {out}")
    print(confirm_description(key, content))
    verdict("OK", f"{key}: description written ({tlen} chars), read back: "
                  f"{', '.join(proven)}")


def cmd_comment(args) -> None:
    key = normalize_key(args.key)
    blocks = prune(md_to_adf(args.file))
    skipped: set[str] = set()
    if not args.no_link:
        blocks = linkify(blocks, link_bases(args, key), key, skipped)
    report_skipped(skipped)
    chunks = chunk_blocks(blocks, TEXT_LIMIT)
    total = len(chunks)

    print(f"{key}: {total} comment(s) from {os.path.basename(args.file)}")
    for i, chunk in enumerate(chunks, 1):
        print(f"  [{i}/{total}] ~{text_len(chunk)} chars")
    print(f"---- preview ----\n{preview(chunks[0])}\n---- end ----")

    if not args.apply:
        verdict("DRY-RUN", f"{key}: {total} comment(s) not posted — re-run with --apply")
        return

    # Read first: a post that cannot be proven afterwards is not worth making.
    before = comment_list(key)
    if before is None:
        die(f"{key}: could not read its comments, so a post could not be confirmed — "
            f"nothing posted")
    sent = []
    for i, chunk in enumerate(chunks, 1):
        label = None
        if args.label:
            label = args.label if total == 1 else f"{args.label} ({i}/{total})"
        ok, out = post_comment(key, chunk, label)
        if not ok:
            die(f"comment {i}/{total} failed: {out}")
        sent.append(comment_body(chunk, label))
        print(f"posted {i}/{total}")

    readback, flat = confirm_comments(key, before, sent)
    print(readback)
    what = "the text left in acli's flattened comment list" if flat else "each as ADF"
    verdict("OK", f"{key}: posted {total} comment(s), read back: {what}, no literal markup")


def cmd_linkify(args) -> None:
    key = normalize_key(args.key)
    before = fetch_description(key)
    if not before:
        verdict("NOTHING", f"{key}: no description to linkify")
        return
    skipped: set[str] = set()
    after = linkify(before, link_bases(args, key), key, skipped)
    report_skipped(skipped)
    added = _count_new(before, after)
    if after == before:
        verdict("NOTHING", f"{key}: every ticket key is already linked")
        return
    if json_size(after) > JSON_LIMIT:
        die(f"{key}: linkified description would be {json_size(after)} bytes, over the "
            f"{JSON_LIMIT} cap — shorten the description first")

    print(f"{key}: {added} ticket key(s) would become clickable")
    path = write_adf(after, f"{key}-linkify")
    if not args.apply:
        print(f"ADF: {path}")
        verdict("DRY-RUN", f"{key}: {added} key(s) not linked — re-run with --apply")
        return
    ok, out = acli("jira", "workitem", "edit", "--key", key, "--description-file", path, "--yes")
    os.unlink(path)
    if not ok:
        die(f"edit failed: {out}")
    landed = _count_new(before, fetch_description(key))
    if landed < added:
        die(f"{key}: {landed} of {added} link(s) read back — the write did not land",
            EXIT_NOT_LANDED)
    verdict("OK", f"{key}: {added} key(s) linked, read back: {landed} link mark(s)")


def cmd_link(args) -> None:
    key = must_exist(normalize_key(args.key), "link")
    blocks, blocked_by, relates = dependencies(args, key)
    pairs = blocks_pairs(key, blocks, blocked_by)
    if not pairs and not relates:
        die("link: nothing asked for — pass --blocks, --blocked-by and/or --relates-to")
    require_link_targets(blocks, blocked_by, relates)

    have, already_related = blocks_links(key), related_keys(key)
    if have is None or already_related is None:
        die(f"{key}: could not read its links")
    cycle = [pair for pair in pairs if (pair[1], pair[0]) in have]
    if cycle:
        print(f"ALREADY LINKED THE OTHER WAY: {describe((b, a) for a, b in cycle)}")
        print("Adding the reverse would make a cycle. If the existing link is wrong, "
              "delete it first.")
        verdict("REFUSED" if args.apply else "DRY-RUN",
                f"{key}: {describe(cycle)} would reverse an existing link")
        sys.exit(EXIT_LINK_CYCLE if args.apply else 0)
    todo = [pair for pair in pairs if pair not in have]
    todo_relates = [other for other in relates if other not in already_related]
    asked = ", ".join(filter(None, (describe(pairs), describe_relates(key, relates))))
    if not todo and not todo_relates:
        verdict("NOTHING", f"{key}: already linked — {asked}")
        return
    print(f"{key}: to add — " + ", ".join(filter(None, (
        describe(todo), describe_relates(key, todo_relates)))))
    if not args.apply:
        verdict("DRY-RUN", f"{key}: {len(todo) + len(todo_relates)} link(s) not created — "
                           f"re-run with --apply")
        return
    def added(kind: str, count: int) -> str:
        # A type with nothing to add is still read back; "0 created" reads like a failure.
        return f"{count} {kind} link(s) created" if count else f"{kind} link(s) already there"

    done = []
    if pairs:
        print(add_blocks_links(key, pairs, have=have))
        done.append(f"{added(BLOCKS, len(todo))}, read back with direction: {describe(pairs)}")
    if relates:
        print(add_relates_links(key, relates, have=already_related))
        done.append(f"{added(RELATES, len(todo_relates))}, read back: "
                    f"{describe_relates(key, relates)}")
    verdict("OK", f"{key}: {'; '.join(done)}")


def main() -> None:
    global ACLI
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    # --acli is accepted on BOTH sides of the subcommand. It used to be top-level
    # only, so the form that reads naturally — `comment KEY FILE --acli acli-x` —
    # died with "unrecognized arguments" after the write had already been aimed at
    # the wrong site. The two dests are separate because a subparser's default
    # would otherwise clobber a value given before the subcommand with None.
    site_help = ("acli binary or site-pinned wrapper; may also be given before the "
                 "subcommand, or as $ACLI")
    pinned = argparse.ArgumentParser(add_help=False)
    pinned.add_argument("--acli", dest="acli_post", metavar="ACLI", default=None,
                        help=site_help)
    parser.add_argument("--acli", dest="acli_pre", metavar="ACLI", default=None,
                        help=site_help)
    sub = parser.add_subparsers(dest="cmd", required=True)

    create = sub.add_parser("create", parents=[pinned],
                            help="file a NEW work item with a Markdown description")
    create.add_argument("project", metavar="PROJECT", help="project key, e.g. PROJ")
    create.add_argument("file", help="Markdown file to use as the description")
    create.add_argument("--type", required=True,
                        help="work item type, case sensitive (Taak, Subtask, Bug, …). "
                             "Passed through as given: which types an agent may file is "
                             "the project's call, recorded in its AGENTS.md, not this "
                             "script's")
    create.add_argument("--summary", required=True, help="the work item's summary/title")
    create.add_argument("--labels", metavar="A,B",
                        help="labels, comma-separated (plural, like acli's edit)")
    create.add_argument("--label", dest="label_singular", metavar="L",
                        help="rejected — the flag is --labels")
    create.add_argument("--parent", metavar="KEY",
                        help="parent work item KEY, for a Taak/Subtask")
    create.add_argument("--from-json", metavar="FILE",
                        help="JSON object of extra fields merged into the create payload "
                             "— the only route to additionalAttributes (priority, custom "
                             "fields); see 'acli jira workitem create --generate-json'")
    create.add_argument("--force", action="store_true",
                        help="file it even though an open item has the same summary")
    create.set_defaults(func=cmd_create)

    desc = sub.add_parser("description", parents=[pinned],
                          help="overwrite the description with a Markdown file")
    desc.add_argument("key")
    desc.add_argument("file")
    desc.add_argument("--heading", help="prepend a heading above the content")
    desc.add_argument("--force", action="store_true",
                      help="overwrite even if it looks already filled")
    desc.set_defaults(func=cmd_description)

    comment = sub.add_parser("comment", parents=[pinned],
                             help="post a Markdown file as comment(s)")
    comment.add_argument("key")
    comment.add_argument("file")
    comment.add_argument("--label", help="heading on each comment, e.g. Spec -> 'Spec (1/3)'")
    comment.set_defaults(func=cmd_comment)

    linkify_p = sub.add_parser("linkify", parents=[pinned],
                               help="make ticket keys in the current description clickable")
    linkify_p.add_argument("key")
    linkify_p.set_defaults(func=cmd_linkify)

    dep = sub.add_parser("link", parents=[pinned],
                         help="add Blocks and Relates links to an existing work item")
    dep.add_argument("key")
    dep.add_argument("--apply", action="store_true", help="actually write to Jira")
    dep.set_defaults(func=cmd_link)

    for p in (create, dep):
        p.add_argument("--blocks", metavar="A,B",
                       help="work items this one blocks (they depend on it)")
        p.add_argument("--blocked-by", metavar="A,B",
                       help="work items that block this one (it depends on them)")
        p.add_argument("--relates-to", metavar="A,B",
                       help="work items this one relates to (a Relates link, no direction)")

    for p in (create, desc, comment):
        p.add_argument("--no-link", action="store_true",
                       help="do not turn ticket keys into links")
    for p in (create, desc, comment, linkify_p):
        p.add_argument("--projects", metavar="PROJ[,OTHER=host]",
                       help="link only these projects (default: every project visible on "
                            "the authenticated site). PROJ links at this site; PROJ=host "
                            "links at another site, e.g. OTHER=other.atlassian.net")
        p.add_argument("--apply", action="store_true", help="actually write to Jira")

    args = parser.parse_args()
    ACLI = resolve_acli(args.acli_post or args.acli_pre)
    auth_site()   # fail now, loudly, rather than mid-write — and name the site
    try:
        args.func(args)
    except SystemExit:
        raise
    except Exception as exc:   # an unhandled traceback must still end in a verdict
        die(f"unexpected {type(exc).__name__}: {exc}")
    if not _VERDICT:
        die("internal: the command ended without a verdict line")


if __name__ == "__main__":
    main()
