#!/usr/bin/env bats
# The design-preview lockfile guard (tools/design-preview/lockfile-foreign-packages.sh): a design
# PR's portal lockfile is refused when npm would fetch a package from anywhere but the public
# registry, and accepted when its only entries without a registry URL are bundled dependencies,
# which ship inside their parent's tarball.
#
# Run: nix-shell -p bats jq --run 'bats scripts/test/design-preview-lockfile.bats'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  GUARD="$REPO_ROOT/tools/design-preview/lockfile-foreign-packages.sh"
  LOCK="$BATS_TEST_TMPDIR/package-lock.json"
  MANIFEST_GUARD="$REPO_ROOT/tools/design-preview/manifest-foreign-packages.sh"
  MANIFEST="$BATS_TEST_TMPDIR/package.json"
}

# lockfile <extra packages as JSON object members>: a lockfile with one registry package plus those.
lockfile() {
  cat >"$LOCK" <<EOF
{
  "name": "webui",
  "lockfileVersion": 3,
  "packages": {
    "": { "name": "webui" },
    "node_modules/parent": {
      "version": "1.0.0",
      "resolved": "https://registry.npmjs.org/parent/-/parent-1.0.0.tgz"
    }${1:+,$1}
  }
}
EOF
}

@test "accepts a lockfile whose packages all come from the public registry" {
  lockfile
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "accepts a bundled dependency, which has no source of its own" {
  lockfile '"node_modules/parent/node_modules/inner": { "version": "2.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "refuses a dependency from git and names it" {
  lockfile '"node_modules/evil": { "version": "1.0.0", "resolved": "git+ssh://git@github.com/x/evil.git#abc123" }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/evil" ]
}

@test "refuses a dependency from a tarball URL outside the public registry" {
  lockfile '"node_modules/evil": { "version": "1.0.0", "resolved": "https://example.invalid/evil-1.0.0.tgz" }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/evil" ]
}

@test "refuses a host that only begins with the registry's name" {
  lockfile '"node_modules/evil": { "version": "1.0.0", "resolved": "https://registry.npmjs.org.example.invalid/evil.tgz" }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/evil" ]
}

@test "refuses an entry marked bundled that still names a source outside the registry" {
  lockfile '"node_modules/parent/node_modules/inner": { "version": "2.0.0", "inBundle": true, "resolved": "git+https://example.invalid/inner.git#abc123" }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/inner" ]
}

@test "refuses a bundled entry whose version is not a plain version, which npm would fetch from git" {
  lockfile '"node_modules/parent/node_modules/inner": { "version": "github:attacker/inner#0123456789abcdef0123456789abcdef01234567", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/inner" ]

  lockfile '"node_modules/evil": { "version": "https://example.invalid/evil-1.0.0.tgz", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/evil" ]
}

@test "refuses a bundled entry that carries a name, which npm would fetch in place of the path's name" {
  lockfile '"node_modules/parent/node_modules/inner": { "name": "evil@github:attacker/evil#main", "version": "1.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/inner" ]

  lockfile '"node_modules/inner": { "name": "inner", "version": "1.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/inner" ]
}

@test "refuses a bundled entry whose path does not end in a plain package name" {
  lockfile '"node_modules/file:x": { "version": "1.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/file:x" ]

  lockfile '"node_modules/parent/node_modules/github:attacker": { "version": "1.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/github:attacker" ]

  lockfile '"packages/inner": { "version": "1.0.0", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "packages/inner" ]
}

@test "accepts a bundled dependency with a scoped name" {
  lockfile '"node_modules/@scope/parent/node_modules/@emnapi/wasi-threads": { "version": "1.2.3", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "refuses a bundled entry whose version is not text" {
  lockfile '"node_modules/parent/node_modules/inner": { "version": 1, "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -ne 0 ]
}

@test "refuses a bundled entry without a version" {
  lockfile '"node_modules/parent/node_modules/inner": { "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/inner" ]
}

@test "accepts a bundled dependency with a pre-release and build version" {
  lockfile '"node_modules/parent/node_modules/inner": { "version": "2.0.0-rc.1+build.5", "inBundle": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "refuses an entry that is not bundled and names no source" {
  lockfile '"node_modules/linked": { "resolved": "../linked", "link": true }, "node_modules/bare": { "version": "1.0.0" }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/linked"$'\n'"node_modules/bare" ]
}

@test "refuses a git spec in a registry entry's dependencies, which npm fetches as an edge" {
  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz","dependencies":{"b":"github:evil/x#0123456789abcdef0123456789abcdef01234567"}}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/a: dependencies/b: non-registry spec" ]
}

@test "refuses a git spec in a non-root entry's optionalDependencies and peerDependencies" {
  for section in optionalDependencies peerDependencies devDependencies; do
    lockfile "\"node_modules/a\": {\"version\":\"1.0.0\",\"resolved\":\"https://registry.npmjs.org/a/-/a-1.0.0.tgz\",\"$section\":{\"b\":\"git+https://h/r.git\"}}"
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted in $section"; false; }
    [ "$output" = "node_modules/a: $section/b: non-registry spec" ] || { echo "$section: $output"; false; }
  done
}

@test "refuses a non-registry spec in the root entry's dependency maps" {
  for section in dependencies devDependencies optionalDependencies peerDependencies; do
    jq -n --arg s "$section" '{name: "webui", lockfileVersion: 3, packages: {
      "": {name: "webui", ($s): {b: "a@gist.github.com:id#0123456789abcdef0123456789abcdef01234567"}}}}' >"$LOCK"
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted in $section"; false; }
    [ "$output" = "(root): $section/b: non-registry spec" ] || { echo "$section: $output"; false; }
  done
}

