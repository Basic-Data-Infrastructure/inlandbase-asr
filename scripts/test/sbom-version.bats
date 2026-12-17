#!/usr/bin/env bats
# scripts/sbom-version.sh and generate-sbom.sh's resolve_deployed_images, against fixture git
# repositories: which version the supply-chain catalog carries, when it is a DRAFT (every state but a
# clean checkout of a vX.Y.Z tag), how the render copy is marked, and that the deployed image digests
# come from the release tag's values files.
#
# Run: nix-shell -p bats --run 'bats scripts/test/sbom-version.bats'

load hermetic-stubs

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  # A caller's git environment would point the fixture's git commands at the real repository.
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_CEILING_DIRECTORIES
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
  W="$BATS_TEST_TMPDIR/work"
  git init -q -b main "$W"
  echo seed >"$W/seed"
  commit "chore: seed"
  # shellcheck source=scripts/sbom-version.sh
  source "$REPO_ROOT/scripts/sbom-version.sh"
  # The dev pins the split moved to inlandbase-infra, as fixtures in their shape.
  PINS_FIXTURE="$REPO_ROOT/scripts/test/fixtures/ctn-deploy-dev"
  # The catalog is Inlandbase's document and lives in inlandbase-infra, where render-deployable-doc.sh reads it:
  # a checkout next to this one, or wherever INLANDBASE_INFRA_DIR points. A fixture puts its copy next to $W
  # instead, so the variable is cleared for the scripts under test.
  CATALOG_SOURCE="${INLANDBASE_INFRA_DIR:-$REPO_ROOT/../inlandbase-infra}/$CATALOG"
  unset INLANDBASE_INFRA_DIR
  INFRA="$BATS_TEST_TMPDIR/inlandbase-infra"
}

# The catalog, relative to an inlandbase-infra checkout root.
CATALOG=inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md

# Fails, saying where the catalog is looked for, when there is no inlandbase-infra checkout to read it from.
require_catalog() {
  [[ -f "$CATALOG_SOURCE" ]] || {
    echo "No catalog at $CATALOG_SOURCE: check inlandbase-infra out next to this repository, or set INLANDBASE_INFRA_DIR" >&2
    return 1
  }
}

commit() { # subject
  git -C "$W" add -A
  git -C "$W" -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -q --allow-empty -m "$1"
}

tag() { # name
  git -C "$W" -c tag.gpgsign=false tag -a "$1" -m "$1"
}

@test "a clean checkout of a release tag is a release of that version" {
  tag v1.2.3
  run sbom_version_state "$W"
  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3 release" ]
}

@test "commits past the tag make a draft numbered by their distance" {
  tag v1.2.3
  commit "feat: one"
  commit "feat: two"
  run sbom_version_state "$W"
  [ "$output" = "1.2.3+2 draft" ]
}

@test "uncommitted changes past the tag add .dirty" {
  tag v1.2.3
  commit "feat: one"
  echo change >>"$W/seed"
  run sbom_version_state "$W"
  [ "$output" = "1.2.3+1.dirty draft" ]
}

@test "a dirty checkout of the tag itself is still a draft" {
  tag v1.2.3
  echo untracked >"$W/new-file"
  run sbom_version_state "$W"
  [ "$output" = "1.2.3+0.dirty draft" ]
}

@test "the nearest release tag counts, and a tag that is not vX.Y.Z is ignored" {
  tag v1.2.3
  commit "feat: one"
  tag v1.3.0
  commit "feat: two"
  tag dev/20261123T000000Z
  run sbom_version_state "$W"
  [ "$output" = "1.3.0+1 draft" ]
}

@test "a candidate tag is no release: its checkout is a draft of the last public version" {
  tag v1.2.3
  commit "feat: the next candidate"
  tag v1.3.0-rc.1
  read -r version state < <(sbom_version_state "$W")
  [ "$version" = "1.2.3+1" ]
  [ "$state" = draft ]
}

@test "a public tag on a candidate's commit makes it a release of the public version" {
  tag v1.2.3-rc.2
  tag v1.2.3
  read -r version state < <(sbom_version_state "$W")
  [ "$version" = "1.2.3" ]
  [ "$state" = release ]
}

@test "with no reachable tag, as in a shallow CI clone, the draft counts from 0.0.0" {
  commit "feat: one"
  run sbom_version_state "$W"
  [ "$output" = "0.0.0+2 draft" ]
}

@test "outside a git checkout the version is unknown and a draft" {
  mkdir "$BATS_TEST_TMPDIR/plain"
  GIT_CEILING_DIRECTORIES="$BATS_TEST_TMPDIR" run sbom_version_state "$BATS_TEST_TMPDIR/plain"
  [ "$output" = "0.0.0+unknown draft" ]
}

@test "a draft render copy carries the draft class and the draft version" {
  printf -- '---\nmarp: true\n---\n\n**Date**: 2026-11-20 | **Version**: SemVer 1.0.0\n' >"$BATS_TEST_TMPDIR/in.md"
  run sbom_render_copy "$BATS_TEST_TMPDIR/in.md" "$BATS_TEST_TMPDIR/out.md" "1.2.3+12.dirty" draft
  [ "$status" -eq 0 ]
  [ "$(sed -n 2p "$BATS_TEST_TMPDIR/out.md")" = "class: draft" ]
  grep -qx -- '\*\*Date\*\*: 2026-11-20 | \*\*Version\*\*: SemVer 1.2.3+12.dirty' "$BATS_TEST_TMPDIR/out.md"
}

@test "a release render copy has no draft class" {
  printf -- '---\nmarp: true\n---\n\n**Version**: SemVer 1.0.0\n' >"$BATS_TEST_TMPDIR/in.md"
  run sbom_render_copy "$BATS_TEST_TMPDIR/in.md" "$BATS_TEST_TMPDIR/out.md" "1.2.3" release
  [ "$status" -eq 0 ]
  run grep -c 'draft' "$BATS_TEST_TMPDIR/out.md"
  [ "$output" = "0" ]
  grep -qx -- '\*\*Version\*\*: SemVer 1.2.3' "$BATS_TEST_TMPDIR/out.md"
}

@test "the tracked catalog can be marked as a draft" {
  require_catalog
  run sbom_render_copy "$CATALOG_SOURCE" "$BATS_TEST_TMPDIR/out.md" "1.2.3+1" draft
  [ "$status" -eq 0 ]
  [ "$(sed -n 2p "$BATS_TEST_TMPDIR/out.md")" = "class: draft" ]
  grep -q 'section.draft' "$BATS_TEST_TMPDIR/out.md"
}

@test "a source that cannot be marked fails, so a draft never renders unmarked" {
  printf -- '# no front matter\n**Version**: SemVer 1.0.0\n' >"$BATS_TEST_TMPDIR/no-fm.md"
  run sbom_render_copy "$BATS_TEST_TMPDIR/no-fm.md" "$BATS_TEST_TMPDIR/out.md" "1.2.3+1" draft
  [ "$status" -ne 0 ]
  printf -- '---\nmarp: true\n---\nno version line\n' >"$BATS_TEST_TMPDIR/no-version.md"
  run sbom_render_copy "$BATS_TEST_TMPDIR/no-version.md" "$BATS_TEST_TMPDIR/out.md" "1.2.3+1" draft
  [ "$status" -ne 0 ]
}

