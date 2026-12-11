#!/usr/bin/env bash
# Offline parity check: a Helm chart renders the same objects as the Kustomize tree it
# was ported from. Touches no cluster.
#
#   charts/parity.sh [--realm-dir DIR]... [--values-file FILE]... <chart-dir> <kustomize-dir> <values.yaml> [expected-differences.yaml]
#   charts/parity.sh --argo-app <application.yaml> <kustomize-dir> [expected-differences.yaml]
#
# Both sides are rendered, normalised and diffed. Normalisation only reorders (documents
# sorted by kind/name, keys sorted) and removes the differences the expected-differences
# file lists, each with its reason:
#
#   helmOnly:       [{expr, reason}]  yq expressions applied to Helm's render only
#   kustomizeOnly:  [{expr, reason}]  yq expressions applied to Kustomize's render only
#
# Everything else, spec and data included, is compared as rendered. The exit status is 0
# only when the normalised renders are identical.
#
# --realm-dir DIR (repeatable, later wins): every DIR/*.json is passed to the chart as
# realms.<file name> via --set-file; the chart itself holds no realm JSON.
#
# --values-file FILE (repeatable, later wins): further values layered over
# <values.yaml>; parity-all.sh passes charts/bdi-keycloak/master-users-run.yaml, so the render
# compared is the operator's, the one that holds the keycloak-master-users Job.
#
# --argo-app APP: the Helm side is the Argo CD Application APP rendered as Argo CD renders it
# (charts/render-argo-app.sh: its chart path, releaseName, valueFiles and fileParameters), so
# the check covers the Application file itself. It needs helm and yq on PATH.
#
# helm, kubectl and yq (mikefarah v4) come from PATH when present, else from pinned
# container images, so Docker is the only tool requirement. It must run inside a git
# checkout: the repository root comes from git rev-parse.
set -euo pipefail

# The digests charts/check-charts.sh pins: helm 3.16.2, kubectl v1.31.2, yq 4.54.1.
HELM_IMAGE="${HELM_IMAGE:-alpine/helm@sha256:a19a2968fd672336d39771f6c899781424d725229148656dbc2a1e305003cdec}"
KUBECTL_IMAGE="${KUBECTL_IMAGE:-registry.k8s.io/kubectl@sha256:d31de5468fb5c0943358671e3dcf8e4d8281108027efd1f211262d09aedd5519}"
YQ_IMAGE="${YQ_IMAGE:-mikefarah/yq@sha256:4b3d9475d65571d28cbb19544d3820ec2945e4c8b2f18279394282b8dc3a592e}"

REALM_DIRS=()
EXTRA_VALUES=()
ARGO_APP=""
usage() {
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2
  exit 2
}
if [[ "${1:-}" == --argo-app ]]; then
  [[ $# -ge 3 && $# -le 4 ]] || usage
  ARGO_APP="$2" KUSTOMIZE_DIR="$3" EXPECTED="${4:-}"
  CHART="$ARGO_APP" VALUES="$ARGO_APP"
else
  while [[ "${1:-}" == --realm-dir || "${1:-}" == --values-file ]]; do
    [[ $# -ge 2 ]] || usage
    if [[ "$1" == --realm-dir ]]; then REALM_DIRS+=("$2"); else EXTRA_VALUES+=(-f "$2"); fi
    shift 2
  done
  [[ $# -ge 3 && $# -le 4 ]] || usage
  CHART="$1" KUSTOMIZE_DIR="$2" VALUES="$3" EXPECTED="${4:-}"
fi

ROOT="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

tool() { # helm|kubectl|yq, args...
  local name="$1" image
  shift
  if command -v "$name" >/dev/null 2>&1; then
    "$name" "$@"
    return
  fi
  case "$name" in
    helm) image="$HELM_IMAGE" ;;
    kubectl) image="$KUBECTL_IMAGE" ;;
    yq) image="$YQ_IMAGE" ;;
  esac
  docker run --rm -i -v "$ROOT:$ROOT" -v "$WORK:$WORK" -w "$PWD" "$image" "$@"
}

helm_render() {
  local args=() dir file
  if [[ -n "$ARGO_APP" ]]; then
    "$ROOT/charts/render-argo-app.sh" "$ARGO_APP"
    return
  fi
  for dir in ${REALM_DIRS[@]+"${REALM_DIRS[@]}"}; do
    for file in "$dir"/*.json; do
      args+=(--set-file "realms.$(basename "$file" | sed 's/\./\\./g')=$file")
    done
  done
  tool helm template keycloak "$CHART" -f "$VALUES" ${EXTRA_VALUES[@]+"${EXTRA_VALUES[@]}"} ${args[@]+"${args[@]}"}
}

# Stdin: multi-document YAML. Stdout: one JSON object per document, documents sorted,
# keys sorted. $1 names the section of the expected-differences file applied first.
normalise() {
  local section="$1" exprs=""
  if [[ -n "$EXPECTED" ]]; then
    # One yq call for the whole section: each call is a container start without a local yq.
    exprs="$(tool yq "(.$section // []) | map(.expr + \" | \") | join(\"\")" "$EXPECTED" </dev/null)"
  fi
  tool yq eval "${exprs}." - \
    | tool yq eval-all -o=json -I=2 '[.] | sort_by(.kind + "/" + .metadata.name) | .[] | sort_keys(..)' -
}

tool kubectl kustomize "$KUSTOMIZE_DIR" | normalise kustomizeOnly >"$WORK/kustomize.json"
helm_render | normalise helmOnly >"$WORK/helm.json"

if diff -u --label "kustomize: $KUSTOMIZE_DIR" --label "helm: $CHART ($VALUES)" \
  "$WORK/kustomize.json" "$WORK/helm.json"; then
  echo "PARITY OK  $KUSTOMIZE_DIR == $CHART with $(basename "$VALUES")"
else
  echo "PARITY FAIL  $KUSTOMIZE_DIR != $CHART with $(basename "$VALUES")" >&2
  exit 1
fi
