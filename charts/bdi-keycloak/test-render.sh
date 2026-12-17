#!/usr/bin/env bash
# Render tests for the bdi-keycloak chart. Offline; touches no cluster. Needs helm and
# yq (mikefarah v4) from PATH or, failing that, Docker; it runs from any directory.
#
#   charts/bdi-keycloak/test-render.sh
#
# The keycloak-master-users Job is an operator step, not part of an Argo CD sync: the chart renders
# it only with masterUsers.runJob true, which master-users-run.yaml sets. So two renders are
# tested. The Application render (the values alone, as Argo CD renders them) holds no Job; the
# operator render (the values plus master-users-run.yaml) holds it, and every Job check below runs
# on that one.
#
# For every ci/*-values.yaml, on the operator render:
#   - the keycloak-master-users Job's KC_DB_URL equals the Deployment's; only preview, whose
#     values leave masterUsers.enabled at its default false, is reported as not applicable: any other
#     environment with no Job, or a Job without KC_DB_URL, fails;
#   - every container of every Deployment and Job is IfNotPresent when its image is a digest
#     reference (repo@sha256:...) and Always when it is a tag reference;
#   - every container of every Deployment and Job runs non-root with a read-only root
#     filesystem, allowPrivilegeEscalation false, capabilities.drop [ALL] and the
#     RuntimeDefault seccomp profile, and mounts an emptyDir at /tmp and one at
#     /opt/keycloak/data/transaction-logs;
#   - every container of every Deployment and Job sets KC_TRUSTSTORE_KUBERNETES_ENABLED "false",
#     and every kcadm.sh call in a container's command passes --config;
# with a scratch values file that sets image.digest, the Deployment and the master-users Job
# both run <repository>@sha256:<digest> with IfNotPresent;
# for every deployed values file ctn-deploy/envs/<env>/keycloak.values.yaml: the pull-policy,
# securityContext and read-only-write checks, every container by digest, and the same manifests
# as ci/<env>-values.yaml's render up to the image reference, all on the operator render;
# on the Application renders (the ci values, the deployed values, and every Application under
# infrastructure/azure-cluster/apps/keycloak*.yaml rendered by charts/render-argo-app.sh, which
# runs the same pinned tools as this script): no Job named keycloak-master-users and no
# argocd.argoproj.io/hook annotation, while dev, tst and acc still render the keycloak-master-users ExternalSecret;
# render-argo-app.sh passes trailing arguments to helm template;
# the routes with exposure gateway over ci/dev-values.yaml and ci/acc-values.yaml equal the
# Ingress routes (check_gateway_exposure in charts/test-render-lib.sh);
# and, across the chart:
#   - no realm JSON file is part of the chart;
#   - the acc render holds no eherkenning-sim realm, the dev render does;
#   - no Keycloak Operator custom resource appears;
#   - changing only realm file content changes the pod template's checksum annotation;
#   - changing only the chart version leaves that checksum unchanged, while adding or removing
#     a realm file changes it;
#   - the acc render holds the admin-realm password ExternalSecret and the container env that reads it;
#   - the acc render holds the eHerkenning broker client-secret ExternalSecret and the container env
#     that reads it (inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0031-acc-brokers-the-real-eherkenning-under-the-sim-alias.md);
#   - logLevel renders KC_LOG_LEVEL with its value as the Keycloak container's first env entry,
#     ahead of extraEnv, exactly once; the preview render, which leaves logLevel empty, has none;
#   - an extraEnv entry that reuses a name the chart sets (KC_DB_URL; KC_LOG_LEVEL while logLevel is
#     set) fails the render, naming the variable and the keycloak container;
#   - no environment-specific name (adminRealmUsers, anneke) is in templates/ or values.yaml;
#   - the admin route's host, class and source range, the trusted proxies and the ASR namespace
#     default to empty, and templates/ and values.yaml hold no IP address or CIDR but the
#     refusing Ingress's 0.0.0.0/0, so an environment's internal names arrive only as its values;
#   - with every admin-route, NetworkPolicy and trusted-proxy switch off (every ci and deployed
#     values file), none of their objects, variables or pod labels renders;
#   - adminConsole.onPublicHost false: on the public host, /admin and /realms/master, their
#     `;`-suffixed forms included, reach an Ingress that refuses every address, while the realms'
#     login, token, JWKS, account and resource paths still reach the keycloak Ingress, as ingress-
#     nginx's longest-match routing picks them (route);
#   - adminConsole.internalIngress true: an Ingress on the internal class and private host serves
#     the admin console's paths to the VPN pool only, KC_HOSTNAME_ADMIN names that host and
#     KC_HOSTNAME is unchanged; without internalHost, internalClassName or internalSourceRange the
#     render fails, naming it; the master-users Job sets the master realm's frontendUrl to that
#     host, so the admin console's sign-in (form action, redirects, tokens) stays on it, and
#     without the internal route the Job does not touch frontendUrl;
#   - proxyTrustedAddresses renders KC_PROXY_TRUSTED_ADDRESSES;
#   - adminConsole.onPublicHost false without internalIngress fails the render;
#   - networkPolicy.enabled, for every environment: Keycloak's port 8080 admits exactly the ingress
#     controllers of ingressNamespaces, the ASR backend and both portal BFFs (each found as a
#     Deployment in bdi-asr's render of that environment) and the chart's smoke and master-users
#     Jobs; its cache-cluster ports 7800 and 57800 exactly Keycloak, the master-users Job and
#     release.sh's admin pod, each carrying the label the policy selects; no pod reaches port 9000;
#     without asrNamespace the render fails, naming it;
#   - adminConsole.onPublicHost false and networkPolicy.enabled each fail the render with exposure
#     gateway, which neither supports yet;
#   - every switch on passes the pull-policy, securityContext and read-only-write checks;
#   - Chart.yaml's version equals the unit part of values.yaml's image.tag (<upstream>-<unit>),
#     and satisfies charts/bdi-asr/Chart.yaml's requires.keycloak range, compared by a semver_cmp
#     that orders a table of versions as SemVer 2.0.0 does (check_semver_cmp).
set -euo pipefail

CHART_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$CHART_DIR/../.." && pwd)"
CLUSTER="$ROOT/infrastructure/azure-cluster"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# Every container mounts an emptyDir at /tmp: the read-only root leaves nothing else to write to,
# and without it the image fails at start ('/tmp/vertx-cache: Read-only file system'). And one at
# /opt/keycloak/data/transaction-logs: the server and the master-users Job's kc.sh bootstrap-admin
# both start Narayana's recovery manager, which writes its object store there; without it that
# fails (ARJUNA048006), start-up takes about 30s longer and transaction recovery is off.
EMPTYDIR_MOUNTS=(/tmp /opt/keycloak/data/transaction-logs)
# Layered over a values file, it renders the keycloak-master-users Job (the operator render).
RUN_FILE="$CHART_DIR/master-users-run.yaml"
# shellcheck source=charts/test-render-lib.sh
. "$CHART_DIR/../test-render-lib.sh"
# shellcheck source=charts/test-smoke-lib.sh
. "$CHART_DIR/../test-smoke-lib.sh"

