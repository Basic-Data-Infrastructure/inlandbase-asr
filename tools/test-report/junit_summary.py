#!/usr/bin/env python3
"""Write a Markdown summary of JUnit XML test reports: totals, then every failing test with its reason.

Used by .github/actions/test-report to put the red tests on the run's summary page, where the team
sees them without opening a log. Reads Maven surefire/failsafe and Vitest reports alike.

Usage: junit_summary.py <title> <glob> [<glob> ...]   (Markdown on stdout)
"""

import glob
import sys
import xml.etree.ElementTree as ET

MAX_LISTED = 50
REASON_CHARS = 300


def first_line(text):
    for line in (text or "").splitlines():
        if line.strip():
            return line.strip()
    return ""


def cell(text):
    """Keep a value inside one Markdown table cell."""
    return text.replace("|", "\\|").replace("\n", " ")


def read(paths):
    totals = {"tests": 0, "failed": 0, "skipped": 0}
    failures = []
    for path in paths:
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError as err:
            failures.append((path, "(unreadable report)", f"XML parse error: {err}"))
            continue
        for case in root.iter("testcase"):
            totals["tests"] += 1
            problem = case.find("failure")
            if problem is None:
                problem = case.find("error")
            if problem is not None:
                totals["failed"] += 1
                reason = problem.get("message") or first_line(problem.text) or problem.get("type") or "(no message)"
                failures.append((case.get("classname") or "", case.get("name") or "", reason[:REASON_CHARS]))
            elif case.find("skipped") is not None:
                totals["skipped"] += 1
    return totals, failures


def main(argv):
    if len(argv) < 3:
        sys.exit(__doc__)
    title, patterns = argv[1], argv[2:]
    paths = sorted({p for pattern in patterns for p in glob.glob(pattern, recursive=True)})
    totals, failures = read(paths)

    passed = totals["tests"] - totals["failed"] - totals["skipped"]
    status = "red" if failures else ("no tests found" if not totals["tests"] else "green")
    out = [
        f"### {title}: {status}",
        "",
        f"{totals['tests']} tests: {passed} passed, {totals['failed']} failed, {totals['skipped']} skipped "
        f"({len(paths)} report files)",
    ]
    if failures:
        out += ["", "| Test | Class | Reason |", "|---|---|---|"]
        out += [f"| {cell(name)} | {cell(cls)} | {cell(reason)} |" for cls, name, reason in failures[:MAX_LISTED]]
        if len(failures) > MAX_LISTED:
            out += ["", f"... and {len(failures) - MAX_LISTED} more; see the test-results report artifact."]
    print("\n".join(out))


if __name__ == "__main__":
    main(sys.argv)
