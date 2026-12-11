#!/usr/bin/env python3
"""Regenerate browserstack-cases.json from the BrowserStack Test Management API (COMP-1706).

Replaces the manual CSV/UI export this file used to need (COMP-1379, last done 2026-10-01): the
dashboard's "functional stories with test coverage" numerator (site/index.html) is this file's
`stories` keys, so a stale export made that number look stuck even once new coverage existed.

Usage: sync_browserstack_cases.py <existing-file-to-update-in-place>

Env: BROWSERSTACK_ACCESS_KEY — the Test Management "Active API Key" (Settings > API Keys in the
     Test Management UI), sent as the API-TOKEN header — the same scheme and, in practice, the same
     key as BROWSERSTACK_TM_API_TOKEN already used for the JUnit-import endpoint in this workflow's
     `browserstack` job (confirmed live: v2 rejects HTTP Basic auth with username/access-key despite
     what BrowserStack's own public docs show for it).
     BROWSERSTACK_PROJECT_ID — defaults to "PR-2" ("ASR – Milestone 1.0"), the project's API
     identifier (distinct from the 4185270 numeric id in this file's browserstackFolderUrl, which is
     only a UI id, not an API one).

Degrades like blob-helpers.sh and ci-reports-login: missing credentials, an API error, or a result
that looks implausibly small (more than half the existing stories vanishing — almost certainly a bug
here, not 8 stories actually losing every test overnight) all leave the existing file untouched and
print a GitHub Actions notice/warning, rather than overwriting good data with a bad or partial sync.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

API_BASE = "https://test-management.browserstack.com/api/v2"
JIRA_KEY_RE = re.compile(r"^COMP-\d+$")


def notice(msg: str) -> None:
    print(f"::notice::{msg}")


def warning(msg: str) -> None:
    print(f"::warning title=BrowserStack sync::{msg}")


class Api:
    def __init__(self, access_key: str):
        self.access_key = access_key

    def get(self, path: str) -> dict:
        url = f"{API_BASE}{path}"
        req = urllib.request.Request(url, headers={"API-TOKEN": self.access_key, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = json.loads(resp.read())
        except urllib.error.HTTPError as e:
            # Error-response bodies never carry a session cookie or anything auth-derived here (the
            # credential only ever goes out in the Authorization header, never echoed back), so this
            # is safe to surface in full rather than just the status code.
            raise RuntimeError(f"HTTP {e.code} for {url}: {e.read()[:500]!r}") from e
        if not body.get("success", True):
            raise RuntimeError(f"{url}: {json.dumps(body)[:300]}")
        return body

    def paginate(self, path: str, items_key: str):
        page = 1
        while True:
            sep = "&" if "?" in path else "?"
            body = self.get(f"{path}{sep}p={page}&page_size=300")
            items = body.get(items_key, [])
            yield from items
            info = body.get("info") or {}
            if not info.get("next") or not items:
                return
            page += 1


def fetch_folder_areas(api: Api, project_id: str) -> dict:
    """folder id -> root ancestor's name (the "area" shown on the dashboard). Folders are two levels
    deep in practice (an area, e.g. "Admin portal", holding one sub-folder per story, e.g. "COMP-17",
    which holds the cases) but this walks to whatever depth actually exists rather than assuming that."""
    by_id, to_visit = {}, []
    for f in api.paginate(f"/projects/{project_id}/folders", "folders"):
        by_id[f["id"]] = {"name": f["name"], "parent_id": f.get("parent_id")}
        if f.get("sub_folders_count"):
            to_visit.append(f["id"])
    while to_visit:
        folder_id = to_visit.pop()
        for sub in api.paginate(f"/projects/{project_id}/folders/{folder_id}/sub-folders", "folders"):
            if sub["id"] in by_id:
                continue
            by_id[sub["id"]] = {"name": sub["name"], "parent_id": sub.get("parent_id")}
            if sub.get("sub_folders_count"):
                to_visit.append(sub["id"])

    areas = {}
    for folder_id in by_id:
        node, seen = folder_id, set()
        while node in by_id and node not in seen:
            seen.add(node)
            parent = by_id[node]["parent_id"]
            if parent is None or parent not in by_id:
                break
            node = parent
        areas[folder_id] = by_id.get(node, {}).get("name", "Unknown")
    return areas


def jira_key_for(case: dict):
    for issue in case.get("issues") or []:
        if isinstance(issue, dict):
            key, kind = issue.get("jira_id"), issue.get("issue_type")
        else:  # some API responses give plain strings instead of {jira_id, issue_type}
            key, kind = issue, "jira"
        if key and kind == "jira" and JIRA_KEY_RE.match(key):
            return key
    return None


def main() -> int:
    out_path = sys.argv[1]
    with open(out_path, encoding="utf-8") as f:
        existing = json.load(f)

    access_key = os.environ.get("BROWSERSTACK_ACCESS_KEY")
    if not access_key:
        notice(f"BROWSERSTACK_ACCESS_KEY not set; keeping the existing {out_path}")
        return 0
    project_id = os.environ.get("BROWSERSTACK_PROJECT_ID", "PR-2")

    try:
        with open(os.path.join(os.path.dirname(out_path), "milestone-stories.json"), encoding="utf-8") as f:
            titles = {s["key"]: s["title"] for s in json.load(f)["stories"]}
    except (OSError, KeyError, json.JSONDecodeError) as e:
        warning(f"could not read milestone-stories.json for story titles, continuing without them: {e}")
        titles = {}

    api = Api(access_key)
    try:
        areas = fetch_folder_areas(api, project_id)
        cases, stories = {}, {}
        for case in api.paginate(f"/projects/{project_id}/test-cases", "test_cases"):
            story = jira_key_for(case)
            if not story:
                continue
            tc_id, folder_id = case["identifier"], case["folder_id"]
            cases[tc_id] = {"story": story, "area": areas.get(folder_id, "Unknown"), "folder": folder_id,
                            "testId": tc_id}
            stories.setdefault(story, titles.get(story, story))
    except (urllib.error.URLError, RuntimeError, KeyError) as e:
        warning(f"sync failed, keeping the existing {out_path}: {e}")
        return 0

    if not stories:
        warning(f"sync returned no story-linked test cases; keeping the existing {out_path}")
        return 0
    existing_count = len(existing.get("stories", {}))
    if existing_count and len(stories) < existing_count / 2:
        warning(f"sync found only {len(stories)} covered stories, down from {existing_count}; this looks "
                 f"like a bug in the sync rather than {existing_count - len(stories)} stories losing every "
                 f"test overnight, so keeping the existing {out_path}")
        return 0

    existing["_comment"] = ("BrowserStack Test Management test cases (project ASR – Milestone 1.0) and the "
                             "Jira stories they cover. Synced automatically from the Test Management API "
                             "(COMP-1706) on every test-reports-publish run; do not hand-edit — edit the "
                             "test cases in BrowserStack instead.")
    existing["stories"], existing["cases"] = stories, cases
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(existing, f, indent=2, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    print(f"browserstack-cases.json synced: {len(stories)} stories, {len(cases)} test cases")
    return 0


if __name__ == "__main__":
    sys.exit(main())