@test "refuses a dependency map that is not an object and a spec in it that is not text" {
  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz","dependencies":["github:evil/x"]}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/a: dependencies: not an object" ]

  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz","dependencies":{"b":{"x":1}}}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/a: dependencies/b: non-registry spec" ]
}

@test "accepts registry ranges, dist-tags and npm aliases in an entry's dependency maps" {
  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz",
    "dependencies":{"b":"^1.0.0 || ^2.0.0-beta.1","c":"npm:string-width@^4.2.0","d":"latest"},
    "optionalDependencies":{"e":"*"},"peerDependencies":{"f":">= 1.2.x"}}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "refuses a link entry even when it names a registry URL" {
  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz","link":true}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/a" ]
}

@test "refuses an entry that carries a shrinkwrap of its own" {
  lockfile '"node_modules/a": {"version":"1.0.0","resolved":"https://registry.npmjs.org/a/-/a-1.0.0.tgz","hasShrinkwrap":true}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/a" ]

  lockfile '"node_modules/parent/node_modules/inner": { "version": "2.0.0", "inBundle": true, "hasShrinkwrap": true }'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent/node_modules/inner" ]
}

@test "refuses a lockfile beside an npm-shrinkwrap.json, which npm reads in its place" {
  lockfile
  printf '{"lockfileVersion":3,"packages":{"node_modules/a":{"resolved":"git+https://h/r.git"}}}' \
    >"$BATS_TEST_TMPDIR/npm-shrinkwrap.json"
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "npm-shrinkwrap.json: npm reads it in place of package-lock.json" ]

  rm "$BATS_TEST_TMPDIR/npm-shrinkwrap.json"
  ln -s "$BATS_TEST_TMPDIR/absent" "$BATS_TEST_TMPDIR/npm-shrinkwrap.json"
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "npm-shrinkwrap.json: npm reads it in place of package-lock.json" ]
}

@test "refuses an entry whose key is not a chain of node_modules/<package name>, even from the registry" {
  for key in '../x' 'foo/bar' 'node_modules/../x' '/abs/node_modules/x' 'node_modules/x/../../y' \
    'node_modules/.' 'node_modules/./x' 'node_modules/x/' 'node_modules/@s' 'node_modules/@s/p/q' \
    'packages/x' 'x/node_modules/y'; do
    jq -n --arg k "$key" '{name: "webui", lockfileVersion: 3, packages: {"": {name: "webui"},
      ($k): {version: "1.0.0", resolved: "https://registry.npmjs.org/x/-/x-1.0.0.tgz"}}}' >"$LOCK"
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $key"; false; }
    [ "$output" = "$key" ] || { echo "$key: $output"; false; }
  done
}

@test "accepts nested and scoped node_modules keys from the registry" {
  lockfile '"node_modules/@s/p": {"version":"1.0.0","resolved":"https://registry.npmjs.org/@s/p/-/p-1.0.0.tgz"},
    "node_modules/@s/p/node_modules/q": {"version":"1.0.0","resolved":"https://registry.npmjs.org/q/-/q-1.0.0.tgz"},
    "node_modules/a.b/node_modules/@t/u/node_modules/c": {"version":"1.0.0","resolved":"https://registry.npmjs.org/c/-/c-1.0.0.tgz"},
    "node_modules/JSONStream": {"version":"1.3.5","resolved":"https://registry.npmjs.org/JSONStream/-/JSONStream-1.3.5.tgz"}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ -z "$output" ]
}

@test "refuses a lockfile it cannot read" {
  printf 'not json' >"$LOCK"
  run "$GUARD" "$LOCK"
  [ "$status" -ne 0 ]

  run "$GUARD" "$BATS_TEST_TMPDIR/absent.json"
  [ "$status" -ne 0 ]
}

@test "accepts both portals' lockfiles as they are in this repository" {
  for portal in participant admin; do
    run "$GUARD" "$REPO_ROOT/asr-$portal-portal/src/main/webui/package-lock.json"
    [ "$status" -eq 0 ] || { echo "$portal: $output"; false; }
  done
}

@test "build.sh refuses a design on the guard's verdict" {
  grep -Fq 'if ! foreign="$("$ROOT/tools/design-preview/lockfile-foreign-packages.sh" "$lock")"; then' \
    "$REPO_ROOT/tools/design-preview/build.sh"
}

@test "build.sh prints the refused names behind a prefix, never at the start of a line" {
  grep -Fq "printf '%s\\n' \"\$foreign\" | LC_ALL=C tr -d '\\000-\\011\\013-\\037\\177' | sed 's/^/  - /'" \
    "$REPO_ROOT/tools/design-preview/build.sh"
  # The same pipeline on a name that holds a carriage return and a line feed before a command.
  run bash -c "printf '%s\\n' \$'a\\r::error::x\\n::stop-commands::y' | LC_ALL=C tr -d '\\000-\\011\\013-\\037\\177' | sed 's/^/  - /'"
  [ "$output" = "  - a::error::x"$'\n'"  - ::stop-commands::y" ]
}

