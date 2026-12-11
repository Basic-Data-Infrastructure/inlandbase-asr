#!/usr/bin/env python3
"""Minimal, dependency-free Markdown -> Atlassian Document Format (ADF) converter.

Purpose: push docs to Jira (via `acli jira workitem edit --description-file`) and have
them render natively instead of showing raw markdown. ADF is what Jira Cloud's editor
expects; acli accepts "plain text or ADF", so we hand it ADF JSON.

Supported: headings (#..######), paragraphs, bold (**), italic (*/_), inline code (`),
links [t](u), bullet/ordered lists (nested by 2-space indent), blockquotes (>),
horizontal rules (---), fenced code blocks (``` with optional language), and GFM tables.
Anything fancier degrades to plain paragraphs.

Usage:
    python3 md-to-adf.py INPUT.md > OUTPUT.adf.json
    python3 md-to-adf.py < INPUT.md > OUTPUT.adf.json
"""
import sys, re, json

# CommonMark disables INTRAWORD underscore emphasis for exactly the case this regex used
# to get wrong: identifiers like GATE_SCHEMA or TD_STUB, each with one underscore, would
# have that underscore treated as an emphasis delimiter and paired with the next literal
# underscore anywhere later in the same paragraph (even across a `code span`), silently
# swallowing everything between the two identifiers. The (?<!\w) / (?!\w) guards below
# require an underscore run to NOT be flanked by a word character to open or close
# emphasis, so a bare identifier underscore is left as plain text instead.
INLINE_RE = re.compile(
    r'(\*\*.+?\*\*|(?<!\w)__[^_]+__(?!\w)|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*|(?<!\w)_[^_]+_(?!\w))'
)


def parse_inline(text):
    """Return a list of ADF inline nodes for a span of markdown text."""
    text = text.rstrip("\n")
    if not text:
        return []
    nodes = []
    for part in INLINE_RE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            nodes.append(_text(part[2:-2], [{"type": "strong"}]))
        elif part.startswith("__") and part.endswith("__") and len(part) > 4:
            nodes.append(_text(part[2:-2], [{"type": "strong"}]))
        elif part.startswith("`") and part.endswith("`") and len(part) > 2:
            nodes.append(_text(part[1:-1], [{"type": "code"}]))
        elif part.startswith("[") and "](" in part and part.endswith(")"):
            label = part[1:part.index("](")]
            href = part[part.index("](") + 2:-1]
            nodes.append(_text(label, [{"type": "link", "attrs": {"href": href}}]))
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            nodes.append(_text(part[1:-1], [{"type": "em"}]))
        elif part.startswith("_") and part.endswith("_") and len(part) > 2:
            nodes.append(_text(part[1:-1], [{"type": "em"}]))
        else:
            nodes.append(_text(part))
    return nodes or [_text(text)]


def _text(s, marks=None):
    node = {"type": "text", "text": s}
    if marks:
        node["marks"] = marks
    return node


def _para(text):
    content = parse_inline(text)
    return {"type": "paragraph", "content": content} if content else None


def list_item_para(text):
    content = parse_inline(text)
    if not content:
        content = [_text(" ")]
    return {"type": "listItem", "content": [{"type": "paragraph", "content": content}]}


def parse_blocks(lines):
    blocks = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        stripped = line.strip()

        # blank
        if not stripped:
            i += 1
            continue

        # fenced code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip() or None
            i += 1
            buf = []
            while i < n and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1  # closing fence
            attrs = {"language": lang} if lang else {}
            blocks.append({
                "type": "codeBlock", "attrs": attrs,
                "content": [_text("\n".join(buf))] if buf else [],
            })
            continue

        # horizontal rule
        if re.fullmatch(r'(-{3,}|\*{3,}|_{3,})', stripped):
            blocks.append({"type": "rule"})
            i += 1
            continue

        # heading
        m = re.match(r'(#{1,6})\s+(.*)', stripped)
        if m:
            level = len(m.group(1))
            blocks.append({
                "type": "heading", "attrs": {"level": level},
                "content": parse_inline(m.group(2)),
            })
            i += 1
            continue

        # GFM table: header row then |---| separator
        if stripped.startswith("|") and i + 1 < n and re.match(
                r'^\|?[\s:|-]+\|?$', lines[i + 1].strip()) and "-" in lines[i + 1]:
            tbl, i = parse_table(lines, i, n)
            blocks.append(tbl)
            continue

        # blockquote
        if stripped.startswith(">"):
            buf = []
            while i < n and lines[i].strip().startswith(">"):
                buf.append(re.sub(r'^\s*>\s?', '', lines[i]))
                i += 1
            inner = parse_blocks(buf) or [{"type": "paragraph", "content": [_text(" ")]}]
            blocks.append({"type": "blockquote", "content": inner})
            continue

        # lists (bullet / ordered), nested by indent
        if re.match(r'^(\s*)([-*+]|\d+\.)\s+', line):
            first_indent = len(re.match(r'^(\s*)', line).group(1))
            lst, i = parse_list(lines, i, n, base_indent=first_indent)
            if lst["content"]:
                blocks.append(lst)
            continue

        # paragraph: gather consecutive non-blank, non-structural lines
        buf = []
        while i < n and lines[i].strip() and not _is_structural(lines[i], lines, i, n):
            buf.append(lines[i].strip())
            i += 1
        p = _para(" ".join(buf))
        if p:
            blocks.append(p)
    return blocks