@test "resolve_deployed_images reads the deployed digests from the release tag's values files when no release commit follows it" {
  mkdir -p "$W/scripts" "$W/ctn-deploy/envs/dev" "$W/charts/bdi-keycloak" "$W/charts/bdi-asr"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  cp "$PINS_FIXTURE/keycloak.values.yaml" "$PINS_FIXTURE/asr.values.yaml" "$W/ctn-deploy/envs/dev/"
  cp "$REPO_ROOT/charts/bdi-keycloak/values.yaml" "$W/charts/bdi-keycloak/"
  cp "$REPO_ROOT/charts/bdi-asr/values.yaml" "$W/charts/bdi-asr/"
  commit "chore: release files"
  tag v1.2.3
  commit "chore: past the tag, so a draft"
  kc_digest="$(git -C "$W" show v1.2.3:ctn-deploy/envs/dev/keycloak.values.yaml | sed -n 's/^  digest: //p')"
  kc_repo="$(sed -n '/^image:/,/^[^ ]/s/^  repository: //p' "$W/charts/bdi-keycloak/values.yaml")"
  api_digest="$(sed -n 's/^  api: //p' "$W/ctn-deploy/envs/dev/asr.values.yaml")"
  api_repo="$(sed -n '/^images:/,/^[^ ]/s/^  api: //p' "$W/charts/bdi-asr/values.yaml")"
  [[ "$kc_digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  [ -n "$kc_repo" ]
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 1.2.3 && printf "%s\n%s\n" "$DEPLOYED_KEYCLOAK_IMAGE" "$DEPLOYED_ASR_SERVICE_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [ "${lines[-2]}" = "$kc_repo@$kc_digest" ]
  [ "${lines[-1]}" = "$api_repo@$api_digest" ]
}

@test "resolve_deployed_images skips, without failing, when the release tag is missing" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 9.9.9 && printf "[%s]" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Neither release tag v9.9.9 nor origin/main is available"* ]]
  [[ "$output" == *"[]" ]]
}

# A fixture checkout holding the render script, its library and the tracked catalog, with npx stubbed
# so that "rendering" copies the markdown Marp would receive to the -o path.
render_fixture() {
  require_catalog
  mkdir -p "$W/scripts" "$(dirname "$INFRA/$CATALOG")" "$BATS_TEST_TMPDIR/stubs"
  cp "$REPO_ROOT/scripts/render-deployable-doc.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  cp "$CATALOG_SOURCE" "$INFRA/$CATALOG"
  cat >"$BATS_TEST_TMPDIR/stubs/npx" <<'STUB'
#!/usr/bin/env bash
src="" out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    *.md) src="$1"; shift ;;
    *) shift ;;
  esac
done
cp "$src" "$out"
STUB
  chmod +x "$BATS_TEST_TMPDIR/stubs/npx"
  # As in the repository, dist/ is build output and does not make the checkout dirty.
  echo "dist/" >"$W/.gitignore"
  export PATH="$BATS_TEST_TMPDIR/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/stubs"
  commit "chore: catalog and render script"
}

@test "render-deployable-doc.sh renders an untagged checkout as a DRAFT with a +N version" {
  render_fixture
  run "$W/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(sed -n 2p "$BATS_TEST_TMPDIR/out.pdf")" = "class: draft" ]
  grep -q '\*\*Version\*\*: SemVer 0\.0\.0+2$' "$BATS_TEST_TMPDIR/out.pdf"
  [ -z "$(git -C "$W" status --porcelain)" ]
}

@test "render-deployable-doc.sh renders a clean checkout of a release tag without DRAFT" {
  render_fixture
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  run grep -c '^class: draft' "$BATS_TEST_TMPDIR/out.pdf"
  [ "$output" = "0" ]
  grep -q '\*\*Version\*\*: SemVer 1\.2\.3$' "$BATS_TEST_TMPDIR/out.pdf"
}

@test "render-deployable-doc.sh reads the catalog from INLANDBASE_INFRA_DIR when it is set" {
  render_fixture
  mkdir -p "$BATS_TEST_TMPDIR/elsewhere/$(dirname "$CATALOG")"
  sed 's/^# Basic Data Infrastructure (BDI)$/# From elsewhere/' "$INFRA/$CATALOG" >"$BATS_TEST_TMPDIR/elsewhere/$CATALOG"
  INLANDBASE_INFRA_DIR="$BATS_TEST_TMPDIR/elsewhere" run "$W/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  [ "$status" -eq 0 ]
  grep -qx '# From elsewhere' "$BATS_TEST_TMPDIR/out.pdf"
}

@test "render-deployable-doc.sh without a catalog says where it looked and how to point it at one" {
  render_fixture
  rm -rf "$INFRA"
  run "$W/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  [ "$status" -eq 1 ]
  [[ "$output" == *"$BATS_TEST_TMPDIR/inlandbase-infra/$CATALOG"* ]]
  [[ "$output" == *"INLANDBASE_INFRA_DIR"* ]]
  [[ "$output" == *"--input"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh renders a tagged checkout with uncommitted changes as a DRAFT" {
  render_fixture
  tag v1.2.3
  echo change >>"$W/seed"
  run "$W/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  [ "$status" -eq 0 ]
  [ "$(sed -n 2p "$BATS_TEST_TMPDIR/out.pdf")" = "class: draft" ]
  grep -q '\*\*Version\*\*: SemVer 1\.2\.3+0\.dirty$' "$BATS_TEST_TMPDIR/out.pdf"
}

@test "generate-sbom.sh refuses a --version that differs from the release tag it runs on" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --version 1.2.4 --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version 1.2.4 does not match this checkout's release tag v1.2.3"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
}

@test "generate-sbom.sh accepts the matching --version on the release tag, and any --version on a draft" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --version 1.2.3 --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/release"
  [ "$status" -eq 0 ]
  [ -f "$BATS_TEST_TMPDIR/release/manifest.json" ]
  commit "feat: past the tag"
  run "$W/scripts/generate-sbom.sh" --version 1.3.0 --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/draft"
  [ "$status" -eq 0 ]
  [ -f "$BATS_TEST_TMPDIR/draft/manifest.json" ]
}

@test "generate-sbom.sh on a release tag refuses a --pins-ref that is another commit, so a release never scans another ref's images" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  tag v1.2.3
  git -C "$W" checkout -q -b later
  commit "feat: past the tag"
  git -C "$W" checkout -q v1.2.3
  run "$W/scripts/generate-sbom.sh" --version 1.2.3 --pins-ref later --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--pins-ref later is neither this checkout's release tag v1.2.3"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
  run "$W/scripts/generate-sbom.sh" --version 1.2.3 --pins-ref no/such/ref --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--pins-ref no/such/ref is neither this checkout's release tag v1.2.3"* ]]
}

@test "generate-sbom.sh on a release tag accepts a --pins-ref that resolves to the tag's commit" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --version 1.2.3 --pins-ref HEAD --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 0 ]
  [ -f "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
}

