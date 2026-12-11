#!/usr/bin/env bats
# infrastructure/azure-cluster/envs/check-envs.sh: step 1 reports a successful preview render that
# differs from the base ref as information (a DIFF line, exit 0), while a render error and every
# other check (isolation, argo) stay fatal. Each test runs the script inside a scratch repository
# of its own: the real infrastructure/azure-cluster, charts and ctn-deploy committed as the
# baseline, then one change planted in the working tree, then `check-envs.sh HEAD`.
#
# Needs real kubectl (kustomize) and mikefarah yq v4; the suite does not skip without them.
# Run: nix-shell -p bats yq-go jq kubectl --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRATCH="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$SCRATCH/infrastructure"
  cp -R "$REPO_ROOT/infrastructure/azure-cluster" "$SCRATCH/infrastructure/azure-cluster"
  cp -R "$REPO_ROOT/charts" "$SCRATCH/charts"
  cp -R "$REPO_ROOT/ctn-deploy" "$SCRATCH/ctn-deploy"
  cd "$SCRATCH"
  git init --quiet .
  git add -A
  git -c user.name=bats -c user.email=bats@example.invalid -c commit.gpgsign=false commit --quiet -m baseline
  CHECK=infrastructure/azure-cluster/envs/check-envs.sh
  MAILPIT=infrastructure/azure-cluster/mailpit/kustomization.yaml
  unset GITHUB_ACTIONS
}

plant_preview_change() {
  printf '\ncommonAnnotations:\n  planted: change\n' >>"$MAILPIT"
}

DIFF_LINE='DIFF  mailpit differs from HEAD (review it; preview deploys from the charts, this Kustomize copy is only the rollback layer)'

@test "a clean tree passes and reports the preview apps as unchanged" {
  run "$CHECK" HEAD
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"OK    mailpit: renders the same as HEAD"* ]]
  if grep -q '^DIFF' <<<"$output"; then false; fi
}

@test "a planted preview change exits 0 with a DIFF line, the diff and no FAIL" {
  plant_preview_change
  run "$CHECK" HEAD
  echo "$output"
  [ "$status" -eq 0 ]
  grep -qxF "$DIFF_LINE" <<<"$output"
  grep -q '^+.*planted: change' <<<"$output"
  if grep -q '^FAIL' <<<"$output"; then false; fi
}

@test "the GitHub Actions warning appears only when GITHUB_ACTIONS is true" {
  plant_preview_change
  run env GITHUB_ACTIONS=true "$CHECK" HEAD
  [ "$status" -eq 0 ]
  grep -qxF '::warning title=preview render changed::mailpit differs from HEAD' <<<"$output"
  run "$CHECK" HEAD
  [ "$status" -eq 0 ]
  if grep -q '::warning' <<<"$output"; then false; fi
}

@test "a planted isolation violation still fails" {
  printf '\ncommonAnnotations:\n  planted: tst.preview.inlandbase.com\n' >>infrastructure/azure-cluster/envs/dev/asr/kustomization.yaml
  run "$CHECK" HEAD
  echo "$output"
  [ "$status" -eq 1 ]
  grep -q '^FAIL  dev/asr names coordinates' <<<"$output"
}

@test "a broken preview kustomization in the head is still fatal" {
  printf 'apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\nresources:\n  - does-not-exist.yaml\n' >"$MAILPIT"
  run "$CHECK" HEAD
  echo "$output"
  [ "$status" -ne 0 ]
  if grep -q '^DIFF' <<<"$output"; then false; fi
}

@test "a broken preview kustomization in the base is still fatal" {
  cp "$MAILPIT" "$BATS_TEST_TMPDIR/good.yaml"
  printf 'apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\nresources:\n  - does-not-exist.yaml\n' >"$MAILPIT"
  git add -A
  git -c user.name=bats -c user.email=bats@example.invalid -c commit.gpgsign=false commit --quiet -m broken-base
  cp "$BATS_TEST_TMPDIR/good.yaml" "$MAILPIT"
  run "$CHECK" HEAD
  echo "$output"
  [ "$status" -ne 0 ]
  if grep -q '^DIFF' <<<"$output"; then false; fi
}
