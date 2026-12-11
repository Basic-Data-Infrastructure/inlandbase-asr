#!/usr/bin/env python3
"""Tie the test-automation suite's Allure results to Jira stories and BrowserStack test cases (COMP-1379).

Usage: enrich_allure.py <allure-results dir> <stories.json out>

For every *-result.json the TC id in the test title (COMP-1341) is looked up in browserstack-cases.json:
  - labels: epic = portal area, feature = "<story key> <story title>", so Allure's Behaviors view
    reads like the Jira backlog, plus a tag per story;
  - links: the Jira story (issue) and the test case's BrowserStack folder (tms).
The story named in the title prefix wins over the TC lookup: "COMP-18 AC-3, AC-4: ..." links the test
to COMP-18 and records that it covers AC-3 and AC-4 (the numbering of milestone-stories.json), so the
index page can mark each acceptance criterion covered or not. The older COMP-<n>-<m> test id is still
read. A test naming no story, directly or through its TC id, is grouped under "Cross-cutting": smoke,
security and other tests that belong to no single story.

browserstack-cases.json should be synced first (sync_browserstack_cases.py), or TC ids created since
the committed snapshot do not resolve.

It also writes a per-story summary (latest attempt per test) that the site's index page shows to
people without a BrowserStack seat.

Also strips the Playwright trace attachment from every result (COMP-1518): on a run with many
failures the trace .zip files (several MB each, one per failed test) make up the bulk of the Allure
report, and Allure's singleFile mode base64-embeds them — a run with ~40 failures measured 124 MB of
traces alone, ~475 MB once embedded, on a site with a 500 MB hard ceiling (Azure Static Web Apps,
not a purchasable quota). The trace viewer stays reachable through the separate, unembedded Playwright
HTML report (test-automation-e2e-playwright-html, linked from the site's run.json url) — this only
drops the second, embedded copy the Allure report never needed.
"""
import json
import re
import sys
from pathlib import Path

TRACE_ATTACHMENT_TYPE = "application/vnd.allure.playwright-trace"


def strip_traces(node, results_dir: Path) -> int:
    """Remove Playwright-trace attachments from a result (or its steps, recursively) and delete
    the attachment file each one points to. Returns how many were removed."""
    removed = 0
    if isinstance(node, dict):
        attachments = node.get("attachments")
        if isinstance(attachments, list):
            keep, drop = [], []
            for a in attachments:
                (drop if a.get("type") == TRACE_ATTACHMENT_TYPE else keep).append(a)
            if drop:
                node["attachments"] = keep
                removed += len(drop)
                for a in drop:
                    source = a.get("source")
                    if source:
                        (results_dir / source).unlink(missing_ok=True)
        for value in node.values():
            removed += strip_traces(value, results_dir)
    elif isinstance(node, list):
        for item in node:
            removed += strip_traces(item, results_dir)
    return removed

results_dir, stories_out = Path(sys.argv[1]), Path(sys.argv[2])
mapping = json.loads((Path(__file__).parent / "browserstack-cases.json").read_text())
cases, titles = mapping["cases"], dict(mapping["stories"])
try:
    for s in json.loads((Path(__file__).parent / "milestone-stories.json").read_text())["stories"]:
        titles.setdefault(s["key"], s["title"])
except (OSError, KeyError, ValueError) as e:
    print(f"::warning title=enrich_allure::milestone-stories.json unreadable, story titles omitted: {e}", file=sys.stderr)
jira_url, bs_url = mapping["jiraBrowseUrl"], mapping["browserstackFolderUrl"]
UNLINKED = "Cross-cutting (no Jira story)"
story_area: dict[str, str] = {}
for c in cases.values():
    story_area.setdefault(c["story"], c["area"])

tc_re = re.compile(r"\bTC-\d+\b")
key_re = re.compile(r"\b(COMP-\d+)-\d+\b")
prefix_re = re.compile(r"^\s*(COMP-\d+)((?:[\s,]+AC-\d+)+)\s*:")
ac_re = re.compile(r"AC-\d+")


def link_for(name: str):
    """(story, area, tc, folder, acs) for a test title; story and the rest None when unlinked."""
    tc_case = next(((tc, cases[tc]) for tc in tc_re.findall(name) if tc in cases), (None, None))
    tc, case = tc_case
    prefix = prefix_re.match(name)
    if prefix:
        story, acs = prefix.group(1), ac_re.findall(prefix.group(2))
    elif case:
        story, acs = case["story"], []
    else:
        m = key_re.search(name)
        story = m and ("COMP-119" if m.group(1) == "COMP-199" else m.group(1))  # COMP-199 is a mistyped key
        if story not in titles:
            return None, None, None, None, []
        acs = []
    area = case["area"] if case and case["story"] == story else story_area.get(story)
    folder = case["folder"] if case else None
    return story, area, tc if case else None, folder, acs


latest: dict[str, dict] = {}  # historyId -> latest attempt, for the summary
traces_removed = 0
for path in sorted(results_dir.glob("*-result.json")):
    result = json.loads(path.read_text())
    traces_removed += strip_traces(result, results_dir)
    story, area, tc, folder, acs = link_for(result.get("name", ""))
    labels = [l for l in result.get("labels", []) if l.get("name") not in ("epic", "feature")]
    links = result.get("links", [])
    if story:
        labels += [
            {"name": "epic", "value": area or "Other"},
            {"name": "feature", "value": f"{story} {titles.get(story, story)}"},
            {"name": "tag", "value": story},
        ]
        links.append({"type": "issue", "name": story, "url": jira_url + story})
        if tc:
            links.append({"type": "tms", "name": f"BrowserStack {tc}", "url": bs_url.format(folder=folder)})
    else:
        labels += [{"name": "epic", "value": UNLINKED}, {"name": "feature", "value": UNLINKED}]
    result["labels"], result["links"] = labels, links
    path.write_text(json.dumps(result))

    key = result.get("historyId") or result.get("fullName") or path.name
    if key not in latest or result.get("stop", 0) >= latest[key].get("stop", 0):
        latest[key] = {"name": result.get("name", ""), "status": result.get("status", "unknown"),
                       "stop": result.get("stop", 0), "story": story, "tc": tc, "acs": acs}

stories: dict[str, dict] = {}
for t in latest.values():
    key = t["story"] or UNLINKED
    s = stories.setdefault(key, {
        "key": t["story"], "title": titles.get(t["story"], t["story"]) if t["story"] else UNLINKED,
        "url": jira_url + t["story"] if t["story"] else None,
        "passed": 0, "failed": 0, "other": 0, "tests": []})
    bucket = "passed" if t["status"] == "passed" else "failed" if t["status"] in ("failed", "broken") else "other"
    s[bucket] += 1
    s["tests"].append({"name": t["name"], "tc": t["tc"], "status": t["status"], "acs": t["acs"]})


def order(s):
    return (s["key"] is None, int(s["key"].split("-")[1]) if s["key"] else 0)


summary = sorted(stories.values(), key=order)
for s in summary:
    s["tests"].sort(key=lambda t: t["name"])
stories_out.write_text(json.dumps({"stories": summary}, indent=1, ensure_ascii=False) + "\n")
print(f"enriched {len(latest)} tests across {len(summary)} stories, stripped {traces_removed} trace attachment(s)")
