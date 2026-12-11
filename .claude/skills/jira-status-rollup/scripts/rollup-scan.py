#!/usr/bin/env python3
"""Read-only scan for the jira-status-rollup skill.

Builds the ticket cloud of every open Story, Bug and Taak in scope and prints
what the skill acts on: roll-up candidates, lagging parents, open tickets under
a Done parent, strays and membership repairs. Writes nothing to Jira.

Usage:
    rollup-scan.py                       # every open Story, Bug, Taak, Subtask in COMP
    rollup-scan.py COMP-35 COMP-774      # these parents only
    rollup-scan.py --jql 'project = COMP AND labels = "milestone-1.1"'
    rollup-scan.py --list "Roll-up: strays" COMP-1 COMP-2
                                         # only print a titled Jira list link for these keys
    rollup-scan.py --filter-setup        # print the commands that create the saved filters you lack

Output: rollup.json and rollup.md in --out (default $CLAUDE_JOB_DIR/tmp, else
$TMPDIR), and a summary on stdout. The last line is the verdict: "OK: ..." for a
complete scan, "INCOMPLETE: ..." (exit 2) when a read failed. An incomplete scan
is not a basis for any write.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ACLI = os.environ.get("ACLI", "acli-comp")
SITE = "https://topsectorlogistiek.atlassian.net"
PROJECT = "COMP"
DEFAULT_JQL = (
    f"project = {PROJECT} AND statusCategory != Done "
    "AND issuetype in (Story, Bug, Taak, Subtask)"
)
VIEW_FIELDS = "summary,status,issuetype,parent,issuelinks,labels,subtasks,description"
PO_TYPES = {"Story", "Bug"}  # read by the PO: a Story moves to Ready for Testing QA at most, a Bug never
AGENT_TYPES = {"Taak", "Subtask"}
TEST_SUBTASK = "create manual and automated tests for"
# "not part of story X" says the opposite; the lookbehind keeps it from making the ticket a member of X.
BACKREF = re.compile(r"(?<!\bnot )part of story\s+(" + PROJECT + r"-\d+)", re.I)
# A cloud grows until no new member turns up; clouds[p] stops cycles. This cap only guards against a
# runaway: reaching it makes the scan INCOMPLETE, never a silently cut cloud with open work below the cut.
MAX_PASSES = 50
# A parent moves forward only. A parent in a status this list does not name is never moved: its place in
# the workflow is unknown, so the scan lists it for a human instead of ranking it.
STATUS_ORDER = ["To Do", "Refinement", "Ready for dev", "Doing", "In Review",
                "Ready for Testing QA", "Testing QA", "Test ready PO", "Done"]


def rank(status: str) -> int:
    """Position in STATUS_ORDER; an unknown status ranks as early. Use it for a member's progress only,
    never to decide a parent's move: check the parent with `status in STATUS_ORDER` first."""
    return STATUS_ORDER.index(status) if status in STATUS_ORDER else 0


DOING = rank("Doing")  # Jira's status category is no guide: Ready for Testing QA sits in "To Do"

failures: list[str] = []


def acli(*args: str, tries: int = 3) -> str | None:
    """Run one acli read. acli exits 0 on some failures, so the text decides: its error line starts
    with "✗". Only the start counts: a ticket's own JSON (summary, description) may contain "✗"."""
    out = ""
    for _ in range(tries):
        proc = subprocess.run([ACLI, *args], capture_output=True, text=True)
        out = proc.stdout
        if proc.returncode == 0 and not out.lstrip().startswith("✗"):
            return out
        out = out.strip() or proc.stderr.strip()
    failures.append(" ".join(args)[:120] + " -> " + out[:160])
    return None


def parse_json(out: str):
    starts = [i for i in (out.find("{"), out.find("[")) if i >= 0]
    return json.loads(out[min(starts):])


def brief(issue: dict) -> dict:
    """The fields Jira embeds for a parent, a subtask or a linked ticket."""
    f = issue.get("fields") or {}
    status = f.get("status") or {}
    return {
        "key": issue["key"],
        "type": (f.get("issuetype") or {}).get("name", "?"),
        "status": status.get("name", "?"),
        "cat": (status.get("statusCategory") or {}).get("key", "?"),
        "summary": f.get("summary", ""),
    }