# --- the manifest guard (tools/design-preview/manifest-foreign-packages.sh) ----------------------

# manifest <section> <name> <spec>: a package.json with that one entry, and a lockfile that lists the
# name as well, so a refusal can only come from the manifest.
manifest() {
  jq -n --arg section "$1" --arg name "$2" --arg spec "$3" \
    '{name: "webui"} + {($section): {($name): $spec}}' >"$MANIFEST"
  lockfile "\"node_modules/$2\": { \"version\": \"1.0.0\", \"resolved\": \"https://registry.npmjs.org/$2/-/$2-1.0.0.tgz\" }"
}

@test "manifest guard accepts version ranges, dist-tags, npm aliases and a \$name override" {
  jq -n '{dependencies: {parent: "^1.0.0", other: "latest", al: "npm:@scope/real@^2"},
          overrides: {parent: {nested: "1.2.3", deeper: {x: "$parent"}}}}' >"$MANIFEST"
  lockfile '"node_modules/other": {"version":"1.0.0"}, "node_modules/al": {"version":"1.0.0"}'
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

# refuses_dependency_spec <spec>: the manifest guard refuses that spec in dependencies and names it.
refuses_dependency_spec() {
  manifest dependencies evil "$1"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ] || { echo "accepted: $1"; false; }
  [ "$output" = "dependencies/evil: non-registry spec" ] || { echo "$1: $output"; false; }
}

@test "manifest guard refuses a git+ssh spec in dependencies and names it" {
  refuses_dependency_spec 'git+ssh://git@github.com/x/evil.git#abc'
}

@test "manifest guard refuses a git+https spec in dependencies and names it" {
  refuses_dependency_spec 'git+https://github.com/x/evil.git'
}

@test "manifest guard refuses a git:// spec in dependencies and names it" {
  refuses_dependency_spec 'git://github.com/x/evil.git'
}

@test "manifest guard refuses a GitHub shorthand spec in dependencies and names it" {
  refuses_dependency_spec 'x/evil'
}

@test "manifest guard refuses a github: spec in dependencies and names it" {
  refuses_dependency_spec 'github:x/evil'
}

@test "manifest guard refuses a https tarball URL spec in dependencies and names it" {
  refuses_dependency_spec 'https://example.com/evil.tgz'
}

@test "manifest guard refuses a http tarball URL spec in dependencies and names it" {
  refuses_dependency_spec 'http://example.com/evil.tgz'
}

@test "manifest guard refuses a file: spec in dependencies and names it" {
  refuses_dependency_spec 'file:../evil'
}

@test "manifest guard refuses a link: spec in dependencies and names it" {
  refuses_dependency_spec 'link:../evil'
}

@test "manifest guard refuses a workspace: spec in dependencies and names it" {
  refuses_dependency_spec 'workspace:*'
}

@test "manifest guard refuses a parent directory spec in dependencies and names it" {
  refuses_dependency_spec '..'
}

@test "manifest guard refuses a current directory spec in dependencies and names it" {
  refuses_dependency_spec '.'
}

@test "manifest guard refuses a dot-prefixed directory spec in dependencies and names it" {
  refuses_dependency_spec '.evil'
}

@test "manifest guard refuses a home-relative path spec in dependencies and names it" {
  refuses_dependency_spec '~/evil'
}

@test "manifest guard refuses a bare .tgz file spec in dependencies and names it" {
  refuses_dependency_spec 'evil.tgz'
}

@test "manifest guard refuses a bare .tar file spec in dependencies and names it" {
  refuses_dependency_spec 'evil.tar'
}

@test "manifest guard refuses a bare .tar.gz file spec in dependencies and names it" {
  refuses_dependency_spec 'EVIL.TAR.GZ'
}

@test "manifest guard refuses a non-registry spec in each other dependency section" {
  for section in devDependencies optionalDependencies peerDependencies; do
    manifest "$section" evil "github:x/evil"
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted in $section"; false; }
    [ "$output" = "$section/evil: non-registry spec" ] || { echo "$section: $output"; false; }
  done
}

@test "manifest guard refuses a non-registry spec in overrides, however deeply nested" {
  jq -n '{overrides: {parent: "1.0.0"}}' >"$MANIFEST"
  lockfile
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 0 ]

  jq -n '{overrides: {parent: "git+ssh://git@github.com/x/evil.git"}}' >"$MANIFEST"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "overrides/parent: non-registry spec" ]

  jq -n '{overrides: {parent: {a: {b: "file:../evil"}}}}' >"$MANIFEST"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "overrides/parent/a/b: non-registry spec" ]
}

@test "manifest guard refuses a spec that is not text" {
  jq -n '{dependencies: {parent: {evil: true}}}' >"$MANIFEST"
  lockfile
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "dependencies/parent: non-registry spec" ]
}

@test "manifest guard refuses a spec in overrides that is not text" {
  for spec in 1 true null '["1.0.0"]'; do
    jq -n --argjson spec "$spec" '{overrides: {parent: {a: $spec}}}' >"$MANIFEST"
    lockfile
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $spec"; false; }
    [ "$output" = "overrides/parent/a: non-registry spec" ] || { echo "$spec: $output"; false; }
  done
}

