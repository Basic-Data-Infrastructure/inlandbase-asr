#!/usr/bin/env bash
# Start gate for a rendered Keycloak under pod conditions. Runs in local Docker; touches no cluster.
# Needs docker, openssl, and yq (mikefarah v4) on PATH.
#
#   charts/bdi-keycloak/test-readonly-start.sh <render.yaml> <image>
#
#   render.yaml  the manifests of one environment's operator render: its Argo CD Application plus
#                master-users-run.yaml, which adds the keycloak-master-users Job, e.g.
#                charts/render-argo-app.sh infrastructure/azure-cluster/apps/keycloak-dev.yaml \
#                  -f charts/bdi-keycloak/master-users-run.yaml > /tmp/dev.yaml
#   image        the Keycloak image to run, e.g. cnclbdidashacr.azurecr.io/bdi/keycloak@sha256:<digest>
#
# The keycloak Deployment's container runs as the render specifies it: args, literal env, the pod
# and container securityContext (read-only root, user, fsGroup, capabilities dropped, no new
# privileges), each emptyDir as a tmpfs and the realm ConfigMap mounted read-only. On top it gets
# what Kubernetes gives every pod: a read-only service-account directory holding ca.crt (a
# throwaway self-signed CA), token and namespace, and KUBERNETES_SERVICE_HOST/PORT. A render
# without the service-account directory once passed here and crash-looped in every cluster.
# Secret-backed env gets throwaway values; the database is a throwaway postgres:17, pinned by digest, empty.
#
# Passes when the server reaches /health/ready, serves the login form, issues an admin token, the
# keycloak-master-users Job's script (when rendered; preview enables no master users) exits 0 against it with a throwaway user
# file, and no log line reports a write error. Exits 1 otherwise, printing the failing lines.
set -euo pipefail

RENDER="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
IMAGE="$2"
RUN="ro-start-$$"
WORK="$(mktemp -d)"
FAILED=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAILED=1; }
cleanup() {
  docker rm -f -v "$RUN-kc" "$RUN-job" "$RUN-pg" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

WRITE_ERRORS='Read-only file system|Permission denied|EROFS|AccessDenied|Failed to (save|create)'

# Pod-like files: a service-account directory and, for any secret volume, a throwaway user file.
mkdir -p "$WORK/sa" "$WORK/secret"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$WORK/ca.key" -out "$WORK/sa/ca.crt" \
  -days 1 -subj "/CN=throwaway-cluster-ca" 2>/dev/null
printf 'throwaway-token' >"$WORK/sa/token"
printf 'throwaway-namespace' >"$WORK/sa/namespace"
printf '{"users":[{"username":"readonly-start-probe","enabled":true}]}\n' >"$WORK/secret/master-users.json"
chmod -R a+rX "$WORK"

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-pg" --network "$RUN" -e POSTGRES_DB=keycloak -e POSTGRES_USER=kc \
  -e POSTGRES_PASSWORD=kc \
  postgres:17@sha256:0d938e975177bef9f1f61f3f9dbcf2e0aa0a139568f66d3415ed8892eb97f6ac >/dev/null
until docker exec "$RUN-pg" pg_isready -U kc -d keycloak >/dev/null 2>&1; do sleep 1; done
sleep 2

# A literal tab: not every yq 4 release reads a backslash-t in a string literal as a tab.
TAB=$'\t'

# docker_args <kind> <name>: sets ARGS to the env file, securityContext and volumes of the
# workload's first container.
docker_args() {
  local sel="select(.kind == \"$1\" and .metadata.name == \"$2\") | .spec.template.spec" envf="$WORK/$2.env"
  local name kind ref path key
  ARGS=()
  yq -N "$sel | .containers[0].env[] | .name + \"=\" + (.value // \"throwaway-\" + .name)" "$RENDER" \
    | grep -vE '^KC_DB_(URL|USERNAME|PASSWORD)=' >"$envf"
  printf '%s\n' "KC_DB_URL=jdbc:postgresql://$RUN-pg:5432/keycloak" KC_DB_USERNAME=kc KC_DB_PASSWORD=kc \
    KUBERNETES_SERVICE_HOST=10.0.0.1 KUBERNETES_SERVICE_PORT=443 >>"$envf"
  ARGS+=(--env-file "$envf" -v "$WORK/sa:/var/run/secrets/kubernetes.io/serviceaccount:ro")
  [[ "$(yq -N "$sel | .containers[0].securityContext.readOnlyRootFilesystem" "$RENDER")" == true ]] && ARGS+=(--read-only)
  [[ "$(yq -N "$sel | .containers[0].securityContext.allowPrivilegeEscalation" "$RENDER")" == false ]] \
    && ARGS+=(--security-opt no-new-privileges)
  [[ "$(yq -N "$sel | .containers[0].securityContext.capabilities.drop[]" "$RENDER")" == ALL ]] && ARGS+=(--cap-drop ALL)
  local user group fs
  user="$(yq -N "$sel | .securityContext.runAsUser" "$RENDER")"
  group="$(yq -N "$sel | .securityContext.runAsGroup" "$RENDER")"
  fs="$(yq -N "$sel | .securityContext.fsGroup" "$RENDER")"
  [[ "$user" == null ]] || ARGS+=(--user "$user:$group")
  [[ "$fs" == null ]] || ARGS+=(--group-add "$fs")
  while IFS=$'\t' read -r name path; do
    kind="$(yq -N "$sel | .volumes[] | select(.name == \"$name\") | keys | map(select(. != \"name\")) | .[0]" "$RENDER")"
    case "$kind" in
      emptyDir) ARGS+=(--tmpfs "$path:rw,exec,mode=0777") ;;
      configMap)
        ref="$(yq -N "$sel | .volumes[] | select(.name == \"$name\") | .configMap.name" "$RENDER")"
        mkdir -p "$WORK/cm-$name"
        for key in $(yq -N "select(.kind == \"ConfigMap\" and .metadata.name == \"$ref\") | .data | keys | .[]" "$RENDER"); do
          yq -N "select(.kind == \"ConfigMap\" and .metadata.name == \"$ref\") | .data[\"$key\"]" "$RENDER" >"$WORK/cm-$name/$key"
        done
        chmod -R a+rX "$WORK/cm-$name"
        ARGS+=(-v "$WORK/cm-$name:$path:ro") ;;
      secret) ARGS+=(-v "$WORK/secret:$path:ro") ;;
      *) fail "$2: volume $name ($kind) has no stand-in here" ;;
    esac
  done < <(yq -N "$sel | .containers[0].volumeMounts[] | .name + \"$TAB\" + .mountPath" "$RENDER")
}

