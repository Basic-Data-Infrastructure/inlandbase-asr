#!/usr/bin/env python3
"""jira-read.py — one work item as plain Markdown, in one call: the fields an
agent needs, the description, every comment with its author and date.

Why this exists: reading a ticket with bare acli is a dance. `workitem view
--json` returns five fields unless each one is named, the description and every
comment come back as ADF (a JSON tree a reader has to flatten by eye — 130 KB
for a four-comment ticket), and `comment list` prints a table that drops whole
nodes from long comments. An agent reading a ticket before working on it needs
none of that: it needs the text.

Usage
-----
  jira-read.py KEY [KEY ...] [--no-comments] [--no-description]

Prints, per key:

  KEY — summary
  type · status · priority · labels · assignee · reporter · created · updated
  parent, and every issue link with its direction, status and summary
  the browse URL
  ## Description      (ADF rendered as Markdown; literal text printed as is)
  ## Comments (n)     each as `### k. author — date`, body as Markdown

Nothing is written. The exit code is non-zero only when a key could not be read.

Site pinning
------------
Same rules as jira-publish.py: `ACLI=acli-<alias>` or `--acli acli-<alias>` on a
multi-site machine; without either it reads the pin from the nearest
AGENTS.md/CLAUDE.md, and refuses (exit 5) rather than guess.
"""
from __future__ import annotations

