#!/usr/bin/env bash
# Assembles the design-preview site: both portals' mock builds and the design system's
# Storybook, behind the Microsoft sign-in in site/staticwebapp.config.json.
#
#   /                      index (site/index.html), listing main and the designs
#   /mock/participant/     participant portal on mock data, as Arda, with the mock toolbar
#   /mock/admin/           admin portal on mock data, as Anneke, with the mock toolbar
#   /storybook/            the design system's Storybook: the admin portal's (Shared + Admin portal),
#                          which shows the two below inside it (asr-admin-portal/.../.storybook/main.ts)
#   /storybook/participant/  the participant portal's Storybook
#   /storybook/keycloak/   the Keycloak theme's Storybook (the login pages)
#   /designs/<pr>/participant/, /designs/<pr>/admin/
#                          the same two mock builds, from a labelled design PR (checkout-designs.sh)
#
# Usage: SITE_DIR=<out> [DESIGNS_FILE=<designs.json>] tools/design-preview/build.sh
#        (SITE_DIR defaults to $TMPDIR/design-preview)
# Needs node_modules in each portal's webui (npm ci) and in keycloak-theme (yarn install) for main,
# and Docker for the designs.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${TMPDIR:-/tmp}/design-preview}"
# Absolute: the mock toolbar's Portal switch parses it with new URL().
SITE_ORIGIN="${SITE_ORIGIN:-https://design.preview.inlandbase.com}"
DESIGNS_FILE="${DESIGNS_FILE:-}"

# One definition of a portal's mock build, run as-is on the host for main and inside the sandbox
# for a design. --mode mock keeps the mock toolbar and VITE_MOCK_USER in the bundle
# (bdi-core/portal-shared/src/auth, each portal's main.ts); a product build (mode production) drops both.
#   portal_build <portal> <user> <path prefix> <out dir>     run from the repository root
# shellcheck disable=SC2016 # expanded by the shell that runs it
PORTAL_BUILD='
portal_build() {
  echo "mock build: $1 portal as $2, at $3/$1/"
  (cd "asr-$1-portal/src/main/webui" &&
    npm run --silent generate:api &&
    VITE_DATA_SOURCE=mock VITE_MOCK_USER="$2" \
    VITE_MOCK_ADMIN_URL="$SITE_ORIGIN$3/admin/" \
    VITE_MOCK_PARTICIPANT_URL="$SITE_ORIGIN$3/participant/home" \
      npx --no-install vite build --mode mock --base "$3/$1/" --outDir "$4/$1" --emptyOutDir)
}
portal_build participant arda "$PREFIX" "$OUT"
portal_build admin anneke "$PREFIX" "$OUT"'

# Storybook is built from main only, never from a design PR: a design is reviewed in the mock.
#   storybook_build <dir> <out dir> <label>
storybook_build() {
  if [ -d "$1/.storybook" ]; then
    echo "storybook build: $3"
    (cd "$1" && npx --no-install storybook build --quiet --disable-telemetry -o "$2")
  else
    echo "no .storybook in $3 yet; it is left out"
  fi
}

# A design PR's code is unreviewed, and the deploy that follows holds the site's token, so a design
# is built only inside throwaway containers that see nothing but its own checkout and output folder:
# - the install runs no scripts and sits on a network whose one way out is a TLS tunnel, through an
#   allow-listing proxy, to port 443 of the address registry.npmjs.org resolves to (install-network.sh).
#   So no PR code runs with network, and nothing can be fetched from a git remote, a tarball URL, the
#   Docker host or the runner's network, whatever the lockfile or package.json hold. What the tunnel
#   carries is not inspected: another site on the registry's CDN address is reachable through it, and
#   the registry itself can carry data out. install_network_check probes this before any design is
#   installed; the image is pinned by version and pulled outside the sandbox;
# - the build runs the PR's code (generate:api, vite.config) without network, capabilities or env,
#   so it can neither send anything out nor leave anything behind on the runner.
DESIGN_IMAGE="node:22.23.4-bookworm-slim"
# shellcheck source=tools/design-preview/install-network.sh
. "$ROOT/tools/design-preview/install-network.sh"
#   sandbox <network> <checkout> <out dir> <script> [docker run options]
sandbox() {
  local network="$1" dir="$2" out="$3" script="$4"; shift 4
  docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges --pids-limit 1024 \
    --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
    -v "$dir:/w" -v "$out:/out" -w /w "$@" "$DESIGN_IMAGE" bash -euo pipefail -c "$script"
}