# render <env> [realm-base-dir-override]: the chart with the env's fixture values (or the file
# VALUES_OVERRIDE names), the file EXTRA_VALUES names when set, and the realm files the Kustomize
# tree ships for it (the base's, overlaid by the env's own).
render() {
  local env="$1" base="${2:-$CLUSTER/keycloak/realms}" args=() dir file
  local dirs=("$base") extra=()
  [[ -z "${EXTRA_VALUES:-}" ]] || extra=(-f "$EXTRA_VALUES")
  [[ "$env" == preview ]] || dirs+=("$CLUSTER/envs/$env/keycloak/realms")
  for dir in "${dirs[@]}"; do
    for file in "$dir"/*.json; do
      args+=(--set-file "realms.$(basename "$file" | sed 's/\./\\./g')=$file")
    done
  done
  tool helm template keycloak "$CHART_DIR" -f "${VALUES_OVERRIDE:-$CHART_DIR/ci/$env-values.yaml}" ${extra[@]+"${extra[@]}"} "${args[@]}"
}
# render_operator <env> [realm-base-dir-override]: render, plus the Job.
render_operator() { EXTRA_VALUES="$RUN_FILE" render "$@"; }

# A Job named keycloak-master-users, or any object other than the keycloak-smoke Job carrying an
# argocd.argoproj.io/hook annotation, as <kind>/<name>. The smoke Job is the one hook a sync may
# carry; check_smoke_job checks it.
APP_JOB_AND_HOOK='select((.kind == "Job" and .metadata.name == "keycloak-master-users")
  or (((.metadata.annotations // {}) | has("argocd.argoproj.io/hook"))
      and ((.kind == "Job" and .metadata.name == "keycloak-smoke") | not))) | .kind + "/" + .metadata.name'
# check_no_job <label> <render file>: an Application render holds no master-users Job and no hook.
check_no_job() {
  local label="$1" file="$2" found
  found="$(tool yq eval -N "$APP_JOB_AND_HOOK" "$file" | sed '/^$/d' | tr '\n' ' ')"
  if [[ -z "$found" ]]; then
    pass "$label: no keycloak-master-users Job and no argocd.argoproj.io/hook annotation but the smoke Job's"
  else
    fail "$label: an Application render must not hold the master-users Job or a hook: $found"
  fi
}
# check_master_users_secret <label> <render file>: the ExternalSecret the Job mounts is rendered.
check_master_users_secret() {
  local label="$1" file="$2"
  if [[ "$(tool yq eval -N 'select(.kind == "ExternalSecret" and .metadata.name == "keycloak-master-users") | .metadata.name' "$file")" == keycloak-master-users ]]; then
    pass "$label: the keycloak-master-users ExternalSecret is rendered"
  else
    fail "$label: the keycloak-master-users ExternalSecret is not rendered"
  fi
}

# The kind and container are interpolated into the expression, not passed as environment
# variables: the Docker fallback does not forward the caller's environment.
kc_db_url() { # stdin: render; $1: Deployment|Job; $2: container name
  tool yq eval "select(.kind == \"$1\")
    | .spec.template.spec.containers[] | select(.name == \"$2\")
    | .env[] | select(.name == \"KC_DB_URL\") | .value" -
}

has_kind() { # stdin: render; $1: kind
  [[ -n "$(tool yq eval "select(.kind == \"$1\") | .kind" -)" ]]
}

for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  render "$env" >"$WORK/$env.yaml"
  render_operator "$env" >"$WORK/$env-operator.yaml"
  check_no_job "$env (Application render)" "$WORK/$env.yaml"
  [[ "$env" == preview ]] || check_master_users_secret "$env (Application render)" "$WORK/$env.yaml"
  deployment="$(kc_db_url Deployment keycloak <"$WORK/$env-operator.yaml")"
  job="$(kc_db_url Job import <"$WORK/$env-operator.yaml")"
  if [[ -z "$deployment" ]]; then
    fail "$env: the Deployment has no KC_DB_URL"
  elif ! has_kind Job <"$WORK/$env-operator.yaml"; then
    if [[ "$env" == preview ]]; then
      echo "N/A   $env: no keycloak-master-users Job is rendered (preview leaves masterUsers.enabled at its default false)"
    else
      fail "$env: no keycloak-master-users Job rendered"
    fi
  elif [[ -z "$job" ]]; then
    fail "$env: the keycloak-master-users Job has no import container KC_DB_URL"
  elif [[ "$job" == "$deployment" ]]; then
    pass "$env: master-users Job KC_DB_URL equals the Deployment's ($deployment)"
  else
    fail "$env: master-users Job KC_DB_URL '$job' differs from the Deployment's '$deployment'"
  fi
done

# The Job's ttlSecondsAfterFinished is the backstop for an operator run that was killed before it
# deleted its Job: a finished Job of this kind is removed an hour after it ends.
for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  [[ "$env" == preview ]] && continue
  ttl="$(tool yq eval -N 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .spec.ttlSecondsAfterFinished' "$WORK/$env-operator.yaml")"
  if [[ "$ttl" == 3600 ]]; then
    pass "$env: the master-users Job sets ttlSecondsAfterFinished 3600"
  else
    fail "$env: the master-users Job's ttlSecondsAfterFinished is '${ttl}', not 3600"
  fi
done

for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  check_pull_policy "$env" "$WORK/$env-operator.yaml"
done

for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  check_security_context "$env" "$WORK/$env-operator.yaml"
done

# check_readonly_writes <label> <render file>: on the read-only root, the two writes Keycloak makes
# outside /tmp and transaction-logs are switched off or moved. Every container sets
# KC_TRUSTSTORE_KUBERNETES_ENABLED "false": a pod mounts the service-account CA, and with the option
# on, the server and kc.sh bootstrap-admin both write a merged truststore to
# /opt/keycloak/data/keycloak-truststore.p12 and exit ('Failed to save truststore ... Read-only file
# system'). Every kcadm.sh call in a container's command passes --config: kcadm keeps its session
# under the JVM's user.home (/opt/keycloak from the passwd entry, whatever HOME says) and otherwise
# fails with 'Failed to create config file: /opt/keycloak/.keycloak/kcadm.config'.
TRUSTSTORE_GAPS='select(.kind == "Deployment" or .kind == "Job") | .metadata.name as $w
  | (.spec.template.spec.containers + (.spec.template.spec.initContainers // []))[]
  | select(((.env // []) | map(select(.name == "KC_TRUSTSTORE_KUBERNETES_ENABLED")) | .[0].value) != "false")
  | $w + "/" + .name'
KCADM_LINES='select(.kind == "Deployment" or .kind == "Job")
  | (.spec.template.spec.containers + (.spec.template.spec.initContainers // []))[]
  | ((.command // []) + (.args // []))[]'
check_readonly_writes() {
  local label="$1" file="$2" gaps calls bare
  gaps="$(tool yq eval -N "$TRUSTSTORE_GAPS" "$file" | sed '/^$/d' | tr '\n' ' ')"
  calls="$(tool yq eval -N "$KCADM_LINES" "$file" | grep -v '^ *#' | grep -c 'kcadm\.sh' || true)"
  bare="$(tool yq eval -N "$KCADM_LINES" "$file" | grep -v '^ *#' | grep 'kcadm\.sh' | grep -v -- '--config' | sed 's/^ *//' | tr '\n' ' ' || true)"
  if [[ -z "$gaps" ]]; then
    pass "$label: every container sets KC_TRUSTSTORE_KUBERNETES_ENABLED=false (no truststore write under /opt/keycloak/data)"
  else
    fail "$label: containers that would write the service-account CA truststore under the read-only /opt/keycloak/data: $gaps"
  fi
  if [[ -z "$bare" ]]; then
    pass "$label: all $calls kcadm.sh invocations pass --config (no session file under /opt/keycloak)"
  else
    fail "$label: kcadm.sh invoked without --config, so it writes under the read-only /opt/keycloak: $bare"
  fi
}
for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  check_readonly_writes "$env" "$WORK/$env-operator.yaml"
done

