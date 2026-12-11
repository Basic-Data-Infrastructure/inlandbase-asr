#!/usr/bin/env bash
# AfkBuild Enforcer `forbidden-constructs`: a line this ticket's commits added, and that is
# still on the branch, uses none of the constructs this repository's written rules forbid:
#   internal-import   production code imports another module's `internal..`
#                     (bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md §5.2, ADR-00022;
#                     ArchUnit reads bytecode and misses an import used only by a {@link})
#   link-in-markdown  `{@link` inside a `///` markdown doc comment
#                     (.claude/skills/java-coding-standard/references/java-conventions.md)
#   tailwind-literal  an arbitrary-value class such as `text-[13px]` in a .vue file
#                     (.claude/skills/portal-styling/SKILL.md, TDR-CORE-0082)
# Only rules written down here are checked: an Enforcer red on an unwritten rule is a red
# the implementing agent had no way to avoid.
#
# Scope: the non-merge commits in AFKBUILD_BASE..HEAD whose subject is scoped to the ticket.
# AfkBuild measures on the integration branch, which carries other tickets' commits and any
# merge of main, so neither counts. A line counts only while it is still in the file at HEAD,
# so a new commit that removes it repairs the red.
#
# Contract (afkbuild decision 0008): exit 0 clean, 1 red, 2 could not measure.
#   AFKBUILD_TICKET  the ticket key, e.g. COMP-42
#   AFKBUILD_BASE    the commit the ticket's branch was cut from
# Run from the worktree root.
set -uo pipefail

key="${AFKBUILD_TICKET:-}"
base="${AFKBUILD_BASE:-}"
if [ -z "$key" ] || [ -z "$base" ]; then
  echo "could not run: AFKBUILD_TICKET and AFKBUILD_BASE must both be set" >&2
  exit 2
fi
if ! git rev-parse --verify --quiet "${base}^{commit}" >/dev/null; then
  echo "could not run: AFKBUILD_BASE '$base' is not a commit in this repository" >&2
  exit 2
fi

python3 -I - "$key" "$base" <<'PY'
import os, re, subprocess, sys

# A crash is "could not measure", never a red: exit 2, not Python's default 1.
sys.excepthook = lambda t, v, tb: (print(f"could not run: {t.__name__}: {v}", file=sys.stderr), os._exit(2))

key, base = sys.argv[1], sys.argv[2]

def git(*args):
    r = subprocess.run(["git", *args], capture_output=True, text=True)
    if r.returncode != 0:
        print(f"could not run: git {' '.join(args)}: {r.stderr.strip()}", file=sys.stderr)
        sys.exit(2)
    return r.stdout

scope_re = re.compile(r"^[a-z]+\(" + re.escape(key) + r"(\s*;[^)]*)?\)!?: ")
shas = [s for s in git("rev-list", "--no-merges", f"{base}..HEAD").split()
        if scope_re.match(git("log", "-1", "--format=%s", s))]

added = {}  # path -> set of added lines
for sha in shas:
    path = None
    for line in git("show", "-U0", "--no-renames", "--no-color", "--format=", "--diff-filter=AM", sha).splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        elif path and line.startswith("+") and not line.startswith("+++"):
            added.setdefault(path, set()).add(line[1:])

internal_import = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+?)\.internal\.")
package_decl = re.compile(r"^\s*package\s+([\w.]+)\s*;", re.M)
link_in_markdown = re.compile(r"^\s*///.*\{@link")
# An arbitrary value `-[...]` not followed by `:`, which would make it a variant (`data-[x]:`).
tailwind_literal = re.compile(r"(?<![\w$.])!?-?[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\[[^\]\s]+\](?!:)")

def rules(path, head_text):
    found = []
    if path.endswith(".java"):
        if "/src/main/java/" in path:
            m = package_decl.search(head_text)
            pkg = m.group(1) if m else ""
            def cross_module(line):
                i = internal_import.match(line)
                return bool(i) and not (pkg == i.group(1) or pkg.startswith(i.group(1) + "."))
            found.append(("internal-import", cross_module,
                          "imports another module's internal..; reference its seam type instead"))
        found.append(("link-in-markdown", lambda l: bool(link_in_markdown.match(l)),
                      "{@link inside a /// comment; use the reference-link form [`Type`][Type]"))
    if path.endswith(".vue"):
        found.append(("tailwind-literal", lambda l: bool(tailwind_literal.search(l)),
                      "arbitrary-value class; use a semantic class, a scale step or a tokens.css token"))
    return found

violations = []
for path in sorted(added):
    r = subprocess.run(["git", "show", f"HEAD:{path}"], capture_output=True, text=True)
    if r.returncode != 0:
        continue  # deleted again since: nothing of it is on the branch
    head_lines = r.stdout.splitlines()
    checks = rules(path, r.stdout)
    if not checks:
        continue
    for n, line in enumerate(head_lines, 1):
        if line not in added[path]:
            continue
        for name, hit, advice in checks:
            if hit(line):
                violations.append(f"{path}:{n}: {name}: {line.strip()}\n    {advice}")

if not shas:
    print(f"clean: no commit scoped to {key} in {base[:12]}..HEAD")
    sys.exit(0)
if not violations:
    print(f"clean: the lines {len(shas)} commit(s) scoped to {key} added use no forbidden construct")
    sys.exit(0)
print(f"{key}'s commits added {len(violations)} forbidden construct(s) still on the branch:")
print("\n".join(violations))
print(f"Repair in a new commit scoped to {key} that rewrites those lines; never reword or rewrite history.")
sys.exit(1)
PY
