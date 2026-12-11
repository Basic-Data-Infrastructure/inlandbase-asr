#!/usr/bin/env bash
# Builds the CTN backend and both portals from the dry-run publish output only, the way
# inlandbase-asr will build them after the split (TDR-INLANDBASE-0100 §3): if something is missing from the
# published shape, this fails before the repositories are split. publish-dry-run.yml runs it after
# the Maven and npm dry runs, on their artifacts.
#
# Before step 1 all library source is moved aside with hide-library-source.sh: bdi-core (every Core
# module, the portal packages and its docs) and bdi-marketplace. A build or test that still reads
# one of them by relative path fails here, as it will after the split. They are put back when the script exits, however it exits. The CTN tests
# read Core's locales and OpenAPI snapshot from the installed @basic-data-infrastructure/core-ui package, and the
# library changelogs from the library jars on the test classpath.
#
# In this order:
#   1. npm: a throwaway Verdaccio (consumer-build/verdaccio.yaml) serves the dry run's tarballs as
#      the only source of @basic-data-infrastructure packages. Each portal's webui is pointed at it and every
#      @basic-data-infrastructure package its package.json declares is installed at the dry-run version (the
#      participant portal's tests read admin-portal too, a dev dependency), which rewrites package.json
#      and package-lock.json in this checkout; check-consumer-resolution.sh npm then checks them.
#      Then each portal is built (`npm run build`: the API types generated from the installed
#      core-ui, vue-tsc and vite) and its vitest suite run (`npm run test:unit`), except
#      designFeedback.spec.ts, which checks the design register's file citations, some of them into
#      the hidden library trees; like DocReferenceLinkTest below, it is skipped deliberately until
#      extraction. Not `npm test`: its lint step also lints portal-shared's source in this repository. It comes before the
#      Maven build of asr-service because some of that build's tests read the installed core-ui
#      package in asr-admin-portal's node_modules.
#   2. Maven: asr-service, built with -f, never through the root reactor, against an empty local
#      repository and a settings file whose only extra repository (id dry-run) is the dry run's
#      staging folder; Maven Central serves the rest. It runs its unit tests, except two that
#      read the hidden library trees by design: DocReferenceLinkTest, which checks this
#      repository's documents against the library repositories' document trees, and
#      LibraryBuildRootsTest, which checks that bdi-core and bdi-marketplace build as their own
#      roots. The skips are deliberate and end at extraction, when each check moves with the
#      trees it reads.
#   3. Maven: both portal modules (their BFF on bdi-portal-bff), the same way as asr-service.
#      Quinoa is disabled in tests, so this builds no frontend; step 1 did.
#      check-consumer-resolution.sh maven then checks the local repository all three builds used.
#
# It changes the checkout (the portals' package files, their .npmrc, node_modules, target/): run it
# in CI or in a scratch worktree, never in a working copy you mean to commit.
#
# Usage: scripts/publish/consumer-build.sh --version <v> --maven-staging <dir> --npm-tarballs <dir>
#          [--work <dir>]
# Exits 0 when every build passed and used only the dry-run output; non-zero otherwise.
set -euo pipefail

die() {
  echo "consumer-build: $*" >&2
  exit 2
}

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/scripts/publish"
# Pinned by digest, like every tool image of the chart checks.
VERDACCIO_IMAGE="verdaccio/verdaccio@sha256:12aa308710fae79576f9901bdcf5caf06dcb2abee52f6d6a25c2ee98fff32614" # 6.11.4
PORT="${CONSUMER_REGISTRY_PORT:-4873}"
REGISTRY="http://localhost:$PORT/"
CONTAINER="bdi-consumer-registry-$PORT"

version="" staging="" tarballs="" work=""
while (($#)); do
  case "$1" in
    --version | --maven-staging | --npm-tarballs | --work)
      (($# >= 2)) || die "$1 needs a value"
      case "$1" in
        --version) version="$2" ;;
        --maven-staging) staging="$2" ;;
        --npm-tarballs) tarballs="$2" ;;
        --work) work="$2" ;;
      esac
      shift 2
      ;;
    *) die "unknown argument: $1" ;;
  esac
done
[[ -n "$version" && -d "$staging/org/bdinetwork" && -d "$tarballs" ]] \
  || die "usage: consumer-build.sh --version <v> --maven-staging <dir with org/bdinetwork> --npm-tarballs <dir> [--work <dir>]"
staging="$(cd "$staging" && pwd)" tarballs="$(cd "$tarballs" && pwd)"
work="${work:-${RUNNER_TEMP:-/tmp}/consumer-build}"
mkdir -p "$work"
work="$(cd "$work" && pwd)"

PORTALS=(admin participant)

section() { echo "::group::$*"; }
endsection() { echo "::endgroup::"; }

