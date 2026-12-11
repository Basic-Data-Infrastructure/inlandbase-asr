#!/usr/bin/env python3
"""Check that a ticket description follows the one ticket layout.

The layout is in bdi-core/docs/agents/issue-tracker.md, "Every agent-written ticket has
one layout". This check covers the parts that can be counted:

    no-tldr            no "TL;DR" section
    tldr-too-long      the TL;DR has more than three sentences
    tldr-code-name     the TL;DR contains a backtick
    no-criteria        no "Acceptance criteria" section
    multiple-criteria  more than one "Acceptance criteria" section
    criteria-no-list   the "Acceptance criteria" section has no list item
    multiple-seams     more than one "Seams" section

A heading and a line that is only bold text ("**Seams:**") both count as the
start of a section, because tickets use both. A section runs until a heading of
the same or a higher level, so sub-headings ("### Backend") stay inside it; a
bold line ends only a section that a bold line started.

Usage:
    ticket_layout.py FILE.md

The last line of the output is the verdict:

    OK: ...               exit 0   the file follows the layout
    FINDINGS: ...         exit 1   one line per finding is printed above it
    CANNOT EVALUATE: ...  exit 2   the file could not be read or parsed

A file that cannot be parsed is never reported as clean.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

CLEAN, FINDINGS, CANNOT_EVALUATE = 0, 1, 2

MAX_TLDR_SENTENCES = 3

FENCE_RE = re.compile(r"^\s*(```|~~~)")
HEADING_RE = re.compile(r"^#{1,6}\s+(.*?)\s*#*\s*$")
BOLD_LINE_RE = re.compile(r"^\*\*(.+?)\*\*:?\s*$")
LIST_ITEM_RE = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+\S")
# A sentence ends at . ! or ? followed by the end of the text, or by a space and
# a capital letter or digit (closing quotes and brackets may sit in between).
SENTENCE_END_RE = re.compile(r"[.!?][\"')\]]*(?:\s+[\"'(\[]*[A-Z0-9]|\s*$)")
ABBREVIATION_RE = re.compile(r"\b(?:e\.g|i\.e|vs|cf)\.", re.IGNORECASE)
BOLD_LEVEL = 7  # deeper than any heading: a bold line closes only bold-line sections


class Unparseable(Exception):
    """The Markdown cannot be split into sections."""


def _title(line: str) -> tuple[str, int] | None:
    """Returns the section title this line starts, in lower case, and its level; or None.

    A heading's level is its number of "#"; a bold line's level is BOLD_LEVEL.
    """
    heading = HEADING_RE.match(line)
    if heading:
        level = len(line) - len(line.lstrip("#"))
        return _clean(heading.group(1)), level
    bold = BOLD_LINE_RE.match(line.strip())
    if bold:
        return _clean(bold.group(1)), BOLD_LEVEL
    return None


def _clean(title: str) -> str:
    return title.strip().strip("*").rstrip(":").strip().lower()


def _sections(markdown: str) -> list[tuple[str, list[str]]]:
    """Splits the text into (title, body lines) pairs; code blocks start no section.

    A section's body holds every line until a heading of the same or a higher
    level, its sub-sections' lines included, so a criteria list grouped under
    "### Backend" still belongs to "## Acceptance criteria".
    """
    sections: list[tuple[str, list[str]]] = [("", [])]
    open_sections: list[tuple[int, int]] = [(0, 0)]  # (level, index into sections)
    in_code = False

    def append(line: str) -> None:
        for _, index in open_sections:
            sections[index][1].append(line)

    for line in markdown.splitlines():
        if FENCE_RE.match(line):
            in_code = not in_code
            append(line)
            continue
        found = None if in_code else _title(line)
        if found is None:
            append(line)
            continue
        title, level = found
        while open_sections[-1][0] >= level:
            open_sections.pop()
        sections.append((title, []))
        open_sections.append((level, len(sections) - 1))
    if in_code:
        raise Unparseable("a code block is opened and never closed")
    return sections


def _sentences(lines: list[str]) -> int:
    text = " ".join(line.strip() for line in lines if line.strip())
    text = ABBREVIATION_RE.sub(lambda m: m.group(0).replace(".", ""), text)
    return len(SENTENCE_END_RE.findall(text))


def check(markdown: str) -> tuple[int, list[tuple[str, str]]]:
    """Returns the verdict and the findings, each as a (code, message) pair.

    With the verdict CANNOT_EVALUATE the one finding says why.
    """
    if not markdown.strip():
        return CANNOT_EVALUATE, [("empty", "the file is empty")]
    try:
        sections = _sections(markdown)
    except Unparseable as error:
        return CANNOT_EVALUATE, [("unparseable", str(error))]

    def named(*titles: str) -> list[list[str]]:
        return [body for title, body in sections if title in titles]

    findings: list[tuple[str, str]] = []

    tldr = named("tl;dr", "tldr")
    if not tldr:
        findings.append(("no-tldr", 'no "TL;DR" section'))
    else:
        count = _sentences(tldr[0])
        if count > MAX_TLDR_SENTENCES:
            findings.append(
                ("tldr-too-long", f"the TL;DR has {count} sentences, the limit is {MAX_TLDR_SENTENCES}")
            )
        if any("`" in line for line in tldr[0]):
            findings.append(("tldr-code-name", "the TL;DR contains a backtick; write it without code names"))

    criteria = named("acceptance criteria")
    if not criteria:
        findings.append(("no-criteria", 'no "Acceptance criteria" section'))
    elif len(criteria) > 1:
        findings.append(
            ("multiple-criteria", f'{len(criteria)} "Acceptance criteria" sections; a run builds from exactly one')
        )
    elif not any(LIST_ITEM_RE.match(line) for line in criteria[0]):
        findings.append(
            ("criteria-no-list", 'the "Acceptance criteria" section has no list item; a run reads list items only')
        )

    seams = named("seams")
    if len(seams) > 1:
        findings.append(("multiple-seams", f'{len(seams)} "Seams" sections; a run copies exactly one'))

    return (FINDINGS if findings else CLEAN), findings


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] in ("-h", "--help"):
        print(__doc__)
        return CANNOT_EVALUATE if len(argv) != 2 else CLEAN
    path = Path(argv[1])
    try:
        markdown = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as error:
        print(f"CANNOT EVALUATE: {path}: {error}")
        return CANNOT_EVALUATE
    verdict, findings = check(markdown)
    if verdict == CANNOT_EVALUATE:
        print(f"CANNOT EVALUATE: {path}: {findings[0][1]}")
    elif verdict == FINDINGS:
        for code, message in findings:
            print(f"{code}: {message}")
        print(f"FINDINGS: {path}: {len(findings)} layout finding(s)")
    else:
        print(f"OK: {path}: follows the ticket layout")
    return verdict


if __name__ == "__main__":
    sys.exit(main(sys.argv))