# The deployed values of every environment that runs on the chart (ctn-deploy/envs/<env>/):
# the same checks, every container by digest, and otherwise the render of that environment's
# parity fixture ci/<env>-values.yaml, so the Kustomize parity carries over to what is deployed.
IMAGE_REF='(.. | select(tag == "!!map" and has("image"))) |= (.image |= sub("(@sha256:[0-9a-f]{64}|:[^:/@]+)$", "") | del(.imagePullPolicy))'
# The smoke Job is the one object a deployed render has and its ci fixture lacks.
WITHOUT_SMOKE='select((.kind == "Job" and .metadata.name == "keycloak-smoke") | not)'
shopt -s nullglob
deployed=("$ROOT"/ctn-deploy/envs/*/keycloak.values.yaml)
shopt -u nullglob
for values in ${deployed[@]+"${deployed[@]}"}; do
  env="$(basename "$(dirname "$values")")"
  label="deployed-$env"
  VALUES_OVERRIDE="$values" render "$env" >"$WORK/$label.yaml"
  VALUES_OVERRIDE="$values" render_operator "$env" >"$WORK/$label-operator.yaml"
  check_no_job "$label (Application render)" "$WORK/$label.yaml"
  [[ "$env" == preview ]] || check_master_users_secret "$label (Application render)" "$WORK/$label.yaml"
  check_pull_policy "$label" "$WORK/$label-operator.yaml"
  check_security_context "$label" "$WORK/$label-operator.yaml"
  check_readonly_writes "$label" "$WORK/$label-operator.yaml"
  tags="$(tool yq eval -N "$CONTAINERS" "$WORK/$label-operator.yaml" | grep -v '@sha256:' || true)"
  if [[ -n "$(tool yq eval -N "$CONTAINERS" "$WORK/$label-operator.yaml")" && -z "$tags" ]]; then
    pass "$label: the Deployment and every Job run by digest"
  else
    fail "$label: containers by tag: ${tags:-none rendered}"
  fi
  if [[ "$(tool yq eval -o=json -I=0 "$WITHOUT_SMOKE | ($IMAGE_REF)" "$WORK/$label-operator.yaml")" == "$(tool yq eval -o=json -I=0 "$IMAGE_REF" "$WORK/$env-operator.yaml")" ]]; then
    pass "$label: renders ci/$env-values.yaml's manifests, the image reference and the smoke Job aside"
  else
    fail "$label: differs from ci/$env-values.yaml's render beyond the image reference and the smoke Job"
  fi
done

# The smoke Job (templates/smoke.yaml, files/smoke.sh) is off by default and on in every deployed
# environment that sets smoke.enabled. Off: no object of it in any ci render, the Application
# render included. On: exactly the Job, a PostSync hook that mounts no service account token
# (it reads no Kubernetes object). The pull-policy, securityContext and read-only-write checks
# above cover its container like every other Job's.
for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  found="$(tool yq eval -N 'select(.metadata.name == "keycloak-smoke") | .kind' "$WORK/$env-operator.yaml" | sed '/^$/d' | tr '\n' ' ')"
  if [[ -z "$found" ]]; then
    pass "ci/$env: smoke.enabled is off, no keycloak-smoke object"
  else
    fail "ci/$env: renders keycloak-smoke objects ($found) with smoke.enabled off"
  fi
done
SMOKE_JOB='select(.kind == "Job" and .metadata.name == "keycloak-smoke") | .spec.template.spec'
for values in ${deployed[@]+"${deployed[@]}"}; do
  env="$(basename "$(dirname "$values")")"
  label="deployed-$env"
  [[ "$(tool yq eval -N '.smoke.enabled // false' "$values")" == true ]] || continue
  file="$WORK/$label.yaml"
  check_smoke_job "$label (Application render)" "$file" keycloak-smoke
  check_smoke_job "$label (operator render)" "$WORK/$label-operator.yaml" keycloak-smoke
  got="$(tool yq eval -N 'select(.metadata.name == "keycloak-smoke" and .kind != "Job") | .kind' "$file" | sed '/^$/d' | tr '\n' ' ')"
  if [[ -z "$got" ]]; then
    pass "$label: no ServiceAccount, Role or RoleBinding for the smoke Job; it reads no Kubernetes object"
  else
    fail "$label: keycloak-smoke access objects '$got' are rendered, but the Job needs none"
  fi
  got="$(tool yq eval -N "$SMOKE_JOB | .automountServiceAccountToken" "$file" | sed '/^$/d')"
  if [[ "$got" == false ]]; then
    pass "$label: the smoke Job mounts no service account token"
  else
    fail "$label: the smoke Job's automountServiceAccountToken is '$got', want false"
  fi
  # The Job runs the Deployment's image, at its digest.
  got="$(tool yq eval -N "$SMOKE_JOB | .containers[0].image" "$file" | sed '/^$/d')"
  want="$(tool yq eval -N 'select(.kind == "Deployment" and .metadata.name == "keycloak") | .spec.template.spec.containers[] | select(.name == "keycloak") | .image' "$file" | sed '/^$/d')"
  if [[ -n "$got" && "$got" == "$want" && "$got" == *@sha256:* ]]; then
    pass "$label: the smoke Job runs the keycloak Deployment's image ($got)"
  else
    fail "$label: the smoke Job's image '$got' is not the keycloak Deployment's '$want' by digest"
  fi
  got="$(tool yq eval -N 'select(.kind == "Job" and .metadata.name == "keycloak-smoke") | .spec.activeDeadlineSeconds' "$file" | sed '/^$/d')"
  if [[ "$got" =~ ^[0-9]+$ ]] && ((got <= 300)); then
    pass "$label: the smoke Job's activeDeadlineSeconds is $got, at most 300"
  else
    fail "$label: the smoke Job's activeDeadlineSeconds is '$got', want at most 300"
  fi
  # The realms it checks are the .realm fields of the realm files the realms ConfigMap ships:
  # derived, never listed by hand, so a realm file added to or excluded from the ConfigMap is
  # added to or dropped from the checks with it.
  realms="$(tool yq eval -N "$SMOKE_JOB | .containers[0].env[] | select(.name == \"SMOKE_REALMS\") | .value" "$file")"
  shipped="$(tool yq eval -N 'select(.kind == "ConfigMap" and .metadata.name == "keycloak-realms") | .data[] | from_yaml | .realm' "$file" | sed '/^$/d' | sort | tr '\n' ' ')"
  got="$(tr ' ' '\n' <<<"$realms" | sed '/^$/d' | sort | tr '\n' ' ')"
  if [[ -n "$shipped" && "$got" == "$shipped" ]]; then
    pass "$label: the smoke Job checks exactly the realms the realms ConfigMap ships: $got"
  else
    fail "$label: the smoke Job checks realms '$got', the realms ConfigMap ships '$shipped'"
  fi
  # The script the Job runs is files/smoke.sh itself (yq drops blank lines, so both sides do).
  script="$WORK/smoke-rendered-$env.sh"
  tool yq eval -N "$SMOKE_JOB | .containers[0].args[0]" "$file" | sed '/^$/d' >"$script"
  if diff <(sed '/^$/d' "$CHART_DIR/files/smoke.sh") "$script" >/dev/null; then
    pass "$label: the Job runs files/smoke.sh"
  else
    fail "$label: the Job's script differs from files/smoke.sh"
  fi
  check_smoke_script_readonly "$label" "$script"

  # The script against canned responses, under the env the render gives the Job.
  smoke_env=()
  while IFS= read -r line; do
    smoke_env+=("$line")
  done < <(tool yq eval -N "$SMOKE_JOB | .containers[0].env[] | select(.name != \"KC_TRUSTSTORE_KUBERNETES_ENABLED\") | .name + \"=\" + .value" "$file")
  d="$WORK/smoke-$env"
  mkdir -p "$d"
  # smoke_routes <routes file> [<realm>=<status>]...: every realm answers 200 unless named.
  smoke_routes() {
    local out="$1" realm status override
    shift
    : >"$out"
    for realm in master $realms; do
      status=200
      for override in "$@"; do
        if [[ "${override%%=*}" == "$realm" ]]; then status="${override#*=}"; fi
      done
      echo "/realms/$realm/.well-known/openid-configuration $status" >>"$out"
    done
  }
  smoke_routes "$d/ok"
  smoke_run "$script" "$d/ok" "${smoke_env[@]}"
  expect_smoke "$label smoke script, all responses OK" green
  smoke_routes "$d/master" master=503
  smoke_run "$script" "$d/master" "${smoke_env[@]}"
  expect_smoke "$label smoke script, keycloak 503" red 'keycloak ready'
  for realm in $realms; do
    smoke_routes "$d/$realm" "$realm=404"
    smoke_run "$script" "$d/$realm" "${smoke_env[@]}"
    expect_smoke "$label smoke script, realm $realm 404" red "oidc discovery $realm"
  done
  echo "/realms/ exit7" >"$d/unreachable"
  smoke_run "$script" "$d/unreachable" "${smoke_env[@]}"
  expect_smoke "$label smoke script, keycloak unreachable" red 'keycloak ready: .* answered 000'
done

# acc's Keycloak holds an eherkenning-sim realm created by hand; the chart ships no such realm
# file for acc (excludeRealms), so its smoke Job leaves that realm unchecked. tst ships the file
# and checks the realm.
for env in acc tst; do
  file="$WORK/deployed-$env.yaml"
  realms=" $(tool yq eval -N "$SMOKE_JOB | .containers[0].env[] | select(.name == \"SMOKE_REALMS\") | .value" "$file") "
  if [[ "$env" == acc && "$realms" != *" eherkenning-sim "* && "$realms" == *" asr-participant "* ]]; then
    pass "deployed-acc: the smoke Job does not check eherkenning-sim, a realm the chart does not ship there"
  elif [[ "$env" == tst && "$realms" == *" eherkenning-sim "* ]]; then
    pass "deployed-tst: the smoke Job checks eherkenning-sim, a realm the chart ships there"
  else
    fail "deployed-$env: the smoke Job checks realms '$realms'"
  fi
done

# A smoke retry budget whose deadline would pass 300 s fails the render, saying so: tst's four
# checks at 20 attempts of 10 s are 860 s.
printf 'smoke:\n  attempts: 20\n' >"$WORK/smoke-long.yaml"
if VALUES_OVERRIDE="$ROOT/ctn-deploy/envs/tst/keycloak.values.yaml" EXTRA_VALUES="$WORK/smoke-long.yaml" render tst >/dev/null 2>"$WORK/err"; then
  fail "deployed-tst with smoke.attempts 20 (an 860 s deadline) rendered instead of failing"
elif grep -q "deadline would be 860 s, over 300" "$WORK/err"; then
  pass "deployed-tst with smoke.attempts 20 fails the render: the Job's deadline would be 860 s, over 300"
else
  fail "deployed-tst with smoke.attempts 20 failed without the deadline message: $(cat "$WORK/err")"
fi

# The script's own http_status (bash /dev/tcp under timeout), which the script tests above replace
# with a stub, against a local listener on 127.0.0.1 at an ephemeral port: a 200 and a 404 reply
# give their codes; a listener that closes without a reply, one that never answers, and a port
# nobody listens on give 000, the hanging one within SMOKE_MAX_TIME plus a margin. The listener is
# python3 and the cut-off coreutils timeout (the Keycloak image has it too), both preinstalled on
# the CI runner; a missing one fails the test, naming it.
TRANSPORT_MAX_TIME=2
TRANSPORT_MARGIN=2
missing=""
for t in python3 timeout; do command -v "$t" >/dev/null 2>&1 || missing+=" $t"; done
if [[ -n "$missing" ]]; then
  fail "smoke http_status over /dev/tcp: not on PATH:$missing (the test needs python3 for the listener and timeout, as the script does)"
else
  cat >"$WORK/listener.py" <<'LISTENER'
import socket, sys, time
mode, port_file = sys.argv[1], sys.argv[2]
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", 0))
port = s.getsockname()[1]
if mode == "refused":
    s.close()
    open(port_file, "w").write(str(port))
    sys.exit(0)
s.listen(1)
open(port_file, "w").write(str(port))
s.settimeout(30)
c, _ = s.accept()
if mode == "hang":
    time.sleep(30)
elif mode != "empty":
    c.recv(4096)
    c.sendall(("HTTP/1.1 %s X\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" % mode).encode())
c.close()
LISTENER
  # transport_case <mode> <want status>: one listener, one run of files/smoke.sh with only master.
  transport_case() {
    local mode="$1" want="$2" pid port="" got start elapsed i
    rm -f "$WORK/listener.port"
    python3 -I "$WORK/listener.py" "$mode" "$WORK/listener.port" 2>"$WORK/listener.err" &
    pid=$!
    for ((i = 0; i < 100; i++)); do
      [[ -s "$WORK/listener.port" ]] && port="$(cat "$WORK/listener.port")" && break
      sleep 0.1
    done
    if [[ -z "$port" ]]; then
      fail "smoke http_status, $mode: the python3 listener did not start: $(head -c 300 "$WORK/listener.err")"
      kill "$pid" 2>/dev/null || true
      return
    fi
    start=$SECONDS
    got="$(env SMOKE_HOST=127.0.0.1 SMOKE_PORT="$port" SMOKE_REALMS= SMOKE_ATTEMPTS=1 SMOKE_PAUSE=0 \
      SMOKE_MAX_TIME="$TRANSPORT_MAX_TIME" bash "$CHART_DIR/files/smoke.sh" 2>&1 | sed -n 's/.*keycloak ready: .* answered \([0-9]*\).*/\1/p' || true)"
    elapsed=$((SECONDS - start))
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    if [[ "$got" != "$want" ]]; then
      fail "smoke http_status, $mode: got '$got', want $want"
    elif ((elapsed > TRANSPORT_MAX_TIME + TRANSPORT_MARGIN)); then
      fail "smoke http_status, $mode: $want after ${elapsed}s, want at most $((TRANSPORT_MAX_TIME + TRANSPORT_MARGIN))s"
    else
      pass "smoke http_status, $mode: $want within ${elapsed}s"
    fi
  }
  transport_case 200 200
  transport_case 404 404
  transport_case empty 000
  transport_case hang 000
  transport_case refused 000
