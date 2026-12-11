#!/usr/bin/env bats
# scripts/publish/check-maven-staging.sh against fixture Maven folder repositories: what the
# reusable Maven publish workflow stages (in every mode) must look like before anything may be published —
# every artifact under org.bdinetwork at the one version, POMs that resolve on their own, and a Jandex
# index in every JAR (TDR-INLANDBASE-0100 §5).
#
# Run: nix-shell -p bats python3 --run 'bats scripts/test/check-maven-staging.bats'

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/publish/check-maven-staging.sh"
  S="$BATS_TEST_TMPDIR/staging"
  mkdir -p "$S"
}

# Writes org/bdinetwork/<artifact>/<version>/<artifact>-<version>.pom, with an optional parent and an
# optional extra line inside <project>.
pom() { # artifact version [parent-artifact parent-version [extra]]
  local a="$1" v="$2" pa="${3:-}" pv="${4:-}" extra="${5:-}" dir parent=""
  dir="$S/org/bdinetwork/$a/$v"
  mkdir -p "$dir"
  if [[ -n "$pa" ]]; then
    parent="<parent><groupId>org.bdinetwork</groupId><artifactId>$pa</artifactId><version>$pv</version></parent>"
  fi
  cat >"$dir/$a-$v.pom" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  $parent
  <groupId>org.bdinetwork</groupId>
  <artifactId>$a</artifactId>
  <version>$v</version>
  $extra
</project>
EOF
}

# Writes the JAR next to the POM; with "jandex" it holds META-INF/jandex.idx.
jar() { # artifact version [jandex]
  local a="$1" v="$2" dir work
  dir="$S/org/bdinetwork/$a/$v"
  work="$BATS_TEST_TMPDIR/jar-$a"
  mkdir -p "$work/META-INF" "$dir"
  echo "Manifest-Version: 1.0" >"$work/META-INF/MANIFEST.MF"
  if [[ "${3:-}" == jandex ]]; then echo index >"$work/META-INF/jandex.idx"; fi
  (cd "$work" && python3 -c 'import sys,zipfile,os
with zipfile.ZipFile(sys.argv[1],"w") as z:
    for r,_,fs in os.walk("."):
        for f in fs: z.write(os.path.join(r,f))' "$dir/$a-$v.jar")
}

library() { # artifact version
  pom "$1" "$2"
  jar "$1" "$2" jandex
}

check() { # version
  run --separate-stderr "$SCRIPT" "$S" "$1"
}

@test "a staging repository of indexed libraries at one version is clean" {
  library bdi-core-runtime 1.3.0
  library bdi-portal-bff 1.3.0
  check 1.3.0
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK"* ]]
}

@test "a parent POM that is staged too is clean, and a pom-only artifact needs no JAR" {
  pom bdi-marketplace-parent 1.3.0 "" "" "<packaging>pom</packaging>"
  pom bdi-marketplace-kvk 1.3.0 bdi-marketplace-parent 1.3.0
  jar bdi-marketplace-kvk 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 0 ]
}

@test "a POM that still holds \${revision} is a finding" {
  pom bdi-core-runtime 1.3.0 "" "" '<properties><x>${revision}</x></properties>'
  jar bdi-core-runtime 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime"*'${revision}'* ]]
}

@test "a POM that names a SNAPSHOT is a finding" {
  pom bdi-core-runtime 1.3.0 "" "" "<properties><x>1.0.0-SNAPSHOT</x></properties>"
  jar bdi-core-runtime 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime"*"SNAPSHOT"* ]]
}

@test "the flattened POM's leftover default revision property is not a finding: nothing references it" {
  pom bdi-core-runtime 1.3.0 "" "" "<properties><revision>1.0.0-SNAPSHOT</revision></properties>"
  jar bdi-core-runtime 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 0 ]
}

@test "a SNAPSHOT next to the leftover revision property is still a finding" {
  pom bdi-core-runtime 1.3.0 "" "" "<properties><revision>1.0.0-SNAPSHOT</revision><dep.version>2.0.0-SNAPSHOT</dep.version></properties>"
  jar bdi-core-runtime 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime"*"SNAPSHOT"* ]]
}

@test "a parent that is not staged is a finding: the POM would not resolve" {
  pom bdi-marketplace-kvk 1.3.0 bdi-marketplace-parent 1.3.0
  jar bdi-marketplace-kvk 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-marketplace-kvk"*"bdi-marketplace-parent"* ]]
}

@test "a parent outside org.bdinetwork is not looked for in the staging repository" {
  pom bdi-core-runtime 1.3.0
  sed -i 's#<modelVersion>4.0.0</modelVersion>#<modelVersion>4.0.0</modelVersion><parent><groupId>io.quarkus</groupId><artifactId>quarkus-bom</artifactId><version>3.0.0</version></parent>#' \
    "$S/org/bdinetwork/bdi-core-runtime/1.3.0/bdi-core-runtime-1.3.0.pom"
  jar bdi-core-runtime 1.3.0 jandex
  check 1.3.0
  [ "$status" -eq 0 ]
}

@test "a JAR without a Jandex index is a finding" {
  pom bdi-core-runtime 1.3.0
  jar bdi-core-runtime 1.3.0
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime"*"jandex.idx"* ]]
}

@test "a jar-packaged artifact with no JAR is a finding" {
  pom bdi-core-runtime 1.3.0
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-core-runtime"*"no JAR"* ]]
}

@test "an artifact at another version is a finding" {
  library bdi-core-runtime 1.3.0
  library bdi-portal-bff 1.2.9
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"bdi-portal-bff"*"1.2.9"* ]]
}

@test "an artifact outside org.bdinetwork is a finding" {
  library bdi-core-runtime 1.3.0
  mkdir -p "$S/nl/bdi/asr/asr-service/1.3.0"
  touch "$S/nl/bdi/asr/asr-service/1.3.0/asr-service-1.3.0.pom"
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *"nl/bdi/asr/asr-service"* ]]
}

@test "every finding is reported, not only the first" {
  pom bdi-core-runtime 1.3.0 "" "" '<properties><x>${revision}</x></properties>'
  jar bdi-core-runtime 1.3.0
  check 1.3.0
  [ "$status" -eq 1 ]
  [[ "$output" == *'${revision}'* ]]
  [[ "$output" == *"jandex.idx"* ]]
}

@test "a staging repository with no POM at all cannot be evaluated" {
  check 1.3.0
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"no POM"* ]]
}

@test "a missing staging directory cannot be evaluated" {
  run --separate-stderr "$SCRIPT" "$BATS_TEST_TMPDIR/absent" 1.3.0
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"absent"* ]]
}

@test "a missing version argument cannot be evaluated" {
  run --separate-stderr "$SCRIPT" "$S"
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"usage"* ]]
}
