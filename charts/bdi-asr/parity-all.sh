#!/usr/bin/env bash
# Runs the Kustomize parity check for preview, dev, tst and acc: one command for the
# clean-HEAD check. Then, for every environment whose Argo CD Application already deploys this
# chart, the switch parity: that Application, rendered as Argo CD renders it, against the
# Kustomize overlay it replaced, up to switch-expected-differences.yaml (helm and yq on PATH).
# Offline; touches no cluster. Same requirements as ../parity.sh.
#
#   charts/bdi-asr/parity-all.sh
set -uo pipefail

CHART_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$CHART_DIR/../.." && pwd)"
CLUSTER="$ROOT/infrastructure/azure-cluster"
FAILED=0

for env in preview dev tst acc; do
  if [[ "$env" == preview ]]; then
    kustomize_dir="$CLUSTER/asr"
  else
    kustomize_dir="$CLUSTER/envs/$env/asr"
  fi
  if "$ROOT/charts/parity.sh" "$CHART_DIR" "$kustomize_dir" \
    "$CHART_DIR/ci/$env-values.yaml" "$CHART_DIR/parity-expected-differences.yaml" >/dev/null; then
    echo "PASS  parity $env"
  else
    echo "FAIL  parity $env (run charts/parity.sh for the diff)"
    FAILED=1
  fi
done

for env in preview dev tst acc; do
  if [[ "$env" == preview ]]; then
    app_name=asr kustomize_dir="$CLUSTER/asr"
  else
    app_name=asr-$env kustomize_dir="$CLUSTER/envs/$env/asr"
  fi
  app="$CLUSTER/apps/$app_name.yaml"
  grep -q '^      path: charts/bdi-asr$' "$app" || continue
  if "$ROOT/charts/parity.sh" --argo-app "$app" "$kustomize_dir" \
    "$CHART_DIR/switch-expected-differences.yaml" >/dev/null; then
    echo "PASS  switch parity $env (apps/$app_name.yaml)"
  else
    echo "FAIL  switch parity $env (run charts/parity.sh --argo-app for the diff)"
    FAILED=1
  fi
done
exit "$FAILED"