@test "render-deployable-doc.sh refuses to sync a release checkout from another version's manifest" {
  render_fixture
  tag v1.2.3
  mkdir -p "$W/dist/sbom"
  printf '{"semver": "1.2.4", "components": []}\n' >"$W/dist/sbom/manifest.json"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  [ "$status" -eq 1 ]
  [[ "$output" == *"Manifest version 1.2.4 does not match this checkout's release tag v1.2.3"* ]]
}

# A manifest for the fixture catalog listing every component except the ones named, each with a
# distinct checksum (64 copies of its position) and size, and no vulnerability scans.
fake_manifest() { # semver [component-to-omit...]
  local semver="$1"; shift
  local names=(asr-service asr-admin-portal-backend asr-admin-portal-frontend asr-participant-portal-backend
    asr-participant-portal-frontend keycloak-theme-backend keycloak-theme-frontend asr-service-container
    asr-participant-portal-container asr-admin-portal-container visibility-dashboard-frontend keycloak-iam-container)
  local entries="" sep="" i=0 name
  for name in "${names[@]}"; do
    i=$((i + 1))
    [[ " $* " == *" $name "* ]] && continue
    entries+="$sep{\"file\":\"$name-$semver.cdx.json\",\"sha256\":\"$(printf '%064d' "$i")\",\"bytes\":$((1000 * i))}"
    sep=","
  done
  mkdir -p "$W/dist/sbom"
  printf '{"semver":"%s","components":[%s]}\n' "$semver" "$entries" >"$W/dist/sbom/manifest.json"
}

# Every bare SHA-256 in the catalog (image digests carry a sha256: prefix and are left out).
catalog_checksums() {
  grep -oE '(sha256:)?[0-9a-f]{64}' "$INFRA/$CATALOG" | grep -v '^sha256:' | sort -u
}

@test "a component missing from the manifest is marked as not produced, and no other run's checksum survives" {
  render_fixture
  fake_manifest 1.2.3 keycloak-theme-frontend
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  doc="$INFRA/$CATALOG"
  grep -qx -- '- \*\*Theme Frontend WebUI SBOM\*\*: not produced for 1\.2\.3; not part of this catalog\.' "$doc"
  grep -qx -- '| Keycloak Theme (WebUI) | not produced for 1\.2\.3 | — | — |' "$doc"
  grep -qF -- '- **Theme Backend JAR SBOM**: `dist/sbom/keycloak-theme-backend-1.2.3.cdx.json` (6,000 bytes)' "$doc"
  grep -qF -- '- **Keycloak Container (deployed) SBOM**: `dist/sbom/keycloak-iam-container-1.2.3.cdx.json` (12,000 bytes)' "$doc"
  grep -qx -- '| — | No scan recorded for 1\.2\.3 | — | — | — | — |' "$doc"
  expected="$(jq -r '.components[].sha256' "$W/dist/sbom/manifest.json" | sort -u)"
  [ "$(catalog_checksums)" = "$expected" ]
}

@test "a component that comes back is filled in again" {
  render_fixture
  fake_manifest 1.2.3 keycloak-theme-frontend asr-service
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  [ "$status" -eq 0 ]
  fake_manifest 1.2.4
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  doc="$INFRA/$CATALOG"
  run grep -c 'not produced for' "$doc"
  [ "$output" = "0" ]
  grep -qF -- '- **Theme Frontend WebUI SBOM**: `dist/sbom/keycloak-theme-frontend-1.2.4.cdx.json` (7,000 bytes)' "$doc"
  grep -qF -- '- **Relative Path**: `dist/sbom/asr-service-1.2.4.cdx.json`' "$doc"
  [ "$(catalog_checksums | wc -l | tr -d ' ')" = "12" ]
}

@test "a catalog entry the sync step cannot find fails the sync and writes nothing" {
  render_fixture
  doc="$INFRA/$CATALOG"
  sed -i.bak 's/Theme Backend JAR SBOM/Theme Backend SBOM/' "$doc"
  rm "$doc.bak"
  cp "$doc" "$BATS_TEST_TMPDIR/before.md"
  fake_manifest 1.2.3
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Theme Backend JAR SBOM: expected 1 entry, found 0"* ]]
  [[ "$output" != *"Successfully synchronized"* ]]
  cmp -s "$doc" "$BATS_TEST_TMPDIR/before.md"
}

# Adds a recorded keycloak-iam-container vulnerability scan of image $1 to the fake manifest.
fake_keycloak_scan() { # image
  local manifest="$W/dist/sbom/manifest.json"
  jq --arg image "$1" '.vulnerabilityScans = [{image: $image, file: "keycloak-iam-container-1.2.3.vuln.json", critical: 0, high: 0, medium: 0, low: 0}]' \
    "$manifest" >"$manifest.new"
  mv "$manifest.new" "$manifest"
}

@test "the Container Image row takes its digest from the keycloak container scan in the manifest" {
  render_fixture
  fake_manifest 1.2.3
  new_digest="$(printf 'c%.0s' {1..64})"
  fake_keycloak_scan "registry.example/bdi/keycloak@sha256:$new_digest"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qF -- "| Container Image | \`bdi/keycloak@sha256:$new_digest\` |" "$INFRA/$CATALOG"
}

@test "the Container Image row is left as it is when no keycloak container scan is recorded" {
  render_fixture
  fake_manifest 1.2.3
  row_before="$(grep -F '| Container Image |' "$INFRA/$CATALOG")"
  [ -n "$row_before" ]
  # A scan recorded under another image's file name must not be mistaken for it.
  fake_keycloak_scan "registry.example/bdi/other@sha256:$(printf 'd%.0s' {1..64})"
  jq '.vulnerabilityScans[0].file = "asr-service-container-1.2.3.vuln.json"' "$W/dist/sbom/manifest.json" >"$W/dist/sbom/m.new"
  mv "$W/dist/sbom/m.new" "$W/dist/sbom/manifest.json"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(grep -F '| Container Image |' "$INFRA/$CATALOG")" = "$row_before" ]
  [[ "$output" == *"Container Image row kept as it is"*"not verified for 1.2.3"* ]]
  # A keycloak container scan whose image ref is a tag, with no digest, has nothing to write.
  fake_keycloak_scan "registry.example/bdi/keycloak:1.2.3"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(grep -F '| Container Image |' "$INFRA/$CATALOG")" = "$row_before" ]
  # Nor does a manifest with no scans at all touch it.
  jq 'del(.vulnerabilityScans)' "$W/dist/sbom/manifest.json" >"$W/dist/sbom/m.new"
  mv "$W/dist/sbom/m.new" "$W/dist/sbom/manifest.json"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  [ "$status" -eq 0 ]
  [ "$(grep -F '| Container Image |' "$INFRA/$CATALOG")" = "$row_before" ]
  [[ "$output" == *"Container Image row kept as it is"* ]]
}

@test "a release sync without a keycloak container scan digest fails and writes nothing" {
  render_fixture
  tag v1.2.3
  fake_manifest 1.2.3
  doc="$INFRA/$CATALOG"
  cp "$doc" "$BATS_TEST_TMPDIR/before.md"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Container Image row: no keycloak-iam-container scan with a sha256 digest in the manifest"* ]]
  cmp -s "$doc" "$BATS_TEST_TMPDIR/before.md"
  # The same release sync with the scan's digest goes through.
  new_digest="$(printf 'e%.0s' {1..64})"
  fake_keycloak_scan "registry.example/bdi/keycloak@sha256:$new_digest"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qF -- "| Container Image | \`bdi/keycloak@sha256:$new_digest\` |" "$doc"
}