design_build() {
  local number="$1" dir="$2"
  local out="$SITE_DIR/designs/$number"
  mkdir -p "$out"
  # The function runs as an if condition, where set -e does not apply: every step returns on failure.
  # npm would take an .npmrc from the branch (git=, script-shell=, a registry of its own), which can
  # run the PR's code during the install despite --ignore-scripts; so can a dependency from git or a
  # tarball URL. And the checks below read files on the host before the install, while npm reads
  # them in the container after the first portal's install has unpacked packages; a symlink would
  # let the second portal's files be ones the checks never saw.
  # The design build reads five trees of the checkout, its portal trees: asr-participant-portal and
  # asr-admin-portal (npm ci --prefix <webui>, then generate:api and vite build in each webui),
  # bdi-core/portal-shared (both portals' generate:api writes there from its openapi/, and their
  # vite.config and tsconfig.app.json import its src/), and bdi-core/portal-participant and
  # bdi-core/portal-admin, which the portals link in with portal-shared as npm packages (repo_package_dirs in registry-spec.jq; each
  # linked package's package.json passes the manifest check against its portal's lockfile). Nothing else in a portal's package.json, vite.config or
  # tsconfig leaves those trees; the specs that read other trees (asr-service, keycloak-theme,
  # test-automation) are tests, which the design build does not run. A symlink outside the portal
  # trees, such as those main tracks under .agents, .junie and asr-service, cannot change what npm
  # reads: npm ci --prefix <webui> reads its project config from <webui>/.npmrc only, not a parent's,
  # its global config from <webui>/etc/npmrc (a default derived from --prefix), its user config from
  # $HOME, which the container sets to /tmp, outside the checkout, and the lockfile and package.json
  # from <webui>. So before npm ci fetches anything, in this order, each a refusal of the whole design:
  # - no portal tree may itself be a symlink;
  # - each portal's webui must be a real directory at exactly asr-<portal>-portal/src/main/webui
  #   (compared as physical paths), with package.json and package-lock.json regular files, not
  #   symlinks, and no etc/npmrc in it;
  # - the portal trees may hold no symlink at all;
  # - every file named .npmrc in the checkout (outside .git, node_modules included) is deleted, and
  #   anything still named .npmrc, such as a directory, is refused;
  # - the checkout (outside .git) may hold nothing named node_modules: a design commits none, and
  #   the install unpacks into it;
  # - then both checks run per portal:
  # - the lockfile (lockfile-foreign-packages.sh): no npm-shrinkwrap.json may sit beside it (npm
  #   installs from that instead); its packages must be a non-empty object; every entry's key but
  #   the root's must be a chain of node_modules/<package name> segments; every entry must come
  #   from https://registry.npmjs.org/ or be a plainly named, plainly versioned bundled dependency;
  #   no entry may be marked link or hasShrinkwrap; and every spec in every entry's dependencies,
  #   devDependencies, optionalDependencies and peerDependencies (the root entry's included) must be
  #   a registry spec, in a map that is an object.
  # - package.json (manifest-foreign-packages.sh): every spec in dependencies, devDependencies,
  #   optionalDependencies, peerDependencies and overrides (however deeply nested) must be a registry
  #   spec, whether or not the lockfile lists the dependency; "$<package name>" is accepted in
  #   overrides only; it may declare no workspaces; and every dependency it names must be in the
  #   lockfile, except an optional peer, which npm does not lock.
  # A registry spec (registry-spec.jq, shared by both checks) is text and one of: a semver range or
  # the empty string; a dist-tag (a letter or digit, then letters, digits, ".", "_", "-", not ending
  # in .tgz, .tar or .tar.gz); an "npm:<package name>@" alias of either. Everything else is refused:
  # a git URL, a gist (scp form included), "github:", GitHub shorthand (owner/repo), a tarball URL, a
  # bare tarball file name, file:, link:, workspace:, a path, a spec holding a control character,
  # and a spec that is not text. An unreadable file in either check is a refusal too.
  # The one exception to both checks: a portal may link in the repository's own portal packages,
  # each by its exact name and its own directory (repo_package_dirs in registry-spec.jq), as a
  # "file:" dependency, a link entry and the entry for that directory; nothing else of a link.
  local portal webui lock foreign found tree target trees=()
  # The checkout's paths come from the PR, so they are printed like the guards' findings.
  # bdi-core holds three of the trees: a symlink there would carry them out of the checkout unseen.
  if [ -L "$dir/bdi-core" ]; then
    echo "::error::design #$number: bdi-core is a symlink"
    return 1
  fi
  for tree in asr-participant-portal asr-admin-portal bdi-core/portal-shared bdi-core/portal-participant bdi-core/portal-admin; do
    if [ -L "$dir/$tree" ]; then
      echo "::error::design #$number: $tree is a symlink"
      return 1
    fi
    [ ! -e "$dir/$tree" ] || trees+=("$tree")
  done
  for portal in participant admin; do
    webui="$dir/asr-$portal-portal/src/main/webui"
    if [ ! -d "$webui" ] || [ "$(cd -P "$webui" && pwd)" != "$(cd -P "$dir" && pwd)/asr-$portal-portal/src/main/webui" ]; then
      echo "::error::design #$number: $portal portal's webui is not a directory at its own path"
      return 1
    fi
    if ! { [ -f "$webui/package.json" ] && [ ! -L "$webui/package.json" ] &&
      [ -f "$webui/package-lock.json" ] && [ ! -L "$webui/package-lock.json" ]; }; then
      echo "::error::design #$number: $portal portal's package.json or package-lock.json is not a regular file"
      return 1
    fi
    if [ -e "$webui/etc/npmrc" ] || [ -L "$webui/etc/npmrc" ]; then
      echo "::error::design #$number: $portal portal's webui holds etc/npmrc, which npm reads as its global config"
      return 1
    fi
  done
  found="$(cd "$dir" && find "${trees[@]}" -type l -print)" || return 1
  if [ -n "$found" ]; then
    echo "::error::design #$number: the portal trees hold symlinks"
    printf '%s\n' "$found" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
    return 1
  fi
  (cd "$dir" && find . -path ./.git -prune -o -name .npmrc -type f -print0 | xargs -0 rm -f --) || return 1
  found="$(cd "$dir" && find . -path ./.git -prune -o -name .npmrc -print)" || return 1
  if [ -n "$found" ]; then
    echo "::error::design #$number: the checkout holds an .npmrc it could not delete"
    printf '%s\n' "$found" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
    return 1
  fi
  found="$(cd "$dir" && find . -path ./.git -prune -o -name node_modules -print -prune)" || return 1
  if [ -n "$found" ]; then
    echo "::error::design #$number: the checkout holds node_modules"
    printf '%s\n' "$found" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
    return 1
  fi
  for portal in participant admin; do
    webui="$dir/asr-$portal-portal/src/main/webui"
    lock="$webui/package-lock.json"
    if ! foreign="$("$ROOT/tools/design-preview/lockfile-foreign-packages.sh" "$lock")"; then
      echo "::error::design #$number: $portal portal's lockfile has packages from outside registry.npmjs.org"
      # The names come from the PR. Without control characters and behind a prefix, none of them
      # starts a log line, so the runner reads none as a workflow command.
      printf '%s\n' "$foreign" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
      return 1
    fi
    if ! foreign="$("$ROOT/tools/design-preview/manifest-foreign-packages.sh" "$webui/package.json" "$lock")"; then
      echo "::error::design #$number: $portal portal's package.json asks for packages from outside registry.npmjs.org or missing from its lockfile"
      printf '%s\n' "$foreign" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
      return 1
    fi
    # The lockfile guard accepted each link only to its own directory under repo_package_dirs, so
    # every target is a portal tree of this checkout.
    for target in $(jq -r '.packages[] | select(.link == true) | .resolved' "$lock"); do
      if ! foreign="$("$ROOT/tools/design-preview/manifest-foreign-packages.sh" "$webui/$target/package.json" "$lock")"; then
        echo "::error::design #$number: $portal portal links in ${target##*/}, whose package.json asks for packages from outside registry.npmjs.org or missing from the lockfile"
        printf '%s\n' "$foreign" | LC_ALL=C tr -d '\000-\011\013-\037\177' | sed 's/^/  - /'
        return 1
      fi
    done
  done
  # An empty network name would put the install on docker's default bridge, which reaches anything.
  if [ -z "$INSTALL_NETWORK" ]; then
    echo "::error::design #$number: the install network is not up; refusing to install"
    return 1
  fi
  # shellcheck disable=SC2016 # expanded in the container
  sandbox "$INSTALL_NETWORK" "$dir" "$out" '
    for portal in participant admin; do
      npm ci --ignore-scripts --no-audit --no-fund --prefix "asr-$portal-portal/src/main/webui"
    done' "${INSTALL_RUN_OPTS[@]}" || return 1
  sandbox none "$dir" "$out" "$PORTAL_BUILD" -e SITE_ORIGIN="$SITE_ORIGIN" -e PREFIX="/designs/$number" -e OUT=/out || return 1
  # A symlink in the output could point the upload at a file on the runner.
  if [ -n "$(find "$out" -type l -print -quit)" ]; then
    echo "::error::design #$number: the build left symlinks in its output"
    return 1
  fi
}

