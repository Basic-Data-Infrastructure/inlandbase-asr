#!/usr/bin/env bats
# scripts/publish/upload-maven-staging.sh against a local folder repository as the target: the
# reusable Maven publish workflow uploads the staging folder check-maven-staging.sh checked, byte for
# byte, instead of building again. A file:// folder repository is the target for most tests, with the
# real curl; the https side (HTTP statuses, a refused overwrite, a lost answer) runs against a curl
# stub that plays the registry. How maven.pkg.github.com itself answers is not proven here.
#
# Run: nix-shell -p bats python3 curl --run 'bats scripts/test/upload-maven-staging.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/upload-maven-staging.sh"
  S="$BATS_TEST_TMPDIR/staging"
  T="$BATS_TEST_TMPDIR/target"
  mkdir -p "$S" "$T"
}

# Stages one module as `mvn deploy` to a folder repository lays it out: the version directory with
# its files and their .md5/.sha1, and the artifact's maven-metadata.xml with its checksums.
module() { # artifact version [file-suffix...]  (default suffixes: .pom .jar)
  local a="$1" v="$2" dir suffix f suffixes
  shift 2
  suffixes=("$@")
  ((${#suffixes[@]})) || suffixes=(.pom .jar)
  dir="$S/org/bdinetwork/$a/$v"
  mkdir -p "$dir"
  for suffix in "${suffixes[@]}"; do
    f="$dir/$a-$v$suffix"
    printf '%s %s %s\n' "$a" "$v" "$suffix" >"$f"
    md5sum "$f" | cut -d' ' -f1 >"$f.md5"
    sha1sum "$f" | cut -d' ' -f1 >"$f.sha1"
  done
  f="$S/org/bdinetwork/$a/maven-metadata.xml"
  echo "<metadata><versioning><release>$v</release></versioning></metadata>" >"$f"
  md5sum "$f" | cut -d' ' -f1 >"$f.md5"
  sha1sum "$f" | cut -d' ' -f1 >"$f.sha1"
}

upload() {
  run --separate-stderr "$SCRIPT" "$S" "file://$T"
}

# The staged files, relative paths, sorted; maven-metadata files left out.
staged_files() { (cd "$S" && find . -type f ! -name 'maven-metadata*' | sort); }
target_files() { (cd "$T" && find . -type f | sort); }

@test "every staged artifact and checksum reaches an empty target byte for byte" {
  module bdi-core-runtime 1.3.0
  module bdi-marketplace-parent 1.3.0 .pom
  upload
  [ "$status" -eq 0 ]
  [ "$(target_files)" == "$(staged_files)" ]
  while read -r f; do cmp "$S/$f" "$T/$f"; done < <(staged_files)
  [[ "$output" == *"9 file(s) uploaded"* ]]
}

# Puts a curl first on PATH that logs every upload's URL to $T.log and then runs the real curl;
# an upload whose URL ends in $DROP_UPLOAD answers success but writes nothing, as a registry that
# lost a file would, and a read whose URL contains $FAIL_READ fails as an unreachable registry's
# would.
logging_curl() {
  local real
  real="$(command -v curl)"
  mkdir -p "$BATS_TEST_TMPDIR/bin"
  cat >"$BATS_TEST_TMPDIR/bin/curl" <<STUB
#!/usr/bin/env bash
if [[ " \$* " == *" -T "* ]]; then
  echo "\${*: -1}" >>"$T.log"
  [[ -n "\${DROP_UPLOAD:-}" && "\${*: -1}" == *"\$DROP_UPLOAD" ]] && exit 0
elif [[ -n "\${FAIL_READ:-}" && "\${*: -1}" == *"\$FAIL_READ"* ]]; then
  exit 7
fi
exec "$real" "\$@"
STUB
  chmod +x "$BATS_TEST_TMPDIR/bin/curl"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/bin"
}

@test "the POMs come after every other file, each right before its own checksums, so a run that stops early leaves nothing resolvable" {
  logging_curl
  module bdi-core-runtime 1.3.0
  module bdi-portal-bff 1.3.0
  upload
  [ "$status" -eq 0 ]
  run sed 's|.*/||' "$T.log"
  [ "${lines[6]}" == "bdi-core-runtime-1.3.0.pom" ]
  [ "${lines[7]}" == "bdi-core-runtime-1.3.0.pom.md5" ]
  [ "${lines[8]}" == "bdi-core-runtime-1.3.0.pom.sha1" ]
  [ "${lines[9]}" == "bdi-portal-bff-1.3.0.pom" ]
  [ "${lines[10]}" == "bdi-portal-bff-1.3.0.pom.md5" ]
  [ "${lines[11]}" == "bdi-portal-bff-1.3.0.pom.sha1" ]
}

@test "a re-run after a partial upload of the same staging folder uploads only what is missing" {
  module bdi-core-runtime 1.3.0
  mkdir -p "$T/org/bdinetwork/bdi-core-runtime/1.3.0"
  cp "$S/org/bdinetwork/bdi-core-runtime/1.3.0/bdi-core-runtime-1.3.0.jar"* "$T/org/bdinetwork/bdi-core-runtime/1.3.0/"
  upload
  [ "$status" -eq 0 ]
  [[ "$output" == *"3 file(s) uploaded, 3 already there"* ]]
  [ "$(target_files)" == "$(staged_files)" ]
}

@test "a version the target already holds from another build stops the run before anything is uploaded" {
  module bdi-core-runtime 1.3.0
  module bdi-portal-bff 1.3.0
  mkdir -p "$T/org/bdinetwork/bdi-portal-bff/1.3.0"
  echo "another build" >"$T/org/bdinetwork/bdi-portal-bff/1.3.0/bdi-portal-bff-1.3.0.jar"
  upload
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-portal-bff-1.3.0.jar: the target holds other bytes"* ]]
  [[ "$output" == *"Nothing uploaded"* ]]
  [ ! -e "$T/org/bdinetwork/bdi-core-runtime" ]
}

@test "a file the target lost during the upload fails the read-back" {
  logging_curl
  module bdi-core-runtime 1.3.0
  module bdi-portal-bff 1.3.0
  DROP_UPLOAD=bdi-portal-bff-1.3.0.jar upload
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-portal-bff-1.3.0.jar: not in the target"* ]]
  [[ "$output" != *"OK"* ]]
}

@test "a target that cannot be read stops the run before anything is uploaded, and is not called a clash" {
  logging_curl
  module bdi-core-runtime 1.3.0
  FAIL_READ=1 upload
  [ "$status" -eq 1 ]
  [[ "$output" == *"could not be read"* ]]
  [[ "$output" != *"another build"* ]]
  [ ! -e "$T.log" ]
}

@test "a clash next to an unreadable file is still reported as a clash" {
  logging_curl
  module bdi-core-runtime 1.3.0
  module bdi-portal-bff 1.3.0
  mkdir -p "$T/org/bdinetwork/bdi-portal-bff/1.3.0"
  echo "another build" >"$T/org/bdinetwork/bdi-portal-bff/1.3.0/bdi-portal-bff-1.3.0.jar"
  FAIL_READ=bdi-core-runtime-1.3.0.jar upload
  [ "$status" -eq 1 ]
  [[ "$output" == *"could not be read"* ]]
  [[ "$output" == *"another build"* ]]
}

@test "a staging folder that cannot be listed cannot start" {
  module bdi-core-runtime 1.3.0
  chmod 000 "$S/org/bdinetwork/bdi-core-runtime"
  upload
  chmod 755 "$S/org/bdinetwork/bdi-core-runtime"
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"cannot list"* ]]
}

# Puts a curl first on PATH that is a registry at https://registry.test/, held in $R: a GET of a
# stored file answers 200 with it, of anything else $MISSING_STATUS (404); a PUT stores the file and
# refuses one that is already stored, as GitHub Packages refuses to overwrite. With
# $TIMEOUT_AFTER_STORE, the PUT of a URL ending in it stores the file and then times out (exit 28).
fake_registry() {
  R="$BATS_TEST_TMPDIR/registry"
  mkdir -p "$R" "$BATS_TEST_TMPDIR/bin"
  cat >"$BATS_TEST_TMPDIR/bin/curl" <<'STUB'
#!/usr/bin/env bash
url="${*: -1}" out="" src=""
while (($#)); do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -T) src="$2"; shift 2 ;;
    -K | -w | --retry) shift 2 ;;
    *) shift ;;
  esac
done
path="$R/${url#https://registry.test/}"
if [[ -n "$src" ]]; then
  if [[ -e "$path" ]]; then echo "curl: (22) The requested URL returned error: 409" >&2; exit 22; fi
  mkdir -p "$(dirname "$path")"
  cp "$src" "$path"
  if [[ -n "${TIMEOUT_AFTER_STORE:-}" && "$url" == *"$TIMEOUT_AFTER_STORE" ]]; then exit 28; fi
  exit 0
fi
if [[ -f "$path" ]]; then cp "$path" "$out"; printf 200; else printf '%s' "${MISSING_STATUS:-404}"; fi
STUB
  chmod +x "$BATS_TEST_TMPDIR/bin/curl"
  export R PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/bin"
}

upload_https() {
  MAVEN_UPLOAD_TOKEN=t run --separate-stderr "$SCRIPT" "$S" "https://registry.test"
}

@test "a version the registry does not hold yet is uploaded, also when the registry answers its files with 400" {
  fake_registry
  module bdi-core-runtime 1.3.0
  MISSING_STATUS=400 upload_https
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK: 6 file(s) uploaded"* ]]
  cmp "$S/org/bdinetwork/bdi-core-runtime/1.3.0/bdi-core-runtime-1.3.0.jar" "$R/org/bdinetwork/bdi-core-runtime/1.3.0/bdi-core-runtime-1.3.0.jar"
}

@test "a registry that refuses the credential is not taken for an empty one" {
  fake_registry
  module bdi-core-runtime 1.3.0
  MISSING_STATUS=401 upload_https
  [ "$status" -eq 1 ]
  [[ "$output" == *"could not be read"* ]]
  [ ! -e "$R/org" ]
}

@test "an upload whose answer was lost after the registry stored it counts once its bytes read back" {
  fake_registry
  module bdi-core-runtime 1.3.0
  TIMEOUT_AFTER_STORE=bdi-core-runtime-1.3.0.jar upload_https
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK: 6 file(s) uploaded"* ]]
}

@test "an https target without a token cannot start" {
  module bdi-core-runtime 1.3.0
  MAVEN_UPLOAD_TOKEN="" run --separate-stderr "$SCRIPT" "$S" "https://maven.pkg.github.com/o/r"
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"MAVEN_UPLOAD_TOKEN"* ]]
}

@test "an empty or missing staging folder, or another URL scheme, cannot start" {
  upload
  [ "$status" -eq 2 ]
  [[ "$stderr" == *"nothing to upload"* ]]
  run --separate-stderr "$SCRIPT" "$BATS_TEST_TMPDIR/none" "file://$T"
  [ "$status" -eq 2 ]
  module bdi-core-runtime 1.3.0
  run --separate-stderr "$SCRIPT" "$S" "ftp://example/r"
  [ "$status" -eq 2 ]
  [ "$(target_files)" == "" ]
}
