#!/usr/bin/env python3
"""Refresh the Jira-derived fields of milestone-stories.json: each story's title and acceptance criteria.

CI has no Jira credentials, so the snapshot is refreshed by hand on a developer machine that has the
`acli-comp` wrapper (see bdi-core/docs/agents/issue-tracker.md), then committed. The dashboard (site/index.html)
shows a story's acceptance criteria next to the tests that cover it.

Usage: refresh_milestone_stories.py [path/to/milestone-stories.json]

Which stories belong in the file, and their `meta` flag (process story, excluded from the coverage
ratio), stay hand-curated: this script updates only the stories already listed, and prints the keys the
file's JQL returns that the file lacks (and vice versa) so a human can decide.

Acceptance criteria are read from the description: the list under a heading "Acceptance criteria" (the
numbered AC-1, AC-2, ... the product owner agreed), else the bullets under a bold "Minimum acceptance
criteria" paragraph (the original story text). Everything after the next heading or horizontal rule
(e.g. the Dutch original) is ignored. A story with neither gets an empty list. Each criterion gets an
id AC-n: the story's own number when every item carries one, else its position in the list.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ACLI = "acli-comp"


def acli_json(*args: str):
    out = subprocess.run([ACLI, "jira", "workitem", *args, "--json"], check=True, capture_output=True, text=True)
    return json.loads(out.stdout)


def text_of(node: dict) -> str:
    kind = node.get("type")
    if kind == "text":
        return node.get("text", "")
    if kind == "hardBreak":
        return " "
    if kind in ("inlineCard", "blockCard"):
        return node.get("attrs", {}).get("url", "")
    if kind == "mention":
        return node.get("attrs", {}).get("text", "")
    return "".join(text_of(c) for c in node.get("content", []))


def is_strike(node: dict) -> bool:
    """True when every text run of a list item is struck through: a dropped criterion."""
    runs = []

    def collect(n):
        if n.get("type") == "text" and n.get("text", "").strip():
            runs.append(n)
        for c in n.get("content", []):
            collect(c)

    collect(node)
    return bool(runs) and all(any(m.get("type") == "strike" for m in r.get("marks", [])) for r in runs)


def list_items(block: dict) -> list[dict]:
    """One entry per list item: its own text, plus nested lists as `children`."""
    items = []
    for li in block.get("content", []):
        own = " ".join(" ".join(text_of(c) for c in li.get("content", [])
                                if c.get("type") not in ("bulletList", "orderedList")).split())
        children = [i for c in li.get("content", []) if c.get("type") in ("bulletList", "orderedList")
                    for i in list_items(c)]
        if not own:
            continue
        item = {"text": own}
        if is_strike(li):
            item["dropped"] = True
        if children:
            item["children"] = children
        items.append(item)
    return items


def acceptance_criteria(description: dict | None) -> list[dict]:
    if not description:
        return []
    blocks = description.get("content", [])

    def after(start: int) -> list[dict]:
        found = []
        for b in blocks[start + 1:]:
            if b["type"] in ("heading", "rule"):
                break
            if b["type"] == "paragraph" and found and is_bold_label(b):
                break
            if b["type"] in ("bulletList", "orderedList"):
                found += list_items(b)
        return found

    def is_bold_label(b: dict) -> bool:
        runs = [c for c in b.get("content", []) if c.get("type") == "text" and c.get("text", "").strip()]
        return bool(runs) and all(any(m.get("type") == "strong" for m in r.get("marks", [])) for r in runs)

    def label(b: dict) -> str:
        return text_of(b).strip().rstrip(":").strip().lower()

    # Most specific first: the agreed, numbered "Acceptance criteria" (or "... (extended)") heading,
    # then a paragraph that is nothing but the label, then the original "Minimum acceptance criteria".
    # A block with no list under it falls through to the next candidate.
    for i, b in enumerate(blocks):
        if b["type"] == "heading" and label(b).startswith("acceptance criteria"):
            if found := after(i):
                return found
    for i, b in enumerate(blocks):
        if b["type"] == "paragraph" and label(b) == "acceptance criteria":
            if found := after(i):
                return found
    for i, b in enumerate(blocks):
        if b["type"] == "paragraph" and is_bold_label(b) and "acceptance criteria" in label(b):
            if found := after(i):
                return found
    return []


EXPLICIT_ID = re.compile(r"^AC[- ]?(\d+)\b[\s:.)\-–—]*", re.IGNORECASE)


def number(criteria: list[dict]) -> list[dict]:
    """Give each top-level criterion an `id` ("AC-1", ...). A story that writes its own numbers
    (AC-1 ...) keeps them, stripped from the text; an unnumbered list is numbered by position
    (first bullet AC-1), marked `inferredId`, so tests can cite AC-n either way. Dropped criteria keep
    their number, so later ones do not shift when one is struck through."""
    explicit = [EXPLICIT_ID.match(c["text"]) for c in criteria]
    if criteria and all(explicit):
        for c, m in zip(criteria, explicit):
            c["id"] = f"AC-{int(m.group(1))}"
            c["text"] = c["text"][m.end():]
    else:
        for n, c in enumerate(criteria, start=1):
            c["id"] = f"AC-{n}"
            c["inferredId"] = True
    return [{"id": c.pop("id"), **({"inferredId": c.pop("inferredId")} if "inferredId" in c else {}), **c}
            for c in criteria]


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "milestone-stories.json"
    snapshot = json.loads(path.read_text(encoding="utf-8"))

    for story in snapshot["stories"]:
        fields = acli_json("view", story["key"], "--fields", "summary,description")["fields"]
        story["title"] = fields["summary"]
        story["acceptanceCriteria"] = number(acceptance_criteria(fields.get("description")))
        print(f"{story['key']}: {len(story['acceptanceCriteria'])} acceptance criteria")

    found = acli_json("search", "--jql", snapshot["jql"], "--fields", "summary", "--paginate")
    jira_keys = {i["key"] for i in found}
    file_keys = {s["key"] for s in snapshot["stories"]}
    for key in sorted(jira_keys - file_keys):
        print(f"NOT IN FILE (the JQL returns it; add it by hand with its meta flag): {key}")
    for key in sorted(file_keys - jira_keys):
        print(f"NOT IN JQL (the file lists it; remove it by hand if it left the milestone): {key}")

    snapshot["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    path.write_text(json.dumps(snapshot, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