@test "a release sync with no keycloak container scan by digest fails and writes nothing, so the hand-kept digest is never attested" {
  render_fixture
  tag v1.2.3
  fake_manifest 1.2.3
  cp "$INFRA/$CATALOG" "$BATS_TEST_TMPDIR/before.md"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Container Image row: no keycloak-iam-container scan with a sha256 digest in the manifest"* ]]
  cmp -s "$INFRA/$CATALOG" "$BATS_TEST_TMPDIR/before.md"
  # A scan of the image by tag names no digest either.
  fake_keycloak_scan "registry.example/bdi/keycloak:1.2.3"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  [ "$status" -eq 1 ]
  cmp -s "$INFRA/$CATALOG" "$BATS_TEST_TMPDIR/before.md"
  # With a scan by digest the release syncs and the row carries it.
  new_digest="$(printf 'e%.0s' {1..64})"
  fake_keycloak_scan "registry.example/bdi/keycloak@sha256:$new_digest"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qF -- "| Container Image | \`bdi/keycloak@sha256:$new_digest\` |" "$INFRA/$CATALOG"
}

# generate-sbom.sh with mvnw stubbed to record its arguments: the Maven SBOMs must come out of the revision the
# artifacts were built with, so the script must not pass -Drevision itself.
@test "Maven SBOM generation runs mvnw without overriding the built revision" {
  mkdir -p "$W/scripts" "$W/asr-service"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  echo '<project/>' >"$W/asr-service/pom.xml"
  printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$@" >>"%s"\n' "$BATS_TEST_TMPDIR/mvnw-args" >"$W/mvnw"
  chmod +x "$W/mvnw"
  echo "dist/" >"$W/.gitignore"
  commit "chore: sbom script"
  run "$W/scripts/generate-sbom.sh" --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -eq 0 ]
  # The stub ran, so an empty argument list cannot pass for "no override".
  grep -qx -- 'org.cyclonedx:cyclonedx-maven-plugin:makeBom' "$BATS_TEST_TMPDIR/mvnw-args"
  run grep -e '-Drevision' "$BATS_TEST_TMPDIR/mvnw-args"
  [ "$status" -eq 1 ]
}

# A fixture checkout with generate-sbom.sh and one portal WebUI, and npx/npm stubbed: npx writes
# $NPX_WRITES to its --output-file (nothing when unset), npm fails.
npm_fixture() {
  mkdir -p "$W/scripts" "$W/asr-admin-portal/src/main/webui" "$BATS_TEST_TMPDIR/stubs"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  echo '{"name":"webui"}' >"$W/asr-admin-portal/src/main/webui/package.json"
  echo "dist/" >"$W/.gitignore"
  cat >"$BATS_TEST_TMPDIR/stubs/npx" <<'STUB'
#!/usr/bin/env bash
out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output-file) out="$2"; shift 2 ;;
    *) shift ;;
  esac
done
printf '%s' "${NPX_WRITES:-}" >"$out"
STUB
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BATS_TEST_TMPDIR/stubs/npm"
  chmod +x "$BATS_TEST_TMPDIR/stubs/npx" "$BATS_TEST_TMPDIR/stubs/npm"
  export PATH="$BATS_TEST_TMPDIR/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/stubs"
  commit "chore: scripts and a webui"
  tag v1.2.3
}

@test "a failed npm SBOM leaves no file behind, not even one from an earlier run" {
  npm_fixture
  mkdir -p "$BATS_TEST_TMPDIR/sbom"
  echo '{"bomFormat":"CycloneDX","stale":true}' >"$BATS_TEST_TMPDIR/sbom/asr-admin-portal-frontend-1.2.3.cdx.json"
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  # A release checkout fails closed on a missing expected SBOM.
  [ "$status" -ne 0 ]
  [[ "$output" == *"Could not generate NPM SBOM for asr-admin-portal/src/main/webui"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/asr-admin-portal-frontend-1.2.3.cdx.json" ]
  run jq -r '[.components[].file | select(startswith("asr-admin-portal-frontend"))] | length' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "0" ]
}

@test "a truncated npm SBOM is discarded, a CycloneDX one is kept" {
  npm_fixture
  NPX_WRITES='{"bomFor' run "$W/scripts/generate-sbom.sh" --skip-maven --skip-containers -o "$BATS_TEST_TMPDIR/bad"
  [ ! -e "$BATS_TEST_TMPDIR/bad/asr-admin-portal-frontend-1.2.3.cdx.json" ]
  NPX_WRITES='{"bomFormat":"CycloneDX"}' run "$W/scripts/generate-sbom.sh" --skip-maven --skip-containers -o "$BATS_TEST_TMPDIR/good"
  echo "$output"
  [ -s "$BATS_TEST_TMPDIR/good/asr-admin-portal-frontend-1.2.3.cdx.json" ]
  run jq -r '[.components[].file | select(startswith("asr-admin-portal-frontend"))] | length' "$BATS_TEST_TMPDIR/good/manifest.json"
  [ "$output" = "1" ]
}

@test "a yarn project gets its SBOM from yarn.lock through Trivy, without the pom.xml beside it" {
  mkdir -p "$W/scripts" "$W/keycloak-theme" "$BATS_TEST_TMPDIR/stubs"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  echo '{"name":"theme"}' >"$W/keycloak-theme/package.json"
  printf '# yarn lockfile v1\n' >"$W/keycloak-theme/yarn.lock"
  echo '<project/>' >"$W/keycloak-theme/pom.xml"
  echo "dist/" >"$W/.gitignore"
  # Trivy writes a CycloneDX document only for "fs --include-dev-deps" on a directory that holds
  # exactly package.json and yarn.lock; npx and npm fail, so only the Trivy path can succeed.
  cat >"$BATS_TEST_TMPDIR/stubs/trivy" <<'STUB'
#!/usr/bin/env bash
[[ "$1" == fs ]] || exit 1
out="" dev=false dir=""
shift
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) out="$2"; shift 2 ;;
    --format) shift 2 ;;
    --include-dev-deps) dev=true; shift ;;
    --*) shift ;;
    *) dir="$1"; shift ;;
  esac
done
$dev || exit 1
[[ "$(ls "$dir" | tr '\n' ' ')" == "package.json yarn.lock " ]] || exit 1
echo '{"bomFormat":"CycloneDX"}' >"$out"
STUB
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BATS_TEST_TMPDIR/stubs/npx"
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BATS_TEST_TMPDIR/stubs/npm"
  chmod +x "$BATS_TEST_TMPDIR/stubs/trivy" "$BATS_TEST_TMPDIR/stubs/npx" "$BATS_TEST_TMPDIR/stubs/npm"
  export PATH="$BATS_TEST_TMPDIR/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/stubs"
  commit "chore: scripts and a yarn theme"
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ -s "$BATS_TEST_TMPDIR/sbom/keycloak-theme-frontend-1.2.3.cdx.json" ]
  run jq -r '[.components[].file | select(startswith("keycloak-theme-frontend"))] | length' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "1" ]
}