def _is_structural(line, lines, i, n):
    s = line.strip()
    if s.startswith("```") or s.startswith(">"):
        return True
    if re.fullmatch(r'(-{3,}|\*{3,}|_{3,})', s):
        return True
    if re.match(r'(#{1,6})\s+', s):
        return True
    if re.match(r'^(\s*)([-*+]|\d+\.)\s+', line):
        return True
    if s.startswith("|"):
        return True
    return False


def _append_continuation(item, text):
    """Join a wrapped continuation line onto the item's own paragraph (its first
    content block — nested lists, if any, are appended after it)."""
    para = item["content"][0]
    cont_nodes = parse_inline(text)
    if not cont_nodes:
        return
    if (para["content"] and para["content"][-1]["type"] == "text"
            and cont_nodes[0]["type"] == "text"):
        para["content"][-1]["text"] += " " + cont_nodes[0]["text"]
        para["content"].extend(cont_nodes[1:])
    else:
        if para["content"]:
            para["content"].append(_text(" "))
        para["content"].extend(cont_nodes)


def parse_list(lines, i, n, base_indent):
    item_re = re.compile(r'^(\s*)([-*+]|\d+\.)\s+(.*)')
    first = item_re.match(lines[i])
    ordered = bool(re.match(r'\d+\.', first.group(2)))
    list_type = "orderedList" if ordered else "bulletList"
    items = []
    while i < n:
        m = item_re.match(lines[i])
        if not m:
            if lines[i].strip() == "":
                i += 1
                continue
            line_indent = len(lines[i]) - len(lines[i].lstrip(" "))
            if items and line_indent > base_indent and not _is_structural(lines[i], lines, i, n):
                # indented, non-structural line: a continuation of the previous item's
                # text, not the end of the list (CommonMark "lazy continuation" is
                # deliberately NOT supported here — only indented continuations)
                _append_continuation(items[-1], lines[i].strip())
                i += 1
                continue
            break
        indent = len(m.group(1))
        if indent < base_indent:
            break
        if indent > base_indent:
            # nested list belongs to previous item
            nested, i = parse_list(lines, i, n, base_indent=indent)
            if items:
                items[-1]["content"].append(nested)
            else:
                items.extend(nested["content"])  # orphan nested items: promote
            continue
        text = m.group(3)
        content = parse_inline(text) or [_text(" ")]
        items.append({"type": "listItem",
                      "content": [{"type": "paragraph", "content": content}]})
        i += 1
    return {"type": list_type, "content": items}, i


def parse_table(lines, i, n):
    def cells(row):
        row = row.strip()
        if row.startswith("|"):
            row = row[1:]
        if row.endswith("|"):
            row = row[:-1]
        return [c.strip() for c in row.split("|")]

    header = cells(lines[i])
    i += 2  # skip header + separator
    rows = []
    while i < n and lines[i].strip().startswith("|"):
        rows.append(cells(lines[i]))
        i += 1

    def cell(text, header=False):
        content = parse_inline(text) or [_text(" ")]
        return {
            "type": "tableHeader" if header else "tableCell",
            "attrs": {},
            "content": [{"type": "paragraph", "content": content}],
        }

    table_rows = [{"type": "tableRow",
                   "content": [cell(h, header=True) for h in header]}]
    for r in rows:
        # pad/truncate to header width
        r = (r + [""] * len(header))[:len(header)]
        table_rows.append({"type": "tableRow", "content": [cell(c) for c in r]})
    return {"type": "table", "attrs": {"isNumberColumnEnabled": False,
                                       "layout": "default"},
            "content": table_rows}, i


def main():
    if len(sys.argv) > 1 and sys.argv[1] not in ("-", "--"):
        with open(sys.argv[1], encoding="utf-8") as f:
            src = f.read()
    else:
        src = sys.stdin.read()
    lines = src.split("\n")
    doc = {"version": 1, "type": "doc", "content": parse_blocks(lines)}
    json.dump(doc, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
