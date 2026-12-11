#!/usr/bin/env python3
"""jira-set-estimate.py — set the Story Point Estimate field on a Jira work item.

Why this exists: `acli` exposes no CLI flag to edit custom fields or story points on
existing items (the hatch only exists on create via `additionalAttributes` in `--from-json`).
This script resolves authentication from `acli` (or environment variables) and updates
the Story Point Estimate field via Jira REST API, then reads it back to verify.

Usage
-----
  jira-set-estimate.py KEY POINTS [--apply] [--field FIELD_ID] [--acli ACLI]

Examples:
  ACLI=acli-comp python3 .claude/skills/prepare-refinement/scripts/jira-set-estimate.py COMP-2426 2
  ACLI=acli-comp python3 .claude/skills/prepare-refinement/scripts/jira-set-estimate.py COMP-2426 2 --apply
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from typing import NoReturn

ACLI = "acli"
_AUTH_SITE: str | None = None
_AUTH_HEADER: str | None = None

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_NO_SITE = 5
EXIT_NOT_LANDED = 6

WRAPPER_RE = re.compile(r"acli-[A-Za-z0-9][A-Za-z0-9._-]*")
DOC_NAMES = ("AGENTS.md", "CLAUDE.md", os.path.join(".claude", "CLAUDE.md"))


def verdict(status: str, msg: str) -> None:
    sys.stdout.write(f"{status}: {msg} [site={_AUTH_SITE or 'unresolved'} via {ACLI}]\n")
    sys.stdout.flush()


def die(msg: str, code: int = EXIT_ERROR) -> NoReturn:
    sys.stdout.flush()
    print(f"error: {msg}", file=sys.stderr, flush=True)
    verdict("FAILED", str(msg).strip().splitlines()[0].rstrip().rstrip(":"))
    sys.exit(code)


def wrappers_on_path() -> list[str]:
    found = set()
    for directory in os.environ.get("PATH", "").split(os.pathsep):
        try:
            entries = os.listdir(directory or ".")
        except OSError:
            continue
        for name in entries:
            if WRAPPER_RE.fullmatch(name) and os.access(os.path.join(directory, name), os.X_OK):
                found.add(name)
    return sorted(found)


def pinned_wrapper(candidates: list[str], start: str | None = None
                   ) -> tuple[list[str], str | None, tuple[list[str], str] | None]:
    directory = os.path.abspath(start or os.getcwd())
    home = os.path.abspath(os.path.expanduser("~"))
    missing: tuple[list[str], str] | None = None
    while True:
        for doc in DOC_NAMES:
            path = os.path.join(directory, doc)
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    text = fh.read()
            except OSError:
                continue
            named = sorted(set(WRAPPER_RE.findall(text)))
            installed = [n for n in named if n in candidates]
            if installed:
                return installed, path, missing
            if named and missing is None:
                missing = (named, path)
        parent = os.path.dirname(directory)
        if parent == directory or directory == home:
            return [], None, missing
        directory = parent


def resolve_acli(explicit: str | None) -> str:
    if explicit:
        return explicit
    from_env = os.environ.get("ACLI")
    if from_env:
        return from_env

    candidates = wrappers_on_path()
    if not candidates:
        return "acli"

    pinned, doc, missing = pinned_wrapper(candidates)
    if len(pinned) == 1:
        return pinned[0]

    lines = ["this machine has more than one Atlassian site and no wrapper was chosen",
             f"  site-pinned wrappers on PATH: {', '.join(candidates)}"]
    if len(pinned) > 1:
        lines.append(f"  {doc} names several ({', '.join(pinned)}) — it cannot be read as a pin")
    elif missing:
        lines.append(f"  {missing[1]} asks for {', '.join(missing[0])}, which is not on PATH")
    else:
        lines.append("  no acli-<alias> is named in any AGENTS.md/CLAUDE.md above current directory")
    die("\n".join(lines), EXIT_NO_SITE)


def get_wrapper_home(cmd: str) -> str:
    proc = subprocess.run(["which", cmd], capture_output=True, text=True)
    wrapper_path = proc.stdout.strip()
    if wrapper_path and os.path.isfile(wrapper_path):
        try:
            with open(wrapper_path, "r", encoding="utf-8") as f:
                content = f.read()
                m = re.search(r"HOME=[\"']?([^\s\"']+)[\"']?", content)
                if m:
                    return os.path.expanduser(m.group(1))
        except OSError:
            pass
    return os.path.expanduser("~")


def _run_quietly(cmd: list[str]) -> subprocess.CompletedProcess | None:
    """Run a keychain tool; None when it is missing or not executable on this OS."""
    try:
        return subprocess.run(cmd, capture_output=True, text=True)
    except OSError:
        return None


def get_credentials(acli_cmd: str) -> tuple[str, str, str]:
    """Returns (site, email, api_token)."""
    global _AUTH_SITE
    env_token = os.environ.get("JIRA_API_TOKEN") or os.environ.get("ATLASSIAN_API_TOKEN")
    env_email = os.environ.get("JIRA_EMAIL") or os.environ.get("ATLASSIAN_EMAIL")
    env_site = os.environ.get("JIRA_SITE") or os.environ.get("ATLASSIAN_SITE")

    if env_token and env_email and env_site:
        site = env_site.replace("https://", "").replace("http://", "").rstrip("/")
        _AUTH_SITE = site
        return site, env_email, env_token

    wrapper_home = get_wrapper_home(acli_cmd)
    candidate_configs = [
        os.path.join(wrapper_home, ".config", "acli", "jira_config.yaml"),
        os.path.expanduser("~/.config/acli/jira_config.yaml"),
    ]

    config_site, config_email, account_id, cloud_id = None, None, None, None
    for cfg in candidate_configs:
        if os.path.isfile(cfg):
            try:
                with open(cfg, "r", encoding="utf-8") as f:
                    for line in f:
                        if "site:" in line and not config_site:
                            config_site = line.split("site:")[1].strip()
                        elif "email:" in line and not config_email:
                            config_email = line.split("email:")[1].strip()
                        elif "account_id:" in line and not account_id:
                            account_id = line.split("account_id:")[1].strip()
                        elif "cloud_id:" in line and not cloud_id:
                            cloud_id = line.split("cloud_id:")[1].strip()
            except OSError:
                pass
            if config_site and (config_email or account_id):
                break

    site = env_site or config_site
    email = env_email or config_email

    if not site:
        proc = subprocess.run([acli_cmd, "jira", "auth", "status"], capture_output=True, text=True)
        m = re.search(r"Site:\s*(\S+)", proc.stdout + proc.stderr)
        if m:
            site = m.group(1).replace("https://", "").replace("http://", "").rstrip("/")

    if not site:
        die(f"could not determine Jira site from acli or environment")

    _AUTH_SITE = site

    if env_token and email:
        return site, email, env_token

    # Retrieve from Keychain (macOS) or Keyring
    token = None
    if cloud_id and account_id:
        account_key = f"jira:{cloud_id}:{account_id}"
        # Try macOS security command
        proc = _run_quietly(["security", "find-generic-password", "-s", "acli", "-a", account_key, "-w"])
        if proc and proc.returncode == 0 and proc.stdout.strip():
            raw = proc.stdout.strip()
            if raw.startswith("go-keyring-base64:"):
                raw = raw[len("go-keyring-base64:"):]
            try:
                token = base64.b64decode(raw).decode("utf-8")
            except Exception:
                token = raw
        if not token:
            # Try secret-tool on Linux
            proc = _run_quietly(["secret-tool", "lookup", "service", "acli", "account", account_key])
            if proc and proc.returncode == 0 and proc.stdout.strip():
                token = proc.stdout.strip()

    if not token or not email:
        die("could not find Jira credentials in acli config/keychain; set JIRA_EMAIL and JIRA_API_TOKEN")

    return site, email, token


def api_request(site: str, auth_header: str, path: str, method: str = "GET", data: dict | None = None) -> tuple[int, dict | None]:
    url = f"https://{site}{path}"
    headers = {
        "Authorization": auth_header,
        "Accept": "application/json",
        "Content-Type": "application/json"
    }
    body = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as resp:
            status = resp.status
            resp_body = resp.read().decode("utf-8")
            return status, json.loads(resp_body) if resp_body else None
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8")
        try:
            return e.code, json.loads(err_body)
        except Exception:
            return e.code, {"error": err_body}
    except Exception as e:
        die(f"network error calling {url}: {e}")


def find_estimate_field(site: str, auth_header: str, key: str, explicit_field: str | None) -> str:
    if explicit_field:
        return explicit_field

    status, meta = api_request(site, auth_header, f"/rest/api/3/issue/{key}/editmeta")
    if status == 200 and meta and "fields" in meta:
        fields = meta["fields"]
        for fid, fdef in fields.items():
            name = (fdef.get("name") or "").lower()
            schema = fdef.get("schema") or {}
            custom = schema.get("custom") or ""
            if "jsw-story-points" in custom or name in ("story point estimate", "story points"):
                return fid

    # Fallback to standard Jira Cloud customfield_10016
    return "customfield_10016"


def parse_points(val_str: str) -> float | int:
    try:
        f = float(val_str)
        return int(f) if f.is_integer() else f
    except ValueError:
        die(f"invalid story points value {val_str!r}; must be a number (e.g. 1, 2, 3, 5, 8, 13)")


def main() -> None:
    global ACLI
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("key", help="Jira work item key (e.g. COMP-2426)")
    parser.add_argument("points", help="Story point estimate (e.g. 1, 2, 3, 5, 8, 13)")
    parser.add_argument("--apply", action="store_true", help="write to Jira (default is dry-run preview)")
    parser.add_argument("--field", help="Jira custom field ID (defaults to auto-detecting Story point estimate)")
    parser.add_argument("--acli", help="explicit acli executable or wrapper")

    args = parser.parse_args()
    key = args.key.upper().strip()
    target_points = parse_points(args.points)

    ACLI = resolve_acli(args.acli)
    site, email, token = get_credentials(ACLI)
    auth_bytes = f"{email}:{token}".encode("utf-8")
    auth_header = f"Basic {base64.b64encode(auth_bytes).decode('ascii')}"

    field_id = find_estimate_field(site, auth_header, key, args.field)

    # Read current value
    status, issue_data = api_request(site, auth_header, f"/rest/api/3/issue/{key}?fields={field_id}")
    if status != 200 or not issue_data:
        die(f"could not read issue {key} (HTTP {status}): {issue_data}")

    current_val = (issue_data.get("fields") or {}).get(field_id)

    if current_val == target_points:
        verdict("NOTHING", f"{key}: story point estimate is already {target_points}")
        sys.exit(EXIT_OK)

    if not args.apply:
        curr_str = "unset" if current_val is None else str(current_val)
        verdict("DRY-RUN", f"{key}: would update story point estimate ({field_id}) from {curr_str} to {target_points} — re-run with --apply")
        sys.exit(EXIT_OK)

    # Apply update
    update_payload = {"fields": {field_id: target_points}}
    status, resp = api_request(site, auth_header, f"/rest/api/3/issue/{key}", method="PUT", data=update_payload)
    if status not in (200, 204):
        die(f"failed to update {key} (HTTP {status}): {resp}", EXIT_NOT_LANDED)

    # Read back to verify
    status, readback_data = api_request(site, auth_header, f"/rest/api/3/issue/{key}?fields={field_id}")
    if status != 200 or not readback_data:
        die(f"failed to read back {key} after update", EXIT_NOT_LANDED)

    new_val = (readback_data.get("fields") or {}).get(field_id)
    if new_val != target_points:
        die(f"verification failed: sent {target_points}, but field {field_id} reads {new_val}", EXIT_NOT_LANDED)

    verdict("OK", f"{key}: story point estimate set to {target_points} (read back: {new_val})")


if __name__ == "__main__":
    main()
