#!/usr/bin/env bash
# Render tests for the bdi-asr chart. Offline; touches no cluster. Needs helm, kubectl and yq
# (mikefarah v4) from PATH or, failing that, Docker; it runs from any directory.
#
#   charts/bdi-asr/test-render.sh
#
# helm lint, then for every ci/*-values.yaml:
#   - exactly one Job carries a helm.sh/hook containing pre-install and pre-upgrade;
#   - that Job's image equals the ctn-asr-api container's, and it reads ctn-asr-db-migration;
#   - every container of every Deployment and Job is IfNotPresent when its image is a digest
#     reference (repo@sha256:...) and Always when it is a tag reference;
#   - the ctn-asr-api Deployment has no initContainers and never mentions ctn-asr-db-migration;
#   - the ExternalSecret behind ctn-asr-db-migration is a pre-install,pre-upgrade hook with a
#     lower helm.sh/hook-weight than the Job, so it exists no later than the Job, and its
#     creationPolicy is Orphan, so recreating the hook never garbage-collects the Secret;
#   - every container of every Deployment and Job runs non-root with a read-only root
#     filesystem, allowPrivilegeEscalation false, capabilities.drop [ALL] and the
#     RuntimeDefault seccomp profile, and mounts an emptyDir at /tmp;
#   - the Job has a memory request, a memory limit and JAVA_MAX_MEM_RATIO;
#   - the Job's env (names, values, secret names and keys) equals that of the Kustomize
#     render's liquibase-update initContainer in ctn-asr-api, up to the entries listed in
#     migration-env-expected-differences.yaml; so the migration contexts are whatever
#     Kustomize sets, and acc's never contain dev;
#   - the Job sets QUARKUS_INIT_AND_EXIT and QUARKUS_LIQUIBASE_MIGRATE_AT_START to true, so it
#     migrates and then exits;
#   - the eHerkenning env (ASR_CONTRACT_ENV) is what asr-env-contract.sh requires: the dev key
#     on preview, dev and tst, EHERKENNING_TOKEN_TRUST_OWN_REALM=true on acc;
#   - the asr-admin-portal Ingress's proxy-body-size is above 5 MiB;
# once more with a scratch values file that sets a digest for all three images:
#   - the same checks, plus the Job and the ctn-asr-api container run exactly
#     <repo>@sha256:<digest>;
#   - a sha256:-prefixed digest renders the same manifests as the bare one;
#   - a malformed digest fails the render;
# the published chart's empty image defaults (stamp-charts.sh --clear-images):
#   - an empty images.<key>, an empty imageTag, and no image at all each fail the render, naming
#     the value to set;
#   - an empty imageTag renders when every image has its own tag, or its own digest;
# once more per image with only its imageTags entry set over dev:
#   - that image's containers run <repo>:<tag> with Always (for api, the ctn-asr-api container
#     and the Job alike), and every other container's image and pull policy are dev's;
#   - with imageTags.api and a digest both set, the Job and ctn-asr-api run the digest;
# once more with a scratch values file that overrides the certificate secret names and sets one
# entry in each of extraEnv, adminPortal.extraEnv, participantPortal.extraEnv and extraExternalSecrets:
#   - each Ingress's tls secretName and each Certificate's secretName equal the override, so no
#     template hard-codes a secret name;
#   - each entry reaches its own container's env (ctn-asr-api, asr-admin-portal, asr-frontend)
#     with its value, as the last entry, no env name appears twice there, and no other container
#     carries it;
#   - the extra ExternalSecret creates the Secret of its name from the Key Vault key
#     <keyVaultPrefix>-<vaultKeySuffix>;
# for every deployed values file ctn-deploy/envs/<env>/asr.values.yaml, which takes over what
# the Kustomize overlay envs/<env>/asr deployed:
#   - ctn-asr-api's selector equals the overlay's, its Service selects the same, and its pods
#     carry every selector label (a Deployment selector cannot change in place);
#   - no Job: ctn-asr-api has exactly the liquibase-update init container, on the ctn-asr-api
#     image, whose env, resources, securityContext and volumeMounts equal the overlay's;
#   - the ctn-asr-db-migration ExternalSecret's annotations and spec equal the overlay's (no
#     hook, its creationPolicy unchanged), so the switch neither deletes nor re-owns its Secret;
#   - the pull-policy and securityContext checks, and every bdi/* container by digest;
# an entry in extraEnv, adminPortal.extraEnv or participantPortal.extraEnv that reuses a name the
# chart sets for that container fails the render, naming the variable and the container;
# the routes with exposure gateway over ci/dev-values.yaml and ci/acc-values.yaml equal the
# Ingress routes (check_gateway_exposure in charts/test-render-lib.sh);
# a migrations.mode other than job or initContainer fails the render;
# an empty migrations.contexts renders no QUARKUS_LIQUIBASE_CONTEXTS, in either mode;
# and across the chart:
#   - Chart.yaml's requires.keycloak is a '>=X.Y.Z[-pre] <N[.M[.P[-pre]]]' range over the keycloak
#     unit's SemVer, and a lower bound of major 26 or more (upstream Keycloak's version), or one
#     not below the upper bound, fails;
#   - no file under charts/ names a separate migrations Job (asr, a hyphen, migrations).
set -euo pipefail

CHART_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$CHART_DIR/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# Every container mounts an emptyDir at /tmp: the read-only root leaves nothing else to write to,
# and without it the image fails at start ('/tmp/vertx-cache: Read-only file system').
EMPTYDIR_MOUNTS=(/tmp)
# shellcheck source=charts/test-render-lib.sh
. "$CHART_DIR/../test-render-lib.sh"
# shellcheck source=charts/test-smoke-lib.sh
. "$CHART_DIR/../test-smoke-lib.sh"

# The expression is interpolated, not passed as an environment variable: the Docker
# fallback does not forward the caller's environment. -N drops the document separators;
# empty lines and the null of an absent key are dropped, so absent reads as empty.
q() { # $1: file; $2: yq expression
  tool yq eval -N "$2" "$1" | sed '/^$/d;/^null$/d'
}