def adf_text(node) -> str:
    """The whole description as plain text. A smart link (inlineCard) to a ticket reads as its key,
    so "part of story <card COMP-35>" matches BACKREF like the typed key does."""
    if isinstance(node, str):
        return node
    parts: list[str] = []

    def walk(n):
        if isinstance(n, dict):
            if n.get("type") == "text":
                parts.append(n.get("text", ""))
            elif n.get("type") in ("inlineCard", "blockCard"):
                m = re.search(r"/browse/(" + PROJECT + r"-\d+)", (n.get("attrs") or {}).get("url", ""))
                parts.append(m.group(1) if m else "")
            for child in n.get("content", []) or []:
                walk(child)
        elif isinstance(n, list):
            for child in n:
                walk(child)

    walk(node)
    return " ".join(parts)


def named_stories(description) -> list[str]:
    """Every story the description says the ticket is part of, in order."""
    return [k.upper() for k in BACKREF.findall(adf_text(description))]


def named_story(description) -> str | None:
    return next(iter(named_stories(description)), None)


def fetch(key: str) -> dict | None:
    out = acli("jira", "workitem", "view", key, "--json", "--fields", VIEW_FIELDS)
    if out is None:
        return None
    try:
        doc = parse_json(out)
    except (ValueError, json.JSONDecodeError):
        failures.append(f"view {key} -> unparseable output")
        return None
    f = doc["fields"]
    node = brief(doc)
    node["labels"] = f.get("labels") or []
    node["parent"] = brief(f["parent"]) if f.get("parent") else None
    node["children"] = [brief(s) for s in f.get("subtasks") or []]
    links = []
    for link in f.get("issuelinks") or []:
        # inwardIssue present: the other ticket is the source, e.g. it blocks this one
        other = link.get("inwardIssue") or link.get("outwardIssue")
        if not other:
            continue
        links.append({**brief(other), "link": link["type"]["name"],
                      "dir": "in" if link.get("inwardIssue") else "out"})
    node["links"] = links
    node["names_story"] = named_story(f.get("description"))
    return node


EMPTY_RESULT = re.compile(r"\s*No (work ?items?|issues?)( were)? found\.?\s*$", re.I)


def search(jql: str, fields: str = "key,status,issuetype,summary,labels") -> list[dict] | None:
    """Every row of a JQL search. "key" alone is not a field: acli then returns null rows."""
    out = acli("jira", "workitem", "search", "--jql", jql, "--json", "--paginate", "--fields", fields)
    if out is None:
        return None
    if "[" not in out and "{" not in out:
        # An empty result is "[]". Some acli versions print a "No work items found" line instead; any
        # other text without JSON is an error acli exited 0 on, and an empty list would hide the lost read.
        if EMPTY_RESULT.match(out):
            return []
        failures.append(f"search {jql[:80]} -> no JSON: {out.strip()[:120]!r}")
        return None
    try:
        rows = parse_json(out)
    except json.JSONDecodeError:
        failures.append(f"search {jql[:80]} -> unparseable output")
        return None
    result = []
    for row in rows if isinstance(rows, list) else []:
        if not row:
            failures.append(f"search {jql[:80]} -> a null row")
            return None
        b = brief(row)
        f = row.get("fields") or {}
        b["labels"] = f.get("labels") or []
        if "description" in fields.split(","):
            b["names_stories"] = named_stories(f.get("description"))
        result.append(b)
    return result