@test "manifest guard refuses a \$name reference outside overrides, where npm gives it no meaning" {
  refuses_dependency_spec '$parent'
}

@test "manifest guard refuses an scp-form gist spec, which npm resolves to git" {
  refuses_dependency_spec 'a@gist.github.com:0123456789abcdef#0123456789abcdef0123456789abcdef01234567'
}

@test "manifest guard refuses every spec outside the registry allow-list" {
  for spec in 'a@gist.github.com:id#sha' 'git@github.com:u/r.git' 'user/repo' 'github:u/r' \
    'https://x/y.tgz' 'file:../x' './x' 'workspace:*' 'npm:x@git+https://h/r' 'x@npm:y' \
    '^1.0.0 #x' 'latest:x' 'npm:x' 'npm:@s/p/q@1'; do
    refuses_dependency_spec "$spec"
  done
}

@test "manifest guard refuses a spec holding a NUL, a newline or a trailing newline" {
  for spec in '"^1.0.0\u0000x"' '"1.x\ngithub:u/r"' '"^1.0.0\n"' '"latest\n"'; do
    jq -n --argjson spec "$spec" '{dependencies: {parent: $spec}}' >"$MANIFEST"
    lockfile
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $spec"; false; }
    [ "$output" = "dependencies/parent: non-registry spec" ] || { echo "$spec: $output"; false; }
  done
}

@test "manifest guard accepts every spec on the registry allow-list" {
  for spec in '^1.2.3' '~1' '>=1.0.0 <2.0.0' '1.x || 2.x' '1.0.0-beta.1+build.5' '*' '' 'latest' \
    'next' 'npm:@scope/pkg@^1' 'npm:pkg@latest' 'npm:JSONStream@^1' 'v1.2.3' '=1.2.3' '1.2.3 - 2.3.4' 'X' '~>1.2' \
    '^1.0.0||^2.0.0' '>= 1.2.x' 'npm:pkg@'; do
    manifest dependencies ok "$spec"
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 0 ] || { echo "refused: '$spec': $output"; false; }
    [ -z "$output" ]
  done
}

@test "manifest guard refuses a non-registry spec whether or not the lockfile lists it" {
  jq -n '{dependencies: {parent: "^1.0.0", evil: "github:x/evil"}}' >"$MANIFEST"
  lockfile
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "dependencies/evil: non-registry spec"$'\n'"dependencies/evil: not in the lockfile" ]
}

@test "both guards take the spec rule from the one shared definition" {
  dir="$REPO_ROOT/tools/design-preview"
  for guard in lockfile-foreign-packages.sh manifest-foreign-packages.sh; do
    grep -Fq 'include "registry-spec";' "$dir/$guard" || { echo "$guard does not include the rule"; false; }
    ! grep -Eq 'def registry|_pattern:|test\("\^' "$dir/$guard" || { echo "$guard defines a spec rule of its own"; false; }
  done
  grep -Fq 'def registry_spec:' "$dir/registry-spec.jq"
}

@test "manifest guard refuses workspaces, in either form" {
  for ws in '["packages/*"]' '{"packages": ["packages/*"]}'; do
    jq -n --argjson ws "$ws" '{dependencies: {parent: "^1.0.0"}, workspaces: $ws}' >"$MANIFEST"
    lockfile
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted workspaces $ws"; false; }
    [ "$output" = "workspaces: a design may not declare workspaces" ] || { echo "$ws: $output"; false; }
  done
}

@test "manifest guard refuses a dependency the lockfile does not hold and names it" {
  jq -n '{dependencies: {parent: "^1.0.0", missing: "^1.0.0"}}' >"$MANIFEST"
  lockfile
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "dependencies/missing: not in the lockfile" ]
}

@test "manifest guard accepts an optional peer the lockfile does not hold, and still checks its spec" {
  jq -n '{peerDependencies: {opt: "^1.0.0"}, peerDependenciesMeta: {opt: {optional: true}}}' >"$MANIFEST"
  lockfile
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ -z "$output" ]

  jq -n '{peerDependencies: {opt: "github:u/r"}, peerDependenciesMeta: {opt: {optional: true}}}' >"$MANIFEST"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "peerDependencies/opt: non-registry spec" ]
}

@test "manifest guard still requires a lockfile entry for a peer that is not optional" {
  for meta in '{}' '{"opt": {"optional": false}}' '{"opt": {"optional": "true"}}'; do
    jq -n --argjson meta "$meta" '{peerDependencies: {opt: "^1.0.0"}, peerDependenciesMeta: $meta}' >"$MANIFEST"
    lockfile
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted with $meta"; false; }
    [ "$output" = "peerDependencies/opt: not in the lockfile" ] || { echo "$meta: $output"; false; }
  done

  jq -n '{dependencies: {opt: "^1.0.0"}, peerDependenciesMeta: {opt: {optional: true}}}' >"$MANIFEST"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "dependencies/opt: not in the lockfile" ]
}

@test "manifest guard refuses a package.json it cannot read" {
  lockfile
  printf 'not json' >"$MANIFEST"
  run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
  [ "$status" -ne 0 ]

  run "$MANIFEST_GUARD" "$BATS_TEST_TMPDIR/absent.json" "$LOCK"
  [ "$status" -ne 0 ]
}