# The ASR env contract, sourced from the one file check-envs.sh and check-charts.sh source.
# shellcheck source=../../infrastructure/azure-cluster/envs/asr-env-contract.sh
source "$ROOT/infrastructure/azure-cluster/envs/asr-env-contract.sh"
[[ ${#ASR_CONTRACT_ENV[@]} -gt 0 ]] || { echo "FAIL  no ASR_CONTRACT_ENV in asr-env-contract.sh"; exit 1; }
API_CONTAINER='select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.spec.containers[] | select(.name == "ctn-asr-api")'
JOB='select(.kind == "Job" and (.metadata.annotations."helm.sh/hook" | test("pre-install")) and (.metadata.annotations."helm.sh/hook" | test("pre-upgrade")))'
JOB_ENV='.spec.template.spec.containers[0].env[]'
INIT_ENV='select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.spec.initContainers[] | select(.name == "liquibase-update") | .env[]'
# One line per env entry: NAME=value, or NAME=secret <secret name>/<key> optional=<bool> (absent
# reads as false); any other valueFrom renders whole as one-line JSON with sorted keys, so the
# sort before the diff cannot mix two entries' lines and two differing sources never compare equal.
ENTRY='.name + "=" + (.value // (.valueFrom.secretKeyRef | select(. != null) | "secret " + .name + "/" + .key + " optional=" + ((.optional // false) | tostring)) // ("unsupported valueFrom " + (.valueFrom | sort_keys(..) | to_json(0))))'
DIFFS="$CHART_DIR/migration-env-expected-differences.yaml"
PROPERTIES="$ROOT/asr-service/src/main/resources/application.properties"
ES='select(.kind == "ExternalSecret" and .metadata.name == "ctn-asr-db-migration")'

# check_migration_env <env> <render file>: the Job's env against the Kustomize render's
# liquibase-update initContainer env, as sorted entries.
check_migration_env() {
  local env="$1" file="$2" dir expected actual name prop line diff
  local base="${env%%+*}" # "dev+digest" is dev's fixture with a digest layered over it
  if [[ "$base" == preview ]]; then
    dir="$ROOT/infrastructure/azure-cluster/asr"
  else
    dir="$ROOT/infrastructure/azure-cluster/envs/$base/asr"
  fi
  if [[ ! -d "$dir" ]]; then
    fail "$env: no Kustomize directory $dir to derive the migration env from"
    return
  fi
  if ! tool kubectl kustomize "$dir" >"$WORK/$env.kustomize.yaml"; then
    fail "$env: kubectl kustomize $dir failed, so the migration env cannot be compared"
    return
  fi
  expected="$(q "$WORK/$env.kustomize.yaml" "$INIT_ENV | $ENTRY")"
  if [[ -z "$expected" ]]; then
    fail "$env: the Kustomize render has no liquibase-update initContainer env"
    return
  fi
  for name in $(q "$DIFFS" '.imageDefaults[].name'); do
    if ! grep -q "^$name=" <<<"$expected"; then
      prop="$(q "$DIFFS" ".imageDefaults[] | select(.name == \"$name\") | .property")"
      # The image runs the prod profile, so a %prod.<prop> line wins over the bare <prop>,
      # even when its value is empty: the line's presence decides, not its value.
      line="$(grep -m1 "^%prod\.${prop//./\\.}=" "$PROPERTIES" || grep -m1 "^${prop//./\\.}=" "$PROPERTIES" || true)"
      [[ -n "$line" ]] || { fail "$env: no $prop in application.properties for the image default of $name"; return; }
      expected+=$'\n'"$name=${line#*=}"
    fi
  done
  actual="$(q "$file" "$JOB | $JOB_ENV | $ENTRY")"
  for name in $(q "$DIFFS" '.jobOnly[].name'); do
    actual="$(grep -v "^$name=" <<<"$actual" || true)"
  done
  diff="$(diff <(sort <<<"$expected") <(sort <<<"$actual") || true)"
  if [[ -z "$diff" ]]; then
    pass "$env: the Job's env equals the Kustomize liquibase-update env"
  else
    fail "$env: the Job's env differs from the Kustomize liquibase-update env (< Kustomize, > Job):
$diff"
  fi
}

# check_render <env> <render file>
check_render() {
  local env="$1" file="$2" hooked key got gap n api_image job_image contexts weight_es weight_job size hook_es policy_es mem_request mem_limit mem_ratio

  n="$(q "$file" "select(.kind == \"Job\") | .metadata.name" | grep -c . || true)"
  hooked="$(q "$file" "$JOB | .metadata.name" | grep -c . || true)"
  if [[ "$n" == 1 && "$hooked" == 1 ]]; then
    pass "$env: exactly one Job, a pre-install and pre-upgrade hook"
  else
    fail "$env: want exactly one pre-install,pre-upgrade hook Job; found $n Jobs, $hooked such hooks"
  fi

  api_image="$(q "$file" "$API_CONTAINER | .image")"
  job_image="$(q "$file" "$JOB | .spec.template.spec.containers[0].image")"
  if [[ -n "$api_image" && "$api_image" == "$job_image" ]]; then
    pass "$env: the Job runs the ctn-asr-api image ($api_image)"
  else
    fail "$env: Job image '$job_image' differs from the ctn-asr-api image '$api_image'"
  fi

  if [[ "$(q "$file" "$JOB | $JOB_ENV | select(.valueFrom.secretKeyRef.name == \"ctn-asr-db-migration\") | .name" | grep -c . || true)" -ge 1 ]]; then
    pass "$env: the Job reads ctn-asr-db-migration"
  else
    fail "$env: the Job does not read ctn-asr-db-migration"
  fi

  if [[ -z "$(q "$file" "select(.kind == \"Deployment\" and .metadata.name == \"ctn-asr-api\") | .spec.template.spec.initContainers // \"\"" | grep -v '^$' || true)" ]] \
    && [[ -z "$(q "$file" "select(.kind == \"Deployment\" and .metadata.name == \"ctn-asr-api\")" | grep ctn-asr-db-migration || true)" ]]; then
    pass "$env: the ctn-asr-api Deployment has no initContainers and no migration secret"
  else
    fail "$env: the ctn-asr-api Deployment has an initContainer or references ctn-asr-db-migration"
  fi

  hook_es="$(q "$file" "$ES | .metadata.annotations.\"helm.sh/hook\"")"
  weight_es="$(q "$file" "$ES | .metadata.annotations.\"helm.sh/hook-weight\"")"
  weight_job="$(q "$file" "$JOB | .metadata.annotations.\"helm.sh/hook-weight\"")"
  weight_job="${weight_job:-0}"
  policy_es="$(q "$file" "$ES | .spec.target.creationPolicy")"
  if [[ "$hook_es" == *pre-install* && "$hook_es" == *pre-upgrade* && -n "$weight_es" && "$weight_es" -lt "$weight_job" ]]; then
    pass "$env: ctn-asr-db-migration's ExternalSecret (hook $hook_es, weight $weight_es) is created before the Job (weight $weight_job)"
  else
    fail "$env: the ExternalSecret behind ctn-asr-db-migration is not a pre-install,pre-upgrade hook ordered before the Job (hook '$hook_es', weight '$weight_es' vs '$weight_job')"
  fi
  if [[ "$policy_es" == Orphan ]]; then
    pass "$env: ctn-asr-db-migration's ExternalSecret has creationPolicy Orphan"
  else
    fail "$env: ctn-asr-db-migration's ExternalSecret has creationPolicy '$policy_es', want Orphan"
  fi

  mem_request="$(q "$file" "$JOB | .spec.template.spec.containers[0].resources.requests.memory")"
  mem_limit="$(q "$file" "$JOB | .spec.template.spec.containers[0].resources.limits.memory")"
  mem_ratio="$(q "$file" "$JOB | $JOB_ENV | select(.name == \"JAVA_MAX_MEM_RATIO\") | .value")"
  if [[ -n "$mem_request" && -n "$mem_limit" && -n "$mem_ratio" ]]; then
    pass "$env: the Job has memory request $mem_request, limit $mem_limit and JAVA_MAX_MEM_RATIO $mem_ratio"
  else
    fail "$env: the Job needs a memory request, a memory limit and JAVA_MAX_MEM_RATIO (request '$mem_request', limit '$mem_limit', ratio '$mem_ratio')"
  fi

  check_pull_policy "$env" "$file"
  check_security_context "$env" "$file"
  check_migration_env "$env" "$file"
  contexts="$(q "$file" "$JOB | $JOB_ENV | select(.name == \"QUARKUS_LIQUIBASE_CONTEXTS\") | .value")"
  if [[ "$env" == acc ]]; then
    if [[ ",$contexts," == *,dev,* ]]; then
      fail "acc: migration contexts '$contexts' contain dev"
    else
      pass "acc: migration contexts hold no dev"
    fi
  fi

  for mode in QUARKUS_INIT_AND_EXIT QUARKUS_LIQUIBASE_MIGRATE_AT_START; do
    if [[ "$(q "$file" "$JOB | $JOB_ENV | select(.name == \"$mode\") | .value")" == true ]]; then
      pass "$env: the Job sets $mode=true"
    else
      fail "$env: the Job does not set $mode=true"
    fi
  done

  for key in "${ASR_CONTRACT_ENV[@]}"; do
    got="$(q "$file" "$API_CONTAINER | .env[] | select(.name == \"$key\") | .value")"
    # A variant run (e.g. dev+digest) answers to its environment's contract.
    gap="$(asr_env_gap "$key" "$got" "$(asr_required_value "${env%%+*}" "$key")")"
    if [[ -z "$gap" ]]; then
      pass "$env: $key is '${got}', as asr-env-contract.sh requires"
    else
      fail "$env: ${gap#env        }"
    fi
  done

  size="$(q "$file" "select(.kind == \"Ingress\" and .metadata.name == \"asr-admin-portal\") | .metadata.annotations.\"nginx.ingress.kubernetes.io/proxy-body-size\"")"
  if [[ "$size" =~ ^([0-9]+)([kKmMgG]?)$ ]]; then
    local bytes="${BASH_REMATCH[1]}"
    case "${BASH_REMATCH[2]}" in
      k | K) bytes=$((bytes * 1024)) ;;
      m | M) bytes=$((bytes * 1024 * 1024)) ;;
      g | G) bytes=$((bytes * 1024 * 1024 * 1024)) ;;
    esac
    if ((bytes > 5242880)); then
      pass "$env: asr-admin-portal proxy-body-size $size is above 5 MiB"
    else
      fail "$env: asr-admin-portal proxy-body-size $size is not above 5 MiB"
    fi
  else
    fail "$env: asr-admin-portal proxy-body-size is '$size', not an integer size"
  fi
}

# check_overrides <render file>: the values certificate.apiSecretName, certificate.adminSecretName,
# extraEnv, adminPortal.extraEnv and participantPortal.extraEnv reach the rendered manifests.
check_overrides() {
  local file="$1" res name want got dups count idx
  for res in "ctn-asr-api test-api-tls" "asr-admin-portal test-admin-tls"; do
    read -r name want <<<"$res"
    got="$(q "$file" "select(.kind == \"Ingress\" and .metadata.name == \"$name\") | .spec.tls[].secretName")"
    if [[ "$got" == "$want" ]]; then
      pass "overrides: Ingress $name uses TLS secret $want"
    else
      fail "overrides: Ingress $name has TLS secret '$got', want $want"
    fi
  done
  for res in "ctn-asr-api-host test-api-tls" "asr-admin-portal-host test-admin-tls"; do
    read -r name want <<<"$res"
    got="$(q "$file" "select(.kind == \"Certificate\" and .metadata.name == \"$name\") | .spec.secretName")"
    if [[ "$got" == "$want" ]]; then
      pass "overrides: Certificate $name writes secret $want"
    else
      fail "overrides: Certificate $name has secretName '$got', want $want"
    fi
  done

  check_extra_env "$file" ctn-asr-api RENDER_TEST_EXTRA extraEnv
  check_extra_env "$file" asr-admin-portal RENDER_TEST_ADMIN_EXTRA adminPortal.extraEnv
  check_extra_env "$file" asr-frontend RENDER_TEST_PARTICIPANT_EXTRA participantPortal.extraEnv

  got="$(q "$file" 'select(.kind == "ExternalSecret" and .metadata.name == "render-test-extra") | .spec.target.name + " " + .spec.data[0].secretKey + " " + .spec.data[0].remoteRef.key')"
  want="render-test-extra one $(tool yq '.keyVaultPrefix' "$CHART_DIR/ci/dev-values.yaml")-render-test-one"
  if [[ "$got" == "$want" ]]; then
    pass "overrides: the extra ExternalSecret reads $want"
  else
    fail "overrides: the extra ExternalSecret renders '$got', want '$want'"
  fi
}

# check_extra_env <render file> <container> <name> <values key>: the extra env entry <name>=present
# set under <values key> is the last env entry of <container>, whose env names are unique, and no
# other container of a Deployment or Job carries it.
check_extra_env() {
  local file="$1" container="$2" name="$3" key="$4" sel got count idx dups others
  sel="select(.kind == \"Deployment\") | .spec.template.spec.containers[] | select(.name == \"$container\")"
  got="$(q "$file" "$sel | .env[] | select(.name == \"$name\") | .value")"
  count="$(q "$file" "$sel | .env | length")"
  idx="$(q "$file" "$sel | .env | to_entries | .[] | select(.value.name == \"$name\") | .key")"
  if [[ "$got" == present && -n "$idx" && "$idx" == $((count - 1)) ]]; then
    pass "overrides: $key $name=present is the last $container env entry"
  else
    fail "overrides: $key $name is '$got' at index '$idx' of $count $container env entries, want present as the last"
  fi
  dups="$(q "$file" "$sel | .env[].name" | sort | uniq -d)"
  if [[ -z "$dups" ]]; then
    pass "overrides: the $container env names are unique"
  else
    fail "overrides: duplicate $container env names: $dups"
  fi
  others="$(q "$file" "select(.kind == \"Deployment\" or .kind == \"Job\") | .spec.template.spec | (.containers + (.initContainers // []))[] | select(.name != \"$container\") | select((.env // []) | any_c(.name == \"$name\")) | .name")"
  if [[ -z "$others" ]]; then
    pass "overrides: $name reaches no container but $container"
  else
    fail "overrides: $name also reaches $(tr '\n' ' ' <<<"$others")"
  fi
}

if tool helm lint "$CHART_DIR" >"$WORK/lint.txt" 2>&1; then
  pass "helm lint"
else
  cat "$WORK/lint.txt"
  fail "helm lint"
fi

for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  tool helm template asr "$CHART_DIR" -f "$values" >"$WORK/$env.yaml"
  check_render "$env" "$WORK/$env.yaml"
done

check_root_container asr

# A digest for every image: the Job and the backend run one identical reference.
cat >"$WORK/digest-values.yaml" <<'YAML'
imageDigests:
  api: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
  participantPortal: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
  adminPortal: cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc
YAML
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/digest-values.yaml" >"$WORK/digest.yaml"
check_render "dev+digest" "$WORK/digest.yaml"
want="cnclbdidashacr.azurecr.io/bdi/asr@sha256:$(q "$WORK/digest-values.yaml" .imageDigests.api)"
api_image="$(q "$WORK/digest.yaml" "$API_CONTAINER | .image")"
job_image="$(q "$WORK/digest.yaml" "$JOB | .spec.template.spec.containers[0].image")"
if [[ "$api_image" == "$want" && "$job_image" == "$want" ]]; then
  pass "dev+digest: the Job and the ctn-asr-api container both run $want"
else
  fail "dev+digest: want both at $want; Job '$job_image', ctn-asr-api '$api_image'"
fi
for portal in asr-frontend:bbbb asr-admin-portal:cccc; do
  if grep -q "image: \"cnclbdidashacr.azurecr.io/bdi/${portal%%:*}@sha256:${portal##*:}" "$WORK/digest.yaml"; then
    pass "dev+digest: ${portal%%:*} renders by digest"
  else
    fail "dev+digest: ${portal%%:*} does not render by digest"
  fi
done

# A tag for one image: its containers run repo:<tag> with Always, and every other container keeps
# the image and pull policy of the plain dev render.
IMAGE_LINES='select(.kind == "Deployment" or .kind == "Job") | .metadata.name as $o | .spec.template.spec | ((.initContainers // []) + .containers)[] | $o + "/" + .name + " " + .image + " " + .imagePullPolicy'
q "$WORK/dev.yaml" "$IMAGE_LINES" | sort >"$WORK/dev-images.txt"
# check_image_tag <values key> <want image> <workload/container>...: renders dev with
# imageTags.<key> set to the want image's tag; the named containers run it, the rest are unchanged.
check_image_tag() {
  local key="$1" want="$2" targets others got target
  shift 2
  targets="$(printf '%s\n' "$@" | sort)"
  tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
    --set "imageTags.$key=${want##*:}" >"$WORK/tag-$key.yaml"
  q "$WORK/tag-$key.yaml" "$IMAGE_LINES" | sort >"$WORK/tag-$key-images.txt"
  got="$(grep -F -f <(sed 's/$/ /' <<<"$targets") "$WORK/tag-$key-images.txt" || true)"
  if [[ "$got" == "$(sed "s|\$| $want Always|" <<<"$targets")" ]]; then
    pass "dev+imageTags.$key: $(tr '\n' ' ' <<<"$targets")run $want"
  else
    fail "dev+imageTags.$key: want $(tr '\n' ' ' <<<"$targets")at $want Always; got: $(tr '\n' ';' <<<"$got")"
  fi
  others="$(diff <(grep -v -F -f <(sed 's/$/ /' <<<"$targets") "$WORK/dev-images.txt") \
    <(grep -v -F -f <(sed 's/$/ /' <<<"$targets") "$WORK/tag-$key-images.txt") || true)"
  if [[ -z "$others" ]]; then
    pass "dev+imageTags.$key: every other container is unchanged"
  else
    fail "dev+imageTags.$key: other containers changed: $others"
  fi
}
check_image_tag participantPortal cnclbdidashacr.azurecr.io/bdi/asr-frontend:render-test-pp asr-frontend/asr-frontend
check_image_tag adminPortal cnclbdidashacr.azurecr.io/bdi/asr-admin-portal:render-test-ap asr-admin-portal/asr-admin-portal
check_image_tag api cnclbdidashacr.azurecr.io/bdi/asr:render-test-api ctn-asr-api/ctn-asr-api ctn-asr-db-migration/liquibase-update

# A digest still wins over a per-image tag.
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/digest-values.yaml" \
  --set "imageTags.api=render-test-api" >"$WORK/tag-digest.yaml"
want="cnclbdidashacr.azurecr.io/bdi/asr@sha256:$(q "$WORK/digest-values.yaml" .imageDigests.api) IfNotPresent"
api_image="$(q "$WORK/tag-digest.yaml" "$API_CONTAINER | .image + \" \" + .imagePullPolicy")"
job_image="$(q "$WORK/tag-digest.yaml" "$JOB | .spec.template.spec.containers[0] | .image + \" \" + .imagePullPolicy")"
if [[ "$api_image" == "$want" && "$job_image" == "$want" ]]; then
  pass "dev+imageTags.api+digest: the Job and the ctn-asr-api container both run $want"
else
  fail "dev+imageTags.api+digest: want both at $want; Job '$job_image', ctn-asr-api '$api_image'"
fi

# Overridden certificate secret names and one extra env entry per container.
cat >"$WORK/overrides-values.yaml" <<'YAML'
certificate:
  enabled: true
  apiSecretName: test-api-tls
  adminSecretName: test-admin-tls
extraEnv:
  - name: RENDER_TEST_EXTRA
    value: present
adminPortal:
  extraEnv:
    - name: RENDER_TEST_ADMIN_EXTRA
      value: present
participantPortal:
  extraEnv:
    - name: RENDER_TEST_PARTICIPANT_EXTRA
      value: present
extraExternalSecrets:
  - name: render-test-extra
    data:
      - secretKey: one
        vaultKeySuffix: render-test-one
YAML
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/overrides-values.yaml" >"$WORK/overrides.yaml"
check_overrides "$WORK/overrides.yaml"

# The Gateway API exposure renders the Ingress routes as HTTPRoutes.
for env in dev acc; do
  check_gateway_exposure asr "$CHART_DIR/ci/$env-values.yaml"
done

# An extra env entry that reuses a name the chart sets for that container fails the render, and
# the error names the variable and the container.
for res in "extraEnv ctn-asr-api" "adminPortal.extraEnv asr-admin-portal" "participantPortal.extraEnv asr-frontend"; do
  read -r key container <<<"$res"
  if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
    --set "$key[0].name=QUARKUS_OIDC_AUTH_SERVER_URL" --set "$key[0].value=collision" >/dev/null 2>"$WORK/err"; then
    fail "$key QUARKUS_OIDC_AUTH_SERVER_URL rendered instead of failing on the chart's own entry in $container"
  elif grep -q QUARKUS_OIDC_AUTH_SERVER_URL "$WORK/err" && grep -q "$container" "$WORK/err"; then
    pass "$key QUARKUS_OIDC_AUTH_SERVER_URL fails the render, naming the variable and $container"
  else
    fail "$key QUARKUS_OIDC_AUTH_SERVER_URL fails the render without naming the variable and $container: $(cat "$WORK/err")"
  fi
done

# Two extra env entries of one container with the same name fail the render the same way.
for res in "extraEnv ctn-asr-api" "adminPortal.extraEnv asr-admin-portal" "participantPortal.extraEnv asr-frontend"; do
  read -r key container <<<"$res"
  if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
    --set "$key[0].name=RENDER_TEST_TWICE" --set "$key[0].value=one" \
    --set "$key[1].name=RENDER_TEST_TWICE" --set "$key[1].value=two" >/dev/null 2>"$WORK/err"; then
    fail "$key RENDER_TEST_TWICE twice rendered instead of failing in $container"
  elif grep -q RENDER_TEST_TWICE "$WORK/err" && grep -q "$container" "$WORK/err"; then
    pass "$key RENDER_TEST_TWICE twice fails the render, naming the variable and $container"
  else
    fail "$key RENDER_TEST_TWICE twice fails the render without naming the variable and $container: $(cat "$WORK/err")"
  fi
done

# A sha256:-prefixed digest renders the same manifests; a malformed one fails the render.
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/digest-values.yaml" \
  --set "imageDigests.api=sha256:$(q "$WORK/digest-values.yaml" .imageDigests.api)" >"$WORK/digest-prefixed.yaml"
if cmp -s "$WORK/digest.yaml" "$WORK/digest-prefixed.yaml"; then
  pass "a sha256:-prefixed digest renders the same manifests as the bare one"
else
  fail "a sha256:-prefixed digest renders differently from the bare one"
fi
if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set "imageDigests.api=abc" >/dev/null 2>&1; then
  fail "a malformed imageDigests.api rendered instead of failing"
else
  pass "a malformed imageDigests.api fails the render"
fi

# The published chart names no default image (scripts/publish/stamp-charts.sh --clear-images): an
# empty images.<key>, or an empty tag with no digest, fails the render, naming the value to set. A
# tag per image or a digest stands in for an empty imageTag. A map set to null (which Helm reads as
# the key removed) is an empty one, not a template error.
expect_image_failure() { # label, ERE the error must match, helm template args...
  local label="$1" want="$2"
  shift 2
  if tool helm template asr "$CHART_DIR" "$@" >/dev/null 2>"$WORK/err"; then
    fail "$label rendered instead of failing"
  elif grep -qE "$want" "$WORK/err"; then
    pass "$label fails the render with '$want'"
  else
    fail "$label failed without '$want': $(cat "$WORK/err")"
  fi
}
expect_image_render() { # label, helm template args...
  local label="$1"
  shift
  if tool helm template asr "$CHART_DIR" "$@" >/dev/null 2>"$WORK/err"; then
    pass "$label renders"
  else
    fail "$label failed: $(cat "$WORK/err")"
  fi
}
any_image='images\.[A-Za-z]+ is empty: set it'
for key in api participantPortal adminPortal; do
  expect_image_failure "an empty images.$key" "images\.$key is empty: set it" -f "$CHART_DIR/ci/dev-values.yaml" --set-string "images.$key="
done
expect_image_failure "an empty imageTag" 'imageTag is empty: set it' -f "$CHART_DIR/ci/dev-values.yaml" --set-string imageTag=
printf 'imageTag: ""\nimages:\n  api: ""\n  participantPortal: ""\n  adminPortal: ""\n' >"$WORK/no-images.yaml"
expect_image_failure "the chart without default images" "$any_image" -f "$WORK/no-images.yaml"
expect_image_failure "images null" "$any_image" -f "$CHART_DIR/ci/dev-values.yaml" --set images=null
expect_image_render "an empty imageTag with every image's own tag" -f "$CHART_DIR/ci/dev-values.yaml" --set-string imageTag= \
  --set imageTags.api=t1,imageTags.participantPortal=t2,imageTags.adminPortal=t3
expect_image_render "an empty imageTag with every image's digest" -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/digest-values.yaml" \
  --set-string imageTag=
expect_image_render "imageTags null" -f "$CHART_DIR/ci/dev-values.yaml" --set imageTags=null
expect_image_render "imageDigests null" -f "$CHART_DIR/ci/dev-values.yaml" --set imageDigests=null
# A values file reads an unquoted number as a float, which can lose the tag (1.10 renders 1.1):
# such a tag fails the render, asking for it to be quoted.
printf 'imageTag: 1.10\n' >"$WORK/float-tag.yaml"
expect_image_failure "a numeric imageTag from a values file" 'imageTag is the number 1\.1: quote it' \
  -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/float-tag.yaml"
printf 'imageTags:\n  adminPortal: 2.0\n' >"$WORK/float-tags.yaml"
expect_image_failure "a numeric imageTags.adminPortal from a values file" 'imageTags\.adminPortal is the number 2: quote it' \
  -f "$CHART_DIR/ci/dev-values.yaml" -f "$WORK/float-tags.yaml"
# --set reads 0 as an integer, exactly: it is a tag like any other, not an empty one.
if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set imageTag=0 >"$WORK/tag-zero.yaml" 2>"$WORK/err" \
  && [[ "$(q "$WORK/tag-zero.yaml" "$API_CONTAINER | .image")" == *:0 ]]; then
  pass "a numeric imageTag 0 renders as the tag 0"
else
  fail "a numeric imageTag 0 does not render as the tag 0: $(cat "$WORK/err")"
fi

# check_takeover <label> <render file> <env>: a render that takes over an environment the
# Kustomize overlay deployed (migrations.mode initContainer, apiSelectorVersion set) renders the
# objects that overlay renders where they cannot change in place or must not change hands.
SELECTOR='select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.selector.matchLabels | to_entries | map(.key + "=" + .value) | sort | join(",")'
SVC_SELECTOR='select(.kind == "Service" and .metadata.name == "ctn-asr-api") | .spec.selector | to_entries | map(.key + "=" + .value) | sort | join(",")'
POD_LABELS='select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.metadata.labels | to_entries | map(.key + "=" + .value) | .[]'
INIT='select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.spec.initContainers[]'
check_takeover() {
  local label="$1" file="$2" env="$3" kz want got entry missing="" dir
  dir="$ROOT/infrastructure/azure-cluster/envs/$env/asr"
  [[ "$env" != preview ]] || dir="$ROOT/infrastructure/azure-cluster/asr"
  tool kubectl kustomize "$dir" >"$WORK/$label.kustomize.yaml"
  kz="$WORK/$label.kustomize.yaml"

  want="$(q "$kz" "$SELECTOR")"
  got="$(q "$file" "$SELECTOR")"
  if [[ -n "$want" && "$got" == "$want" ]]; then
    pass "$label: ctn-asr-api selects on the Kustomize selector ($got)"
  else
    fail "$label: ctn-asr-api selector '$got', want the Kustomize selector '$want' (a selector cannot change in place)"
  fi
  got="$(q "$file" "$SVC_SELECTOR")"
  if [[ "$got" == "$want" ]]; then
    pass "$label: the ctn-asr-api Service selects what the Deployment selects"
  else
    fail "$label: ctn-asr-api Service selector '$got', want '$want'"
  fi
  for entry in ${want//,/ }; do
    grep -qxF "$entry" <<<"$(q "$file" "$POD_LABELS")" || missing+=" $entry"
  done
  if [[ -z "$missing" ]]; then
    pass "$label: the ctn-asr-api pods carry every selector label"
  else
    fail "$label: ctn-asr-api pod labels lack$missing"
  fi

  if [[ -z "$(q "$file" 'select(.kind == "Job" and .metadata.name == "ctn-asr-db-migration") | .metadata.name')" ]]; then
    pass "$label: no migration Job; the migration runs in the init container"
  else
    fail "$label: renders the ctn-asr-db-migration Job; with migrations.mode initContainer the migration runs in the init container only"
  fi
  got="$(q "$file" "$INIT | .name" | tr '\n' ' ')"
  if [[ "$got" == "liquibase-update " ]]; then
    pass "$label: ctn-asr-api has exactly the liquibase-update init container"
  else
    fail "$label: ctn-asr-api init containers are '$got', want 'liquibase-update '"
  fi
  if [[ "$(q "$file" "$INIT | .image")" == "$(q "$file" "$API_CONTAINER | .image")" ]]; then
    pass "$label: the init container runs the ctn-asr-api image"
  else
    fail "$label: the init container's image differs from the ctn-asr-api container's"
  fi
  want="$(q "$kz" "$INIT_ENV | $ENTRY" | sort)"
  got="$(q "$file" "$INIT_ENV | $ENTRY" | sort)"
  if [[ -n "$want" && "$got" == "$want" ]]; then
    pass "$label: the init container's env equals the Kustomize liquibase-update env"
  else
    fail "$label: the init container's env differs from the Kustomize liquibase-update env (< Kustomize, > chart):
$(diff <(echo "$want") <(echo "$got") || true)"
  fi
  for entry in resources securityContext volumeMounts; do
    want="$(q "$kz" "$INIT | .$entry | sort_keys(..) | to_json(0)")"
    got="$(q "$file" "$INIT | .$entry | sort_keys(..) | to_json(0)")"
    if [[ -n "$want" && "$got" == "$want" ]]; then
      pass "$label: the init container's $entry equals the Kustomize one"
    else
      fail "$label: the init container's $entry '$got', want the Kustomize '$want'"
    fi
  done

  want="$(q "$kz" "$ES | {\"annotations\": .metadata.annotations, \"spec\": .spec} | sort_keys(..) | to_json(0)")"
  got="$(q "$file" "$ES | {\"annotations\": .metadata.annotations, \"spec\": .spec} | sort_keys(..) | to_json(0)")"
  if [[ -n "$want" && "$got" == "$want" ]]; then
    pass "$label: ctn-asr-db-migration's ExternalSecret is the Kustomize one (no hook, creationPolicy $(q "$file" "$ES | .spec.target.creationPolicy"))"
  else
    fail "$label: ctn-asr-db-migration's ExternalSecret differs from the Kustomize one:
< $want
> $got"
  fi
}

# The deployed values of every environment that runs on the chart: they take over what the
# Kustomize overlay deployed, and every image is pinned by digest.
shopt -s nullglob
deployed=("$ROOT"/ctn-deploy/envs/*/asr.values.yaml)
shopt -u nullglob
for values in ${deployed[@]+"${deployed[@]}"}; do
  env="$(basename "$(dirname "$values")")"
  label="deployed-$env"
  if ! tool helm template asr "$CHART_DIR" -f "$values" >"$WORK/$label.yaml" 2>"$WORK/err"; then
    fail "$label: does not render: $(cat "$WORK/err")"
    continue
  fi
  check_takeover "$label" "$WORK/$label.yaml" "$env"
  check_pull_policy "$label" "$WORK/$label.yaml"
  check_security_context "$label" "$WORK/$label.yaml"
  n="$(q "$WORK/$label.yaml" "$CONTAINERS" | grep -c '/bdi/' || true)"
  tags="$(q "$WORK/$label.yaml" "$CONTAINERS" | grep '/bdi/' | grep -v '@sha256:' || true)"
  if [[ "$n" -gt 0 && -z "$tags" ]]; then
    pass "$label: all $n bdi/* containers run by digest"
  else
    fail "$label: bdi/* containers by tag: ${tags:-none rendered}"
  fi
done

# The sender of every mail the register sends: ASR_MAIL_FROM carries mailFrom, defaulting to the network's.
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" >"$WORK/mail-from-default.yaml"
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set mailFrom='Example Mail <sender@example.org>' >"$WORK/mail-from-set.yaml"
for case in default:"Connected Trade Network <noreply@inlandbase.com>" set:"Example Mail <sender@example.org>"; do
  got="$(q "$WORK/mail-from-${case%%:*}.yaml" 'select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.spec.containers[] | select(.name == "ctn-asr-api") | .env[] | select(.name == "ASR_MAIL_FROM") | .value')"
  if [[ "$got" == "${case#*:}" ]]; then
    pass "mailFrom ${case%%:*}: ASR_MAIL_FROM is '$got'"
  else
    fail "mailFrom ${case%%:*}: ASR_MAIL_FROM is '$got', expected '${case#*:}'"
  fi
done
# An empty or bare-address mailFrom fails the render instead of deploying the api without a usable sender.
for bad in '' 'sender@example.org'; do
  if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set-string mailFrom="$bad" >/dev/null 2>"$WORK/err"; then
    fail "mailFrom '$bad' renders; the api would send without a usable sender"
  elif grep -q 'mailFrom must be' "$WORK/err"; then
    pass "mailFrom '$bad' fails the render, naming the required form"
  else
    fail "mailFrom '$bad' fails the render without naming the required form: $(cat "$WORK/err")"
  fi
done

# The smoke Job (templates/smoke.yaml, files/smoke.sh) is off by default and on in every deployed
# environment that sets smoke.enabled. Off: no object of it in any ci render. On: the Job, and the
# ServiceAccount, Role and RoleBinding it reads pods with. The pull-policy and securityContext
# checks above cover its container like every other Job's.
for values in "$CHART_DIR"/ci/*-values.yaml; do
  env="$(basename "$values" -values.yaml)"
  tool helm template asr "$CHART_DIR" -f "$values" >"$WORK/smoke-off-$env.yaml"
  found="$(q "$WORK/smoke-off-$env.yaml" 'select(.metadata.name == "asr-smoke") | .kind' | tr '\n' ' ')"
  if [[ -z "$found" ]]; then
    pass "ci/$env: smoke.enabled is off, no asr-smoke object"
  else
    fail "ci/$env: renders asr-smoke objects ($found) with smoke.enabled off"
  fi
done
SMOKE_JOB='select(.kind == "Job" and .metadata.name == "asr-smoke") | .spec.template.spec.containers[0]'
for values in ${deployed[@]+"${deployed[@]}"}; do
  env="$(basename "$(dirname "$values")")"
  label="deployed-$env"
  [[ "$(q "$values" '.smoke.enabled // false')" == true ]] || continue
  file="$WORK/$label.yaml"
  check_smoke_job "$label" "$file" asr-smoke
  got="$(q "$file" 'select(.metadata.name == "asr-smoke" and .kind != "Job") | .kind' | sort | tr '\n' ' ')"
  if [[ "$got" == "Role RoleBinding ServiceAccount " ]]; then
    pass "$label: asr-smoke ServiceAccount, Role and RoleBinding are rendered"
  else
    fail "$label: asr-smoke access objects are '$got', want 'Role RoleBinding ServiceAccount '"
  fi
  got="$(q "$file" 'select(.kind == "Role" and .metadata.name == "asr-smoke") | .rules | sort_keys(..) | to_json(0)')"
  if [[ "$got" == '[{"apiGroups":[""],"resources":["pods"],"verbs":["get","list"]}]' ]]; then
    pass "$label: the asr-smoke Role grants exactly get and list on pods"
  else
    fail "$label: the asr-smoke Role's rules are '$got', want get and list on pods only"
  fi
  got="$(q "$file" 'select(.kind == "RoleBinding" and .metadata.name == "asr-smoke") | .roleRef.name + " " + .subjects[0].kind + "/" + .subjects[0].name')"
  if [[ "$got" == "asr-smoke ServiceAccount/asr-smoke" ]]; then
    pass "$label: the asr-smoke RoleBinding binds the Role to the ServiceAccount"
  else
    fail "$label: the asr-smoke RoleBinding is '$got'"
  fi
  got="$(q "$file" 'select(.kind == "Job" and .metadata.name == "asr-smoke") | .spec.template.spec.serviceAccountName')"
  if [[ "$got" == asr-smoke ]]; then
    pass "$label: the smoke Job runs as the asr-smoke ServiceAccount"
  else
    fail "$label: the smoke Job runs as '$got'"
  fi
  # The Job runs the backend image, at the reference the ctn-asr-api container runs.
  got="$(q "$file" "$SMOKE_JOB | .image")"
  want="$(q "$file" 'select(.kind == "Deployment" and .metadata.name == "ctn-asr-api") | .spec.template.spec.containers[] | select(.name == "ctn-asr-api") | .image')"
  if [[ -n "$got" && "$got" == "$want" && "$got" == *@sha256:* ]]; then
    pass "$label: the smoke Job runs the ctn-asr-api Deployment's image ($got)"
  else
    fail "$label: the smoke Job's image '$got' is not the ctn-asr-api Deployment's '$want' by digest"
  fi
  got="$(q "$file" 'select(.kind == "Job" and .metadata.name == "asr-smoke") | .spec.activeDeadlineSeconds')"
  if [[ "$got" =~ ^[0-9]+$ ]] && ((got <= 300)); then
    pass "$label: the smoke Job's activeDeadlineSeconds is $got, at most 300"
  else
    fail "$label: the smoke Job's activeDeadlineSeconds is '$got', want at most 300"
  fi
  # The script the Job runs is files/smoke.sh itself (q drops blank lines, so both sides do).
  script="$WORK/smoke-rendered-$env.sh"
  q "$file" "$SMOKE_JOB | .args[0]" >"$script"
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
  done < <(q "$file" "$SMOKE_JOB | .env[] | select(.name != \"SMOKE_IMAGES\") | .name + \"=\" + .value")
  images="$(q "$file" "$SMOKE_JOB | .env[] | select(.name == \"SMOKE_IMAGES\") | .value")"
  smoke_env+=("SMOKE_IMAGES=$images")
  d="$WORK/smoke-$env"
  mkdir -p "$d"
  ns="$(q "$values" .namespace)"
  # pod_item <ip> <imageID> <phase> <Ready status> <terminating yes|no> [<annotations JSON>]: one
  # item of an indented pod list, as the API serves it with pretty=true; the annotations, when
  # given, are one line of key/value pairs inside metadata.annotations.
  pod_item() {
    local term="" notes=""
    [[ "$5" != yes ]] || term=$'        "deletionTimestamp": "2026-01-01T00:00:00Z",\n'
    [[ -z "${6:-}" ]] || notes=$'        "annotations": {\n          '"$6"$'\n        },\n'
    printf '    {\n      "metadata": {\n%s%s        "name": "pod-%s"\n      },\n      "status": {\n        "phase": "%s",\n        "conditions": [\n          {\n            "type": "Ready",\n            "status": "%s"\n          }\n        ],\n        "podIP": "%s",\n        "containerStatuses": [\n          {\n            "imageID": "%s"\n          }\n        ]\n      }\n    }' \
      "$term" "$notes" "$1" "$3" "$4" "$1" "$2"
  }
  # pod_list <item>...: the items in a list document.
  pod_list() {
    local sep="" item
    printf '{\n  "kind": "PodList",\n  "items": [\n'
    for item in "$@"; do
      printf '%s%s' "$sep" "$item"
      sep=$',\n'
    done
    printf '\n  ]\n}\n'
  }
  api_hex=""
  while read -r app hex; do
    [[ -n "$app" ]] || continue
    [[ "$app" != ctn-asr-api ]] || api_hex="$hex"
    pod_list "$(pod_item 10.1.2.3 "cnclbdidashacr.azurecr.io/bdi/$app@sha256:$hex" Running True no)" >"$d/$app.json"
  done <<<"$images"
  old_id="cnclbdidashacr.azurecr.io/bdi/ctn-asr-api@sha256:${api_hex//[0-9a-f]/0}"
  new_id="cnclbdidashacr.azurecr.io/bdi/ctn-asr-api@sha256:$api_hex"
  pod_list "$(pod_item 10.1.2.3 "$old_id" Running True no)" >"$d/api-wrong.json"
  # An old pod still shutting down and an evicted pod on an old digest, and a not yet Ready pod, all
  # sorted before the live pod: none is probed and the first two do not count for the digest.
  pod_list "$(pod_item 10.9.9.1 "$old_id" Running True yes)" "$(pod_item 10.9.9.2 "$old_id" Failed False no)" \
    "$(pod_item 10.9.9.3 "$new_id" Running False no)" "$(pod_item 10.1.2.3 "$new_id" Running True no)" >"$d/api-stale-extra.json"
  # A live pod on an old digest next to a terminating one is still a mismatch.
  pod_list "$(pod_item 10.9.9.1 "$new_id" Running True yes)" "$(pod_item 10.1.2.3 "$old_id" Running True no)" >"$d/api-wrong-live.json"
  # No pod at all, and only pods that are not Ready.
  pod_list >"$d/no-pods.json"
  pod_list "$(pod_item 10.1.2.3 "$new_id" Running False no)" >"$d/api-none-ready.json"
  # Two Ready backend pods; the second (10.1.2.4) answers 503 in the route below.
  pod_list "$(pod_item 10.1.2.3 "$new_id" Running True no)" "$(pod_item 10.1.2.4 "$new_id" Running True no)" >"$d/api-two.json"
  # Annotations named podIP and imageID ahead of the status: the probe still goes to status.podIP
  # (10.6.6.6 answers 503 in the route below), and only the container's imageID is compared.
  pod_list "$(pod_item 10.1.2.3 "$new_id" Running True no "\"podIP\": \"10.6.6.6\", \"imageID\": \"$old_id\"")" >"$d/api-annotated.json"
  # smoke_routes <routes file> <backend status> <participant status> <admin status> <pods status>
  #   <ctn-asr-api pod list file> [<asr-frontend pod list file>]: 10.1.2.4 and 10.6.6.6 answer 503.
  smoke_routes() {
    printf '%s\n' \
      "%3Dctn-asr-api $5 $d/$6" \
      "%3Dasr-frontend $5 $d/${7:-asr-frontend.json}" \
      "%3Dasr-admin-portal $5 $d/asr-admin-portal.json" \
      "10.1.2.3:9000/q/health/ready $2" \
      "10.1.2.4:9000/q/health/ready 503" \
      "10.6.6.6:9000/q/health/ready 503" \
      "asr-frontend.$ns.svc $3" \
      "asr-admin-portal.$ns.svc $4" >"$1"
  }
  smoke_routes "$d/ok" 200 200 200 200 ctn-asr-api.json
  smoke_run "$script" "$d/ok" "${smoke_env[@]}"
  expect_smoke "$label smoke script, all responses OK" green
  smoke_routes "$d/backend" 503 200 200 200 ctn-asr-api.json
  smoke_run "$script" "$d/backend" "${smoke_env[@]}"
  expect_smoke "$label smoke script, backend 503" red 'backend ready'
  smoke_routes "$d/participant" 200 503 200 200 ctn-asr-api.json
  smoke_run "$script" "$d/participant" "${smoke_env[@]}"
  expect_smoke "$label smoke script, participant portal 503" red 'participant portal'
  smoke_routes "$d/admin" 200 200 503 200 ctn-asr-api.json
  smoke_run "$script" "$d/admin" "${smoke_env[@]}"
  expect_smoke "$label smoke script, admin portal 503" red 'admin portal'
  smoke_routes "$d/digest" 200 200 200 200 api-wrong.json
  smoke_run "$script" "$d/digest" "${smoke_env[@]}"
  expect_smoke "$label smoke script, imageID digest mismatch" red 'image digest ctn-asr-api'
  smoke_routes "$d/unreachable" 200 200 200 exit7 ctn-asr-api.json
  smoke_run "$script" "$d/unreachable" "${smoke_env[@]}"
  expect_smoke "$label smoke script, Kubernetes API unreachable" red 'Kubernetes API answered 000'
  smoke_routes "$d/stale" 200 200 200 200 api-stale-extra.json
  smoke_run "$script" "$d/stale" "${smoke_env[@]}"
  expect_smoke "$label smoke script, terminating, Failed and not Ready pods on an old digest are ignored" green
  smoke_routes "$d/wrong-live" 200 200 200 200 api-wrong-live.json
  smoke_run "$script" "$d/wrong-live" "${smoke_env[@]}"
  expect_smoke "$label smoke script, live pod on an old digest next to a terminating one" red 'image digest ctn-asr-api'
  smoke_routes "$d/no-backend" 200 200 200 200 api-none-ready.json
  smoke_run "$script" "$d/no-backend" "${smoke_env[@]}"
  expect_smoke "$label smoke script, no Ready backend pod" red 'backend ready: no running, Ready ctn-asr-api pod'
  smoke_routes "$d/no-pods" 200 200 200 200 ctn-asr-api.json no-pods.json
  smoke_run "$script" "$d/no-pods" "${smoke_env[@]}"
  expect_smoke "$label smoke script, no asr-frontend pod" red 'image digest asr-frontend: no running asr-frontend pod'
  smoke_routes "$d/two" 200 200 200 200 api-two.json
  smoke_run "$script" "$d/two" "${smoke_env[@]}"
  expect_smoke "$label smoke script, two Ready backend pods, the second 503" red 'backend ready: pod pod-10\.1\.2\.4: .* answered 503'
  smoke_routes "$d/annotated" 200 200 200 200 api-annotated.json
  smoke_run "$script" "$d/annotated" "${smoke_env[@]}"
  expect_smoke "$label smoke script, annotations named podIP and imageID are not taken for the pod's" green
done

# smoke.enabled with an image digest missing fails the render, naming the key.
printf 'smoke:\n  enabled: true\nimageDigests:\n  api: ""\n  participantPortal: "%s"\n  adminPortal: "%s"\n' \
  "$(printf 'a%.0s' {1..64})" "$(printf 'b%.0s' {1..64})" >"$WORK/smoke-no-digest.yaml"
if tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/tst-values.yaml" -f "$WORK/smoke-no-digest.yaml" >/dev/null 2>"$WORK/err"; then
  fail "smoke.enabled with an empty imageDigests.api rendered instead of failing"
elif grep -q 'imageDigests\.api' "$WORK/err"; then
  pass "smoke.enabled with an empty imageDigests.api fails the render, naming imageDigests.api"
else
  fail "smoke.enabled with an empty imageDigests.api failed without naming the key: $(cat "$WORK/err")"
fi

# A smoke retry budget whose deadline would pass 300 s fails the render, saying so.
if tool helm template asr "$CHART_DIR" -f "$ROOT/ctn-deploy/envs/tst/asr.values.yaml" --set smoke.attempts=9 >/dev/null 2>"$WORK/err"; then
  fail "smoke.attempts 9 (a 645 s deadline) rendered instead of failing"
elif grep -q "deadline would be 645 s, over 300" "$WORK/err"; then
  pass "smoke.attempts 9 fails the render: the Job's deadline would be 645 s, over 300"
else
  fail "smoke.attempts 9 failed without the deadline message: $(cat "$WORK/err")"
fi

# An empty migrations.contexts renders no QUARKUS_LIQUIBASE_CONTEXTS in either mode, so the
# image's pinned default applies, as in a Kustomize app that does not widen it.
for mode in job initContainer; do
  tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set migrations.contexts= --set "migrations.mode=$mode" >"$WORK/no-contexts.yaml"
  migration_containers='select(.kind == "Job" or .kind == "Deployment") | .spec.template.spec | ((select(.containers[0].name != "ctn-asr-api" and .containers[0].name != "asr-frontend" and .containers[0].name != "asr-admin-portal") | .containers[]), (.initContainers // [])[])'
  got="$(q "$WORK/no-contexts.yaml" "$migration_containers | .env[] | select(.name == \"QUARKUS_LIQUIBASE_CONTEXTS\") | .value")"
  migrations="$(q "$WORK/no-contexts.yaml" "$migration_containers | .name" | grep -c . || true)"
  if [[ "$migrations" -gt 0 && -z "$got" ]]; then
    pass "migrations.contexts empty ($mode): no QUARKUS_LIQUIBASE_CONTEXTS, the image default applies"
  else
    fail "migrations.contexts empty ($mode): QUARKUS_LIQUIBASE_CONTEXTS '$got' over $migrations migration containers"
  fi
done

# The takeover mode is opt-in: the chart's own defaults keep the migration Job.
tool helm template asr "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" --set migrations.mode=bogus >/dev/null 2>"$WORK/err" \
  && fail "migrations.mode bogus rendered instead of failing" \
  || pass "migrations.mode bogus fails the render"

# The range compares the keycloak unit's own SemVer (TDR-INLANDBASE-0087), not upstream Keycloak's version: a
# lower bound of major 26 or more is the upstream version standing in for the unit's. The upper bound
# may be a bare major, as TDR-INLANDBASE-0087 writes it ('<N'), or a partial or full version (RANGE_FORM), and
# must be above the lower bound, or no keycloak version satisfies the range.
range="$(q "$CHART_DIR/Chart.yaml" '.annotations."requires.keycloak" // ""')"
if [[ ! "$range" =~ $RANGE_FORM ]]; then
  fail "Chart.yaml requires.keycloak is not a '>=X.Y.Z[-pre] <N[.M[.P[-pre]]]' range (found '$range')"
elif ((10#${BASH_REMATCH[1]%%.*} >= 26)); then
  fail "Chart.yaml requires.keycloak '$range' has an upstream Keycloak lower bound, not the keycloak unit's SemVer"
elif [[ "$(semver_cmp "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}")" != -1 ]]; then
  fail "Chart.yaml requires.keycloak '$range' has a lower bound that is not below its upper bound"
else
  pass "Chart.yaml requires.keycloak is '$range'"
fi

# The pattern is split so this file does not match its own search.
forbidden='asr''-migrations'
if [[ -z "$(grep -rn "$forbidden" "$ROOT/charts" || true)" ]]; then
  pass "no migrations Job name under charts/"
else
  fail "a migrations Job name is used under charts/"
fi

exit "$FAILED"
