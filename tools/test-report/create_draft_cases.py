#!/usr/bin/env python3
"""Create draft BrowserStack test cases from a manifest (COMP-1710).

For each milestone-1.0 story in the manifest that has zero BrowserStack coverage, creates 1-2 draft
test cases via the Test Management v2 API, tagged "auto-generated" + "needs-review" so Shanice and
Selwyn can tell at a glance these are AI-drafted starting points — not verified, not automated — to
check against the running app and turn into real (ideally automated) coverage.

Usage: create_draft_cases.py <manifest.json> [--dry-run]

--dry-run prints what would be created (folder resolution included) without calling the create
endpoints, so a manifest can be sanity-checked before it touches the shared BrowserStack project.

Env: BROWSERSTACK_ACCESS_KEY (same "Active API Key" / API-TOKEN header as sync_browserstack_cases.py
     and the JUnit-import step), BROWSERSTACK_PROJECT_ID (default "PR-2").

Idempotent: a story's sub-folder is created only if missing, and a case is skipped (not duplicated)
when a case with the same title already exists in that sub-folder — safe to re-run after a partial
failure, or after a one-case proof-of-concept run.
"""
import json
import os
import sys
import urllib.error
import urllib.request

API_BASE = "https://test-management.browserstack.com/api/v2"
JIRA_HOST = "https://topsectorlogistiek.atlassian.net"
TAGS = ["auto-generated", "needs-review"]
DRAFT_NOTE = (
    "<p>Auto-generated draft (COMP-1710), from the Jira story's description — not yet verified "
    "against the running app. Review before trusting; see the linked issue for full acceptance "
    "criteria.</p>"
)


def warn(msg: str) -> None:
    print(f"::warning title=create_draft_cases::{msg}")


class Api:
    def __init__(self, access_key: str):
        self.access_key = access_key

    def _request(self, method: str, path: str, body: dict | None = None) -> dict:
        url = f"{API_BASE}{path}"
        data = json.dumps(body).encode() if body is not None else None
        headers = {"API-TOKEN": self.access_key, "Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read())
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"HTTP {e.code} for {method} {url}: {e.read()[:500]!r}") from e

    def get(self, path: str) -> dict:
        return self._request("GET", path)

    def post(self, path: str, body: dict) -> dict:
        return self._request("POST", path, body)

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


def find_or_create_folder(api: Api, project_id: str, name: str, parent_id: int, dry_run: bool):
    for f in api.paginate(f"/projects/{project_id}/folders/{parent_id}/sub-folders", "folders"):
        if f["name"] == name:
            return f["id"]
    if dry_run:
        print(f"  [dry-run] would create folder {name!r} under parent {parent_id}")
        return None
    resp = api.post(f"/projects/{project_id}/folders", {"folder": {"name": name, "parent_id": parent_id}})
    return resp["folder"]["id"]


def existing_titles(api: Api, project_id: str, folder_id: int) -> dict:
    """title -> identifier of the cases already in a story folder."""
    if folder_id is None:
        return {}
    body = api.get(f"/projects/{project_id}/test-cases?folder_id={folder_id}&minify=true")
    return {c["title"]: c.get("identifier") for c in body.get("test_cases", [])}


def main() -> int:
    manifest_path = sys.argv[1]
    dry_run = "--dry-run" in sys.argv[2:]
    out_path = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv[2:] else None
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)
    default_tags = manifest.get("tags", TAGS)
    default_note = manifest.get("description", DRAFT_NOTE)

    access_key = os.environ.get("BROWSERSTACK_ACCESS_KEY")
    if not access_key:
        print("BROWSERSTACK_ACCESS_KEY not set; nothing created")
        return 0
    project_id = os.environ.get("BROWSERSTACK_PROJECT_ID", "PR-2")
    api = Api(access_key)

    root_by_name = {f["name"]: f["id"] for f in api.paginate(f"/projects/{project_id}/folders", "folders")}

    created, skipped, results = [], [], []
    for story, entry in manifest["stories"].items():
        area = entry["area"]
        root_id = root_by_name.get(area)
        if root_id is None:
            warn(f"{story}: area {area!r} has no matching root folder in BrowserStack; skipping")
            continue
        folder_id = find_or_create_folder(api, project_id, story, root_id, dry_run)
        have = existing_titles(api, project_id, folder_id) if not dry_run else {}
        for case in entry["cases"]:
            title = case["title"]
            ref = case.get("ref")
            if title in have:
                skipped.append((story, title))
                results.append({"story": story, "title": title, "ref": ref, "identifier": have[title], "created": False})
                continue
            body = {
                "test_case": {
                    "name": title,
                    "description": case.get("description", default_note),
                    "test_case_steps": case["steps"],
                    "issues": [story],
                    "issue_tracker": {"name": "jira", "host": JIRA_HOST},
                    "tags": case.get("tags", default_tags),
                    "case_type": "Functional",
                    "priority": "Medium",
                }
            }
            if case.get("preconditions"):
                body["test_case"]["preconditions"] = f"<p>{case['preconditions']}</p>"
            if dry_run:
                print(f"  [dry-run] would create {story}/{title!r} ({len(case['steps'])} steps)")
                created.append((story, title, None))
                continue
            resp = api.post(f"/projects/{project_id}/folders/{folder_id}/test-cases", body)
            tc = resp["data"]["test_case"]
            created.append((story, title, tc["identifier"]))
            results.append({"story": story, "title": title, "ref": ref, "identifier": tc["identifier"], "created": True})
            print(f"{story}: created {tc['identifier']} {title!r}")

    print(f"\n{len(created)} case(s) created, {len(skipped)} already present (skipped)")
    for story, title in skipped:
        print(f"  skipped (already exists): {story} {title!r}")
    if out_path:
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2, ensure_ascii=False)
            f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