# Every list the report can print: what the tickets in it are, and what the user does with them.
# The report repeats both lines each run, so a list read weeks later still explains itself.
LISTS = {
    "Roll-up: fix list": (
        "Parents the skill did not move: an advised move on a Story or Bug, a parent judged not done, "
        "a parent with only wontfix members, a parent in a status the scan does not know, "
        "and open tickets that block a Done ticket.",
        "Open each one and make the move or the decision; the report gives the reason for each ticket."),
    "Roll-up: advised moves": (
        "Tickets whose status the skill may not change, with the status it advises.",
        "Move each one to the advised status, or leave it when you disagree with the reason."),
    "Roll-up: not done": (
        "Parents with every build ticket Done and an acceptance criterion that still has no evidence.",
        "Create the missing ticket, or change the criterion when it no longer applies."),
    "Roll-up: wontfix to decide": (
        "Parents whose members closed as wontfix, so nothing was delivered.",
        "Follow the advice for each one: wait for the duplicate, create a new child ticket, or close the parent as wontfix."),
    "Roll-up: parent to set by hand": (
        "Open Subtasks and Taaks whose parent is Done.",
        "Give each one an open parent in Jira (the report suggests where it could fit), or close it when the work is not needed."),
    "Roll-up: blocks a Done ticket": (
        "Open tickets with a Blocks link to a ticket that is Done.",
        "Remove the link when it is stale, or reopen the Done ticket when it closed too early."),
    "Roll-up: strays": (
        "Open Taaks in no ticket cloud: no parent, no Blocks link, no story named in the description.",
        "For each one: add a Blocks link to its Story, give it an Epic as parent, or close it."),
    "Roll-up: can close": (
        "Tickets the judgement found finished, which the skill may not close.",
        "Check a few, then close them all in one bulk edit."),
    "Roll-up: candidates": (
        "Open parents with every build ticket in their cloud Done; not judged yet.",
        "Nothing: the skill judges each one and proposes the move."),
    "Roll-up: lagging parents": (
        "Parents still before Doing while work below them has started.",
        "Nothing for a Taak, the skill moves it; move a Story or Bug to Doing yourself."),
}


def explain(title: str) -> list[str]:
    what, do = LISTS.get(title, ("", ""))
    return [f"What it is: {what}", f"What to do: {do}"] if what else []


def list_jql(keys) -> str:
    keys = sorted(set(keys), key=lambda k: int(k.split("-")[1]))
    return "key in (" + ", ".join(keys) + ") ORDER BY key ASC"


def list_url(keys) -> str:
    return SITE + "/issues/?jql=" + urllib.parse.quote(list_jql(keys))


def list_link(title: str, keys) -> str:
    """A Markdown link to a Jira list of these tickets; the title is the link text."""
    keys = set(keys)
    return f"[{title} ({len(keys)})]({list_url(keys)})" if keys else f"{title}: none"


def my_filters() -> dict[str, str] | None:
    """The user's own saved filters, lower-cased name to id. None when the read failed."""
    out = acli("jira", "filter", "list", "--my", "--json")
    if out is None:
        return None
    if "[" not in out and "{" not in out:
        return {}  # acli prints prose, not JSON, when there is nothing to list: the user has no filters
    try:
        doc = parse_json(out)
        rows = doc if isinstance(doc, list) else doc.get("values", [])
        return {f.get("name", "").strip().lower(): str(f["id"]) for f in rows}
    except (ValueError, AttributeError, KeyError, TypeError, json.JSONDecodeError):
        failures.append("filter list --my -> unparseable output")
        return None


def filter_setup() -> int:
    """Print one shell block that creates the saved filters the user lacks. acli cannot create a
    filter, so this goes to Jira's REST API with the user's own API token, which the block asks
    for at the prompt: the token is never an argument, a file or part of this output."""
    mine = my_filters()
    if mine is None:
        print("FAILED: could not read your saved filters: " + "; ".join(failures))
        return 2
    missing = [t for t in LISTS if t.lower() not in mine]
    if not missing:
        print(f"OK: you own a saved filter for each of the {len(LISTS)} roll-up lists; nothing to create")
        return 0
    status = acli("jira", "auth", "status") or ""
    email = (re.search(r"Email:\s*(\S+)", status) or [None, "<your Jira email>"])[1]
    host = SITE.removeprefix("https://")
    print(f"You have no saved filter for {len(missing)} of the {len(LISTS)} roll-up lists. Without one the "
          "list link still works; with one, the list keeps its title and one stable URL inside Jira.")
    print("Create an API token at https://id.atlassian.com/manage-profile/security/api-tokens, "
          "then run this in a terminal. It asks for the token and prints one line for each filter; 200 means created.")
    print()
    body = r'{\"name\":\"$name\",\"jql\":\"key = ' + PROJECT + r'-1\"}'
    script = [
        'read -rsp "Jira API token: " T; echo',
        "for name in \\",
        *[f'  "{t}" \\' for t in missing],
        "; do",
        '  curl -sS -o /dev/null -w "%{http_code} $name\\n" -u "' + email + ':$T" \\',
        "    -H 'Content-Type: application/json' -X POST \\",
        f"    https://{host}/rest/api/3/filter \\",
        f'    -d "{body}"',
        "done; unset T",
    ]
    print("\n".join(script))
    print()
    print("Each new filter shows one placeholder ticket until the next roll-up run fills it.")
    print(f"OK: printed the setup for {len(missing)} missing filter(s)")
    return 0