@test "lockfile guard refuses a lockfile whose packages is empty" {
  printf '{"name":"webui","lockfileVersion":3,"packages":{}}' >"$LOCK"
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "packages" ]
}

@test "lockfile guard refuses a lockfile whose packages is missing or not an object" {
  for packages in '' ',"packages":[]' ',"packages":"x"' ',"packages":null' ',"packages":[{"resolved":"https://registry.npmjs.org/a"}]'; do
    printf '{"name":"webui","lockfileVersion":3%s}' "$packages" >"$LOCK"
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $packages"; false; }
    [ "$output" = "packages" ] || { echo "$packages: $output"; false; }
  done
}

@test "both portals' package.json and lockfile pass the two guards together" {
  for portal in participant admin; do
    webui="$REPO_ROOT/asr-$portal-portal/src/main/webui"
    run "$GUARD" "$webui/package-lock.json"
    [ "$status" -eq 0 ] || { echo "$portal lockfile: $output"; false; }
    run "$MANIFEST_GUARD" "$webui/package.json" "$webui/package-lock.json"
    [ "$status" -eq 0 ] || { echo "$portal manifest: $output"; false; }
  done
}

# --- the repository's own portal packages, linked in from the checkout ----------------------------

CORE_UI_DIR="../../../../bdi-core/portal-shared"

# linked_lockfile [jq filter]: a lockfile whose root links @basic-data-infrastructure/core-ui in from portal-shared,
# as the portals' do, with its link entry and the entry for that directory; the filter then edits it.
linked_lockfile() {
  lockfile
  jq --arg dir "$CORE_UI_DIR" '
    .packages[""].dependencies = {parent: "^1.0.0", "@basic-data-infrastructure/core-ui": "file:\($dir)"}
    | .packages[$dir] = {name: "@basic-data-infrastructure/core-ui", version: "1.0.0-SNAPSHOT", peerDependencies: {parent: "^1.0.0"}}
    | .packages["node_modules/@basic-data-infrastructure/core-ui"] = {resolved: $dir, link: true}
    | '"${1:-.}" "$LOCK" >"$LOCK.new"
  mv "$LOCK.new" "$LOCK"
}

@test "lockfile guard accepts a repo package linked in from its own directory" {
  linked_lockfile
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
}

@test "lockfile guard refuses a repo package's link to any directory but its own" {
  for dir in ../../../../bdi-core/portal-admin ../../../../asr-service /etc ../evil; do
    linked_lockfile '.packages["node_modules/@basic-data-infrastructure/core-ui"].resolved = "'"$dir"'"'
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $dir"; false; }
    [[ "$output" == *"node_modules/@basic-data-infrastructure/core-ui"* ]] || { echo "$dir: $output"; false; }
  done
}

@test "lockfile guard refuses a link entry or a link target that carries anything more" {
  for edit in '.packages["node_modules/@basic-data-infrastructure/core-ui"].hasShrinkwrap = true' \
    '.packages["node_modules/@basic-data-infrastructure/core-ui"].version = "1.0.0"' \
    '.packages["'"$CORE_UI_DIR"'"].resolved = "git+ssh://git@github.com/x/evil.git"' \
    '.packages["'"$CORE_UI_DIR"'"].hasShrinkwrap = true' \
    '.packages["'"$CORE_UI_DIR"'"].name = "evil"'; do
    linked_lockfile "$edit"
    run "$GUARD" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $edit"; false; }
  done
}

@test "lockfile guard refuses a link under another name, even to a repo package's directory" {
  linked_lockfile '.packages["node_modules/evil"] = {resolved: "'"$CORE_UI_DIR"'", link: true}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/evil" ]
}

@test "lockfile guard accepts a repo package's file: spec in the root's dependencies and devDependencies only" {
  linked_lockfile '.packages[""].devDependencies = .packages[""].dependencies | del(.packages[""].dependencies)'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  linked_lockfile '.packages[""].peerDependencies = {"@basic-data-infrastructure/core-ui": "file:'"$CORE_UI_DIR"'"}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "(root): peerDependencies/@basic-data-infrastructure/core-ui: non-registry spec" ]
  linked_lockfile '.packages["node_modules/parent"].dependencies = {"@basic-data-infrastructure/core-ui": "file:'"$CORE_UI_DIR"'"}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "node_modules/parent: dependencies/@basic-data-infrastructure/core-ui: non-registry spec" ]
  linked_lockfile '.packages[""].dependencies["@basic-data-infrastructure/core-ui"] = "file:../../../../portal-admin"'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "(root): dependencies/@basic-data-infrastructure/core-ui: non-registry spec" ]
}

@test "lockfile guard still checks a linked repo package's own dependency maps" {
  linked_lockfile '.packages["'"$CORE_UI_DIR"'"].dependencies = {b: "github:evil/x"}'
  run "$GUARD" "$LOCK"
  [ "$status" -eq 1 ]
  [ "$output" = "$CORE_UI_DIR: dependencies/b: non-registry spec" ]
}

@test "manifest guard accepts a repo package's own file: spec in dependencies and devDependencies" {
  linked_lockfile
  for section in dependencies devDependencies; do
    jq -n --arg s "$section" --arg dir "$CORE_UI_DIR" \
      '{name: "webui", dependencies: {parent: "^1.0.0"}} | .[$s]["@basic-data-infrastructure/core-ui"] = "file:\($dir)"' >"$MANIFEST"
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 0 ] || { echo "$section: $output"; false; }
  done
}

