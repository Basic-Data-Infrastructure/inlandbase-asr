#!/usr/bin/env bash
# Static checks over every Helm chart under charts/ (each directory holding a Chart.yaml).
# Touches no cluster. Every chart tool runs from an image pinned by digest, whatever is on PATH.
# Docker is the only extra tool requirement, except for the published-packages stage: it runs
# scripts/publish/stamp-charts.sh and check-chart-packages.sh on the host, as the publish workflow
# does, and they need bash 4.4 or later, GNU sed and tar (on macOS: brew install bash gnu-sed, with gnu-sed's
# gnubin first on PATH).
# Every tool container runs with --network none, so nothing is fetched at run time.
# kubeconform reads only the schemas under charts/check-schemas/ (see its README); a kind
# with no schema there fails the check, and so does a schema whose sha256 is not in
# check-schemas/SHA256SUMS.
#
#   charts/check-charts.sh
#
# First, sha256sum -c over charts/check-schemas/SHA256SUMS. Then every chart must have a
# release name in release_of, at least one ci/*-values.yaml and an executable test-render.sh;
# a chart missing any of them fails the check, by name. Then, for each chart and each
# ci/*-values.yaml render, and each render of a deployed values file
# ctn-deploy/envs/<env>/<release>.values.yaml and of a Sirrus landing-zone values file
# infrastructure-ilb/azure-cluster/envs/<env>/<release>.values.yaml (for bdi-keycloak, twice for dev, tst and acc: the
# Application render, which holds no keycloak-master-users Job, and the operator render, the same
# values plus charts/bdi-keycloak/master-users-run.yaml, which does):
#   1. helm lint
#   2. kubeconform, strict, against charts/check-schemas/: the Kubernetes core schemas for
#      KUBERNETES_VERSION and the ExternalSecret and Certificate CRDs
#   3. KubeLinter with charts/.kube-linter.yaml
#   4. trivy config with charts/.trivyignore.yaml
#   5. the isolation rules infrastructure/azure-cluster/envs/check-envs.sh applies to its
#      Kustomize renders, applied to the chart renders: leaks, tls_gaps, the master-users
#      KC_DB_URL comparison (operator render; a missing Job fails), the master-users-app rule (an
#      Application render holding the Job fails), asr_env_gaps, admin_ingress_gaps. Leaks, tls_gaps
#      and the master-users rules apply to every environment that has a coordinates file (dev,
#      tst, acc); the ASR env and upload rules apply to every render. The required ASR env
#      (ASR_CONTRACT_ENV, with per-environment values from asr_required_value) is sourced from infrastructure/azure-cluster/envs/asr-env-contract.sh,
#      the one source check-envs.sh also sources; the upload floor is read from check-envs.sh.
# Then the chart render tests (charts/*/test-render.sh); the mailFrom agreement of bdi-asr and
# bdi-keycloak, as chart defaults and per ctn-deploy environment, with its own self-test; and a self-test: every values file
# charts/check-fixtures/<chart>/<env>--<finding>[--<variant>].yaml, layered over the chart's
# ci/<env>-values.yaml (and, for bdi-keycloak's master-users finding, over master-users-run.yaml
# too, the operator render), must make the rules report a finding of that kind, and the fixture's
# '# expect: <ERE>' line must match within that finding line (after its kind); the optional variant names a second
# fixture for the same finding. A tool (yq) that exits non-zero fails the fixture. A chart with no fixture there fails the
# self-test, and a rule that stops firing turns this check red.
# Last, the published packages: a scratch copy of bdi-asr and bdi-keycloak stamped, cleared and
# packaged as .github/workflows/reusable-chart-publish.yml does, then scripts/publish/check-chart-packages.sh.
#
# Exits non-zero if any stage fails.
set -euo pipefail

