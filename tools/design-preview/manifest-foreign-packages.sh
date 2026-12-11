#!/usr/bin/env bash
# Prints what a portal's package.json asks npm to install from somewhere other than the public
# registry, or without a lockfile entry to pin it, one line per finding, and exits 1 when there is
# at least one. Exits 0 with no output otherwise.
#
# Checked in dependencies, devDependencies, optionalDependencies and peerDependencies, and in every
# string of overrides, however deeply nested:
#   - a spec that is not a registry spec under registry-spec.jq: a semver range (or the empty
#     string), a dist-tag, or an "npm:" alias of either. Everything else is refused: a git URL,
#     "github:", a gist, GitHub shorthand (owner/repo), a tarball URL, file:, link:, workspace:, a
#     path, a bare tarball file name (.tgz, .tar, .tar.gz), a spec that is not text. In overrides
#     "$<package name>" is accepted too: it refers to a direct dependency, and overrides is the one
#     place npm reads it. A refused spec is a source of its own whether or not the lockfile lists it.
#     The one exception is one of the repository's own portal packages (repo_package_dirs in
#     registry-spec.jq) in dependencies or devDependencies, as exactly "file:<its directory>".
#   - a dependency whose node_modules/<name> key is absent from the lockfile's packages, except an
#     optional peer (peerDependenciesMeta.<name>.optional is true), which npm does not lock; its
#     spec is checked all the same.
# A package.json that declares workspaces, in either form, is refused outright: a workspace is a
# local package npm links in, which is a source outside the registry.
#
# Usage: tools/design-preview/manifest-foreign-packages.sh <package.json> <package-lock.json>
# Any other failure (no such file, not JSON) exits non-zero too, so a caller that refuses on a
# non-zero exit refuses a manifest it could not read.
set -euo pipefail

manifest="${1:?usage: manifest-foreign-packages.sh <package.json> <package-lock.json>}"
lock="${2:?usage: manifest-foreign-packages.sh <package.json> <package-lock.json>}"

findings="$(jq -r -L "$(dirname "$0")" --slurpfile lock "$lock" '
  include "registry-spec";
  def foreign_spec(ref_allowed):
    if registry_spec then false
    elif ref_allowed and type == "string" then (test("\\A[$]\(package_name_pattern)\\z") | not)
    else true end;
  def walk_strings(path):
    to_entries[]
    | if (.value | type) == "object" then .key as $k | .value | walk_strings(path + "/" + $k)
      elif (.value | foreign_spec(true)) then "\(path)/\(.key): non-registry spec"
      else empty end;
  (if type == "object" then . else error("package.json is not an object") end) as $m
  | ($lock[0].packages // {}) as $held
  | (
      (["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"][] as $section
       | ($m[$section] // {}) | to_entries[]
       | (if (.key as $name | .value | foreign_spec(false)
              and (($section == "dependencies" or $section == "devDependencies") and repo_link_spec($name) | not)) then "\($section)/\(.key): non-registry spec" else empty end),
         (.key as $name
          | if ($held | has("node_modules/" + $name)) then empty
            elif $section == "peerDependencies" and ($m.peerDependenciesMeta[$name]?.optional? == true) then empty
            else "\($section)/\($name): not in the lockfile" end)),
      ($m.overrides // {} | if type == "object" then walk_strings("overrides") else "overrides: not an object" end),
      (if $m | has("workspaces") then "workspaces: a design may not declare workspaces" else empty end)
    )
' "$manifest")"

[ -z "$findings" ] && exit 0
printf '%s\n' "$findings"
exit 1