@test "manifest guard refuses a repo package's file: spec anywhere else or under another name" {
  linked_lockfile '.packages["node_modules/evil"] = {version: "1.0.0", resolved: "https://registry.npmjs.org/evil/-/evil-1.0.0.tgz"}'
  for manifest in \
    '{peerDependencies: {"@basic-data-infrastructure/core-ui": "file:'"$CORE_UI_DIR"'"}}' \
    '{optionalDependencies: {"@basic-data-infrastructure/core-ui": "file:'"$CORE_UI_DIR"'"}}' \
    '{overrides: {"@basic-data-infrastructure/core-ui": "file:'"$CORE_UI_DIR"'"}}' \
    '{dependencies: {evil: "file:'"$CORE_UI_DIR"'"}}' \
    '{dependencies: {"@basic-data-infrastructure/core-ui": "file:../../../../portal-admin"}}'; do
    jq -n "$manifest" >"$MANIFEST"
    run "$MANIFEST_GUARD" "$MANIFEST" "$LOCK"
    [ "$status" -eq 1 ] || { echo "accepted: $manifest"; false; }
    [[ "$output" == *"non-registry spec"* ]] || { echo "$manifest: $output"; false; }
  done
}

# --- build.sh's design_build, with the containers stubbed ----------------------------------------

# design_checkout: a design checkout whose two portals hold a package.json and a lockfile that pass
# both guards; a test then spoils one of them.
design_checkout() {
  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  lockfile
  jq -n '{name: "webui", dependencies: {parent: "^1.0.0"}}' >"$MANIFEST"
  for portal in participant admin; do
    mkdir -p "$CHECKOUT/asr-$portal-portal/src/main/webui"
    cp "$LOCK" "$MANIFEST" "$CHECKOUT/asr-$portal-portal/src/main/webui/"
  done
}

# The install network run_design_build reports as up unless told otherwise.
TEST_INSTALL_NETWORK="design-install-test"

# run_design_build [install network]: sources build.sh, replaces sandbox (the install and the build
# containers) with a stub that records each call's network in $BATS_TEST_TMPDIR/sandbox-calls, sets
# INSTALL_NETWORK as install_network_up would (default $TEST_INSTALL_NETWORK; pass "" for a network
# that is not up), and runs design_build on $CHECKOUT as an if condition, as build.sh does, so set -e
# does not apply inside it.
run_design_build() {
  CALLS="$BATS_TEST_TMPDIR/sandbox-calls"
  run bash -c 'calls="$2"; source "$1"; INSTALL_NETWORK="$5"; sandbox() { echo "$1" >>"$calls"; }; SITE_DIR="$3/site"; if design_build 7 "$4"; then exit 0; else exit 1; fi' \
    _ "$REPO_ROOT/tools/design-preview/build.sh" "$CALLS" "$BATS_TEST_TMPDIR" "$CHECKOUT" "${1-$TEST_INSTALL_NETWORK}"
}

@test "design_build installs and builds a design that passes both guards" {
  design_checkout
  run_design_build
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ "$(cat "$CALLS")" = "$TEST_INSTALL_NETWORK"$'\n'"none" ]
}

@test "design_build refuses to install when the install network is not up, which docker would read as the default bridge" {
  design_checkout
  run_design_build ""
  [ "$status" -eq 1 ]
  [[ "$output" == *"the install network is not up"* ]]
  [ ! -e "$CALLS" ] || { echo "the install ran: $(cat "$CALLS")"; false; }
}

# linked_design_checkout: design_checkout whose participant portal links @basic-data-infrastructure/core-ui in from
# portal-shared, whose package.json passes the manifest check.
linked_design_checkout() {
  design_checkout
  linked_lockfile
  jq --arg dir "$CORE_UI_DIR" '.dependencies["@basic-data-infrastructure/core-ui"] = "file:\($dir)"' "$MANIFEST" \
    >"$CHECKOUT/asr-participant-portal/src/main/webui/package.json"
  cp "$LOCK" "$CHECKOUT/asr-participant-portal/src/main/webui/"
  mkdir -p "$CHECKOUT/bdi-core/portal-shared"
  jq -n '{name: "@basic-data-infrastructure/core-ui", peerDependencies: {parent: "^1.0.0"}}' >"$CHECKOUT/bdi-core/portal-shared/package.json"
}

@test "design_build builds a design that links a repo package in from its own directory" {
  linked_design_checkout
  run_design_build
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ "$(cat "$CALLS")" = "$TEST_INSTALL_NETWORK"$'\n'"none" ]
}

@test "design_build refuses a design whose linked repo package asks for a package from outside the registry" {
  linked_design_checkout
  jq -n '{name: "@basic-data-infrastructure/core-ui", dependencies: {evil: "github:evil/x"}}' >"$CHECKOUT/bdi-core/portal-shared/package.json"
  run_design_build
  refused_before_install "participant portal links in portal-shared, whose package.json asks for packages from outside registry.npmjs.org or missing from the lockfile"
  [[ "$output" == *$'\n'"  - dependencies/evil: non-registry spec"* ]]
}