docker_args Deployment keycloak
KC_ARGS=("${ARGS[@]}")
mapfile -t KC_CMD < <(yq -N 'select(.kind == "Deployment" and .metadata.name == "keycloak") | .spec.template.spec.containers[0].args[]' "$RENDER")
docker run -d --name "$RUN-kc" --network "$RUN" --network-alias keycloak --memory 1g \
  -p 127.0.0.1::9000 -p 127.0.0.1::8080 "${KC_ARGS[@]}" "$IMAGE" "${KC_CMD[@]}" >/dev/null
ready=000
for _ in $(seq 300); do
  port="$(docker port "$RUN-kc" 9000 2>/dev/null | head -1 | cut -d: -f2 || true)"
  [[ -n "$port" ]] && ready="$(curl -s -m 2 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health/ready" || true)"
  [[ "$ready" == 200 ]] && break
  [[ "$(docker inspect -f '{{.State.Running}}' "$RUN-kc")" == true ]] || break
  sleep 1
done
if [[ "$ready" == 200 ]]; then pass "keycloak: /health/ready 200"; else fail "keycloak: not ready ($ready)"; fi

if [[ "$ready" == 200 ]]; then
  http="$(docker port "$RUN-kc" 8080 | head -1 | cut -d: -f2)"
  hostname="$(grep '^KC_HOSTNAME=' "$WORK/keycloak.env" | cut -d= -f2-)"
  curl -s -o "$WORK/login.html" "http://127.0.0.1:$http/realms/master/protocol/openid-connect/auth?client_id=account-console&redirect_uri=$hostname/realms/master/account/&response_type=code&scope=openid&code_challenge_method=S256&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" || true
  if grep -q 'id="kc-form-login"' "$WORK/login.html"; then pass "keycloak: login form served"; else fail "keycloak: no login form"; fi
  admin="$(grep '^KC_BOOTSTRAP_ADMIN_USERNAME=' "$WORK/keycloak.env" | cut -d= -f2-)"
  password="$(grep '^KC_BOOTSTRAP_ADMIN_PASSWORD=' "$WORK/keycloak.env" | cut -d= -f2-)"
  token="$(curl -s -o /dev/null -w '%{http_code}' -d grant_type=password -d client_id=admin-cli \
    --data-urlencode "username=$admin" --data-urlencode "password=$password" \
    "http://127.0.0.1:$http/realms/master/protocol/openid-connect/token" || true)"
  if [[ "$token" == 200 ]]; then pass "keycloak: admin token issued"; else fail "keycloak: token request $token"; fi
fi

if [[ -n "$(yq -N 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .kind' "$RENDER")" ]]; then
  if [[ "$ready" == 200 ]]; then
    docker_args Job keycloak-master-users
    yq -N 'select(.kind == "Job" and .metadata.name == "keycloak-master-users") | .spec.template.spec.containers[0].args[0]' \
      "$RENDER" >"$WORK/job.sh"
    chmod a+r "$WORK/job.sh"
    if docker run --name "$RUN-job" --network "$RUN" --memory 1g "${ARGS[@]}" -v "$WORK/job.sh:/job.sh:ro" \
      --entrypoint /bin/bash "$IMAGE" /job.sh >"$WORK/job.log" 2>&1; then
      pass "keycloak-master-users: script exits 0 ($(grep -oE '"added" *: *[0-9]+' "$WORK/job.log" || echo 'no added count'))"
    else
      fail "keycloak-master-users: script failed"; tail -5 "$WORK/job.log"
    fi
  else
    fail "keycloak-master-users: not run, the server is not ready"
  fi
else
  echo "N/A   keycloak-master-users: not rendered (an Application render alone holds no Job; layer master-users-run.yaml over it)"
fi

docker logs "$RUN-kc" >"$WORK/keycloak.log" 2>&1
for log in "$WORK/keycloak.log" "$WORK/job.log"; do
  [[ -f "$log" ]] || continue
  if grep -qiE "$WRITE_ERRORS" "$log"; then
    fail "$(basename "$log" .log): write errors"; grep -iE "$WRITE_ERRORS" "$log" | sort -u | head -5
  else
    pass "$(basename "$log" .log): no write error in the log"
  fi
done

exit "$FAILED"