# Every tool image, pinned by digest. charts/parity.sh and charts/test-render-lib.sh hold the same
# helm, yq and kubectl digests as their defaults, for a run outside this script, and the chart-checks
# and bats workflows install the same versions as native binaries: bump them together
# (scripts/test/chart-checks-workflow.bats fails on a default or a version that differs).
HELM_IMAGE=alpine/helm@sha256:a19a2968fd672336d39771f6c899781424d725229148656dbc2a1e305003cdec # 3.16.2
# YQ_IMAGE may be overridden from the environment; pointing it at an image whose entrypoint
# rejects yq arguments, or exits 0 printing nothing, proves a failing or silent yq turns the
# fixtures red.
YQ_IMAGE_OVERRIDE=${YQ_IMAGE:-}
YQ_IMAGE=${YQ_IMAGE:-mikefarah/yq@sha256:4b3d9475d65571d28cbb19544d3820ec2945e4c8b2f18279394282b8dc3a592e} # 4.54.1
KUBECTL_IMAGE=registry.k8s.io/kubectl@sha256:d31de5468fb5c0943358671e3dcf8e4d8281108027efd1f211262d09aedd5519 # v1.31.2
KUBECONFORM_IMAGE=ghcr.io/yannh/kubeconform@sha256:0925177fb05b44ce18574076141b5c3d83235e1904d3f952182ac99ddc45762c # v0.6.7
KUBE_LINTER_IMAGE=stackrox/kube-linter@sha256:f2bfce7879206d32f69ab6572c376f916643f54ca291ac38cf7d01ef591ff3f9 # v0.8.3
TRIVY_IMAGE=ghcr.io/aquasecurity/trivy@sha256:ab70a02200597efa04748f210f793936eb647cbcdb0ea69cc30b226d6f5a22c7 # 0.58.1
KUBERNETES_VERSION=1.31.0
# Makes the render tests use the pinned images above even when helm, kubectl or yq is on PATH.
CHARTS_TOOLS_DOCKER_ONLY=1
export HELM_IMAGE YQ_IMAGE KUBECTL_IMAGE CHARTS_TOOLS_DOCKER_ONLY

CHARTS_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$CHARTS_DIR/.." && pwd)"
CHECK_ENVS="$ROOT/infrastructure/azure-cluster/envs/check-envs.sh"
COORDINATES="$ROOT/infrastructure/azure-cluster/envs"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# mktemp makes the directory 0700. A tool image that runs as a non-root user (yq does) cannot
# read it on a Linux Docker host, which applies host permissions inside a bind mount.
chmod 755 "$WORK"
FAILED=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAILED=1; }

docker info >/dev/null 2>&1 || { echo "FAIL  docker is not reachable"; exit 1; }
# A yq other than the pinned one is named in the output, so a run that used one says so.
[[ -z "$YQ_IMAGE_OVERRIDE" ]] || echo "NOTE  yq image overridden from the environment: $YQ_IMAGE_OVERRIDE"

# run <image> args...: one tool container with the checkout and scratch space mounted at
# their own paths, so every path in an argument means the same inside and out. No network:
# a stage that would download something fails instead.
run() {
  local image="$1"
  shift
  docker run --rm -i --network none -v "$ROOT:$ROOT" -v "$WORK:$WORK" -w "$PWD" "$image" "$@"
}
helm() { run "$HELM_IMAGE" "$@"; }
yq() { run "$YQ_IMAGE" "$@"; }

