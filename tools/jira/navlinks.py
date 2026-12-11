#!/usr/bin/env python3
"""Make one freshly-created COMP ticket navigable.

Two edits, both idempotent:

1. Every ``COMP-nnn`` mentioned in the description becomes a clickable link.
   Plain text does *not* auto-link in ADF (Jira Cloud's storage format), so the
   references agents write are dead text until a link mark is attached.
2. A sub-ticket that came out of a story — directly, or by way of a wayfinder
   map — opens with ``This is part of story COMP-nnn 'story title'``.

Single-ticket only, by design: this is a create-time finishing step, called
right after ``acli jira workitem create``, not a project-wide sweep. There is
no bulk fetch/plan/apply/revert any more — a retrospective sweep over existing
tickets already caused one incident (a `with_intro` bug that discarded a
ticket's whole body; see git history) and is exactly the failure mode a
single-ticket tool avoids by construction.

Setting a ticket's **epic** is deliberately absent: ``acli jira workitem edit``
accepts no parent field of any name (probed 2026-08-10), so re-parenting an
existing ticket is out of reach from the CLI. See docs/agents/issue-tracker.md.

Usage:
    navlinks.py COMP-1234              # link + intro, push the edit
    navlinks.py COMP-1234 --dry-run    # print what would change, push nothing
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ACLI = "acli-comp"
SITE = "https://topsectorlogistiek.atlassian.net"
KEY_RE = re.compile(r"\bCOMP-\d+\b")
INTRO_PREFIX = "This is part of story "
INTRO_RE = re.compile(re.escape(INTRO_PREFIX) + r"COMP-\d+ '[^']*'")
# Jira refuses a description whose ADF payload passes this, with CONTENT_LIMIT_EXCEEDED.
ADF_LIMIT = 32768
FIELDS = "key,summary,issuetype,status,parent,description"
MAX_PARENT_HOPS = 10


# ---------------------------------------------------------------- acli plumbing


def run(*args: str) -> str:
    """Run acli, treating a refusal printed on a zero exit code as the failure it is.

    `acli jira workitem edit` reports a rejected payload as `✗ Failure: …` on
    stdout and still exits 0 — so a caller that trusts the exit code records a
    write that never happened.
    """
    proc = subprocess.run([ACLI, *args], capture_output=True, text=True)
    combined = f"{proc.stdout}\n{proc.stderr}"
    refused = next((line for line in combined.splitlines() if line.startswith(("✗", "Failure:"))), None)
    if proc.returncode != 0 or refused:
        detail = refused or proc.stderr.strip() or proc.stdout.strip()
        raise RuntimeError(f"{' '.join(args)}: {detail}")
    return proc.stdout


def fetch_one(key: str) -> dict | None:
    try:
        raw = json.loads(run("jira", "workitem", "view", key, "--json", "--fields", FIELDS))
    except RuntimeError:
        return None
    fields = raw.get("fields") or {}
    parent = fields.get("parent")
    return {
        "key": raw["key"],
        "summary": fields.get("summary") or "",
        "type": (fields.get("issuetype") or {}).get("name"),
        "parent": parent["key"] if parent else None,
        "desc": fields.get("description"),
    }


# ------------------------------------------------------------------- ADF walker


def plain_text(node) -> str:
    out: list[str] = []

    def walk(n):
        if isinstance(n, dict):
            if n.get("type") == "text":
                out.append(n.get("text", ""))
            for c in n.get("content") or []:
                walk(c)
        elif isinstance(n, list):
            for c in n:
                walk(c)

    walk(node or {})
    return "".join(out)


def link_node(text: str, key: str) -> dict:
    return {
        "type": "text",
        "text": text,
        "marks": [{"type": "link", "attrs": {"href": f"{SITE}/browse/{key}"}}],
    }


def linkify_text_node(node: dict, self_key: str) -> list[dict]:
    """Split one text node so each COMP-nnn reference carries a link mark."""
    if any(m.get("type") == "link" for m in node.get("marks") or []):
        return [node]
    text = node.get("text", "")
    pieces: list[dict] = []
    cursor = 0
    for match in KEY_RE.finditer(text):
        key = match.group(0)
        if key == self_key:
            continue
        if match.start() > cursor:
            pieces.append({**node, "text": text[cursor:match.start()]})
        linked = link_node(key, key)
        pieces.append({**node, "text": key, "marks": (node.get("marks") or []) + linked["marks"]})
        cursor = match.end()
    if not pieces:
        return [node]
    if cursor < len(text):
        pieces.append({**node, "text": text[cursor:]})
    return [p for p in pieces if p.get("text")]


def linkify(node, self_key: str):
    """Attach link marks throughout, skipping code blocks (marks are illegal there)."""
    if isinstance(node, list):
        out = []
        for child in node:
            if isinstance(child, dict) and child.get("type") == "text":
                out.extend(linkify_text_node(child, self_key))
            else:
                out.append(linkify(child, self_key))
        return out
    if isinstance(node, dict):
        if node.get("type") == "codeBlock":
            return node
        if "content" in node and node["content"] is not None:
            return {**node, "content": linkify(node["content"], self_key)}
    return node


def intro_paragraph(story_key: str, story_summary: str) -> dict:
    return {
        "type": "paragraph",
        "content": [
            {"type": "text", "text": INTRO_PREFIX},
            link_node(story_key, story_key),
            {"type": "text", "text": f" '{story_summary}'"},
        ],
    }


def strip_leading_intro(blocks: list[dict]) -> list[dict]:
    """Remove an existing leading story back-reference, preserving anything else.

    A description authored as plain text via `--description-file` is collapsed by
    acli into a SINGLE paragraph node holding the whole multi-paragraph body (with
    literal ``\\n`` characters, not real paragraph breaks). If block 0 were naively
    swapped out whenever its text merely *starts with* the intro prefix, that one
    block IS the whole ticket body, and the swap would silently discard everything
    after the intro sentence — this is exactly the bug that shipped once already.
    This instead walks block 0's own text nodes and trims only the characters the
    intro sentence actually matched, leaving the rest — however it is split across
    nodes — intact.
    """
    if not blocks:
        return blocks
    first = blocks[0]
    text0 = plain_text(first)
    if not text0.startswith(INTRO_PREFIX):
        return blocks
    match = INTRO_RE.match(text0)
    if not match:
        return blocks
    consumed = match.end()
    remaining: list[dict] = []
    pos = 0
    for node in first.get("content") or []:
        text = node.get("text", "")
        start, end = pos, pos + len(text)
        pos = end
        if end <= consumed:
            continue  # fully inside the matched intro sentence
        if start >= consumed:
            remaining.append(node)
        else:
            remaining.append({**node, "text": text[consumed - start:]})
    if remaining and not remaining[0].get("text", "").strip():
        remaining = remaining[1:]  # drop a now-empty leading node, keep its siblings' spacing
    if not remaining:
        return blocks[1:]
    return [{**first, "content": remaining}] + blocks[1:]


def with_intro(doc: dict, story_key: str, story_summary: str) -> dict:
    """Prepend (or refresh) the story back-reference as its own first block."""
    blocks = strip_leading_intro(list(doc.get("content") or []))
    blocks.insert(0, intro_paragraph(story_key, story_summary))
    return {**doc, "content": blocks}


# ------------------------------------------------------------------- provenance


def find_story(ticket: dict) -> tuple[str, str] | None:
    """Walk this ticket's own parent chain, fetching one hop at a time.

    No project-wide cache: each hop is a live `view` call, bounded by
    MAX_PARENT_HOPS. Falls back to a declared back-reference already present in
    the ticket's own text (`Parent\\nCOMP-nnn` or `part of story/map/epic
    COMP-nnn`) if the parent chain doesn't reach a Story.
    """
    seen: set[str] = set()
    key = ticket["parent"]
    hops = 0
    while key and key not in seen and hops < MAX_PARENT_HOPS:
        seen.add(key)
        hops += 1
        node = fetch_one(key)
        if not node:
            break
        if node["type"] == "Story":
            return node["key"], node["summary"]
        key = node["parent"]

    text = plain_text(ticket["desc"])
    declared = re.search(r"(?is)^\s*#*\s*Parent\s*\n+\s*(COMP-\d+)", text) or re.search(
        r"(?i)part of (?:story|map|epic)?\s*(COMP-\d+)", text
    )
    if not declared:
        return None
    key = declared.group(1)
    if key == ticket["key"]:
        return None
    seen = set()
    hops = 0
    while key and key not in seen and hops < MAX_PARENT_HOPS:
        seen.add(key)
        hops += 1
        node = fetch_one(key)
        if not node:
            return None
        if node["type"] == "Story":
            return node["key"], node["summary"]
        key = node["parent"]
    return None


# ------------------------------------------------------------------ plan/apply


def adf_size(doc) -> int:
    return len(json.dumps(doc, separators=(",", ":")))


def build(key: str) -> tuple[dict, dict | None, str | None]:
    """Return (ticket, new_description_or_None, skip_reason_or_None)."""
    ticket = fetch_one(key)
    if not ticket:
        return {"key": key}, None, "could not fetch ticket"
    before = ticket["desc"]
    doc = before if isinstance(before, dict) else {"type": "doc", "version": 1, "content": []}
    after = linkify(doc, key)
    story = find_story(ticket)
    if story:
        after = with_intro(after, *story)
    if after == before:
        return ticket, None, "already up to date"
    if not after.get("content"):
        return ticket, None, "no content to write"
    if adf_size(after) > ADF_LIMIT:
        return ticket, None, f"would exceed the {ADF_LIMIT}-byte description cap ({adf_size(after)} bytes)"
    return ticket, after, None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("key", help="the single COMP-nnn ticket to process")
    parser.add_argument("--dry-run", action="store_true", help="report what would change, push nothing")
    args = parser.parse_args()

    if not re.fullmatch(r"COMP-\d+", args.key):
        parser.error("expects exactly one COMP-nnn key")

    ticket, after, skip = build(args.key)
    if skip:
        print(f"{args.key}: {skip}")
        sys.exit(0 if "up to date" in skip or "no content" in skip else 1)

    print(f"{args.key}: linkified" + (" + story back-reference" if INTRO_PREFIX in plain_text(after) else ""))
    if args.dry_run:
        print(json.dumps(after, indent=1))
        return

    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
        json.dump(after, fh)
        path = Path(fh.name)
    try:
        run("jira", "workitem", "edit", "--key", args.key, "--description-file", str(path), "--yes")
    finally:
        path.unlink(missing_ok=True)
    print(f"{args.key}: applied")


if __name__ == "__main__":
    main()