fi

# --- The admin console's route, the NetworkPolicy and the trusted proxies -----------------------
# The hosts, ranges and namespaces below are placeholders (example.invalid, the documentation
# address ranges); an environment's real ones live in its deployed values, not in this chart.
# Every switch off (the values of every environment today): none of their objects or variables.
ADMIN_OBJECTS='select((.kind == "Ingress" and (.metadata.name == "keycloak-admin-refused" or .metadata.name == "keycloak-internal")) or .kind == "NetworkPolicy") | .kind + "/" + .metadata.name'
ADMIN_ENV='select(.kind == "Deployment" or .kind == "Job") | .spec.template.spec.containers[] | .env[] | select(.name == "KC_HOSTNAME_ADMIN" or .name == "KC_PROXY_TRUSTED_ADDRESSES") | .name'
ADMIN_LABEL='select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .spec.template.metadata.labels // {} | keys | .[]'
for file in "$WORK"/{preview,dev,tst,acc}-operator.yaml "$WORK"/deployed-*-operator.yaml; do
  [[ -f "$file" ]] || continue
  label="$(basename "$file" -operator.yaml)"
  found="$(tool yq eval -N "$ADMIN_OBJECTS" "$file" | sed '/^$/d' | tr '\n' ' ')$(tool yq eval -N "$ADMIN_ENV" "$file" | sed '/^$/d' | tr '\n' ' ')$(tool yq eval -N "$ADMIN_LABEL" "$file" | sed '/^$/d' | tr '\n' ' ')"
  if [[ -z "$found" ]]; then
    pass "$label: every admin-route, NetworkPolicy and trusted-proxy switch is off; none of their objects, variables or labels"
  else
    fail "$label: renders $found with every switch off"
  fi
done

