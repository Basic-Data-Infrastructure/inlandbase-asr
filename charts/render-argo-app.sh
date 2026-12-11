#!/usr/bin/env bash
# Renders a Helm-sourced Argo CD Application from this checkout the way Argo CD's repo-server
# does: helm template of the chart source's path, with its releaseName (default: the
# Application's name), its valueFiles in order and its fileParameters as --set-file. A path
# starting with $<ref>/ resolves to the root of the source whose ref is <ref>; that source must
# name the same repoURL as the chart, so here it is this checkout. Any other path is relative to
# the chart directory. Offline; touches no cluster.
#
#   charts/render-argo-app.sh <application.yaml> [helm template arguments...]
#
# Arguments after the Application go to helm template after the Application's own, so a later
# -f file wins over its valueFiles: the operator step renders the Application with
# charts/bdi-keycloak/master-users-run.yaml this way.
#
# Fails when the Application has no Helm chart source, a ref names another repository, or a
# file it names does not exist. Needs helm and yq (mikefarah v4) from PATH or, failing that (or when
# CHARTS_TOOLS_DOCKER_ONLY is set, as charts/check-charts.sh does), Docker, from the same pinned images
# as charts/test-render-lib.sh; HELM_IMAGE and YQ_IMAGE override them.
set -euo pipefail

if [[ $# -lt 1 ]]; then
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2
  exit 2
fi
APP="$1"
shift
ROOT="$(git -C "$(dirname "$APP")" rev-parse --show-toplevel)"

# helm 3.16.2 and yq 4.54.1, the digests charts/check-charts.sh pins. No network, as there.
tool() { # helm|yq, args...
  local name="$1" image
  shift
  if [[ -z "${CHARTS_TOOLS_DOCKER_ONLY:-}" ]] && command -v "$name" >/dev/null 2>&1; then
    "$name" "$@"
    return
  fi
  case "$name" in
    helm) image="${HELM_IMAGE:-alpine/helm@sha256:a19a2968fd672336d39771f6c899781424d725229148656dbc2a1e305003cdec}" ;;
    yq) image="${YQ_IMAGE:-mikefarah/yq@sha256:4b3d9475d65571d28cbb19544d3820ec2945e4c8b2f18279394282b8dc3a592e}" ;;
  esac
  docker run --rm -i --network none -e REF -v "$ROOT:$ROOT" -v "$PWD:$PWD" ${WORK:+-v "$WORK:$WORK"} -w "$PWD" "$image" "$@"
}

# The chart source: the one source (spec.source) or the one of spec.sources with a path.
CHART_SOURCE='(.spec.sources // [.spec.source]) | map(select(.path != null)) | .[0]'
chart_path="$(tool yq -r "$CHART_SOURCE | .path // \"\"" "$APP")"
[[ -n "$chart_path" && -f "$ROOT/$chart_path/Chart.yaml" ]] \
  || { echo "render-argo-app: $APP has no Helm chart source in this checkout (path '$chart_path')" >&2; exit 1; }
chart_repo="$(tool yq -r "$CHART_SOURCE | .repoURL" "$APP")"
release="$(tool yq -r "($CHART_SOURCE | .helm.releaseName) // .metadata.name" "$APP")"
namespace="$(tool yq -r '.spec.destination.namespace' "$APP")"

resolve() { # path as written in the Application
  local p="$1" ref rest repo
  if [[ "$p" == \$* ]]; then
    ref="${p%%/*}" ref="${ref#\$}" rest="${p#*/}"
    repo="$(REF="$ref" tool yq -r '(.spec.sources // []) | map(select(.ref == strenv(REF))) | .[0].repoURL // ""' "$APP")"
    [[ -n "$repo" ]] || { echo "render-argo-app: no source with ref '$ref' in $APP" >&2; return 1; }
    [[ "$repo" == "$chart_repo" ]] || { echo "render-argo-app: ref '$ref' names $repo, not the chart's repository $chart_repo" >&2; return 1; }
    p="$ROOT/$rest"
  else
    p="$ROOT/$chart_path/$p"
  fi
  [[ -f "$p" ]] || { echo "render-argo-app: $1 resolves to $p, which does not exist" >&2; return 1; }
  echo "$p"
}

# A literal tab: not every yq 4 release reads a backslash-t in a string literal as a tab.
TAB=$'\t'
args=()
while IFS= read -r f; do
  [[ -n "$f" ]] || continue
  args+=(-f "$(resolve "$f")")
done < <(tool yq -r "$CHART_SOURCE | .helm.valueFiles // [] | .[]" "$APP")
while IFS=$'\t' read -r name path; do
  [[ -n "$name" ]] || continue
  args+=(--set-file "$name=$(resolve "$path")")
done < <(tool yq -r "$CHART_SOURCE | .helm.fileParameters // [] | .[] | .name + \"$TAB\" + .path" "$APP")

tool helm template "$release" "$ROOT/$chart_path" --namespace "$namespace" ${args[@]+"${args[@]}"} "$@"