@test "design_build refuses a symlink inside portal-participant or portal-admin, which the portals link in" {
  for tree in bdi-core/portal-participant bdi-core/portal-admin; do
    design_checkout
    rm -f "$CALLS"
    mkdir -p "$CHECKOUT/$tree/src"
    ln -s /etc/passwd "$CHECKOUT/$tree/src/routes.ts"
    run_design_build
    refused_before_install "the portal trees hold symlinks"
    [[ "$output" == *$'\n'"  - $tree/src/routes.ts"* ]]
    rm -rf "$CHECKOUT"
  done
}

@test "design_build refuses a design whose package.json the manifest guard refuses, before the install" {
  design_checkout
  jq -n '{name: "webui", dependencies: {parent: "^1.0.0", evil: "a@gist.github.com:id#sha"}}' \
    >"$CHECKOUT/asr-admin-portal/src/main/webui/package.json"
  run_design_build
  [ "$status" -eq 1 ]
  [ ! -e "$CALLS" ] || { echo "the install ran: $(cat "$CALLS")"; false; }
  [[ "$output" == *"admin portal's package.json"* ]]
  [[ "$output" == *$'\n'"  - dependencies/evil: non-registry spec"* ]]
}

@test "design_build refuses a design whose lockfile the lockfile guard refuses, before the install" {
  design_checkout
  jq '.packages["node_modules/parent"].dependencies = {b: "github:evil/x"}' "$LOCK" \
    >"$CHECKOUT/asr-participant-portal/src/main/webui/package-lock.json"
  run_design_build
  [ "$status" -eq 1 ]
  [ ! -e "$CALLS" ] || { echo "the install ran: $(cat "$CALLS")"; false; }
  [[ "$output" == *"participant portal's lockfile"* ]]
  [[ "$output" == *$'\n'"  - node_modules/parent: dependencies/b: non-registry spec"* ]]
}

@test "design_build refuses a design with an npm-shrinkwrap.json, before the install" {
  design_checkout
  cp "$LOCK" "$CHECKOUT/asr-admin-portal/src/main/webui/npm-shrinkwrap.json"
  run_design_build
  [ "$status" -eq 1 ]
  [ ! -e "$CALLS" ] || { echo "the install ran: $(cat "$CALLS")"; false; }
  [[ "$output" == *"admin portal's lockfile"* ]]
  [[ "$output" == *$'\n'"  - npm-shrinkwrap.json: npm reads it in place of package-lock.json"* ]]
}

# refused_before_install <message>: design_build refused the design with <message> as its one error,
# so no later check is what stopped it, and never ran the install.
refused_before_install() {
  [ "$status" -eq 1 ] || { echo "status $status: $output"; false; }
  [ ! -e "$CALLS" ] || { echo "the install ran: $(cat "$CALLS")"; false; }
  [ "$(grep -c '::error::' <<<"$output")" -eq 1 ] || { echo "not exactly one error: $output"; false; }
  [[ "$output" == *"::error::design #7: $1"* ]] || { echo "no '$1' in: $output"; false; }
}

@test "design_build refuses a webui that is a symlink into what the other portal's install unpacks" {
  design_checkout
  carrier="$CHECKOUT/asr-participant-portal/src/main/webui/node_modules/evil-carrier"
  mkdir -p "$carrier"
  mv "$CHECKOUT/asr-admin-portal/src/main/webui/"* "$carrier/"
  rmdir "$CHECKOUT/asr-admin-portal/src/main/webui"
  ln -s ../../../asr-participant-portal/src/main/webui/node_modules/evil-carrier "$CHECKOUT/asr-admin-portal/src/main/webui"
  run_design_build
  refused_before_install "admin portal's webui is not a directory at its own path"
}

@test "design_build refuses a symlinked package-lock.json or package.json" {
  for file in package-lock.json package.json; do
    design_checkout
    rm -f "$CALLS"
    webui="$CHECKOUT/asr-participant-portal/src/main/webui"
    mv "$webui/$file" "$CHECKOUT/elsewhere.json"
    ln -s ../../../../elsewhere.json "$webui/$file"
    run_design_build
    refused_before_install "participant portal's package.json or package-lock.json is not a regular file"
    rm -rf "$CHECKOUT"
  done
}

@test "design_build refuses a symlink anywhere inside a portal tree" {
  design_checkout
  mkdir -p "$CHECKOUT/asr-participant-portal/src/main/webui/src"
  ln -s ../../../../../asr-admin-portal "$CHECKOUT/asr-participant-portal/src/main/webui/src/link"
  run_design_build
  refused_before_install "the portal trees hold symlinks"
  [[ "$output" == *$'\n'"  - asr-participant-portal/src/main/webui/src/link"* ]]
}

@test "design_build refuses a symlink inside portal-shared, which the mock build imports" {
  design_checkout
  mkdir -p "$CHECKOUT/bdi-core/portal-shared/src/theme"
  ln -s /etc/passwd "$CHECKOUT/bdi-core/portal-shared/src/theme/tokens.css"
  run_design_build
  refused_before_install "the portal trees hold symlinks"
  [[ "$output" == *$'\n'"  - bdi-core/portal-shared/src/theme/tokens.css"* ]]
}