# A fixture checkout with generate-sbom.sh, a release tag and the real values files, and trivy stubbed:
# the SBOM call writes an empty CycloneDX document, the vulnerability call writes a report with the
# severities listed in $TRIVY_SEVERITIES for every image, or fails when $TRIVY_VULN_FAILS is set.
scan_fixture() {
  mkdir -p "$W/scripts" "$W/ctn-deploy/envs/dev" "$W/charts/bdi-keycloak" "$W/charts/bdi-asr" "$BATS_TEST_TMPDIR/stubs"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  cp "$PINS_FIXTURE/keycloak.values.yaml" "$PINS_FIXTURE/asr.values.yaml" "$W/ctn-deploy/envs/dev/"
  cp "$REPO_ROOT/charts/bdi-keycloak/values.yaml" "$W/charts/bdi-keycloak/"
  cp "$REPO_ROOT/charts/bdi-asr/values.yaml" "$W/charts/bdi-asr/"
  echo "dist/" >"$W/.gitignore"
  cat >"$BATS_TEST_TMPDIR/stubs/trivy" <<'STUB'
#!/usr/bin/env bash
# The registry password it was handed, for the tests that check who sees it.
echo "trivy TRIVY_PASSWORD=${TRIVY_PASSWORD:-}" >>"$(dirname "$0")/../scanner-env"
out="" vuln=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) out="$2"; shift 2 ;;
    --scanners) vuln=true; shift 2 ;;
    *) shift ;;
  esac
done
if ! $vuln; then echo '{"bomFormat":"CycloneDX"}' >"$out"; exit 0; fi
[[ -z "${TRIVY_VULN_FAILS:-}" ]] || exit 1
vulns="" sep=""
for s in ${TRIVY_SEVERITIES:-}; do vulns+="$sep{\"Severity\":\"$s\"}"; sep=","; done
printf '{"Results":[{"Vulnerabilities":[%s]}]}\n' "$vulns" >"$out"
STUB
  chmod +x "$BATS_TEST_TMPDIR/stubs/trivy"
  export PATH="$BATS_TEST_TMPDIR/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_TMPDIR/stubs"
  commit "chore: release files"
  tag v1.2.3
  # As release.sh leaves it: the release commit on origin/main pins the shipped digests on top of the tag.
  git -C "$W" checkout -q -b release-commit
  sed -i.bak "s/^  digest: sha256:.*/  digest: sha256:$(printf '%064d' 7)/" "$W/ctn-deploy/envs/dev/keycloak.values.yaml"
  rm "$W/ctn-deploy/envs/dev/keycloak.values.yaml.bak"
  commit "chore: release dev"
  git -C "$W" update-ref refs/remotes/origin/main HEAD
  git -C "$W" checkout -q v1.2.3
}

@test "a release with no CRITICAL finding passes the gate and records the counts per image" {
  scan_fixture
  TRIVY_SEVERITIES="HIGH HIGH MEDIUM LOW" run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -eq 0 ]
  [ -s "$BATS_TEST_TMPDIR/sbom/keycloak-iam-container-1.2.3.vuln.json" ]
  run jq -r '.vulnerabilityScans | length' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "4" ]
  run jq -r '.vulnerabilityScans[] | select(.file == "asr-service-container-1.2.3.vuln.json") | "\(.critical) \(.high) \(.medium) \(.low)"' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "0 2 1 1" ]
  run jq -r '[.components[].file | select(endswith(".vuln.json"))] | length' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "4" ]
}

@test "a CRITICAL finding fails the gate, naming the image, and keeps the report" {
  scan_fixture
  TRIVY_SEVERITIES="CRITICAL HIGH" run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Vulnerability gate failed"* ]]
  [[ "$output" == *"keycloak-iam-container: 1 CRITICAL"* ]]
  [ -s "$BATS_TEST_TMPDIR/sbom/keycloak-iam-container-1.2.3.vuln.json" ]
}

@test "a vulnerability scan that cannot run fails the gate instead of passing as clean" {
  scan_fixture
  TRIVY_VULN_FAILS=1 run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"asr-service-container: no vulnerability report"* ]]
}

@test "a release whose images cannot be resolved fails the gate" {
  scan_fixture
  git -C "$W" rm -q ctn-deploy/envs/dev/asr.values.yaml
  commit "chore: drop the asr pins"
  git -C "$W" tag -d v1.2.3 >/dev/null
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 1 ]
  [[ "$output" == *"asr-service-container: image not resolved"* ]]
}

# --- --image: the deployed images given, as inlandbase-infra's release.sh knows them -------------------------

# The image a container scan in the manifest records for the given SBOM prefix.
scanned_image() { # prefix
  jq -r --arg f "$1-1.2.3.vuln.json" '.vulnerabilityScans[] | select(.file == $f) | .image' "$BATS_TEST_TMPDIR/sbom/manifest.json"
}

@test "--image names all four deployed images, so a release whose checkout pins none still passes the gate" {
  scan_fixture
  git -C "$W" rm -q -r ctn-deploy
  commit "chore: the pins moved to inlandbase-infra"
  git -C "$W" tag -d v1.2.3 >/dev/null
  tag v1.2.3
  git -C "$W" update-ref -d refs/remotes/origin/main
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom" \
    --image "api=registry.example/bdi/asr@sha256:$(printf 'a%.0s' {1..64})" \
    --image "frontend=registry.example/bdi/asr-frontend@sha256:$(printf 'b%.0s' {1..64})" \
    --image "admin=registry.example/bdi/asr-admin-portal@sha256:$(printf 'c%.0s' {1..64})" \
    --image "keycloak=registry.example/bdi/keycloak@sha256:$(printf 'd%.0s' {1..64})"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" != *"skipping deployed container scans"* ]]
  [ "$(scanned_image asr-service-container)" = "registry.example/bdi/asr@sha256:$(printf 'a%.0s' {1..64})" ]
  [ "$(scanned_image asr-participant-portal-container)" = "registry.example/bdi/asr-frontend@sha256:$(printf 'b%.0s' {1..64})" ]
  [ "$(scanned_image asr-admin-portal-container)" = "registry.example/bdi/asr-admin-portal@sha256:$(printf 'c%.0s' {1..64})" ]
  [ "$(scanned_image keycloak-iam-container)" = "registry.example/bdi/keycloak@sha256:$(printf 'd%.0s' {1..64})" ]
}

@test "a given --image wins over the pinned digest, and the images not given still come from the pins" {
  scan_fixture
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom" \
    --image "keycloak=registry.example/bdi/keycloak@sha256:$(printf 'd%.0s' {1..64})" \
    --image "participant=registry.example/bdi/asr-frontend@sha256:$(printf 'b%.0s' {1..64})"
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(scanned_image keycloak-iam-container)" = "registry.example/bdi/keycloak@sha256:$(printf 'd%.0s' {1..64})" ]
  [ "$(scanned_image asr-participant-portal-container)" = "registry.example/bdi/asr-frontend@sha256:$(printf 'b%.0s' {1..64})" ]
  [ "$(scanned_image asr-service-container)" = "cnclbdidashacr.azurecr.io/bdi/asr@sha256:$(printf '2%.0s' {1..64})" ]
}