# route <render> <class> <host> <path>: the Ingress ingress-nginx sends the request to, as
# <name> <denied|served>, or "none". It picks the longest matching path over all Ingresses of the
# class and host: a Prefix path matches itself and itself plus a slash, an ImplementationSpecific
# path (no regex in this chart) matches as a plain string prefix, an Exact path only itself. An
# Ingress carrying a denylist of 0.0.0.0/0 answers 403: denied.
ROUTES='select(.kind == "Ingress") | .metadata.name as $n
  | ((.metadata.annotations // {})["nginx.ingress.kubernetes.io/denylist-source-range"] // "") as $deny
  | .spec.ingressClassName as $class | .spec.rules[] | .host as $host | .http.paths[]
  | $class + " " + $host + " " + $n + " " + .pathType + " " + .path + " " + (($deny | test("(^|,)0\.0\.0\.0/0(,|$)")) | tostring)'
route() {
  local file="$1" class="$2" host="$3" path="$4" c h n type p deny best="none" len=-1 match
  while read -r c h n type p deny; do
    [[ "$c" == "$class" && "$h" == "$host" ]] || continue
    match=false
    case "$type" in
      Exact) [[ "$path" == "$p" ]] && match=true ;;
      Prefix) [[ "$p" == / || "$path" == "$p" || "$path" == "${p%/}/"* ]] && match=true ;;
      ImplementationSpecific) [[ "$path" == "$p"* ]] && match=true ;;
    esac
    if $match && ((${#p} > len)); then
      len=${#p}
      if [[ "$deny" == true ]]; then best="$n denied"; else best="$n served"; fi
    fi
  done < <(tool yq eval -N "$ROUTES" "$file")
  echo "$best"
}
# expect_route <label> <render> <class> <host> <want> <path>...
expect_route() {
  local label="$1" file="$2" class="$3" host="$4" want="$5" path got
  shift 5
  for path in "$@"; do
    got="$(route "$file" "$class" "$host" "$path")"
    if [[ "$got" == "$want" ]]; then
      pass "$label: $class $host$path -> $got"
    else
      fail "$label: $class $host$path -> $got, want $want"
    fi
  done
}
PUBLIC=id.dev.preview.inlandbase.com
INTERNAL=keycloak-admin.internal.example.invalid
INTERNAL_CLASS=internal-class
VPN_RANGE=192.0.2.0/24
ADMIN_PATHS=(/admin /admin/ /admin/master/console/ /admin/realms/asr-participant/users /admin\;x/realms
  /realms/master /realms/master/ /realms/master/protocol/openid-connect/token
  /realms/master/.well-known/openid-configuration /realms/master\;x/protocol/openid-connect/token)
REALM_PATHS=(/realms/asr-participant/.well-known/openid-configuration /realms/asr-participant/protocol/openid-connect/auth
  /realms/asr-participant/protocol/openid-connect/token /realms/asr-participant/protocol/openid-connect/certs
  /realms/asr-participant/account/ /realms/asr-admin/.well-known/openid-configuration
  /realms/asr-admin/protocol/openid-connect/token /realms/eherkenning-sim/.well-known/openid-configuration
  /resources/abc12/login/bdi/css/login.css /)

# Today's render: the public host serves the admin console and the master realm.
expect_route "dev (onPublicHost default)" "$WORK/dev.yaml" nginx "$PUBLIC" "keycloak served" "${ADMIN_PATHS[@]}"

# The public admin path off, with the internal route on (the render refuses the one without the
# other, below): the public host refuses both paths and keeps serving everything else; an Ingress
# on the internal class and private host serves the admin console, the master realm and the
# resources it loads, to the VPN client pool only.
cat >"$WORK/internal-on.yaml" <<VALUES
adminConsole:
  onPublicHost: false
  internalIngress: true
  internalHost: $INTERNAL
  internalClassName: $INTERNAL_CLASS
  internalSourceRange: $VPN_RANGE
VALUES
EXTRA_VALUES="$WORK/internal-on.yaml" render dev >"$WORK/internal-on-render.yaml"
expect_route "dev, onPublicHost false" "$WORK/internal-on-render.yaml" nginx "$PUBLIC" "keycloak-admin-refused denied" "${ADMIN_PATHS[@]}"
expect_route "dev, onPublicHost false" "$WORK/internal-on-render.yaml" nginx "$PUBLIC" "keycloak served" "${REALM_PATHS[@]}"
# The refusing Ingress sits on the same TLS entry as the public one, so the host's certificate
# does not change for these paths.
tls_of() { tool yq eval-all -o=json -I=0 "[select(.kind == \"Ingress\" and .metadata.name == \"$1\")] | .[0].spec.tls" "$2"; }
if [[ "$(tls_of keycloak-admin-refused "$WORK/internal-on-render.yaml")" == "$(tls_of keycloak "$WORK/internal-on-render.yaml")" ]]; then
  pass "dev, onPublicHost false: the refusing Ingress carries the public Ingress's tls entry"
else
  fail "dev, onPublicHost false: the refusing Ingress's tls differs from the public Ingress's"
fi
expect_route "dev, internal route on" "$WORK/internal-on-render.yaml" "$INTERNAL_CLASS" "$INTERNAL" "keycloak-internal served" \
  "${ADMIN_PATHS[@]}" /resources/abc12/admin/keycloak.v2/ /realms/asr-participant/.well-known/openid-configuration
expect_route "dev, internal route on" "$WORK/internal-on-render.yaml" nginx "$INTERNAL" none /admin/ /realms/master/
expect_route "dev, internal route on" "$WORK/internal-on-render.yaml" "$INTERNAL_CLASS" "$PUBLIC" none /admin/ /realms/asr-participant/
got="$(tool yq eval-all -o=json -I=0 '[select(.kind == "Ingress" and .metadata.name == "keycloak-internal")] | .[0] | [.metadata.annotations["nginx.ingress.kubernetes.io/allowlist-source-range"], .spec.tls]' "$WORK/internal-on-render.yaml")"
if [[ "$got" == "[\"$VPN_RANGE\",[{\"hosts\":[\"$INTERNAL\"]}]]" ]]; then
  pass "dev, internal route on: keycloak-internal admits only $VPN_RANGE and has a tls entry for its host on the controller's default certificate"
else
  fail "dev, internal route on: keycloak-internal allowlist and tls are '$got'"
fi
# The public admin path off without the internal route would leave no host serving the admin
# console and the master realm: the render fails, saying so.
printf 'adminConsole:\n  onPublicHost: false\n' >"$WORK/admin-off.yaml"
if EXTRA_VALUES="$WORK/admin-off.yaml" render dev >/dev/null 2>"$WORK/err"; then
  fail "onPublicHost false without internalIngress rendered instead of failing"
elif grep -q "adminConsole.onPublicHost false needs adminConsole.internalIngress true" "$WORK/err"; then
  pass "onPublicHost false without internalIngress fails the render: no host would serve the admin console"
else
  fail "onPublicHost false without internalIngress failed without saying why: $(cat "$WORK/err")"
fi
# Switched on without a host, a class or a source range, the render fails naming the value.
for missing in internalHost internalClassName internalSourceRange; do
  grep -v "^  $missing:" "$WORK/internal-on.yaml" >"$WORK/internal-missing.yaml"
  if EXTRA_VALUES="$WORK/internal-missing.yaml" render dev >/dev/null 2>"$WORK/err"; then
    fail "internal route on without adminConsole.$missing rendered instead of failing"
  elif grep -q "adminConsole.$missing is required" "$WORK/err"; then
    pass "internal route on without adminConsole.$missing fails the render, naming adminConsole.$missing"
  else
    fail "internal route on without adminConsole.$missing failed without naming it: $(cat "$WORK/err")"
  fi
done

# The admin console's own links use the private host; the tokens' issuer stays the public host.
kc_env_of() { # $1 render, $2 variable -> its value in the keycloak container
  tool yq eval -N "select(.kind == \"Deployment\") | .spec.template.spec.containers[] | select(.name == \"keycloak\") | .env[] | select(.name == \"$2\") | .value" "$1"
}
admin_host="$(kc_env_of "$WORK/internal-on-render.yaml" KC_HOSTNAME_ADMIN)"
public_host="$(kc_env_of "$WORK/internal-on-render.yaml" KC_HOSTNAME)"
if [[ "$admin_host" == "https://$INTERNAL" && "$public_host" == "https://$PUBLIC" && "$public_host" == "$(kc_env_of "$WORK/dev.yaml" KC_HOSTNAME)" ]]; then
  pass "dev, internal route on: KC_HOSTNAME_ADMIN is https://$INTERNAL, KC_HOSTNAME stays https://$PUBLIC"
else
  fail "dev, internal route on: KC_HOSTNAME_ADMIN '$admin_host', KC_HOSTNAME '$public_host'"
fi

# KC_HOSTNAME_ADMIN moves only the console's own URLs: the master realm's login page still posts
# to, and redirects through, KC_HOSTNAME, which refuses /realms/master once onPublicHost is false
# (measured on Keycloak 26.8.2). The master realm's frontendUrl moves them: the master-users Job
# sets it to the internal host when the internal route is on, and leaves it alone otherwise.
job_args() { tool yq eval -N 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .spec.template.spec.containers[0].args[0]' "$1"; }
cat "$WORK/internal-on.yaml" "$RUN_FILE" >"$WORK/internal-on-run.yaml"
EXTRA_VALUES="$WORK/internal-on-run.yaml" render dev >"$WORK/internal-on-operator.yaml"
if grep -qF "kcadm update realms/master -s attributes.frontendUrl=https://$INTERNAL" <(job_args "$WORK/internal-on-operator.yaml"); then
  pass "dev, internal route on: the master-users Job sets the master realm's frontendUrl to https://$INTERNAL"
else
  fail "dev, internal route on: the master-users Job does not set the master realm's frontendUrl to https://$INTERNAL"
fi
if grep -q frontendUrl <(job_args "$WORK/dev-operator.yaml"); then
  fail "dev, internal route off: the master-users Job touches frontendUrl"
else
  pass "dev, internal route off: the master-users Job leaves the master realm's frontendUrl alone"
fi

# The trusted proxies: the value as KC_PROXY_TRUSTED_ADDRESSES; without it, no variable (above).
printf 'proxyTrustedAddresses: "198.51.100.0/24,203.0.113.10"\n' >"$WORK/trusted.yaml"
EXTRA_VALUES="$WORK/trusted.yaml" render dev >"$WORK/trusted-render.yaml"
got="$(kc_env_of "$WORK/trusted-render.yaml" KC_PROXY_TRUSTED_ADDRESSES)"
if [[ "$got" == "198.51.100.0/24,203.0.113.10" && "$(kc_env_of "$WORK/trusted-render.yaml" KC_PROXY_HEADERS)" == xforwarded ]]; then
  pass "proxyTrustedAddresses renders KC_PROXY_TRUSTED_ADDRESSES '$got' next to KC_PROXY_HEADERS"
else
  fail "proxyTrustedAddresses: KC_PROXY_TRUSTED_ADDRESSES is '$got'"
fi

# The NetworkPolicy: HTTP from exactly the decided peers and the chart's own two Jobs; the cache
# cluster's ports from exactly the Keycloak processes that join it; the management port from no
# pod. Every peer is checked against the render that creates it. One line per peer and rule:
# <ports> <namespace or (own)> <pod labels>.
POLICY_PEERS='select(.kind == "NetworkPolicy" and .metadata.name == "keycloak") | .spec.ingress[]
  | (.ports | map(.protocol + "/" + (.port | tostring)) | join(",")) as $ports | .from[]
  | $ports + " " + ((.namespaceSelector.matchLabels["kubernetes.io/metadata.name"]) // "(own)") + " " + (.podSelector.matchLabels | to_entries | map(.key + "=" + .value) | join(","))'
for env in dev tst acc preview; do
  asr_ns="$(tool yq eval -N '.namespace' "$CHART_DIR/../bdi-asr/ci/$env-values.yaml")"
  kc_ns="$(tool yq eval -N '.namespace' "$CHART_DIR/ci/$env-values.yaml")"
  printf 'networkPolicy:\n  enabled: true\n  asrNamespace: %s\n  ingressNamespaces: [ingress-nginx, ingress-internal]\nsmoke:\n  enabled: true\n' "$asr_ns" >"$WORK/policy-$env.yaml"
  cat "$WORK/policy-$env.yaml" "$RUN_FILE" >"$WORK/policy-$env-run.yaml"
  EXTRA_VALUES="$WORK/policy-$env-run.yaml" render "$env" >"$WORK/policy-$env-render.yaml"
  http=TCP/8080 cluster=TCP/7800,TCP/57800
  want="$(printf '%s\n' \
    "$http ingress-nginx app.kubernetes.io/name=ingress-nginx,app.kubernetes.io/component=controller" \
    "$http ingress-internal app.kubernetes.io/name=ingress-nginx,app.kubernetes.io/component=controller" \
    "$http $asr_ns app.kubernetes.io/name=ctn-asr-api" "$http $asr_ns app.kubernetes.io/name=asr-frontend" \
    "$http $asr_ns app.kubernetes.io/name=asr-admin-portal" \
    "$http (own) app.kubernetes.io/name=keycloak-smoke" "$http (own) app.kubernetes.io/name=keycloak-master-users" \
    "$cluster (own) app.kubernetes.io/name=keycloak" "$cluster (own) app.kubernetes.io/name=keycloak-master-users" \
    "$cluster (own) app.kubernetes.io/name=keycloak-admin-mint" | sort)"
  got="$(tool yq eval -N "$POLICY_PEERS" "$WORK/policy-$env-render.yaml" | sed '/^$/d' | sort)"
  if [[ "$got" == "$want" ]]; then
    pass "$env, NetworkPolicy on: 8080 admits exactly the ingress controllers, $asr_ns's backend and both BFFs, and the chart's two Jobs; 7800 and 57800 exactly Keycloak, the master-users Job and release.sh's admin pod"
  else
    fail "$env, NetworkPolicy on: admitted peers differ: $(diff <(echo "$want") <(echo "$got") | tr '\n' ' ')"
  fi
  got="$(tool yq eval-all -o=json -I=0 '[select(.kind == "NetworkPolicy")] | .[0] | [.metadata.namespace, .spec.policyTypes, .spec.podSelector, [.spec.ingress[].ports[].port]]' "$WORK/policy-$env-render.yaml")"
  if [[ "$got" == "[\"$kc_ns\",[\"Ingress\"],{\"matchLabels\":{\"app.kubernetes.io/name\":\"keycloak\"}},[8080,7800,57800]]" ]]; then
    pass "$env, NetworkPolicy on: in $kc_ns it selects the keycloak pods and admits TCP 8080, 7800 and 57800 only, so no pod reaches the management port 9000"
  else
    fail "$env, NetworkPolicy on: namespace, policyTypes, podSelector and ports are $got"
  fi
  # The ASR peers: each a Deployment of bdi-asr's render for this environment, in the namespace
  # the policy names, whose pods carry the label the policy selects.
  tool helm template asr "$CHART_DIR/../bdi-asr" -f "$CHART_DIR/../bdi-asr/ci/$env-values.yaml" >"$WORK/asr-$env.yaml"
  for name in ctn-asr-api asr-frontend asr-admin-portal; do
    where="$(tool yq eval -N "select(.kind == \"Deployment\" and .metadata.namespace == \"$asr_ns\" and .spec.template.metadata.labels[\"app.kubernetes.io/name\"] == \"$name\") | .kind + \"/\" + .metadata.name" "$WORK/asr-$env.yaml")"
    if [[ -n "$where" ]]; then
      pass "$env, NetworkPolicy peer $asr_ns/$name: bdi-asr's ci/$env-values.yaml render has $where in $asr_ns with that pod label"
    else
      fail "$env, NetworkPolicy peer $asr_ns/$name: no Deployment of bdi-asr's render in $asr_ns has that pod label"
    fi
  done
  # The chart's own Jobs: the pods carry the label the policy admits (preview renders no
  # master-users Job).
  for job in keycloak-smoke keycloak-master-users; do
    file="$WORK/policy-$env-render.yaml"
    kind="$(tool yq eval -N "select(.kind == \"Job\" and .metadata.name == \"$job\") | .kind" "$file")"
    if [[ -z "$kind" ]]; then
      echo "N/A   $env, NetworkPolicy peer $job: no such Job in this render"
      continue
    fi
    got="$(tool yq eval -N "select(.kind == \"Job\" and .metadata.name == \"$job\") | .metadata.namespace + \" \" + .spec.template.metadata.labels[\"app.kubernetes.io/name\"]" "$file")"
    if [[ "$got" == "$kc_ns $job" ]]; then
      pass "$env, NetworkPolicy peer $job: the Job's pods in $kc_ns carry app.kubernetes.io/name=$job"
    else
      fail "$env, NetworkPolicy peer $job: the Job's pods carry '$got', want '$kc_ns $job'"
    fi
  done
done
# The chart's default controller namespace is the upstream ingress-nginx one; an environment adds
# its internal controller's namespace in its own values.
printf 'networkPolicy:\n  enabled: true\n  asrNamespace: asr-ns\n' >"$WORK/policy-default.yaml"
EXTRA_VALUES="$WORK/policy-default.yaml" render dev >"$WORK/policy-default-render.yaml"
got="$(tool yq eval -N "$POLICY_PEERS" "$WORK/policy-default-render.yaml" | grep 'component=controller' | sort | tr '\n' ' ')"
if [[ "$got" == "TCP/8080 ingress-nginx app.kubernetes.io/name=ingress-nginx,app.kubernetes.io/component=controller " ]]; then
  pass "NetworkPolicy on with the default ingressNamespaces: 8080 admits the controller in ingress-nginx only"
else
  fail "NetworkPolicy on with the default ingressNamespaces: the controller peers are '$got'"
fi
printf 'networkPolicy:\n  enabled: true\n' >"$WORK/policy-no-namespace.yaml"
if EXTRA_VALUES="$WORK/policy-no-namespace.yaml" render dev >/dev/null 2>"$WORK/err"; then
  fail "NetworkPolicy on without networkPolicy.asrNamespace rendered instead of failing"
elif grep -q 'networkPolicy.asrNamespace is required' "$WORK/err"; then
  pass "NetworkPolicy on without networkPolicy.asrNamespace fails the render, naming it"
else
  fail "NetworkPolicy on without networkPolicy.asrNamespace failed without naming it: $(cat "$WORK/err")"
fi

# With exposure gateway the public routes are HTTPRoutes and no ingress-nginx controller carries
# the traffic: the refusing Ingress would refuse nothing, and the policy would shut the Gateway
# out. Both fail the render instead of rendering something that only looks safe.
printf 'exposure: gateway\ncertificate:\n  enabled: false\n' >"$WORK/gateway.yaml"
cat "$WORK/gateway.yaml" "$WORK/internal-on.yaml" >"$WORK/gateway-admin-off.yaml"
cat "$WORK/gateway.yaml" "$WORK/policy-default.yaml" >"$WORK/gateway-policy.yaml"
for case in "gateway-admin-off:adminConsole.onPublicHost false is not supported with exposure gateway" \
  "gateway-policy:networkPolicy.enabled is not supported with exposure gateway"; do
  file="${case%%:*}" want="${case#*:}"
  if EXTRA_VALUES="$WORK/$file.yaml" render dev >/dev/null 2>"$WORK/err"; then
    fail "$file: rendered instead of failing"
  elif grep -qF "$want" "$WORK/err"; then
    pass "$file: fails the render: $want"
  else
    fail "$file: failed without saying '$want': $(cat "$WORK/err")"
  fi
done

# Everything on at once still passes the per-container checks every render gets.
cat "$WORK/internal-on.yaml" "$WORK/trusted.yaml" "$WORK/policy-dev.yaml" "$RUN_FILE" >"$WORK/all-on.yaml"
EXTRA_VALUES="$WORK/all-on.yaml" render dev >"$WORK/all-on-render.yaml"
check_pull_policy "dev, every switch on" "$WORK/all-on-render.yaml"
check_security_context "dev, every switch on" "$WORK/all-on-render.yaml"
check_readonly_writes "dev, every switch on" "$WORK/all-on-render.yaml"

check_root_container keycloak

# The Argo CD Applications, rendered the way Argo CD renders them (charts/render-argo-app.sh, which
# runs the helm and yq on PATH): none holds the Job or a hook. Dev, tst and acc still render the
# ExternalSecret the Job mounts, which the operator step relies on.
APPS_DIR="$CLUSTER/apps"
for app in keycloak keycloak-dev keycloak-tst keycloak-acc; do
  "$CHART_DIR/../render-argo-app.sh" "$APPS_DIR/$app.yaml" >"$WORK/app-$app.yaml"
  check_no_job "Application $app" "$WORK/app-$app.yaml"
  [[ "$app" == keycloak ]] || check_master_users_secret "Application $app" "$WORK/app-$app.yaml"
done
# Trailing arguments reach helm template: the run file adds the Job to the dev Application render.
"$CHART_DIR/../render-argo-app.sh" "$APPS_DIR/keycloak-dev.yaml" -f "$RUN_FILE" >"$WORK/app-keycloak-dev-run.yaml"
if [[ "$(tool yq eval -N 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .kind' "$WORK/app-keycloak-dev-run.yaml")" == Job ]]; then
  pass "render-argo-app.sh passes trailing helm arguments: the run file adds the Job to the dev Application render"
else
  fail "render-argo-app.sh did not add the Job when given -f master-users-run.yaml"
fi

# A digest replaces the tag on the Deployment and on the master-users Job alike.
digest=dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd
tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$RUN_FILE" --set "image.digest=$digest" >"$WORK/digest.yaml"
want="$(tool yq eval -N '.image.repository' "$CHART_DIR/values.yaml")@sha256:$digest"
want_lines="$want IfNotPresent"$'\n'"$want IfNotPresent"
if [[ "$(tool yq eval -N "$CONTAINERS" "$WORK/digest.yaml")" == "$want_lines" ]]; then
  pass "dev+digest: the Deployment and the master-users Job both run $want with IfNotPresent"
else
  fail "dev+digest: Deployment and Job do not both run $want with IfNotPresent"
fi
check_pull_policy "dev+digest" "$WORK/digest.yaml"

# A sha256:-prefixed digest renders the same reference; a malformed one fails the render.
tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$RUN_FILE" --set "image.digest=sha256:$digest" >"$WORK/digest-prefixed.yaml"
if cmp -s "$WORK/digest.yaml" "$WORK/digest-prefixed.yaml"; then
  pass "a sha256:-prefixed digest renders the same manifests as the bare one"
else
  fail "a sha256:-prefixed digest renders differently from the bare one"
fi
if tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$RUN_FILE" --set "image.digest=abc" >/dev/null 2>&1; then
  fail "a malformed image.digest rendered instead of failing"
else
  pass "a malformed image.digest fails the render"
fi

# The patterns are split so this file does not match its own search.
realm_json='realms''/.*\.json'
if [[ -z "$(grep -rn "$realm_json" "$CHART_DIR")" ]]; then
  pass "no realm JSON inside the chart"
else
  fail "realm JSON referenced inside the chart"
fi
if [[ -z "$(find "$CHART_DIR" -name '*.json')" ]]; then
  pass "no .json file in the chart"
else
  fail "a .json file is in the chart"
fi

if grep -q 'eherkenning-sim-realm.json' "$WORK/dev.yaml" && ! grep -q 'eherkenning-sim-realm.json' "$WORK/acc.yaml"; then
  pass "acc renders no eherkenning-sim realm (dev renders it)"
else
  fail "eherkenning-sim realm: expected present in dev and absent in acc"
fi

operator='apiVersion: k8s''.keycloak.org/'
if [[ -z "$(grep -rn "$operator" "$CHART_DIR")" ]] && ! grep -q "$operator" "$WORK"/*.yaml; then
  pass "no Keycloak Operator custom resource"
else
  fail "a Keycloak Operator custom resource is present"
fi

checksum() { # stdin: render
  tool yq eval 'select(.kind == "Deployment") | .spec.template.metadata.annotations."checksum/realms"' -
}
mkdir "$WORK/realms-changed"
cp -R "$CLUSTER/keycloak/realms/." "$WORK/realms-changed/"
printf ' ' >>"$WORK/realms-changed/asr-admin-realm.json"
before="$(checksum <"$WORK/preview.yaml")"
after="$(render preview "$WORK/realms-changed" | checksum)"
again="$(render preview | checksum)"
echo "      checksum/realms: unchanged realms $before, edited realm file $after"
if [[ -n "$before" && "$before" != "$after" && "$before" == "$again" ]]; then
  pass "a realm file change alone changes the pod template checksum; the same files give the same checksum"
else
  fail "checksum annotation does not track realm file content"
fi

# The checksum hashes the realm data only: a chart version change, which moves the helm.sh/chart
# label on every object including the realms ConfigMap, must not roll the pod.
mkdir "$WORK/chart-version"
cp -R "$CHART_DIR/." "$WORK/chart-version/"
sed 's/^version: .*/version: 9.9.9-render-test/' "$CHART_DIR/Chart.yaml" >"$WORK/chart-version/Chart.yaml"
versioned="$(CHART_DIR="$WORK/chart-version" render preview)"
if grep -q 'helm.sh/chart: "bdi-keycloak-9.9.9-render-test"' <<<"$versioned" \
  && [[ "$(checksum <<<"$versioned")" == "$before" ]]; then
  pass "a chart version change alone moves the helm.sh/chart label but not the pod template checksum"
else
  fail "a chart version change alone changes the pod template checksum ($before -> $(checksum <<<"$versioned"))"
fi

# Adding or removing a realm file changes the checksum.
mkdir "$WORK/realms-added" "$WORK/realms-removed"
cp -R "$CLUSTER/keycloak/realms/." "$WORK/realms-added/"
cp "$WORK/realms-added/asr-admin-realm.json" "$WORK/realms-added/render-test-realm.json"
cp -R "$CLUSTER/keycloak/realms/." "$WORK/realms-removed/"
rm "$WORK/realms-removed/eherkenning-sim-realm.json"
added="$(render preview "$WORK/realms-added" | checksum)"
removed="$(render preview "$WORK/realms-removed" | checksum)"
if [[ -n "$added" && -n "$removed" && "$added" != "$before" && "$removed" != "$before" && "$added" != "$removed" ]]; then
  pass "adding or removing a realm file changes the pod template checksum"
else
  fail "checksum annotation does not track the set of realm files (unchanged $before, added $added, removed $removed)"
fi

acc_secret="$(tool yq eval 'select(.kind == "ExternalSecret" and .metadata.name == "keycloak-admin-realm-users")
  | .spec.data[] | .secretKey + " " + .remoteRef.key' - <"$WORK/acc.yaml")"
acc_env="$(tool yq eval 'select(.kind == "Deployment") | .spec.template.spec.containers[]
  | select(.name == "keycloak") | .env[] | select(.name == "ASR_ADMIN_ANNEKE_PASSWORD")
  | .valueFrom.secretKeyRef.name + "/" + .valueFrom.secretKeyRef.key' - <"$WORK/acc.yaml")"
if [[ "$acc_secret" == "anneke-password acc-kc-anneke-password" && "$acc_env" == "keycloak-admin-realm-users/anneke-password" ]]; then
  pass "acc renders the admin-realm password ExternalSecret and the container env that reads it"
else
  fail "acc admin-realm password: ExternalSecret '$acc_secret', env '$acc_env'"
fi

broker_secret="$(tool yq eval 'select(.kind == "ExternalSecret" and .metadata.name == "keycloak-eherkenning-brokers")
  | .spec.data[] | .secretKey + " " + .remoteRef.key' - <"$WORK/acc.yaml")"
broker_env="$(tool yq eval 'select(.kind == "Deployment") | .spec.template.spec.containers[]
  | select(.name == "keycloak") | .env[] | select(.name == "EHERKENNING_SIM_EXTERNAL_CLIENT_SECRET")
  | .valueFrom.secretKeyRef.name + "/" + .valueFrom.secretKeyRef.key' - <"$WORK/acc.yaml")"
if [[ "$broker_secret" == "eherkenningsim-external-client-secret acc-kc-eherkenningsim-external-client-secret" \
  && "$broker_env" == "keycloak-eherkenning-brokers/eherkenningsim-external-client-secret" ]]; then
  pass "acc renders the eHerkenning broker client-secret ExternalSecret and the container env that reads it"
else
  fail "acc eHerkenning broker client secret: ExternalSecret '$broker_secret', env '$broker_env'"
fi

# logLevel: KC_LOG_LEVEL is the first env entry, ahead of extraEnv, exactly once; empty renders none.
KC_ENV_NAMES='select(.kind == "Deployment") | .spec.template.spec.containers[] | select(.name == "keycloak") | .env[].name'
KC_LOG_LEVEL='select(.kind == "Deployment") | .spec.template.spec.containers[] | select(.name == "keycloak") | .env[] | select(.name == "KC_LOG_LEVEL") | .value'
level="info,org.keycloak.broker:debug"
printf 'logLevel: "%s"\n' "$level" >"$WORK/log-level-values.yaml"
tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/acc-values.yaml" -f "$WORK/log-level-values.yaml" >"$WORK/log-level.yaml"
names="$(tool yq eval -N "$KC_ENV_NAMES" - <"$WORK/log-level.yaml")"
got="$(tool yq eval -N "$KC_LOG_LEVEL" - <"$WORK/log-level.yaml")"
if [[ "$got" == "$level" && "$(head -n 2 <<<"$names" | tr '\n' ' ')" == "KC_LOG_LEVEL ASR_ADMIN_ANNEKE_PASSWORD " && "$(grep -cx KC_LOG_LEVEL <<<"$names")" == 1 ]]; then
  pass "logLevel renders KC_LOG_LEVEL '$level' once, as the first env entry, ahead of extraEnv"
else
  fail "logLevel '$level': KC_LOG_LEVEL '$got', env order: $(head -n 3 <<<"$names" | tr '\n' ' ')"
fi
if [[ -z "$(tool yq eval -N "$KC_LOG_LEVEL" - <"$WORK/preview.yaml")" ]]; then
  pass "preview (logLevel empty) renders no KC_LOG_LEVEL"
else
  fail "preview leaves logLevel empty, yet renders KC_LOG_LEVEL"
fi

# An extraEnv entry that reuses a name the chart sets fails the render, and the error names the
# variable and the container. KC_LOG_LEVEL is the chart's only while logLevel is set (dev sets it).
for name in KC_DB_URL KC_LOG_LEVEL; do
  if tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
    --set "extraEnv[0].name=$name" --set "extraEnv[0].value=collision" >/dev/null 2>"$WORK/err"; then
    fail "extraEnv $name rendered instead of failing on the chart's own entry in keycloak"
  elif grep -q "$name" "$WORK/err" && grep -q 'container keycloak' "$WORK/err"; then
    pass "extraEnv $name fails the render, naming the variable and the keycloak container"
  else
    fail "extraEnv $name fails the render without naming the variable and the keycloak container: $(cat "$WORK/err")"
  fi
done

# Two extraEnv entries with the same name fail the render the same way.
if tool helm template keycloak "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
  --set "extraEnv[0].name=RENDER_TEST_TWICE" --set "extraEnv[0].value=one" \
  --set "extraEnv[1].name=RENDER_TEST_TWICE" --set "extraEnv[1].value=two" >/dev/null 2>"$WORK/err"; then
  fail "extraEnv RENDER_TEST_TWICE twice rendered instead of failing in keycloak"
elif grep -q RENDER_TEST_TWICE "$WORK/err" && grep -q 'container keycloak' "$WORK/err"; then
  pass "extraEnv RENDER_TEST_TWICE twice fails the render, naming the variable and the keycloak container"
else
  fail "extraEnv RENDER_TEST_TWICE twice fails the render without naming the variable and the keycloak container: $(cat "$WORK/err")"
fi

# The Gateway API exposure renders the Ingress route as an HTTPRoute.
for env in dev acc; do
  check_gateway_exposure keycloak "$CHART_DIR/ci/$env-values.yaml"
done

# The sender: mailFrom ("Display Name <address>") renders as the two variables the realms' smtpServer
# placeholders read, by default and when an environment sets its own.
kc_env() { # stdin: render; $1: variable name
  tool yq eval "select(.kind == \"Deployment\") | .spec.template.spec.containers[] | select(.name == \"keycloak\")
    | .env[] | select(.name == \"$1\") | .value" -
}
check_mail_from() { # $1: label; $2: render file; $3: expected address; $4: expected name
  local address name
  address="$(kc_env ASR_MAIL_FROM_ADDRESS <"$2")"
  name="$(kc_env ASR_MAIL_FROM_NAME <"$2")"
  if [[ "$address" == "$3" && "$name" == "$4" ]]; then
    pass "$1: sender renders as '$name' <$address>"
  else
    fail "$1: sender renders as '$name' <$address>, expected '$4' <$3>"
  fi
}
check_mail_from "preview" "$WORK/preview-operator.yaml" "noreply@inlandbase.com" "Connected Trade Network"
printf 'mailFrom: "Example Mail <sender@example.org>"\n' >"$WORK/mail-from-values.yaml"
EXTRA_VALUES="$WORK/mail-from-values.yaml" render preview >"$WORK/mail-from.yaml"
check_mail_from "mailFrom override" "$WORK/mail-from.yaml" "sender@example.org" "Example Mail"
printf 'mailFrom: "CTN @ Inland <sender@example.org>"\n' >"$WORK/mail-from-at-values.yaml"
EXTRA_VALUES="$WORK/mail-from-at-values.yaml" render preview >"$WORK/mail-from-at.yaml"
check_mail_from "an '@' in the display name" "$WORK/mail-from-at.yaml" "sender@example.org" "CTN @ Inland"
printf 'mailFrom: "sender@example.org"\n' >"$WORK/mail-from-bare.yaml"
if EXTRA_VALUES="$WORK/mail-from-bare.yaml" render preview >/dev/null 2>"$WORK/err"; then
  fail "a bare mailFrom address renders; it would show the address as Keycloak's display name"
elif grep -q 'mailFrom must be' "$WORK/err"; then
  pass "a bare mailFrom address fails the render, naming the required form"
else
  fail "a bare mailFrom address fails the render without naming the required form: $(cat "$WORK/err")"
fi

# The chart carries no environment-specific names; those arrive as values.
env_specific='adminRealm''Users|anne''ke'
if [[ -z "$(grep -rniE "$env_specific" "$CHART_DIR/templates" "$CHART_DIR/values.yaml")" ]]; then
  pass "no environment-specific name in templates/ or values.yaml"
else
  fail "an environment-specific name is in templates/ or values.yaml"
fi
# Nor an environment's internal host, controller, address range or namespace: their values
# default to empty, and no address but the refusing Ingress's 0.0.0.0/0 (and ::/0) is written
# into templates/ or values.yaml.
got="$(tool yq eval -o=json -I=0 '[.adminConsole.internalHost, .adminConsole.internalClassName, .adminConsole.internalSourceRange, .proxyTrustedAddresses, .networkPolicy.asrNamespace]' "$CHART_DIR/values.yaml")"
if [[ "$got" == '["","","","",""]' ]]; then
  pass "internalHost, internalClassName, internalSourceRange, proxyTrustedAddresses and asrNamespace default to empty"
else
  fail "the admin route, trusted-proxy and NetworkPolicy defaults are $got, want all empty"
fi
addresses="$(grep -rnoE '[0-9]{1,3}(\.[0-9]{1,3}){3}(/[0-9]{1,2})?' "$CHART_DIR/templates" "$CHART_DIR/values.yaml" | grep -v ':0\.0\.0\.0/0$' || true)"
if [[ -z "$addresses" ]]; then
  pass "templates/ and values.yaml hold no IP address or CIDR but 0.0.0.0/0"
else
  fail "templates/ or values.yaml hold an address: $(tr '\n' ' ' <<<"$addresses")"
fi

# The chart version is the keycloak unit's version (TDR-INLANDBASE-0087), which the image tag carries after
# the upstream version: <upstream>-<unit>. The unit version must also satisfy the range bdi-asr's
# Chart.yaml declares in requires.keycloak, or the chart pair this tree ships is incompatible.
version="$(tool yq eval -N '.version // ""' "$CHART_DIR/Chart.yaml")"
tag="$(tool yq eval -N '.image.tag // ""' "$CHART_DIR/values.yaml")"
unit="${tag#*-}"
if [[ "$tag" == *-* && "$unit" == "$version" ]]; then
  pass "Chart.yaml version '$version' is the unit part of image.tag '$tag'"
else
  fail "Chart.yaml version '$version' is not the unit part of image.tag '$tag' (<upstream>-<unit>)"
fi
check_semver_cmp
range="$(tool yq eval -N '.annotations."requires.keycloak" // ""' "$CHART_DIR/../bdi-asr/Chart.yaml")"
if semver_satisfies "$version" "$range"; then
  pass "Chart.yaml version '$version' satisfies bdi-asr's requires.keycloak '$range'"
else
  fail "Chart.yaml version '$version' does not satisfy bdi-asr's requires.keycloak '$range'"
fi

exit "$FAILED"