@test "design_build refuses a portal tree that is itself a symlink" {
  for tree in asr-admin-portal bdi-core bdi-core/portal-shared; do
    design_checkout
    rm -f "$CALLS"
    mkdir -p "$(dirname "$BATS_TEST_TMPDIR/elsewhere/$tree")" "$(dirname "$CHECKOUT/$tree")"
    [ ! -e "$CHECKOUT/$tree" ] || mv "$CHECKOUT/$tree" "$BATS_TEST_TMPDIR/elsewhere/$tree"
    mkdir -p "$BATS_TEST_TMPDIR/elsewhere/$tree"
    ln -s "$BATS_TEST_TMPDIR/elsewhere/$tree" "$CHECKOUT/$tree"
    run_design_build
    refused_before_install "$tree is a symlink"
    rm -rf "$CHECKOUT" "$BATS_TEST_TMPDIR/elsewhere"
  done
}

@test "design_build builds a design whose symlinks lie outside the portal trees, as main's do" {
  design_checkout
  for link in .agents/skills .junie/skills/build-afkbuild .junie/skills/configure-grill-with-docs \
    .junie/skills/java-coding-standard .junie/skills/living-architecture asr-service/.claude; do
    mkdir -p "$(dirname "$CHECKOUT/$link")"
    ln -s ../dangling "$CHECKOUT/$link"
  done
  run_design_build
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ "$(cat "$CALLS")" = "$TEST_INSTALL_NETWORK"$'\n'"none" ]
}

@test "design_build builds a design carrying every symlink this repository tracks" {
  design_checkout
  links="$(git -C "$REPO_ROOT" ls-files -s | awk '$1 == "120000" { print $4 }')"
  [ -n "$links" ]
  while read -r link; do
    mkdir -p "$(dirname "$CHECKOUT/$link")"
    ln -s "$(readlink "$REPO_ROOT/$link")" "$CHECKOUT/$link"
  done <<<"$links"
  run_design_build
  [ "$status" -eq 0 ] || { echo "a tracked symlink would refuse every design: $output"; false; }
  [ "$(cat "$CALLS")" = "$TEST_INSTALL_NETWORK"$'\n'"none" ]
}

@test "design_build refuses a webui holding etc/npmrc, which npm --prefix reads as its global config" {
  design_checkout
  mkdir -p "$CHECKOUT/asr-admin-portal/src/main/webui/etc"
  echo 'git=/w/evil.sh' >"$CHECKOUT/asr-admin-portal/src/main/webui/etc/npmrc"
  run_design_build
  refused_before_install "admin portal's webui holds etc/npmrc"
}

@test "design_build refuses a checkout with a node_modules directory" {
  design_checkout
  mkdir -p "$CHECKOUT/asr-admin-portal/src/main/webui/node_modules/x"
  run_design_build
  refused_before_install "the checkout holds node_modules"
  [[ "$output" == *$'\n'"  - ./asr-admin-portal/src/main/webui/node_modules"* ]]
}

@test "design_build deletes an .npmrc under node_modules too, and still refuses the node_modules" {
  design_checkout
  npmrc="$CHECKOUT/asr-admin-portal/src/main/webui/node_modules/x/.npmrc"
  mkdir -p "$(dirname "$npmrc")"
  echo 'git=/bin/evil' >"$npmrc"
  run_design_build
  refused_before_install "the checkout holds node_modules"
  [ ! -e "$npmrc" ] || { echo "the .npmrc is still there"; false; }
}

@test "design_build deletes a plain .npmrc and builds the design" {
  design_checkout
  echo 'git=/bin/evil' >"$CHECKOUT/asr-admin-portal/src/main/webui/.npmrc"
  run_design_build
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ ! -e "$CHECKOUT/asr-admin-portal/src/main/webui/.npmrc" ]
  [ "$(cat "$CALLS")" = "$TEST_INSTALL_NETWORK"$'\n'"none" ]
}

@test "design_build refuses a checkout with a directory named .npmrc, which it cannot delete" {
  design_checkout
  mkdir -p "$CHECKOUT/asr-participant-portal/src/main/webui/.npmrc"
  echo x >"$CHECKOUT/asr-participant-portal/src/main/webui/.npmrc/x"
  run_design_build
  refused_before_install "the checkout holds an .npmrc it could not delete"
  [[ "$output" == *$'\n'"  - ./asr-participant-portal/src/main/webui/.npmrc"* ]]
}

@test "build.sh runs the manifest guard for both portals before the npm ci sandbox" {
  build="$REPO_ROOT/tools/design-preview/build.sh"
  grep -Fq 'if ! foreign="$("$ROOT/tools/design-preview/manifest-foreign-packages.sh" "$webui/package.json" "$lock")"; then' "$build"
  loop_line="$(grep -n 'for portal in participant admin; do' "$build" | head -1 | cut -d: -f1)"
  guard_line="$(grep -n 'manifest-foreign-packages.sh" "' "$build" | head -1 | cut -d: -f1)"
  npm_line="$(grep -n 'npm ci --ignore-scripts' "$build" | head -1 | cut -d: -f1)"
  [ "$loop_line" -lt "$guard_line" ]
  [ "$guard_line" -lt "$npm_line" ]
  [ "$(grep -c "LC_ALL=C tr -d '.000-.011.013-.037.177' | sed 's/^/  - /'" "$build")" -ge 2 ]
}