@test "a malformed --image is a usage error, naming the value, and nothing is generated" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  hex="$(printf 'a%.0s' {1..64})"
  for bad in "api=registry.example/bdi/asr@sha256:abc" \
    "api=registry.example/bdi/asr@sha256:$(printf 'A%.0s' {1..64})" \
    "api=registry.example/bdi/asr:1.0.4" \
    "api=@sha256:$hex" \
    "api=registry.example/bdi/asr@sha256:$hex trailing" \
    "portal=registry.example/bdi/asr@sha256:$hex" \
    "registry.example/bdi/asr@sha256:$hex"; do
    run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --image "$bad" -o "$BATS_TEST_TMPDIR/sbom"
    echo "$bad -> $status: $output"
    [ "$status" -eq 1 ]
    [[ "$output" == *"--image $bad"* ]]
    [ ! -e "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
  done
}

@test "two different --image values for one image are a usage error; frontend and participant are one image" {
  mkdir -p "$W/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  commit "chore: scripts"
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom" \
    --image "frontend=registry.example/bdi/asr-frontend@sha256:$(printf 'a%.0s' {1..64})" \
    --image "participant=registry.example/bdi/asr-frontend@sha256:$(printf 'b%.0s' {1..64})"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--image participant"*"given twice"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom" \
    --image "frontend=registry.example/bdi/asr-frontend@sha256:$(printf 'a%.0s' {1..64})" \
    --image "participant=registry.example/bdi/asr-frontend@sha256:$(printf 'a%.0s' {1..64})"
  [ "$status" -eq 0 ]
}

@test "the manifest records where each scanned image came from, and a release says which it was given with --image" {
  scan_fixture
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm -o "$BATS_TEST_TMPDIR/sbom" \
    --image "keycloak=registry.example/bdi/keycloak@sha256:$(printf 'd%.0s' {1..64})"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Release 1.2.3 scans images given with --image, not checked against any pins: keycloak-iam-container"* ]]
  run jq -r '.vulnerabilityScans[] | "\(.file) \(.imageSource)"' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [[ "$output" == *"keycloak-iam-container-1.2.3.vuln.json --image"* ]]
  [[ "$output" == *"asr-service-container-1.2.3.vuln.json pins"* ]]
}

@test "the registry password reaches the scanners only, not Maven or npm" {
  scan_fixture
  mkdir -p "$W/asr-service"
  echo '<project/>' >"$W/asr-service/pom.xml"
  printf '#!/usr/bin/env bash\necho "mvnw TRIVY_PASSWORD=${TRIVY_PASSWORD:-} SYFT_REGISTRY_AUTH_PASSWORD=${SYFT_REGISTRY_AUTH_PASSWORD:-}" >>"%s"\n' \
    "$BATS_TEST_TMPDIR/scanner-env" >"$W/mvnw"
  chmod +x "$W/mvnw"
  TRIVY_USERNAME=u TRIVY_PASSWORD=not-a-secret SYFT_REGISTRY_AUTH_PASSWORD=not-a-secret \
    run "$W/scripts/generate-sbom.sh" --skip-npm -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  cat "$BATS_TEST_TMPDIR/scanner-env"
  grep -qx 'mvnw TRIVY_PASSWORD= SYFT_REGISTRY_AUTH_PASSWORD=' "$BATS_TEST_TMPDIR/scanner-env"
  grep -qx 'trivy TRIVY_PASSWORD=not-a-secret' "$BATS_TEST_TMPDIR/scanner-env"
}

# --- SBOM_REPO_ROOT: today's scripts on an older release checkout ---------------------------------------------

# The scripts outside any checkout, as inlandbase-infra's release.sh runs them on a release whose own scripts
# predate --image: copied out of the product's origin/main into a directory of their own.
tools_fixture() {
  T="$BATS_TEST_TMPDIR/tools"
  mkdir -p "$T/scripts"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$REPO_ROOT/scripts/render-deployable-doc.sh" "$T/scripts/"
}

@test "SBOM_REPO_ROOT points generate-sbom.sh at another checkout, whose version, state and dist/ it then uses" {
  tools_fixture
  echo "dist/" >"$W/.gitignore"
  commit "chore: a release without the scripts"
  tag v1.2.3
  SBOM_REPO_ROOT="$W" run "$T/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(jq -r .semver "$W/dist/sbom/manifest.json")" = "1.2.3" ]
  [ -z "$(git -C "$W" status --porcelain)" ]
  # The release rules are that checkout's: another --version is refused as on the release itself.
  SBOM_REPO_ROOT="$W" run "$T/scripts/generate-sbom.sh" --version 1.2.4 --skip-maven --skip-npm --skip-containers
  [ "$status" -eq 1 ]
  [[ "$output" == *"--version 1.2.4 does not match this checkout's release tag v1.2.3"* ]]
}

@test "SBOM_REPO_ROOT points render-deployable-doc.sh at another checkout: its release renders without DRAFT" {
  render_fixture
  tools_fixture
  tag v1.2.3
  SBOM_REPO_ROOT="$W" run "$T/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  run grep -c '^class: draft' "$BATS_TEST_TMPDIR/out.pdf"
  [ "$output" = "0" ]
  grep -q '\*\*Version\*\*: SemVer 1\.2\.3$' "$BATS_TEST_TMPDIR/out.pdf"
}

@test "with SBOM_REPO_ROOT the catalog is looked for next to the scripts' repository, not next to the checkout described" {
  render_fixture
  tag v1.2.3
  # The scripts' repository, with inlandbase-infra next to it; the checkout described has none next to it.
  S="$BATS_TEST_TMPDIR/side"
  mkdir -p "$S/asr/scripts" "$(dirname "$S/inlandbase-infra/$CATALOG")"
  cp "$REPO_ROOT/scripts/render-deployable-doc.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$S/asr/scripts/"
  sed 's/^# Basic Data Infrastructure (BDI)$/# Next to the scripts/' "$INFRA/$CATALOG" >"$S/inlandbase-infra/$CATALOG"
  rm -rf "$INFRA"
  SBOM_REPO_ROOT="$W" run "$S/asr/scripts/render-deployable-doc.sh" --skip-verify -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qx '# Next to the scripts' "$BATS_TEST_TMPDIR/out.pdf"
}

# --- fail closed: a release is complete or it does not come out ---------------------------------------------

# A fixture checkout with generate-sbom.sh, one Maven module whose mvnw exits $MVNW_STATUS (default 1), and a
# render script that only records that it ran. The checkout is tagged v1.2.3, so it is a release.
fail_closed_fixture() {
  mkdir -p "$W/scripts" "$W/asr-service"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  echo '<project/>' >"$W/asr-service/pom.xml"
  printf '#!/usr/bin/env bash\necho "mvnw: no network" >&2\nexit 1\n' >"$W/mvnw"
  printf '#!/usr/bin/env bash\necho "$*" >>"%s"\n' "$BATS_TEST_TMPDIR/render-calls" >"$W/scripts/render-deployable-doc.sh"
  chmod +x "$W/mvnw" "$W/scripts/render-deployable-doc.sh"
  printf 'dist/\ntarget/\n' >"$W/.gitignore"
  commit "chore: sbom script"
  tag v1.2.3
}