# The ASR env contract, sourced from the file check-envs.sh sources, and the upload floor, read
# from check-envs.sh.
# shellcheck source=../infrastructure/azure-cluster/envs/asr-env-contract.sh
source "$ROOT/infrastructure/azure-cluster/envs/asr-env-contract.sh"
eval "$(sed -n '/^ADMIN_UPLOAD_MIN_BYTES=/p' "$CHECK_ENVS")"
[[ ${#ASR_CONTRACT_ENV[@]} -gt 0 && -n "${ADMIN_UPLOAD_MIN_BYTES:-}" ]] \
  || { echo "FAIL  no ASR env contract in asr-env-contract.sh, or no upload floor in check-envs.sh"; exit 1; }

# --- isolation rules (same rules as check-envs.sh) ----------------------------------

# A grep that matches nothing exits 1, which is no finding; exit 2 or more is an error, and the
# final sed must exit 0. Called with the PIPESTATUS of a grep...|sed pipeline.
pipe_ok() {
  local n=$# i=0 rc
  for rc in "$@"; do
    i=$((i + 1))
    if (( i == n ? rc != 0 : rc > 1 )); then
      echo "leaks: a tool in the isolation pipeline exited $rc (stage $i of $n)" >&2
      return 1
    fi
  done
}

leaks() { # env, key-vault-prefix, rendered file
  local env=$1 prefix=$2 file=$3
  grep -oE '[*a-z0-9.-]*preview\.inlandbase\.com' "$file" \
    | grep -vE "(^|\.)$env\.preview\.inlandbase\.com\$" | sed 's/^/host       /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  grep -oE "[^ \"']*$env\.preview[^ \"']*" "$file" \
    | grep -vE "$env\.preview\.inlandbase\.com" | sed 's/^/label-seg  /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  grep -E '^  namespace: ' "$file" \
    | grep -vE "^  namespace: (asr|keycloak|mailpit)-$env\$" | sed 's/^ */namespace  /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  grep -oE '[a-z-]+\.(asr|keycloak|mailpit)(-[a-z]+)?\.svc' "$file" \
    | grep -vE "\.(asr|keycloak|mailpit)-$env\.svc\$" | sed 's/^/address    /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  grep -E 'kubernetes\.io/metadata\.name: (asr|keycloak|mailpit)' "$file" \
    | grep -vE "metadata\.name: (asr|keycloak|mailpit)-$env\$" | sed 's/^ */label      /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  grep -A1 -E '^[ -]*remoteRef:' "$file" | grep -E '^ *key: ' \
    | grep -vE "key: $prefix-" | sed 's/^ */vault-key  /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
  # Matches tag references only: a digest reference (repo@sha256:...) has its '@' before the first
  # ':', so a container rendered by digest is not isolation-checked by this rule. A BDI image is
  # .../bdi/<name> on ACR and .../bdi-<name> as published to GHCR (reusable-oci-publish.yml).
  grep -E '^ *image: .*/bdi[/-][a-z0-9-]+:' "$file" \
    | grep -vE ":[0-9A-Za-z.-]+-$env\"?\$" | sed 's/^ */image      /'
  pipe_ok "${PIPESTATUS[@]}" || return 1
}

tls_gaps() { # rendered file
  local file=$1 certs ingresses name host secret
  certs="$(yq -N -r 'select(.kind == "Certificate") | .spec.secretName + " " + .spec.dnsNames[]' "$file")" \
    || { echo "tls_gaps: yq failed reading the Certificates" >&2; return 1; }
  ingresses="$(yq -N -r 'select(.kind == "Ingress") | [.metadata.name, .spec.rules[0].host, .spec.tls[0].secretName] | join(" ")' "$file")" \
    || { echo "tls_gaps: yq failed reading the Ingresses" >&2; return 1; }
  while read -r name host secret; do
    [[ -n "$name" ]] || continue
    if [[ -z "$secret" ]]; then
      echo "tls        Ingress $name ($host) names no TLS Secret"
    elif ! grep -qxF "$secret $host" <<<"$certs"; then
      echo "tls        Ingress $name ($host): no Certificate issues $secret for $host"
    fi
  done <<<"$ingresses"
}

master_users_gaps() { # env, rendered keycloak file
  local env=$1 file=$2 job_db dep_db
  job_db="$(yq -N -r 'select(.kind == "Job" and .metadata.name == "keycloak-master-users")
    | .spec.template.spec.containers[].env[] | select(.name == "KC_DB_URL") | .value' "$file")" \
    || { echo "master_users_gaps: yq failed reading the Job KC_DB_URL" >&2; return 1; }
  dep_db="$(yq -N -r 'select(.kind == "Deployment" and .metadata.name == "keycloak")
    | .spec.template.spec.containers[].env[] | select(.name == "KC_DB_URL") | .value' "$file")" \
    || { echo "master_users_gaps: yq failed reading the Deployment KC_DB_URL" >&2; return 1; }
  if [[ -z "$job_db" || "$job_db" != "$dep_db" ]]; then
    echo "master-users $env: Job KC_DB_URL '${job_db}' != Deployment '${dep_db}'"
  fi
}

# The keycloak-master-users Job is an operator step (masterUsers.runJob): no render of what Argo CD
# syncs holds it.
master_users_app_gaps() { # env, rendered Application-style keycloak file
  local env=$1 file=$2 found
  found="$(yq -N -r 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .metadata.name' "$file")" \
    || { echo "master_users_app_gaps: yq failed reading the Jobs" >&2; return 1; }
  if [[ -n "$found" ]]; then
    echo "master-users-app $env: Application render holds Job keycloak-master-users; it is an operator step and no Argo CD sync may carry it"
  fi
}

asr_env_value() { # rendered asr file, env var name; <valueFrom> for a reference, empty if unset
  local got
  got="$(yq -N -r "select(.kind == \"Deployment\" and .metadata.name == \"ctn-asr-api\")
    | .spec.template.spec.containers[] | select(.name == \"ctn-asr-api\")
    | .env[] | select(.name == \"$2\") | .value" "$1" | sed '/^$/d')" \
    || { echo "asr_env_value: yq failed reading env $2" >&2; return 1; }
  [[ "$got" != null ]] || got="<valueFrom>"
  echo "$got"
}
asr_env_gaps() { # rendered asr file, environment
  local file=$1 env=$2 entry name want got container
  # An env var that reads as empty is a finding, so a yq that exits 0 and prints nothing would
  # report every required var missing and let a fixture that expects exactly that pass. The
  # container itself must be read first.
  container="$(yq -N -r 'select(.kind == "Deployment" and .metadata.name == "ctn-asr-api")
    | .spec.template.spec.containers[] | select(.name == "ctn-asr-api") | .name' "$file")" \
    || { echo "asr_env_gaps: yq failed reading the ctn-asr-api container" >&2; return 1; }
  [[ "$container" == ctn-asr-api ]] \
    || { echo "asr_env_gaps: yq read no ctn-asr-api container from $file, so no env var can be trusted" >&2; return 1; }
  for name in "${ASR_CONTRACT_ENV[@]}"; do
    got="$(asr_env_value "$file" "$name")" || return 1
    asr_env_gap "$name" "$got" "$(asr_required_value "$env" "$name")"
  done
}

admin_ingress_gaps() { # rendered asr file
  local file=$1 size bytes route
  # With exposure gateway the admin host is an HTTPRoute on Envoy, which sets no body limit, so
  # there is no proxy-body-size to compare.
  route="$(yq -N -r 'select(.kind == "HTTPRoute" and .metadata.name == "asr-admin-portal") | .metadata.name' "$file" | sed '/^$/d;/^null$/d')" \
    || { echo "admin_ingress_gaps: yq failed reading the HTTPRoutes" >&2; return 1; }
  [[ -z "$route" ]] || return 0
  size="$(yq -N -r 'select(.kind == "Ingress" and .metadata.name == "asr-admin-portal")
    | .metadata.annotations["nginx.ingress.kubernetes.io/proxy-body-size"]' "$file" | sed '/^$/d;/^null$/d')" \
    || { echo "admin_ingress_gaps: yq failed reading proxy-body-size" >&2; return 1; }
  if [[ ! "$size" =~ ^[0-9]+[kKmMgG]?$ ]]; then
    echo "ingress    asr-admin-portal proxy-body-size is '${size}', not an integer size this check can compare"
    return
  fi
  case "$size" in
    *[kK]) bytes=$(( 10#${size%?} * 1024 )) ;;
    *[mM]) bytes=$(( 10#${size%?} * 1024 * 1024 )) ;;
    *[gG]) bytes=$(( 10#${size%?} * 1024 * 1024 * 1024 )) ;;
    0) bytes=-1 ;;
    *) bytes=$(( 10#$size )) ;;
  esac
  if (( bytes != -1 && bytes <= ADMIN_UPLOAD_MIN_BYTES )); then
    echo "ingress    asr-admin-portal proxy-body-size is '${size}', want above $ADMIN_UPLOAD_MIN_BYTES bytes"
  fi
}

# Every isolation finding for one render, on stdout. A tool that fails (yq exiting non-zero) makes
# this return non-zero with the tool's error on stderr: a tool failure is never read as a finding.
# An environment without a coordinates file (preview)
# has no base to be isolated from, so only the ASR env and upload rules apply to it.
# VARIANT is operator for a render that layers charts/bdi-keycloak/master-users-run.yaml, which
# must hold the master-users Job, and application (the default) for one that must not.
isolation_findings() { # chart, env, rendered file, [variant]
  local chart=$1 env=$2 file=$3 variant=${4:-application} coords prefix
  coords="$COORDINATES/$env/coordinates/coordinates.yaml"
  if [[ -f "$coords" ]]; then
    prefix="$(sed -n 's/^  keyVaultPrefix: //p' "$coords")" \
      || { echo "isolation_findings: could not read $coords" >&2; return 1; }
    leaks "$env" "$prefix" "$file" || return 1
    tls_gaps "$file" || return 1
    if [[ "$chart" == bdi-keycloak ]]; then
      if [[ "$variant" == operator ]]; then
        master_users_gaps "$env" "$file" || return 1
      else
        master_users_app_gaps "$env" "$file" || return 1
      fi
    fi
  fi
  if [[ "$chart" == bdi-asr ]]; then
    asr_env_gaps "$file" "$env" || return 1
    admin_ingress_gaps "$file" || return 1
  fi
}

# Layered over a keycloak values file, it renders the keycloak-master-users Job (the operator render).
RUN_FILE="$CHARTS_DIR/bdi-keycloak/master-users-run.yaml"

render() { # chart, release, output file, values files...
  local chart=$1 release=$2 out=$3
  shift 3
  local args=() v
  for v in "$@"; do args+=(-f "$v"); done
  helm template "$release" "$CHARTS_DIR/$chart" "${args[@]}" >"$out"
}

# The chart's Helm release name, which is also the unit name of its deployed values files
# ctn-deploy/envs/<env>/<unit>.values.yaml. Prints nothing for a chart it does not know.
release_of() {
  case "$1" in
    bdi-asr) echo asr ;;
    bdi-keycloak) echo keycloak ;;
  esac
}

# Every chart: a directory under charts/ holding a Chart.yaml.
CHARTS=()
for chart_yaml in "$CHARTS_DIR"/*/Chart.yaml; do
  if [[ -f "$chart_yaml" ]]; then CHARTS+=("$(basename "$(dirname "$chart_yaml")")"); fi
done
[[ ${#CHARTS[@]} -gt 0 ]] || { echo "FAIL  no Chart.yaml under $CHARTS_DIR"; exit 1; }

# --- schema integrity -----------------------------------------------------------------

# kubeconform trusts whatever check-schemas/ holds; a loosened schema would pass every render.
SCHEMAS="$CHARTS_DIR/check-schemas"
if docker run --rm --network none -v "$SCHEMAS:$SCHEMAS" -w "$SCHEMAS" --entrypoint sha256sum \
  "$HELM_IMAGE" -c SHA256SUMS >"$WORK/out.txt" 2>&1; then
  pass "check-schemas: every sum in SHA256SUMS matches"
else
  cat "$WORK/out.txt"
  fail "check-schemas: a schema does not match SHA256SUMS"
fi
unlisted="$(cd "$SCHEMAS" && find . -name '*.json' | sed 's|^\./||' | sort \
  | comm -23 - <(sed 's/^[0-9a-f]*  //' SHA256SUMS | sort))"
if [[ -z "$unlisted" ]]; then
  pass "check-schemas: SHA256SUMS names every schema"
else
  fail "check-schemas: not in SHA256SUMS: $unlisted"
fi

# --- chart completeness ---------------------------------------------------------------

# A chart this check cannot render or test would otherwise pass with nothing checked.
shopt -s nullglob
for chart in "${CHARTS[@]}"; do
  [[ -n "$(release_of "$chart")" ]] || fail "$chart: no release name in release_of"
  ci_values=("$CHARTS_DIR/$chart"/ci/*-values.yaml)
  [[ ${#ci_values[@]} -gt 0 ]] || fail "$chart: no ci/*-values.yaml"
  [[ -x "$CHARTS_DIR/$chart/test-render.sh" ]] || fail "$chart: no executable test-render.sh"
done
shopt -u nullglob

# --- per-render stages ----------------------------------------------------------------

# The stages of one render: renders chart with the values files given, then helm lint, kubeconform,
# KubeLinter and the isolation rules, each reported under label. The render is left at file for trivy.
stages() { # chart, release, label, env, file, variant, values files...
  local chart=$1 release=$2 label=$3 env=$4 file=$5 variant=$6
  shift 6
  local lint_args=() v
  for v in "$@"; do lint_args+=(-f "$v"); done
  if ! render "$chart" "$release" "$file" "$@" 2>"$WORK/err"; then
    cat "$WORK/err"
    fail "$label: does not render"
    return 0
  fi
  if run "$HELM_IMAGE" lint "$CHARTS_DIR/$chart" "${lint_args[@]}" >"$WORK/out.txt" 2>&1; then
    pass "$label: helm lint"
  else
    cat "$WORK/out.txt"
    fail "$label: helm lint"
  fi
  if run "$KUBECONFORM_IMAGE" -strict -summary -kubernetes-version "$KUBERNETES_VERSION" \
    -schema-location "$CHARTS_DIR/check-schemas/k8s/v$KUBERNETES_VERSION-standalone-strict/{{.ResourceKind}}{{.KindSuffix}}.json" \
    -schema-location "$CHARTS_DIR/check-schemas/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json" \
    "$file" >"$WORK/out.txt" 2>&1; then
    pass "$label: kubeconform"
  else
    cat "$WORK/out.txt"
    fail "$label: kubeconform"
  fi
  if run "$KUBE_LINTER_IMAGE" lint --config "$CHARTS_DIR/.kube-linter.yaml" "$file" >"$WORK/out.txt" 2>&1; then
    pass "$label: kube-linter"
  else
    cat "$WORK/out.txt"
    fail "$label: kube-linter"
  fi
  if ! found="$(isolation_findings "$chart" "$env" "$file" "$variant" 2>"$WORK/err")"; then
    cat "$WORK/err"
    fail "$label: isolation rules: a tool failed"
  elif [[ -z "$found" ]]; then
    pass "$label: isolation rules"
  else
    fail "$label: isolation rules:"
    sed 's/^/        /' <<<"$found"
  fi
}

mkdir -p "$WORK/renders"
# The parity fixtures ci/<env>-values.yaml, then every deployed values file
# ctn-deploy/envs/<env>/<unit>.values.yaml and infrastructure-ilb/azure-cluster/envs/<env>/<unit>.values.yaml
# (unit is the chart's release_of), checked under
# the same stages and the isolation rules of its env. A chart with no release name is
# reported above and not rendered.
shopt -s nullglob
for chart in "${CHARTS[@]}"; do
  release="$(release_of "$chart")"
  [[ -n "$release" ]] || continue
  for values in "$CHARTS_DIR/$chart"/ci/*-values.yaml "$ROOT"/ctn-deploy/envs/*/"$release".values.yaml \
    "$ROOT"/infrastructure-ilb/azure-cluster/envs/*/"$release".values.yaml; do
    if [[ "$values" == "$ROOT"/infrastructure-ilb/* ]]; then
      env="$(basename "$(dirname "$values")")"
      file="$WORK/renders/$chart-ilb-$env.yaml"
      label="$chart/ilb-$env"
      operator_file="$WORK/renders/$chart-ilb-$env-operator.yaml"
      operator_label="$chart/ilb-$env (operator)"
    elif [[ "$values" == "$ROOT"/ctn-deploy/* ]]; then
      env="$(basename "$(dirname "$values")")"
      file="$WORK/renders/$chart-deployed-$env.yaml"
      label="$chart/deployed-$env"
      operator_file="$WORK/renders/$chart-deployed-$env-operator.yaml"
      operator_label="$chart/deployed-$env (operator)"
    else
      env="$(basename "$values" -values.yaml)"
      file="$WORK/renders/$chart-$env.yaml"
      label="$chart/$env"
      operator_file="$WORK/renders/$chart-$env-operator.yaml"
      operator_label="$chart/$env (operator)"
    fi
    # The render Argo CD makes: for keycloak it holds no master-users Job.
    stages "$chart" "$release" "$label" "$env" "$file" application "$values"
    # The operator render, the one ./release.sh --env ENV master-users creates the Job from: the
    # same values plus the run file, for every environment that has a coordinates file (dev, tst,
    # acc). It holds the Job, so every stage below runs on it, and a missing Job still fails.
    if [[ "$chart" == bdi-keycloak && -f "$COORDINATES/$env/coordinates/coordinates.yaml" ]]; then
      stages "$chart" "$release" "$operator_label" "$env" "$operator_file" operator "$values" "$RUN_FILE"
    fi
  done
done
shopt -u nullglob

# trivy scans the directory of every render in one run.
if run "$TRIVY_IMAGE" config --quiet --skip-check-update --exit-code 1 \
  --ignorefile "$CHARTS_DIR/.trivyignore.yaml" "$WORK/renders" >"$WORK/out.txt" 2>&1; then
  pass "trivy config"
else
  cat "$WORK/out.txt"
  fail "trivy config"
fi

# --- chart render tests ---------------------------------------------------------------

# A chart with no test-render.sh is reported under chart completeness.
for chart in "${CHARTS[@]}"; do
  [[ -x "$CHARTS_DIR/$chart/test-render.sh" ]] || continue
  if "$CHARTS_DIR/$chart/test-render.sh" >"$WORK/out.txt" 2>&1; then
    pass "$chart: test-render.sh"
  else
    cat "$WORK/out.txt"
    fail "$chart: test-render.sh"
  fi
done

# --- one sender: the asr and keycloak mailFrom agree ------------------------------------

# Users get the register's mails from bdi-asr and their login and verification mails from Keycloak;
# two senders would look like phishing. Each chart keeps its own mailFrom, so they are compared here:
# the chart defaults, then each environment's effective value (its values file's, else the default).
mail_from_of() { # values file -> its mailFrom; "<absent>" when the file or the key is absent
  [[ -f "$1" ]] || { echo "<absent>"; return 0; }
  [[ "$(yq 'has("mailFrom")' "$1")" == true ]] || { echo "<absent>"; return 0; }
  yq '.mailFrom // ""' "$1"
}
mail_from_gaps() { # deploy root holding envs/<env>/, bdi-asr values, bdi-keycloak values
  local asr_default kc_default dir env a k
  asr_default="$(mail_from_of "$2")" || { echo "mail_from: $2 cannot be read"; return 0; }
  kc_default="$(mail_from_of "$3")" || { echo "mail_from: $3 cannot be read"; return 0; }
  [[ -n "$asr_default" && "$asr_default" != "<absent>" ]] || echo "mail_from: $2 sets no mailFrom"
  [[ "$asr_default" == "$kc_default" ]] \
    || echo "mail_from: chart defaults differ: bdi-asr '$asr_default', bdi-keycloak '$kc_default'"
  for dir in "$1"/envs/*/; do
    env="$(basename "$dir")"
    a="$(mail_from_of "$dir/asr.values.yaml")" || { echo "mail_from: $env: asr.values.yaml cannot be read"; continue; }
    k="$(mail_from_of "$dir/keycloak.values.yaml")" || { echo "mail_from: $env: keycloak.values.yaml cannot be read"; continue; }
    # An absent key falls back to the chart default; an empty value is an empty sender, not a fallback.
    [[ -n "$a" ]] || echo "mail_from: $env: asr.values.yaml sets an empty mailFrom"
    [[ -n "$k" ]] || echo "mail_from: $env: keycloak.values.yaml sets an empty mailFrom"
    [[ "$a" != "<absent>" ]] || a="$asr_default"
    [[ "$k" != "<absent>" ]] || k="$kc_default"
    [[ "$a" == "$k" ]] || echo "mail_from: $env sends asr mail from '$a' and keycloak mail from '$k'"
  done
}

findings="$(mail_from_gaps "$ROOT/ctn-deploy" "$CHARTS_DIR/bdi-asr/values.yaml" "$CHARTS_DIR/bdi-keycloak/values.yaml")"
if [[ -z "$findings" ]]; then
  pass "mailFrom: bdi-asr and bdi-keycloak agree, as chart defaults and in every ctn-deploy environment"
else
  echo "$findings"
  fail "mailFrom: bdi-asr and bdi-keycloak disagree"
fi
# Self-test: one environment overriding only keycloak's sender must be found, by name.
mkdir -p "$WORK/mail-from/envs/dev"
printf 'mailFrom: "Other Sender <other@example.org>"\n' >"$WORK/mail-from/envs/dev/keycloak.values.yaml"
findings="$(mail_from_gaps "$WORK/mail-from" "$CHARTS_DIR/bdi-asr/values.yaml" "$CHARTS_DIR/bdi-keycloak/values.yaml")"
if [[ "$findings" == *"mail_from: dev sends asr mail from "*"keycloak mail from 'Other Sender <other@example.org>'"* ]]; then
  pass "mailFrom self-test: a keycloak-only override in one environment is found"
else
  fail "mailFrom self-test: a keycloak-only override in one environment was not found (got: ${findings:-nothing})"
fi
# Self-test: an empty mailFrom is reported, not taken as "use the chart default".
mkdir -p "$WORK/mail-from-empty/envs/tst"
printf 'mailFrom: ""\n' >"$WORK/mail-from-empty/envs/tst/asr.values.yaml"
findings="$(mail_from_gaps "$WORK/mail-from-empty" "$CHARTS_DIR/bdi-asr/values.yaml" "$CHARTS_DIR/bdi-keycloak/values.yaml")"
if [[ "$findings" == *"mail_from: tst: asr.values.yaml sets an empty mailFrom"* ]]; then
  pass "mailFrom self-test: an empty override in one environment is found"
else
  fail "mailFrom self-test: an empty override in one environment was not found (got: ${findings:-nothing})"
fi

# --- self-test: each negative fixture must produce its finding ----------------------------

# A missing or emptied fixture directory would otherwise pass with nothing checked.
shopt -s nullglob
for chart in "${CHARTS[@]}"; do
  fixtures=("$CHARTS_DIR/check-fixtures/$chart"/*.yaml)
  if [[ ${#fixtures[@]} -gt 0 ]]; then
    pass "self-test $chart: ${#fixtures[@]} fixtures"
  else
    fail "self-test $chart: no fixtures under check-fixtures/$chart"
  fi
done
for fixture in "$CHARTS_DIR"/check-fixtures/*/*.yaml; do
  chart="$(basename "$(dirname "$fixture")")"
  name="$(basename "$fixture" .yaml)"
  env="${name%%--*}" kind="${name#*--}"
  kind="${kind%%--*}"
  file="$WORK/fixture-$chart-$name.yaml"
  release="$(release_of "$chart")"
  if [[ -z "$release" ]]; then
    fail "self-test $chart/$name: no release name for $chart, not rendered"
    continue
  fi
  # A master-users fixture is layered over the operator render, so the fixture alone removes the Job
  # (and the rule for a Job missing there must fire); every other fixture, the master-users-app one
  # included, is layered over the Application render, where the rule for a Job present must fire.
  variant=application values_args=("$CHARTS_DIR/$chart/ci/$env-values.yaml")
  if [[ "$chart" == bdi-keycloak && "$kind" == master-users ]]; then
    variant=operator
    values_args+=("$RUN_FILE")
  fi
  if ! render "$chart" "$release" "$file" "${values_args[@]}" "$fixture" 2>"$WORK/err"; then
    cat "$WORK/err"
    fail "self-test $chart/$name: does not render"
    continue
  fi
  # The fixture declares the full finding it must provoke: a line '# expect: <ERE>', matched
  # against each finding line, after its kind prefix. The kind prefix alone is not enough: a rule that reports
  # something else of the same kind has not fired for the reason the fixture exists.
  expect="$(sed -n 's/^# expect: //p' "$fixture")"
  if [[ -z "$expect" || "$(wc -l <<<"$expect")" -ne 1 ]]; then
    fail "self-test $chart/$name: the fixture needs exactly one '# expect: <pattern>' line"
    continue
  fi
  if ! found="$(isolation_findings "$chart" "$env" "$file" "$variant" 2>"$WORK/err")"; then
    cat "$WORK/err"
    fail "self-test $chart/$name: a rule's tool failed, so no finding can be trusted"
    continue
  fi
  if grep -qE "^$kind +.*($expect)" <<<"$found"; then
    pass "self-test $chart/$name: reports '$expect'"
  else
    fail "self-test $chart/$name: no '$kind' finding matching '$expect'; the rule has stopped firing"
    sed 's/^/        found: /' <<<"$found"
  fi
done
shopt -u nullglob

# --- the published packages -------------------------------------------------------------
# The charts as .github/workflows/reusable-chart-publish.yml publishes them: a scratch copy stamped as
# its stamp steps do (a placeholder version and bdi-keycloak image), bdi-asr's images emptied,
# packaged, then scripts/publish/check-chart-packages.sh. So a chart change that puts a SNAPSHOT or
# azurecr.io in a packaged file, or stops bdi-asr refusing a render without images, is red on its
# own pull request, not first at a release.
publish="$WORK/publish"
mkdir -p "$publish/charts" "$publish/out" "$publish/bin"
cp -R "$CHARTS_DIR/bdi-asr" "$CHARTS_DIR/bdi-keycloak" "$publish/charts/"
# check-chart-packages.sh runs helm from PATH: the pinned image, like every tool here.
printf '#!/usr/bin/env bash\nexec docker run --rm -i --network none -v "%s:%s" -w "%s" "%s" "$@"\n' \
  "$WORK" "$WORK" "$WORK" "$HELM_IMAGE" >"$publish/bin/helm"
chmod +x "$publish/bin/helm"
# Each step's own output reaches the log only when it fails, and its own message names it.
if ! "$ROOT/scripts/publish/stamp-charts.sh" --version 0.0.0 --app-version-of bdi-asr --requires-range-of bdi-asr \
  --image bdi-keycloak=ghcr.io/bdinetwork/bdi-keycloak:26.0.0-0.0.0 --clear-images bdi-asr \
  "$publish/charts/bdi-asr" "$publish/charts/bdi-keycloak" >"$WORK/publish.log" 2>&1; then
  cat "$WORK/publish.log"
  fail "published packages: scripts/publish/stamp-charts.sh cannot stamp the charts as reusable-chart-publish.yml does"
elif ! helm package "$publish/charts/bdi-asr" "$publish/charts/bdi-keycloak" --destination "$publish/out" >"$WORK/publish.log" 2>&1; then
  cat "$WORK/publish.log"
  fail "published packages: helm package fails on the stamped charts"
elif PATH="$publish/bin:$PATH" "$ROOT/scripts/publish/check-chart-packages.sh" --needs-images bdi-asr "$publish/out"; then
  pass "published packages: no SNAPSHOT or azurecr.io, bdi-asr refuses a render without images"
else
  fail "published packages: stamped, cleared and packaged as reusable-chart-publish.yml does, they fail scripts/publish/check-chart-packages.sh"
fi

if [[ "$FAILED" -ne 0 ]]; then
  echo "== FAILED"
  exit 1
fi
echo "== all checks passed"
