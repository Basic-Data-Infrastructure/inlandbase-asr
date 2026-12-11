#!/usr/bin/env bash
# Prints the packages in an npm lockfile that npm would fetch from somewhere other than the public
# registry, one lockfile key per line, and exits 1 when there is at least one. Exits 0 with no
# output when every package comes from https://registry.npmjs.org/.
#
# A bundled dependency (inBundle: true, no resolved) ships inside its parent's tarball, and the
# parent's own entry is checked. When the tarball does not hold it, npm fetches <name>@<version>
# instead, and a version such as "github:owner/repo#sha" would send that fetch to git. So a bundled
# entry is accepted only when its path ends in a plain package name, it has a plain semver version
# and it carries no name of its own: npm then takes the name from the path, and
# <package name>@<plain version> can only be looked up in the registry. A path that ends in
# "file:x" would otherwise be read as a local directory, whose prepare script npm runs.
# Every other entry without a registry URL is listed: git, tarball URL, file, link, and a bundled
# entry that names a source, carries a name field, has no plain version or no plain package path.
#
# An entry whose key is not "" (the root) and not a chain of node_modules/<package name> segments
# (plain or scoped names, so no "." or ".." segment, no absolute path, no workspace
# directory) is listed whatever it resolves to: npm places the package at that path.
#
# An entry marked "link": true (a symlink to a local directory) or "hasShrinkwrap": true (a package
# that brings a lockfile of its own, which npm reads in place of these entries) is listed whatever it
# resolves to.
#
# Every entry's dependency maps (dependencies, devDependencies, optionalDependencies,
# peerDependencies) are checked as well, the root entry's included: npm turns each spec in them into
# an edge and fetches it before it compares the edge with the lockfile, so a spec that is not a
# registry spec under registry-spec.jq is listed as "<key>: <map>/<name>: non-registry spec" (the
# root entry's key is printed as "(root)"), and a map that is not an object as "<key>: <map>: not an
# object".
#
# An npm-shrinkwrap.json beside the lockfile (a file, a directory or a symlink, even a dangling one)
# is refused, printed as "npm-shrinkwrap.json: npm reads it in place of package-lock.json": npm
# installs from it and ignores package-lock.json, so nothing this guard checks would apply.
#
# The repository's own portal packages (repo_package_dirs in registry-spec.jq) are the one exception:
# the root entry may name one in dependencies or devDependencies as exactly "file:<its directory>";
# its node_modules/<name> entry is accepted when it holds only link: true and resolved: <its
# directory>; and the entry keyed by that directory is accepted when its name is that package's and
# it carries no resolved, link, hasShrinkwrap or inBundle. That entry's dependency maps are still
# checked like any other's, so the linked package can only pull in registry packages.
#
# A lockfile whose packages object is empty (or missing) lists nothing for npm to check against, so it
# is refused too, and printed as "packages".
#
# Usage: tools/design-preview/lockfile-foreign-packages.sh <package-lock.json>
# Any other failure (no such file, not JSON) exits non-zero too, so a caller that refuses on a
# non-zero exit refuses a lockfile it could not read.
set -euo pipefail

lock="${1:?usage: lockfile-foreign-packages.sh <package-lock.json>}"

shrinkwrap="$(dirname "$lock")/npm-shrinkwrap.json"
if [ -e "$shrinkwrap" ] || [ -L "$shrinkwrap" ]; then
  echo "npm-shrinkwrap.json: npm reads it in place of package-lock.json"
  exit 1
fi

foreign="$(jq -r -L "$(dirname "$0")" '
  include "registry-spec";
  def bundled:
    .value.inBundle == true and (.value | has("resolved") | not) and (.value | has("name") | not)
    and (.key | test("(\\A|/)node_modules/\(package_name_pattern)\\z"))
    and ((.value.version // "") | test("\\A[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?(\\+[0-9A-Za-z.-]+)?\\z"));
  def repo_link:
    (.key | capture("\\Anode_modules/(?<name>.+)\\z")? // null) as $m
    | $m != null and .value == {link: true, resolved: repo_package_dirs[$m.name]}
      and repo_package_dirs[$m.name] != null;
  def repo_link_target:
    .key as $key | .value as $entry
    | ($entry | has("resolved") or has("link") or has("hasShrinkwrap") or has("inBundle") | not)
      and (repo_package_dirs | to_entries | any(.value == $key and .key == $entry.name));
  def spec_findings:
    (if .key == "" then "(root)" else .key end) as $where
    | .value as $entry
    | ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies") as $map
    | ($entry[$map] // {})
    | if type != "object" then "\($where): \($map): not an object"
      else to_entries[]
           | select(.key as $name | .value
                    | registry_spec
                      or ($where == "(root)" and ($map == "dependencies" or $map == "devDependencies")
                          and repo_link_spec($name))
                    | not)
           | "\($where): \($map)/\(.key): non-registry spec" end;
  if (.packages | type) != "object" or (.packages | length) == 0 then "packages" else
  .packages | to_entries[]
  | (select(.key != "")
     | select((repo_link or repo_link_target) | not)
     | select((.key | test("\\A(node_modules/\(package_name_pattern))(/node_modules/\(package_name_pattern))*\\z") | not)
              or .value.link == true or .value.hasShrinkwrap == true
              or ((bundled | not)
                  and ((.value.resolved // "") | startswith("https://registry.npmjs.org/") | not)))
     | .key),
    spec_findings
  end' "$lock")"

[ -z "$foreign" ] && exit 0
printf '%s\n' "$foreign"
exit 1