start_registry() {
  section "stand-in npm registry"
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d --name "$CONTAINER" -p "127.0.0.1:$PORT:4873" \
    -v "$HERE/consumer-build/verdaccio.yaml:/verdaccio/conf/config.yaml:ro" "$VERDACCIO_IMAGE" >/dev/null
  for _ in $(seq 1 60); do
    curl -fsS "${REGISTRY}-/ping" >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS "${REGISTRY}-/ping" >/dev/null || { docker logs "$CONTAINER" >&2; die "the registry did not start"; }
  # The registry's one user, created through the CouchDB user API npm adduser uses.
  local token
  token="$(curl -fsS -X PUT -H 'Content-Type: application/json' \
    -d '{"name":"consumer","password":"consumer-build"}' \
    "${REGISTRY}-/user/org.couchdb.user:consumer" | jq -r .token)"
  [[ -n "$token" && "$token" != null ]] || die "could not create the registry user"
  printf '//localhost:%s/:_authToken=%s\n' "$PORT" "$token" >"$work/publish.npmrc"
  # core-ui first: the portal packages declare it as a peer.
  local tgz
  for tgz in "$tarballs"/bdinetwork-core-ui-*.tgz "$tarballs"/bdinetwork-*-portal-*.tgz; do
    [[ -f "$tgz" ]] || die "no tarball matches $tgz"
    npm publish "$tgz" --registry "$REGISTRY" --userconfig "$work/publish.npmrc" --tag dry-run
  done
  endsection
}

install_portal() { # admin|participant
  local web="$ROOT/asr-$1-portal/src/main/webui"
  section "asr-$1-portal: @basic-data-infrastructure packages from the stand-in registry"
  printf '@basic-data-infrastructure:registry=%s\n' "$REGISTRY" >"$web/.npmrc"
  # Drop the lock entries of the file: links and their targets in the source tree, so npm writes
  # the @basic-data-infrastructure entries afresh instead of leaving an orphaned ../../../../portal-* entry behind.
  jq '.packages |= with_entries(select((.key | startswith("..") or test("(^|/)node_modules/@basic-data-infrastructure/")) | not))' \
    "$web/package-lock.json" >"$work/lock.json"
  mv "$work/lock.json" "$web/package-lock.json"
  # Every @basic-data-infrastructure package the webui declares, in any section, so none is left on its file: link.
  local packages
  mapfile -t packages < <(jq -r --arg v "$version" '[.dependencies, .devDependencies]
    | map(. // {} | keys[]) | unique[] | select(startswith("@basic-data-infrastructure/")) | "\(.)@\($v)"' "$web/package.json")
  ((${#packages[@]})) || die "asr-$1-portal declares no @basic-data-infrastructure package"
  (cd "$web" && npm install --no-audit --no-fund --save-exact "${packages[@]}")
  "$HERE/check-consumer-resolution.sh" npm "$web" "$version" "$REGISTRY"
  endsection
  section "asr-$1-portal: npm run build and the vitest suite"
  # designFeedback.spec.ts checks DESIGN-FEEDBACK.md's file citations on disk, and some cite library
  # files hidden here: the same cross-repository document check as DocReferenceLinkTest below.
  (cd "$web" && npm run build && npm run test:unit -- --exclude '**/designFeedback.spec.ts')
  endsection
}

maven_build() { # module [extra maven argument...]
  local module="$1"
  shift
  section "$module: ./mvnw test against the dry-run repository"
  (cd "$ROOT" && ./mvnw -B -ntp -s "$work/settings.xml" -Dmaven.repo.local="$work/m2" \
    -Drevision="$version" -f "$module/pom.xml" "$@" test)
  endsection
}

# An empty local repository, so nothing an earlier build or install left there can be used.
rm -rf "$work/m2"
mkdir -p "$work/m2"
cat >"$work/settings.xml" <<EOF
<settings>
  <profiles>
    <profile>
      <id>dry-run</id>
      <repositories>
        <repository>
          <id>dry-run</id>
          <url>file://$staging</url>
          <releases><enabled>true</enabled></releases>
          <snapshots><enabled>false</enabled></snapshots>
        </repository>
      </repositories>
    </profile>
  </profiles>
  <activeProfiles><activeProfile>dry-run</activeProfile></activeProfiles>
</settings>
EOF

HIDDEN="$work/hidden-library-source"
cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  # A run that leaves the checkout without its library source must not report success.
  if ! "$HERE/hide-library-source.sh" restore "$ROOT" "$HIDDEN"; then
    echo "consumer-build: could not put all hidden source back; it is in $HIDDEN" >&2
    exit 1
  fi
}
trap cleanup EXIT
section "hide the library source"
"$HERE/hide-library-source.sh" hide "$ROOT" "$HIDDEN" bdi-core bdi-marketplace
endsection

start_registry
for p in "${PORTALS[@]}"; do install_portal "$p"; done
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true

maven_build asr-service -Dtest='**/*Test.java,**/*Tests.java,**/*TestCase.java,!DocReferenceLinkTest,!LibraryBuildRootsTest' -Dsurefire.failIfNoSpecifiedTests=false
for p in "${PORTALS[@]}"; do maven_build "asr-$p-portal"; done
"$HERE/check-consumer-resolution.sh" maven "$work/m2" "$version"
echo "consumer-build: every build passed on the dry-run output alone"
