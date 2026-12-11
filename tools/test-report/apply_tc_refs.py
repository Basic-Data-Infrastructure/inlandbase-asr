#!/usr/bin/env python3
"""Replace `[ref:<REF>]` placeholders in Playwright test titles with BrowserStack TC ids (COMP-1341).

A test written for a case that does not exist yet carries `[ref:COMP-30-N01]` in its title; the case
is created from a manifest with the same `ref` by the create-draft-test-cases workflow, whose
created-cases.json maps ref -> TC id. Read it back with read_run_payload.py, then:

  apply_tc_refs.py <created-cases.json>... [--tests test-automation/tests]

Reports refs that have no TC id yet and placeholders left in the tests.
"""
import json
import pathlib
import re
import sys

REF_RE = re.compile(r"\[ref:([A-Z]+-\d+-N\d+)\]")


def main() -> int:
    argv = sys.argv[1:]
    tests_dir = pathlib.Path("test-automation/tests")
    if "--tests" in argv:
        i = argv.index("--tests")
        tests_dir = pathlib.Path(argv[i + 1])
        argv = argv[:i] + argv[i + 2:]
    tc_by_ref = {}
    for path in argv:
        for row in json.load(open(path, encoding="utf-8")):
            if row.get("ref") and row.get("identifier"):
                tc_by_ref[row["ref"]] = row["identifier"]
    replaced, left = 0, []
    for f in sorted(tests_dir.rglob("*.ts")):
        text = f.read_text(encoding="utf-8")
        new = REF_RE.sub(lambda m: tc_by_ref.get(m.group(1), m.group(0)), text)
        if new != text:
            replaced += len(REF_RE.findall(text)) - len(REF_RE.findall(new))
            f.write_text(new, encoding="utf-8")
        left += [f"{f}: {r}" for r in REF_RE.findall(new)]
    print(f"{replaced} placeholder(s) replaced from {len(tc_by_ref)} ref(s)")
    for line in left:
        print(f"  still a placeholder: {line}")
    return 1 if left else 0


if __name__ == "__main__":
    sys.exit(main())