def keys_in(jql: str) -> list[str]:
    return [k.upper() for k in re.findall(PROJECT + r"-\d+", jql, re.I)]


def saved_filter_link(title: str, keys) -> str | None:
    """Point the user's saved filter named exactly TITLE at these tickets, so the list has its
    title inside Jira too. acli cannot create a filter: the user makes it once, this updates it.
    None when no such filter exists or the update did not read back."""
    fid = (my_filters() or {}).get(title.strip().lower())
    if not fid:
        return None
    jql = list_jql(keys)
    if acli("jira", "filter", "update", "--id", fid, "--jql", jql, tries=1) is None:
        return None
    back = acli("jira", "filter", "view", "--id", fid, "--json")
    # Jira stores JQL in its own normal form (spacing, quoting, case), so the read-back is compared by
    # the tickets it names, not by its text.
    want = set(keys_in(jql))
    try:
        if back is None or set(keys_in(parse_json(back).get("jql", ""))) != want:
            failures.append(f"filter {fid} '{title}' did not read back with the new tickets")
            return None
    except (ValueError, AttributeError, json.JSONDecodeError):
        return None
    return f"[{title} ({len(set(keys))})]({SITE}/issues/?filter={fid})"


def blockers(node: dict) -> list[dict]:
    return [l for l in node["links"] if l["link"] == "Blocks" and l["dir"] == "in"]


def blocked(node: dict) -> list[dict]:
    return [l for l in node["links"] if l["link"] == "Blocks" and l["dir"] == "out"]


