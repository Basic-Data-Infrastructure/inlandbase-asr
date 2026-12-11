#!/usr/bin/env bash
# Runs the Kustomize parity check for preview, dev, tst and acc: one command for the
# clean-HEAD check. The chart side is the operator render (the ci values plus
# master-users-run.yaml), the one that holds the keycloak-master-users Job. Then, for every environment whose Argo CD Application already deploys this
# chart, the switch parity: that Application, rendered as Argo CD renders it, against the
# Kustomize overlay it replaced, up to switch-expected-differences.yaml (helm and yq on PATH).
# Offline; touches no cluster. Same requirements as ../parity.sh.
#
#   charts/bdi-keycloak/parity-all.sh
set -uo pipefail

CHART_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$CHART_DIR/../.." && pwd)"
CLUSTER="$ROOT/infrastructure/azure-cluster"
BASE_REALMS="$CLUSTER/keycloak/realms"
FAILED=0

for env in preview dev tst acc; do
  if [[ "$env" == preview ]]; then
    kustomize_dir="$CLUSTER/keycloak"
    realm_args=(--realm-dir "$BASE_REALMS")
  else
    kustomize_dir="$CLUSTER/envs/$env/keycloak"
    realm_args=(--realm-dir "$BASE_REALMS" --realm-dir "$CLUSTER/envs/$env/keycloak/realms")
  fi
  if "$ROOT/charts/parity.sh" "${realm_args[@]}" --values-file "$CHART_DIR/master-users-run.yaml" "$CHART_DIR" "$kustomize_dir" \
    "$CHART_DIR/ci/$env-values.yaml" "$CHART_DIR/parity-expected-differences.yaml" >/dev/null; then
    echo "PASS  parity $env"
  else
    echo "FAIL  parity $env (run charts/parity.sh for the diff)"
    FAILED=1
  fi
done

for env in preview dev tst acc; do
  if [[ "$env" == preview ]]; then
    app_name=keycloak kustomize_dir="$CLUSTER/keycloak"
  else
    app_name=keycloak-$env kustomize_dir="$CLUSTER/envs/$env/keycloak"
  fi
  app="$CLUSTER/apps/$app_name.yaml"
  grep -q '^      path: charts/bdi-keycloak$' "$app" || continue
  if "$ROOT/charts/parity.sh" --argo-app "$app" "$kustomize_dir" \
    "$CHART_DIR/switch-expected-differences.yaml" >/dev/null; then
    echo "PASS  switch parity $env (apps/$app_name.yaml)"
  else
    echo "FAIL  switch parity $env (run charts/parity.sh --argo-app for the diff)"
    FAILED=1
  fi
done
exit "$FAILED"