import argparse
import importlib.util
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_publish():
    """jira-publish.py's acli plumbing (site resolution, paged JSON reads), unchanged."""
    path = os.path.join(HERE, "jira-publish.py")
    spec = importlib.util.spec_from_file_location("jira_publish", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


jp = _load_publish()

FIELDS = ("summary,status,issuetype,priority,labels,assignee,reporter,created,updated,"
          "parent,issuelinks,description,comment")


# ------------------------------------------------------------------ ADF → Markdown


def _marked(text: str, marks: list) -> str:
    """Wrap a text run in the Markdown for its marks. `code` wins over the rest,
    the same precedence Jira itself enforces (code cannot combine with strong)."""
    kinds = {m.get("type"): m for m in marks if isinstance(m, dict)}
    if "code" in kinds:
        return f"`{text}`"
    if "strong" in kinds:
        text = f"**{text}**"
    if "em" in kinds:
        text = f"_{text}_"
    if "strike" in kinds:
        text = f"~~{text}~~"
    if "link" in kinds:
        href = (kinds["link"].get("attrs") or {}).get("href", "")
        if href and href != text:
            text = f"[{text}]({href})"
    return text


def inline_md(nodes: list) -> str:
    """The Markdown of a run of inline nodes."""
    out: list[str] = []
    for node in nodes or []:
        if not isinstance(node, dict):
            continue
        ntype = node.get("type")
        attrs = node.get("attrs") or {}
        if ntype == "text":
            out.append(_marked(node.get("text", ""), node.get("marks") or []))
        elif ntype == "hardBreak":
            out.append("\n")
        elif ntype == "mention":
            out.append(attrs.get("text") or f"@{attrs.get('id', '?')}")
        elif ntype == "emoji":
            out.append(attrs.get("text") or attrs.get("shortName", ""))
        elif ntype == "inlineCard":
            out.append(attrs.get("url", ""))
        elif ntype == "date":
            out.append(_epoch_date(attrs.get("timestamp")))
        elif ntype == "status":
            out.append(f"[{attrs.get('text', '')}]")
        elif node.get("content"):
            out.append(inline_md(node["content"]))
    return "".join(out)


def _epoch_date(stamp) -> str:
    try:
        import datetime as dt
        return dt.datetime.fromtimestamp(int(stamp) / 1000, dt.timezone.utc).strftime("%Y-%m-%d")
    except (TypeError, ValueError, OverflowError):
        return str(stamp or "")


def _list_md(node: dict, depth: int) -> list[str]:
    ordered = node.get("type") == "orderedList"
    start = int((node.get("attrs") or {}).get("order", 1) or 1) if ordered else 1
    lines: list[str] = []
    for i, item in enumerate(node.get("content") or [], start):
        marker = f"{i}." if ordered else "-"
        if item.get("type") == "taskItem":
            marker = "- [x]" if (item.get("attrs") or {}).get("state") == "DONE" else "- [ ]"
            body = [inline_md(item.get("content") or [])]
        else:
            body = blocks_md(item.get("content") or [], depth + 1)
        rest = "\n".join(body).strip("\n").split("\n")
        indent = "  " * depth
        lines.append(f"{indent}{marker} {rest[0] if rest else ''}")
        pad = " " * (len(marker) + 1)
        nested = "  " * (depth + 1)
        for j, line in enumerate(rest[1:], 1):
            follows_nested = j + 1 < len(rest) and _is_list_line(rest[j + 1], nested)
            if line == "" and follows_nested:
                continue        # no blank line between an item and its sub-list
            if _is_list_line(line, nested):
                lines.append(line)      # already indented for its depth
            else:
                lines.append(f"{indent}{pad}{line}" if line else "")
    return lines


def _is_list_line(line: str, indent: str) -> bool:
    return line.startswith(indent) and re.match(r"(-|\d+\.)( \[[ x]\])? ", line[len(indent):]) is not None


def _table_md(node: dict) -> list[str]:
    rows = [r for r in node.get("content") or [] if r.get("type") == "tableRow"]
    if not rows:
        return []
    grid: list[list[str]] = []
    for row in rows:
        cells = []
        for cell in row.get("content") or []:
            text = " ".join(line for line in blocks_md(cell.get("content") or [], 0) if line.strip())
            cells.append(text.replace("|", "\\|"))
        grid.append(cells)
    width = max(len(r) for r in grid)
    for r in grid:
        r.extend([""] * (width - len(r)))
    lines = [f"| {' | '.join(grid[0])} |", f"|{'---|' * width}"]
    lines.extend(f"| {' | '.join(r)} |" for r in grid[1:])
    return lines


def blocks_md(nodes: list, depth: int = 0) -> list[str]:
    """The Markdown lines of a run of block nodes, blank lines between blocks."""
    lines: list[str] = []
    for node in nodes or []:
        if not isinstance(node, dict):
            continue
        ntype = node.get("type")
        attrs = node.get("attrs") or {}
        content = node.get("content") or []
        if ntype == "paragraph":
            lines += [inline_md(content), ""]
        elif ntype == "heading":
            lines += ["#" * int(attrs.get("level", 1) or 1) + " " + inline_md(content), ""]
        elif ntype in ("bulletList", "orderedList", "taskList"):
            lines += _list_md(node, depth) + [""]
        elif ntype == "codeBlock":
            lines += [f"```{attrs.get('language') or ''}", inline_md(content), "```", ""]
        elif ntype == "blockquote":
            lines += [f"> {line}" if line else ">" for line in blocks_md(content, depth)] + [""]
        elif ntype == "panel":
            kind = attrs.get("panelType", "panel")
            lines += [f"> **{kind}:**"] + [f"> {line}" if line else ">" for line in blocks_md(content, depth)] + [""]
        elif ntype in ("expand", "nestedExpand"):
            lines += [f"**{attrs.get('title', 'Expand')}**", ""] + blocks_md(content, depth)
        elif ntype == "rule":
            lines += ["---", ""]
        elif ntype == "table":
            lines += _table_md(node) + [""]
        elif ntype in ("mediaSingle", "mediaGroup", "media"):
            lines += ["[attachment]", ""]
        elif content:
            lines += blocks_md(content, depth)
        else:
            text = inline_md([node])
            if text:
                lines += [text, ""]
    # collapse runs of blank lines, strip trailing ones
    out: list[str] = []
    for line in lines:
        if line == "" and (not out or out[-1] == ""):
            continue
        out.append(line)
    while out and out[-1] == "":
        out.pop()
    return out


def body_md(body) -> str:
    """A description or comment body as Markdown: ADF rendered, a string as is."""
    if isinstance(body, dict):
        return "\n".join(blocks_md(body.get("content") or []))
    return (body or "").strip()


# --------------------------------------------------------------------- the ticket


def short_date(stamp: str | None) -> str:
    """'2026-09-19T20:16:52.470+0200' -> '2026-09-19 20:16'."""
    if not stamp:
        return ""
    m = re.match(r"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})", stamp)
    return f"{m.group(1)} {m.group(2)}" if m else stamp


def _name(person) -> str:
    return (person or {}).get("displayName") or "—" if isinstance(person, dict) else "—"


def link_lines(links: list) -> list[str]:
    """One line per issue link, worded from this item's side."""
    out = []
    for link in links or []:
        kind = link.get("type") or {}
        for side, word in (("outwardIssue", "outward"), ("inwardIssue", "inward")):
            other = link.get(side)
            if not isinstance(other, dict):
                continue
            f = other.get("fields") or {}
            status = (f.get("status") or {}).get("name", "")
            out.append(f"  {kind.get(word, 'linked')} {other.get('key')} ({status}) — {f.get('summary', '')}".rstrip(" —"))
    return out


def fetch_comments(key: str, fields: dict) -> list[dict]:
    """Every comment, oldest first, with ADF bodies when the embedded page holds
    them all; otherwise the paginated text-only listing (bodies as str)."""
    page = fields.get("comment")
    rows = page.get("comments") if isinstance(page, dict) else None
    if isinstance(rows, list) and page.get("total", len(rows)) == len(rows):
        return rows
    data, _ = jp.acli_json("jira", "workitem", "comment", "list", "--key", key, "--json", "--paginate")
    rows = data.get("comments") if isinstance(data, dict) else data
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def render(key: str, fields: dict, comments: list[dict] | None, site: str | None,
           description: bool = True) -> str:
    """The whole ticket as Markdown."""
    f = fields
    labels = ", ".join(f.get("labels") or []) or "—"
    head = [
        f"# {key} — {f.get('summary', '')}",
        "",
        f"type: {(f.get('issuetype') or {}).get('name', '?')} · status: {(f.get('status') or {}).get('name', '?')}"
        f" · priority: {(f.get('priority') or {}).get('name', '—')} · labels: {labels}",
        f"assignee: {_name(f.get('assignee'))} · reporter: {_name(f.get('reporter'))}"
        f" · created: {short_date(f.get('created'))} · updated: {short_date(f.get('updated'))}",
    ]
    parent = f.get("parent")
    if isinstance(parent, dict):
        head.append(f"parent: {parent.get('key')} — {(parent.get('fields') or {}).get('summary', '')}")
    links = link_lines(f.get("issuelinks") or [])
    if links:
        head += ["links:"] + links
    if site:
        head.append(f"url: {site}/browse/{key}")
    parts = ["\n".join(head)]
    if description:
        parts.append("## Description\n\n" + (body_md(f.get("description")) or "_(empty)_"))
    if comments is not None:
        block = [f"## Comments ({len(comments)})"]
        for i, c in enumerate(comments, 1):
            block.append(f"\n### {i}. {_name(c.get('author'))} — {short_date(c.get('created'))}\n")
            block.append(body_md(c.get("body")) or "_(empty)_")
        parts.append("\n".join(block))
    return "\n\n".join(parts) + "\n"


def read_one(key: str, with_comments: bool, with_description: bool, site: str | None) -> bool:
    fields, out = jp.fetch_fields(key, FIELDS)
    if fields is None:
        print(f"error: could not read {key}: {out}", file=sys.stderr, flush=True)
        return False
    comments = fetch_comments(key, fields) if with_comments else None
    sys.stdout.write(render(key, fields, comments, site, with_description))
    sys.stdout.flush()
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("keys", nargs="+", metavar="KEY")
    parser.add_argument("--acli", metavar="ACLI", default=None,
                        help="acli binary or site-pinned wrapper (or $ACLI)")
    parser.add_argument("--no-comments", action="store_true", help="skip the comments")
    parser.add_argument("--no-description", action="store_true", help="skip the description")
    parser.add_argument("--no-url", action="store_true",
                        help="skip the browse URL (saves the `auth status` call)")
    args = parser.parse_args()
    jp.ACLI = jp.resolve_acli(args.acli)
    site = None if args.no_url else jp.site_url()
    ok = True
    for i, raw in enumerate(args.keys):
        if i:
            sys.stdout.write("\n---\n\n")
        ok = read_one(jp.normalize_key(raw), not args.no_comments, not args.no_description, site) and ok
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