@test "on a release a failing generator fails the run, names the component and renders nothing" {
  fail_closed_fixture
  run "$W/scripts/generate-sbom.sh" --skip-npm --skip-containers --render -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"SBOM generation failed"* ]]
  [[ "$output" == *"- asr-service"* ]]
  [[ "$output" == *"mvnw: no network"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/render-calls" ]
  # The manifest stays for inspection and says what became of the component.
  run jq -r '.componentStatus[] | select(.component == "asr-service") | .status' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "missing" ]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/asr-service-1.2.3.cdx.json" ]
}

@test "a failed Maven run leaves no SBOM behind, not even the one an earlier build left in target/" {
  fail_closed_fixture
  mkdir -p "$W/asr-service/target"
  echo '{"bomFormat":"CycloneDX","stale":true}' >"$W/asr-service/target/bom.json"
  run "$W/scripts/generate-sbom.sh" --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -ne 0 ]
  [ ! -e "$BATS_TEST_TMPDIR/sbom/asr-service-1.2.3.cdx.json" ]
}

@test "on a draft the same failure exits 0 and ends with a warning that names the component" {
  fail_closed_fixture
  commit "feat: past the tag"
  run "$W/scripts/generate-sbom.sh" --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -eq 0 ]
  last="${lines[${#lines[@]}-1]}"
  [[ "$last" == *"[WARN]"* ]]
  [[ "$last" == *"asr-service"* ]]
}

@test "a draft that renders still ends on the missing-SBOM warning" {
  fail_closed_fixture
  commit "feat: past the tag"
  run "$W/scripts/generate-sbom.sh" --skip-npm --skip-containers --render -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 0 ]
  [ "$(cat "$BATS_TEST_TMPDIR/render-calls")" = "--sync" ]
  [[ "${lines[${#lines[@]}-1]}" == *"asr-service"* ]]
}

@test "on a release a failing npm generator fails the run and shows the generator's own reason" {
  npm_fixture
  printf '#!/usr/bin/env bash\necho "npm ERR! registry unreachable" >&2\nexit 1\n' >"$BATS_TEST_TMPDIR/stubs/npx"
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"npm ERR! registry unreachable"* ]]
  [[ "$output" == *"- asr-admin-portal-frontend"* ]]
  run jq -r '.componentStatus[] | select(.component == "asr-admin-portal-frontend") | .status' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "missing" ]
}

@test "a --skip flag on a release is recorded as skipped in the manifest and is not a failure" {
  fail_closed_fixture
  mkdir -p "$W/keycloak-theme"
  echo '<project/>' >"$W/keycloak-theme/pom.xml"
  commit "chore: theme"
  git -C "$W" tag -d v1.2.3 >/dev/null
  tag v1.2.3
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  echo "$output"
  [ "$status" -eq 0 ]
  run jq -r '[.componentStatus[] | select(.status == "skipped") | .component] | sort | join(" ")' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [[ "$output" == *"asr-service"* ]]
  [[ "$output" == *"keycloak-theme-backend"* ]]
  [[ "$output" == *"asr-service-container"* ]]
  [[ "$output" == *"keycloak-iam-container"* ]]
  run jq -r '[.componentStatus[] | select(.status != "skipped")] | length' "$BATS_TEST_TMPDIR/sbom/manifest.json"
  [ "$output" = "0" ]
}

@test "on a release a --skip flag refuses --render and --sync-doc, names what it left out, and renders nothing" {
  fail_closed_fixture
  for flag in --render --sync-doc; do
    run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers "$flag" -o "$BATS_TEST_TMPDIR/sbom"
    echo "$output"
    [ "$status" -ne 0 ]
    [[ "$output" == *"Release 1.2.3's catalog is not synchronised or rendered: a --skip-* flag left out"* ]]
    [[ "$output" == *"- asr-service-container"* ]]
    [[ "$output" == *"- asr-service"$'\n'* ]]
    [ ! -e "$BATS_TEST_TMPDIR/render-calls" ]
  done
}

@test "on a draft a --skip flag still renders" {
  fail_closed_fixture
  commit "feat: past the tag"
  run "$W/scripts/generate-sbom.sh" --skip-maven --skip-npm --skip-containers --render -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 0 ]
  [ "$(cat "$BATS_TEST_TMPDIR/render-calls")" = "--sync" ]
}

@test "the catalog shows a component the manifest records as skipped as skipped, in every section" {
  render_fixture
  fake_manifest 1.2.3 asr-service asr-admin-portal-backend asr-participant-portal-backend keycloak-theme-backend keycloak-theme-frontend
  jq '.componentStatus = [
        {component: "asr-service", file: "asr-service-1.2.3.cdx.json", status: "skipped"},
        {component: "asr-admin-portal-backend", file: "asr-admin-portal-backend-1.2.3.cdx.json", status: "skipped"},
        {component: "asr-participant-portal-backend", file: "asr-participant-portal-backend-1.2.3.cdx.json", status: "skipped"},
        {component: "keycloak-theme-backend", file: "keycloak-theme-backend-1.2.3.cdx.json", status: "skipped"},
        {component: "keycloak-theme-frontend", file: "keycloak-theme-frontend-1.2.3.cdx.json", status: "missing"}]' \
    "$W/dist/sbom/manifest.json" >"$W/dist/sbom/m.new"
  mv "$W/dist/sbom/m.new" "$W/dist/sbom/manifest.json"
  run "$W/scripts/render-deployable-doc.sh" --sync-only
  echo "$output"
  [ "$status" -eq 0 ]
  doc="$INFRA/$CATALOG"
  grep -qF -- '- **Relative Path**: skipped for 1.2.3 (--skip-* flag); not part of this catalog.' "$doc"
  grep -qF -- '- **BFF Backend SBOM**: skipped for 1.2.3 (--skip-* flag); not part of this catalog.' "$doc"
  grep -qF -- '- **Theme Backend JAR SBOM**: skipped for 1.2.3 (--skip-* flag); not part of this catalog.' "$doc"
  grep -qF -- '| ASR Core Service | skipped for 1.2.3 | — | — |' "$doc"
  grep -qF -- '| Participant Portal (Backend) | skipped for 1.2.3 | — | — |' "$doc"
  # A component that failed is not dressed up as a skipped one.
  grep -qF -- '| Keycloak Theme (WebUI) | not produced for 1.2.3 | — | — |' "$doc"
  run grep -c 'skipped for 1.2.3 | — | —' "$doc"
  [ "$output" = "4" ]
}

