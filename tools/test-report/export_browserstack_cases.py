#!/usr/bin/env python3
"""Export every BrowserStack Test Management case to one JSON file (COMP-1341).

The API key only exists as a GitHub secret, so whoever maps Playwright tests to cases, or writes
tests for a story, works from this export instead of the API. Read-only.

Usage: export_browserstack_cases.py <out.json>
Env:   BROWSERSTACK_ACCESS_KEY (API-TOKEN header), BROWSERSTACK_PROJECT_ID (default "PR-2").
"""
import json
import os
import sys
import urllib.error
import urllib.request

API_BASE = "https://test-management.browserstack.com/api/v2"


class Api:
    def __init__(self, access_key: str):
        self.access_key = access_key

    def get(self, path: str) -> dict:
        url = f"{API_BASE}{path}"
        req = urllib.request.Request(url, headers={"API-TOKEN": self.access_key, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read())
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"HTTP {e.code} for {url}: {e.read()[:500]!r}") from e

    def paginate(self, path: str, items_key: str):
        page = 1
        while True:
            sep = "&" if "?" in path else "?"
            body = self.get(f"{path}{sep}p={page}&page_size=300")
            items = body.get(items_key, [])
            yield from items
            if not (body.get("info") or {}).get("next") or not items:
                return
            page += 1


def folders(api: Api, project_id: str) -> dict:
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
    return by_id


def path_of(by_id: dict, folder_id) -> list:
    names, node, seen = [], folder_id, set()
    while node in by_id and node not in seen:
        seen.add(node)
        names.append(by_id[node]["name"])
        node = by_id[node]["parent_id"]
    return list(reversed(names))


def main() -> int:
    out_path = sys.argv[1]
    access_key = os.environ.get("BROWSERSTACK_ACCESS_KEY")
    if not access_key:
        print("::error::BROWSERSTACK_ACCESS_KEY not set")
        return 1
    project_id = os.environ.get("BROWSERSTACK_PROJECT_ID", "PR-2")
    api = Api(access_key)
    by_id = folders(api, project_id)
    cases = []
    for c in api.paginate(f"/projects/{project_id}/test-cases", "test_cases"):
        if "test_case_steps" not in c and "steps" not in c:
            detail = api.get(f"/projects/{project_id}/test-cases/{c['identifier']}")
            c = {**c, **(detail.get("test_case") or detail.get("data", {}).get("test_case") or {})}
        stories = [i.get("jira_id") if isinstance(i, dict) else i for i in c.get("issues") or []]
        folder_path = path_of(by_id, c.get("folder_id"))
        cases.append({
            "identifier": c.get("identifier"),
            "title": c.get("title"),
            "folder_id": c.get("folder_id"),
            "folder_path": folder_path,
            "area": folder_path[0] if folder_path else None,
            "stories": [s for s in stories if s],
            "tags": c.get("tags") or [],
            "automation_status": c.get("automation_status"),
            "custom_fields": c.get("custom_fields"),
            "preconditions": c.get("preconditions"),
            "description": c.get("description"),
            "steps": c.get("test_case_steps") or c.get("steps"),
        })
    cases.sort(key=lambda c: int(str(c["identifier"]).split("-")[-1]) if str(c["identifier"]).split("-")[-1].isdigit() else 0)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"project": project_id, "count": len(cases), "cases": cases}, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"exported {len(cases)} test cases to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