# Sourced, as the tests do, build.sh only defines what is above and builds nothing.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

rm -rf "$SITE_DIR"
mkdir -p "$SITE_DIR"
cp "$ROOT/tools/design-preview/site/"* "$SITE_DIR/"

(cd "$ROOT" && PREFIX=/mock OUT="$SITE_DIR/mock" SITE_ORIGIN="$SITE_ORIGIN" bash -euo pipefail -c "$PORTAL_BUILD")

storybook_build "$ROOT/asr-admin-portal/src/main/webui" "$SITE_DIR/storybook" "the admin portal"
storybook_build "$ROOT/asr-participant-portal/src/main/webui" "$SITE_DIR/storybook/participant" "the participant portal"
storybook_build "$ROOT/keycloak-theme" "$SITE_DIR/storybook/keycloak" "the Keycloak theme"

# Each design is built from its own checkout. One that does not build is left out of the site and
# listed as failed, so a broken branch never holds back main or the other designs. Nor does broken
# infrastructure: when the image cannot be pulled or the install network cannot be brought up or fails
# its self-check, every design is listed as failed with the reason, none is installed anywhere, and
# main's site is still assembled.
results="[]"
if [ -n "$DESIGNS_FILE" ]; then
  # Removed when the script ends, on success and on failure, and when it is interrupted or
  # terminated, as a cancelled job is; a signal is then raised again, so the script still ends by it.
  # Bash runs a trap once the command in the foreground returns; a group-wide signal ends that too.
  trap install_network_down EXIT
  trap 'install_network_down; trap - INT; kill -INT $$' INT
  trap 'install_network_down; trap - TERM; kill -TERM $$' TERM
  install_failure=""
  if ! docker pull --quiet "$DESIGN_IMAGE" >/dev/null; then
    install_failure="the install image $DESIGN_IMAGE could not be pulled"
  elif ! install_network_up; then
    install_failure="the install network could not be brought up"
  else
    echo "::group::install network self-check"
    check="$(install_network_check 2>&1)" || install_failure="$(tail -n 1 <<<"$check")"
    printf '%s\n' "$check"
    echo "::endgroup::"
    [ -z "$install_failure" ] || install_failure="${install_failure:-the install network failed its self-check}"
  fi
  if [ -n "$install_failure" ]; then
    echo "::error::$install_failure; no design is built"
    # Leaves INSTALL_NETWORK empty, on which design_build refuses to install.
    install_network_down
  fi
  while read -r design; do
    number="$(jq -r .number <<<"$design")"
    dir="$(jq -r '.dir // ""' <<<"$design")"
    status=ok
    echo "::group::design #$number"
    if [ -n "$install_failure" ]; then
      echo "::error::design #$number: not built: $install_failure"
      status=failed
    elif [ -z "$dir" ]; then
      echo "::warning::design #$number could not be fetched; it is listed as failed"
      status=failed
    elif ! design_build "$number" "$dir" </dev/null; then
      echo "::warning::design #$number did not build; it is listed as failed and left out of the site"
      rm -rf "$SITE_DIR/designs/$number"
      status=failed
    fi
    echo "::endgroup::"
    results="$(jq -c --argjson d "$design" --arg s "$status" '. + [($d | del(.dir)) + {status: $s}]' <<<"$results")"
  done < <(jq -c '.[]' "$DESIGNS_FILE")
fi

# Lists the designs on the index and gives each its own routes in staticwebapp.config.json.
node "$ROOT/tools/design-preview/designs.mjs" "$SITE_DIR" <<<"$results"