# generate_sbom's pins fixture: the repository's values files at tag v1.2.3, then a later commit on main that
# pins a different Keycloak digest, with origin/main pointing at that later commit.
pins_ref_fixture() {
  mkdir -p "$W/scripts" "$W/ctn-deploy/envs/dev" "$W/charts/bdi-keycloak" "$W/charts/bdi-asr"
  cp "$REPO_ROOT/scripts/generate-sbom.sh" "$REPO_ROOT/scripts/sbom-version.sh" "$W/scripts/"
  cp "$PINS_FIXTURE/keycloak.values.yaml" "$PINS_FIXTURE/asr.values.yaml" "$W/ctn-deploy/envs/dev/"
  cp "$REPO_ROOT/charts/bdi-keycloak/values.yaml" "$W/charts/bdi-keycloak/"
  cp "$REPO_ROOT/charts/bdi-asr/values.yaml" "$W/charts/bdi-asr/"
  commit "chore: release files"
  tag v1.2.3
  TAG_DIGEST="$(git -C "$W" show v1.2.3:ctn-deploy/envs/dev/keycloak.values.yaml | sed -n 's/^  digest: //p')"
  MAIN_DIGEST="sha256:$(printf '%064d' 7)"
  sed -i.bak "s/^  digest: sha256:.*/  digest: $MAIN_DIGEST/" "$W/ctn-deploy/envs/dev/keycloak.values.yaml"
  rm "$W/ctn-deploy/envs/dev/keycloak.values.yaml.bak"
  commit "chore: later dev pin"
  git -C "$W" update-ref refs/remotes/origin/main HEAD
  [ "$TAG_DIGEST" != "$MAIN_DIGEST" ]
}

@test "resolve_deployed_images reads the digests from the pins ref when one is given, whatever the tag pins" {
  pins_ref_fixture
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && PINS_REF=origin/main && resolve_deployed_images 1.2.3 && printf "%s" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"@$MAIN_DIGEST" ]]
}

@test "before the release tag exists, the digests come from origin/main" {
  pins_ref_fixture
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 1.2.4 && printf "%s" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"@$MAIN_DIGEST" ]]
  [[ "$output" != *"unavailable"* ]]
}

@test "with the release tag present and no pins ref, the digests come from the release commit after the tag, not the tag" {
  pins_ref_fixture
  # Later work on main must not move the pins away from what the release shipped.
  sed -i.bak "s/^  digest: sha256:.*/  digest: sha256:$(printf '%064d' 9)/" "$W/ctn-deploy/envs/dev/keycloak.values.yaml"
  rm "$W/ctn-deploy/envs/dev/keycloak.values.yaml.bak"
  commit "chore: a later release"
  git -C "$W" update-ref refs/remotes/origin/main HEAD
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 1.2.3 && printf "%s" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"@$MAIN_DIGEST" ]]
}

@test "with the release tag present but no release commit after it, a draft falls back to the tag's pins with a warning" {
  pins_ref_fixture
  git -C "$W" update-ref refs/remotes/origin/main v1.2.3
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 1.2.3 && printf "%s" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"No release commit after v1.2.3"* ]]
  [[ "$output" == *"@$TAG_DIGEST" ]]
}

@test "a commit after the tag that changes code is not taken for the release commit" {
  pins_ref_fixture
  git -C "$W" reset -q --hard v1.2.3
  echo change >"$W/seed"
  sed -i.bak "s/^  digest: sha256:.*/  digest: $MAIN_DIGEST/" "$W/ctn-deploy/envs/dev/keycloak.values.yaml"
  rm "$W/ctn-deploy/envs/dev/keycloak.values.yaml.bak"
  commit "feat: code and pins together"
  git -C "$W" update-ref refs/remotes/origin/main HEAD
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && resolve_deployed_images 1.2.3 && printf "%s" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [[ "$output" == *"No release commit after v1.2.3"* ]]
  [[ "$output" == *"@$TAG_DIGEST" ]]
}

@test "generate-sbom.sh on a release tag accepts the release commit after the tag as --pins-ref" {
  pins_ref_fixture
  git -C "$W" checkout -q v1.2.3
  run "$W/scripts/generate-sbom.sh" --version 1.2.3 --pins-ref origin/main --skip-maven --skip-npm --skip-containers -o "$BATS_TEST_TMPDIR/sbom"
  [ "$status" -eq 0 ]
  [ -f "$BATS_TEST_TMPDIR/sbom/manifest.json" ]
}

@test "an unresolvable pins ref skips the container scans with a warning instead of failing" {
  pins_ref_fixture
  run env -u KEYCLOAK_IMAGE bash -c 'source "$1" && PINS_REF=no/such/ref && resolve_deployed_images 1.2.3 && printf "[%s]" "$DEPLOYED_KEYCLOAK_IMAGE"' \
    bash "$W/scripts/generate-sbom.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Pins ref no/such/ref is unavailable"* ]]
  [[ "$output" == *"[]" ]]
}

# --- render-deployable-doc.sh verifies a release's artifacts fail-closed -----------------------------------

# A manifest of one component whose checksum is $1 (64 hex digits), for a file that exists unless $2 is "absent".
verify_fixture() { # checksum [absent]
  render_fixture
  mkdir -p "$W/dist/sbom"
  [[ "${2:-}" == absent ]] || printf '{"bomFormat":"CycloneDX"}' >"$W/dist/sbom/asr-service-1.2.3.cdx.json"
  printf '{"semver":"1.2.3","components":[{"file":"asr-service-1.2.3.cdx.json","sha256":"%s","bytes":1}]}\n' "$1" >"$W/dist/sbom/manifest.json"
}

@test "render-deployable-doc.sh on a release refuses a checksum mismatch" {
  verify_fixture "$(printf '%064d' 1)"
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"SHA256 mismatch for asr-service-1.2.3.cdx.json"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh on a release refuses a manifest entry whose artifact is missing" {
  verify_fixture "$(printf '%064d' 1)" absent
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  [ "$status" -ne 0 ]
  [[ "$output" == *"Missing SBOM artifact"*"asr-service-1.2.3.cdx.json"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh on a release refuses to render without a manifest" {
  render_fixture
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  [ "$status" -ne 0 ]
  [[ "$output" == *"not found"* ]]
  [ ! -e "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh on a release refuses a manifest that records a component as skipped or missing" {
  verify_fixture "$(printf '{"bomFormat":"CycloneDX"}' | shasum -a 256 | awk '{print $1}')"
  manifest="$W/dist/sbom/manifest.json"
  jq '.componentStatus = [
        {component: "asr-service", file: "asr-service-1.2.3.cdx.json", status: "generated"},
        {component: "asr-service-container", file: "asr-service-container-1.2.3.cdx.json", status: "skipped"},
        {component: "keycloak-theme-frontend", file: "keycloak-theme-frontend-1.2.3.cdx.json", status: "missing"}]' \
    "$manifest" >"$manifest.new"
  mv "$manifest.new" "$manifest"
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -ne 0 ]
  [[ "$output" == *"The SBOM set is incomplete: asr-service-container (skipped), keycloak-theme-frontend (missing)."* ]]
  [ ! -e "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh on a draft still renders after a checksum mismatch, with a warning" {
  verify_fixture "$(printf '%064d' 1)"
  commit "feat: past the tag"
  tag v1.2.3
  commit "feat: another"
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"SHA256 mismatch"* ]]
  [ -s "$BATS_TEST_TMPDIR/out.pdf" ]
}

@test "render-deployable-doc.sh on a release renders when every checksum matches" {
  verify_fixture "$(printf '{"bomFormat":"CycloneDX"}' | shasum -a 256 | awk '{print $1}')"
  tag v1.2.3
  run "$W/scripts/render-deployable-doc.sh" -o "$BATS_TEST_TMPDIR/out.pdf"
  echo "$output"
  [ "$status" -eq 0 ]
  [ -s "$BATS_TEST_TMPDIR/out.pdf" ]
}