def is_test_subtask(member: dict) -> bool:
    return member["summary"].lower().startswith(TEST_SUBTASK)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("keys", nargs="*", help="parent tickets to scan; default: all open")
    ap.add_argument("--jql", help="scope as JQL instead of keys")
    ap.add_argument("--list", metavar="TITLE", help="print a titled Jira list link for KEYS and stop; "
                    "updates the user's saved filter of that name when one exists")
    ap.add_argument("--filter-setup", action="store_true",
                    help="print the commands that create the saved filters the user lacks, and stop")
    ap.add_argument("--out", help="output directory")
    ap.add_argument("--label-cloud", action="store_true",
                    help="also propose the story-key label for every cloud member, not only for repaired ones")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    if args.filter_setup:
        return filter_setup()

    if args.list:
        if not args.keys:
            ap.error("--list needs keys")
        keys = [k.upper() for k in args.keys]
        saved = saved_filter_link(args.list, keys)
        print(saved or list_link(args.list, keys))
        print("\n".join(explain(args.list)))
        if failures:
            print("FAILED: " + failures[0])
            return 2
        print("OK: saved filter updated" if saved else
              f"OK: plain list link; no saved filter of yours is named exactly '{args.list}' "
              "(--filter-setup prints how to create it)")
        return 0

    out_dir = Path(args.out or (os.environ.get("CLAUDE_JOB_DIR", "") and os.environ["CLAUDE_JOB_DIR"] + "/tmp")
                   or os.environ.get("TMPDIR") or tempfile.gettempdir())
    out_dir.mkdir(parents=True, exist_ok=True)
    pool = ThreadPoolExecutor(max_workers=args.workers)
    nodes: dict[str, dict] = {}

    def load(keys) -> None:
        todo = [k for k in dict.fromkeys(keys) if k not in nodes]
        if not todo:
            return
        print(f"  reading {len(todo)} tickets ...", file=sys.stderr)
        for key, node in zip(todo, pool.map(fetch, todo)):
            if node:
                nodes[key] = node

    # 1. Seeds: the tickets in scope.
    if args.keys:
        seeds = [k.upper() for k in args.keys]
        scope = "keys: " + ", ".join(seeds)
    else:
        scope = args.jql or DEFAULT_JQL
        rows = search(scope, "key,status")
        if rows is None:
            print("INCOMPLETE: the scope query failed: " + "; ".join(failures))
            return 2
        seeds = [r["key"] for r in rows]
    load(seeds)
    if args.keys:  # a named parent brings its children into scope, so a Done parent shows its open ones
        seeds += [c["key"] for k in list(seeds) if k in nodes for c in nodes[k]["children"]]
        load(seeds)

    # 2. Grow each parent's cloud: children, tickets that block it, and theirs.
    parents = [k for k in seeds if k in nodes and nodes[k]["type"] in PO_TYPES | {"Taak"}
               and nodes[k]["cat"] != "done"]
    clouds: dict[str, dict[str, dict]] = {p: {} for p in parents}
    # A Story or Bug that blocks a parent is a dependency: its status says nothing about the parent's
    # own work, so it is reported beside the cloud, never counted in it.
    deps: dict[str, dict[str, dict]] = {p: {} for p in parents}

    def grow(frontier: dict[str, list[str]]) -> None:
        """Add to each parent's cloud everything below the frontier keys, to the bottom."""
        for _ in range(MAX_PASSES):
            if not frontier:
                return
            load(k for ks in frontier.values() for k in ks)
            nxt: dict[str, list[str]] = {}
            for p, ks in frontier.items():
                for k in ks:
                    node = nodes.get(k)
                    if not node:
                        continue
                    # A Blocks link into a Story or Bug is a delivery. Into a Taak it is a prerequisite:
                    # a Taak whose blockers are Done is unblocked, not done, so its cloud is its Subtasks.
                    delivers = blockers(node) if nodes[p]["type"] in PO_TYPES else []
                    for m, via in [(c, "child") for c in node["children"]] + [(b, "blocks") for b in delivers]:
                        if m["key"] == p or m["key"] in clouds[p]:
                            continue
                        if m["type"] not in AGENT_TYPES:
                            deps[p].setdefault(m["key"], m)
                            continue
                        clouds[p][m["key"]] = {**m, "via": via if k == p else f"{via} of {k}"}
                        nxt.setdefault(p, []).append(m["key"])
            frontier = nxt
        if frontier:
            failures.append(f"cloud of {', '.join(sorted(frontier))} still growing after {MAX_PASSES} passes; "
                            "its members below that are unread")

    grow({p: [p] for p in parents})

    # 3. Tickets that name a PO parent in their description, and the story-key label.
    po_parents = [p for p in parents if nodes[p]["type"] in PO_TYPES]

    def named(p):
        # Jira's text search stems and drops stop words, so it also returns "not part of story <p>";
        # the description comes along so each hit is checked against BACKREF before it joins the cloud.
        return p, search(f'project = {PROJECT} AND description ~ "\\"part of story {p}\\""',
                         "key,status,issuetype,summary,labels,description")

    def labelled(p):
        return p, search(f'project = {PROJECT} AND labels = "{p}"', "key,status")

    print(f"  searching back-references for {len(po_parents)} Stories and Bugs ...", file=sys.stderr)
    repairs: dict[tuple[str, str], dict] = {}  # (ticket, story): a ticket can name one story and block another
    names: dict[str, list[dict]] = dict(pool.map(named, po_parents))
    found_by_name: dict[str, list[str]] = {}
    for p, rows in names.items():
        for m in rows or []:
            if m["key"] == p or m["type"] not in AGENT_TYPES or p not in m.get("names_stories", []):
                continue
            if m["key"] not in clouds[p]:
                clouds[p][m["key"]] = {**{k: m[k] for k in ("key", "type", "status", "cat", "summary")},
                                       "via": "names the story, no edge"}
                found_by_name.setdefault(p, []).append(m["key"])
                repairs[(m["key"], p)] = {"key": m["key"], "story": p, "status": m["status"], "add_blocks": True}
                if p not in m["labels"]:
                    repairs[(m["key"], p)]["add_label"] = p
    grow(found_by_name)  # a member found by name has children and blockers of its own
    with_cloud = [p for p in po_parents if clouds[p]] if args.label_cloud else []
    for p, rows in pool.map(labelled, with_cloud):
        if rows is None:
            continue  # the failed read is in failures; propose no label from a list we could not read
        have = {r["key"] for r in rows}
        for m in clouds[p].values():
            if m["type"] in AGENT_TYPES and m["key"] not in have:
                repairs.setdefault((m["key"], p), {"key": m["key"], "story": p, "status": m["status"]})["add_label"] = p

    # 4. Classify the parents. Every member is read first: a member found by the description search or on
    # the last depth pass has only its search row, and the wontfix label and Duplicate links live on the
    # full ticket. A member that cannot be read is a failure, so the scan reports INCOMPLETE.
    load(k for cloud in clouds.values() for k in cloud)
    candidates, lagging, in_progress, wontfix_only, unknown_status = [], [], [], [], []
    for p in parents:
        node, cloud = nodes[p], clouds[p]
        if not cloud:
            continue
        build = [m for m in cloud.values() if not is_test_subtask(m)]
        open_members = [m for m in build if m["cat"] != "done"]
        # A Done member labelled wontfix closed without delivering. Why decides what the parent needs.
        wontfix = []
        for m in build:
            full = nodes.get(m["key"]) or {}  # empty only when the read failed, which failures records
            if m["cat"] == "done" and "wontfix" in full.get("labels", []):
                wontfix.append({"key": m["key"], "summary": m["summary"], "duplicate_of": [
                    f"{l['key']} [{l['status']}]" for l in full.get("links", [])
                    if l["link"] == "Duplicate" and l["dir"] == "out"]})
        entry = {
            "key": p, "type": node["type"], "status": node["status"], "summary": node["summary"],
            "labels": node["labels"], "members": len(build), "open": len(open_members),
            "open_members": open_members, "done_members": [m for m in build if m["cat"] == "done"],
            "wontfix_members": wontfix,
            "dependencies": [f"{d['key']} {d['type']} [{d['status']}]" for d in deps[p].values()],
            "test_subtask": next((m for m in cloud.values() if is_test_subtask(m)), None),
            "writes": "comment only, advise the move" if node["type"] == "Bug" else "move + comment",
        }
        if not build:
            continue
        if node["status"] not in STATUS_ORDER:
            # Ranking it would put it before Doing and propose a move that can go backwards.
            entry["writes"] = "none: status not in the scan's workflow order"
            unknown_status.append(entry)
        elif not open_members and len(wontfix) == len(build):
            wontfix_only.append(entry)  # nothing was delivered: a human decides what the parent becomes
        elif not open_members:
            if node["type"] == "Taak":
                entry["target"] = "In Review" if "bug" in node["labels"] else "Done"
                if node["status"] == "In Review":  # it rests there until a human has seen the diff
                    entry["writes"] = "none, advise only: In Review waits for a human"
            else:
                # A Bug's move is only advised (its writes say so), but it is ranked like a Story: a Bug
                # already at or past Ready for Testing QA must not be advised back to it.
                entry["target"] = "Ready for Testing QA"
            if rank(node["status"]) < rank(entry["target"]):
                candidates.append(entry)
        elif rank(node["status"]) < DOING and any(m["cat"] != "new" or rank(m["status"]) >= DOING for m in build):
            entry["target"] = "Doing"
            if node["type"] == "Story":  # the one move the skill makes on a Story is to Ready for Testing QA
                entry["writes"] = "none, advise only"
            lagging.append(entry)
        else:
            in_progress.append(entry)

    # 5. Open tickets under a Done parent (re-parent by hand), or blocking a Done ticket (a stale link or an
    # early close). The two are separate facts: a ticket with both appears on both lists.
    reverse, reparent = [], []
    done_parents = {n["parent"]["key"] for n in nodes.values()
                    if n["cat"] != "done" and n["parent"] and n["parent"]["cat"] == "done"}
    load(done_parents)
    for k in seeds:
        n = nodes.get(k)
        if not n or n["cat"] == "done" or n["type"] not in AGENT_TYPES:
            continue
        parent_why = ([f"parent {n['parent']['key']} ({n['parent']['type']}) is {n['parent']['status']}"]
                      if n["parent"] and n["parent"]["cat"] == "done" else [])
        block_why = [f"blocks {b['key']} ({b['type']}), which is {b['status']}"
                     for b in blocked(n) if b["cat"] == "done"]
        if not parent_why and not block_why:
            continue
        homes: dict[str, str] = {}

        def offer(t, why):
            if t and t["cat"] != "done" and t["type"] in PO_TYPES | {"Taak", "Epic"} and t["key"] != k:
                homes.setdefault(t["key"], f"{t['key']} {t['type']} [{t['status']}] {t['summary'][:60]} ({why})")

        for l in n["links"]:
            offer(l, "linked: " + l["link"])
        gp = nodes.get(n["parent"]["key"]) if n["parent"] else None
        if gp:
            offer(gp["parent"], "parent of the Done parent")
            for l in gp["links"]:
                offer(l, "linked from the Done parent: " + l["link"])
        if n["names_story"] and n["names_story"] in nodes:
            offer(nodes[n["names_story"]], "named in the description")
        row = {"key": k, "type": n["type"], "status": n["status"], "summary": n["summary"]}
        if parent_why:  # no tool here sets a parent reliably, so the user does it
            reparent.append({**row, "why": parent_why, "fix": "needs an open parent, or closing",
                             "suggested_homes": list(homes.values())})
        if block_why:
            reverse.append({**row, "why": block_why,
                            "fix": "remove the stale Blocks link, or reopen the Done ticket", "suggested_homes": []})

    # 6. Strays: an open Taak with no home. A ticket in any parent's cloud has one, whatever its own
    # description says: the cloud may have found it by a link or by the server-side text search.
    in_a_cloud = {k for cloud in clouds.values() for k in cloud}
    strays, roots = [], []
    for k in seeds:
        n = nodes.get(k)
        if not n or n["type"] != "Taak" or n["cat"] == "done" or n["parent"] or k in in_a_cloud:
            continue
        if n["names_story"] or any(b["type"] in PO_TYPES | {"Taak"} for b in blocked(n)):
            continue
        row = {"key": k, "status": n["status"], "summary": n["summary"],
               "suggested_homes": [f"{l['key']} {l['type']} [{l['status']}] {l['summary'][:60]}"
                                   for l in n["links"] if l["type"] in PO_TYPES and l["cat"] != "done"]}
        (roots if n["children"] else strays).append(row)

    # Strays and re-parenting have their own lists: they are many, and their action differs.
    fix_keys = ([c["key"] for c in wontfix_only + unknown_status]
                + [c["key"] for c in candidates + lagging if c["writes"].startswith(("none", "comment only"))]
                + [r["key"] for r in reverse])
    result = {
        "scope": scope, "tickets_read": len(nodes), "failures": failures,
        "candidates": candidates, "wontfix_only": wontfix_only, "lagging": lagging,
        "unknown_status": unknown_status,
        "in_progress": [{k: e[k] for k in ("key", "type", "status", "summary", "members", "open")} for e in in_progress],
        "reverse": reverse, "reparent": reparent, "strays": strays, "standalone_roots": roots,
        "repairs": sorted(repairs.values(), key=lambda r: (r["key"], r["story"])),
        "fix_keys": sorted(set(fix_keys)),
    }
    (out_dir / "rollup.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    (out_dir / "rollup.md").write_text(render(result))
    print(render(result))
    print(f"\nFiles: {out_dir / 'rollup.md'}  {out_dir / 'rollup.json'}")
    if failures:
        print(f"INCOMPLETE: {len(failures)} read(s) failed; make no write from this scan. First: {failures[0]}")
        return 2
    print(f"OK: scan complete, {len(nodes)} tickets read, {len(candidates)} candidates, "
          f"{len(wontfix_only)} wontfix-only, {len(lagging)} lagging, {len(unknown_status)} in an unknown status, "
          f"{len(reparent)} to re-parent by hand, {len(reverse)} blocking a Done ticket, {len(strays)} strays, {len(repairs)} repairs")
    return 0


def render(r: dict) -> str:
    def link(key):
        return f"[{key}]({SITE}/browse/{key})"

    def keys_of(rows):
        return [x["key"] for x in rows]

    def titled(title, keys):
        return ["", list_link(title, keys), *explain(title)]

    lines = ["# Jira status roll-up scan", "", f"Scope: {r['scope']}", ""]
    lines += ["## Candidates: every build ticket in the cloud is Done", "",
              "| Parent | Type | Status now | Target | Skill writes | Done members | Of those wontfix | Depends on | Summary |",
              "|---|---|---|---|---|---|---|---|---|"]
    for c in r["candidates"]:
        lines.append(f"| {link(c['key'])} | {c['type']} | {c['status']} | {c['target']} | {c['writes']} | "
                     f"{c['members']} | {len(c['wontfix_members'])} | {', '.join(c['dependencies'])} | {c['summary'][:70]} |")
    lines += titled("Roll-up: candidates", keys_of(r["candidates"]))
    lines += ["", "## Wontfix only: every member closed as wontfix, nothing was delivered", ""]
    for c in r["wontfix_only"]:
        lines.append(f"- {link(c['key'])} {c['type']} [{c['status']}] {c['summary'][:70]}")
        for w in c["wontfix_members"]:
            dup = f"duplicate of {', '.join(w['duplicate_of'])}" if w["duplicate_of"] else "no duplicate link"
            lines.append(f"  - {link(w['key'])} {w['summary'][:60]}: {dup}")
    lines += titled("Roll-up: wontfix to decide", keys_of(r["wontfix_only"]))
    lines += ["", "## Lagging: work has started below, the parent has not moved", "",
              "| Parent | Type | Status now | Target | Skill writes | Open / all | Depends on | Summary |",
              "|---|---|---|---|---|---|---|---|"]
    for c in r["lagging"]:
        lines.append(f"| {link(c['key'])} | {c['type']} | {c['status']} | {c['target']} | {c['writes']} | "
                     f"{c['open']} / {c['members']} | {', '.join(c['dependencies'])} | {c['summary'][:70]} |")
    lines += titled("Roll-up: lagging parents", keys_of(r["lagging"]))
    lines += ["", "## Unknown status: the parent's status is not in the scan's workflow order, so it is not moved", ""]
    for c in r["unknown_status"]:
        lines.append(f"- {link(c['key'])} {c['type']} [{c['status']}] {c['open']} of {c['members']} build tickets open: "
                     f"{c['summary'][:70]}")
    if not r["unknown_status"]:
        lines.append("None.")
    for title, name, rows in (
            ("## Parent to set by hand: open Subtask or Taak under a Done parent", "Roll-up: parent to set by hand", r["reparent"]),
            ("## Open tickets that block a Done ticket", "Roll-up: blocks a Done ticket", r["reverse"])):
        lines += ["", title, ""]
        for x in rows:
            lines.append(f"- {link(x['key'])} {x['type']} [{x['status']}] {x['summary'][:70]}: {'; '.join(x['why'])}. "
                         f"**{x['fix']}**.")
            for h in x["suggested_homes"]:
                lines.append(f"  - could fit: {h}")
        lines += titled(name, keys_of(rows))
    lines += ["", "## Strays: open Taak with no parent, no Blocks link, no named story", ""]
    for s in r["strays"]:
        lines.append(f"- {link(s['key'])} [{s['status']}] {s['summary'][:80]}")
        for h in s["suggested_homes"]:
            lines.append(f"  - could fit: {h}")
    lines += titled("Roll-up: strays", keys_of(r["strays"]))
    lines += ["", "Standalone Taaks with their own Subtasks (testable roots, not strays): "
              + (", ".join(link(s["key"]) for s in r["standalone_roots"]) or "none"), ""]
    lines += ["## Membership repairs", "", "| Ticket | Status | Story | Add Blocks link | Add label |", "|---|---|---|---|---|"]
    for x in r["repairs"]:
        lines.append(f"| {link(x['key'])} | {x['status']} | {link(x['story'])} | {'yes' if x.get('add_blocks') else ''} | "
                     f"{x.get('add_label', '')} |")
    lines += ["", "## Tickets the user must fix", *titled("Roll-up: fix list", r["fix_keys"])]
    return "\n".join(lines)

if __name__ == "__main__":
    sys.exit(main())
