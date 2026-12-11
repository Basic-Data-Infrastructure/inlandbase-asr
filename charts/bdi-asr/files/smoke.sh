#!/usr/bin/env bash
# Read-only smoke check of a deployed asr release, run by the PostSync Job (templates/smoke.yaml).
# Every request is a plain GET. It prints one OK or FAIL line per check, runs all of them, and
# exits 0 when every check passed and 1 when any failed, so a failed check fails the Argo CD sync.
#
# The image has no jq: the pod lists are read with awk, and that relies on the indentation the
# Kubernetes API gives them with pretty=true (an item opens with "    {", its metadata and status
# fields sit eight spaces in). It fails closed: a list laid out any other way yields no pod, and
# every check that needs one fails.
#
# Environment:
#   SMOKE_NAMESPACE       namespace of the release
#   SMOKE_PARTICIPANT_URL URL of the participant portal, expected to answer 200
#   SMOKE_ADMIN_URL       URL of the admin portal, expected to answer 200
#   SMOKE_IMAGES          one "<app label> <64 hex digest>" per line: the pods of that app must run it
#   SMOKE_API_URL         base URL of the Kubernetes API (default https://kubernetes.default.svc)
#   SMOKE_SA_DIR          service account directory (default /var/run/secrets/kubernetes.io/serviceaccount)
#   SMOKE_ATTEMPTS        tries per check (default 3)
#   SMOKE_PAUSE           seconds between tries (default 5)
#   SMOKE_MAX_TIME        seconds one request may take (default 5)
set -u

ATTEMPTS="${SMOKE_ATTEMPTS:-3}"
PAUSE="${SMOKE_PAUSE:-5}"
MAX_TIME="${SMOKE_MAX_TIME:-5}"
API="${SMOKE_API_URL:-https://kubernetes.default.svc}"
SA_DIR="${SMOKE_SA_DIR:-/var/run/secrets/kubernetes.io/serviceaccount}"
BODY="$(mktemp)"
PODS="$(mktemp)"
trap 'rm -f "$BODY" "$PODS"' EXIT
failed=0

ok() { echo "OK    $*"; }
bad() { echo "FAIL  $*"; failed=1; }

# fetch <url> [curl args...]: the script's one HTTP call. The body goes to $BODY and the status
# code to stdout; an unreachable server prints 000.
fetch() {
  local url="$1"
  shift
  : >"$BODY"
  curl -sS --max-time "$MAX_TIME" -o "$BODY" -w '%{http_code}' "$@" "$url" 2>/dev/null || true
}

# check_http <name> <url>: 200 within the attempts.
check_http() {
  local name="$1" url="$2" code="" i
  for ((i = 1; i <= ATTEMPTS; i++)); do
    code="$(fetch "$url")"
    if [[ "$code" == 200 ]]; then
      ok "$name: $url answered 200"
      return
    fi
    ((i < ATTEMPTS)) && sleep "$PAUSE"
  done
  bad "$name: $url answered ${code:-000}, want 200"
}

# live_pods <ready|any>: reads the pod list in $BODY and writes to $PODS, for each pod that is
# Running and not terminating (with "ready" also only those whose Ready condition is True), a line
# "pod <name> <status.podIP>" and a line "image <name> <imageID>" per container status. Pods of an
# old ReplicaSet that is still shutting down, and evicted pods that stay listed until garbage
# collection, are not part of the release being checked. Every field is read from its own section
# of the item (metadata.name, metadata.deletionTimestamp, and status), so a label or annotation
# that happens to be named podIP, imageID or phase is never taken for one.
live_pods() {
  awk -v need_ready="$1" '
    function flush(  i) {
      if (inItem && !term && running && (need_ready != "ready" || ready)) {
        print "pod " name " " ip
        for (i = 1; i <= n; i++) print "image " name " " img[i]
      }
      n = 0; term = 0; running = 0; ready = 0; want = 0; name = ""; ip = ""; section = ""
    }
    function str(line) { sub(/^[^:]*: *"/, "", line); sub(/".*$/, "", line); return line }
    /^    \{$/ { flush(); inItem = 1; next }
    /^  \],?$/ { flush(); inItem = 0; next }
    !inItem { next }
    /^      "[A-Za-z]+": / { section = $1; gsub(/[":]/, "", section) }
    section == "metadata" && /^        "name": / { name = str($0) }
    section == "metadata" && /^        "deletionTimestamp": / { term = 1 }
    section == "status" && /^        "phase": "Running"/ { running = 1 }
    section == "status" && /^        "podIP": / { ip = str($0) }
    section == "status" && /^            "type": "Ready"/ { want = 1; next }
    section == "status" && want && /^            "status": / { ready = ($0 ~ /"True"/); want = 0 }
    section == "status" && /^ +"imageID": / { img[++n] = str($0) }
    END { flush() }
  ' "$BODY" >"$PODS"
}

# list_pods <app label> <ready|any>: one try. Leaves the live pods of that app in $PODS (empty on
# an error) and prints the status code of the list request.
list_pods() {
  local app="$1" code token
  : >"$PODS"
  token="$(cat "$SA_DIR/token" 2>/dev/null || true)"
  code="$(fetch "$API/api/v1/namespaces/$SMOKE_NAMESPACE/pods?pretty=true&labelSelector=app.kubernetes.io/name%3D$app&fieldSelector=status.phase%3DRunning" \
    --cacert "$SA_DIR/ca.crt" -H "Authorization: Bearer $token")"
  [[ "$code" == 200 ]] && live_pods "$2"
  echo "${code:-000}"
}

# Backend readiness: the management port is on no Service, so the check goes to the IP of every
# Ready pod, and each one must answer. Each try reads the pod list again, so a pod that is still
# starting gets the attempts. No Ready pod is a failure.
check_backend() {
  local code kind name ip ips bads why="" i
  for ((i = 1; i <= ATTEMPTS; i++)); do
    code="$(list_pods ctn-asr-api ready)"
    if [[ "$code" != 200 ]]; then
      why="the Kubernetes API answered $code for the ctn-asr-api pods"
    else
      ips="" bads=""
      while read -r kind name ip; do
        [[ "$kind" == pod && -n "$ip" ]] || continue
        ips+=" $ip"
        code="$(fetch "http://$ip:9000/q/health/ready")"
        [[ "$code" == 200 ]] || bads+="; pod $name: http://$ip:9000/q/health/ready answered ${code:-000}, want 200"
      done <"$PODS"
      if [[ -z "$ips" ]]; then
        why="no running, Ready ctn-asr-api pod has an IP"
      elif [[ -z "$bads" ]]; then
        ok "backend ready: /q/health/ready answered 200 on port 9000 of every Ready pod:$ips"
        return
      else
        why="${bads#; }"
      fi
    fi
    ((i < ATTEMPTS)) && sleep "$PAUSE"
  done
  bad "backend ready: $why"
}

check_backend

check_http "participant portal" "$SMOKE_PARTICIPANT_URL"
check_http "admin portal" "$SMOKE_ADMIN_URL"

# check_digest <app label> <digest>: every container of every live pod of the app runs the digest,
# within the attempts: right after an image bump the pods of the new ReplicaSet may still be
# starting. No live pod, or a live pod that reports no imageID, is a failure.
check_digest() {
  local app="$1" digest="$2" code kind name id ids wrong why="" i
  for ((i = 1; i <= ATTEMPTS; i++)); do
    code="$(list_pods "$app" any)"
    if [[ "$code" != 200 ]]; then
      why="the Kubernetes API answered $code for its pods"
    else
      ids=0 wrong=""
      while read -r kind name id; do
        [[ "$kind" == image ]] || continue
        ids=$((ids + 1))
        [[ "$id" == *"@sha256:$digest" ]] || wrong+=" [$name: ${id:-no imageID}]"
      done <"$PODS"
      if ! grep -q '^pod ' "$PODS"; then
        why="no running $app pod"
      elif ((ids == 0)); then
        why="no running container reports an imageID"
      elif [[ -z "$wrong" ]]; then
        ok "image digest $app: every container runs sha256:$digest"
        return
      else
        why="want sha256:$digest, running$wrong"
      fi
    fi
    ((i < ATTEMPTS)) && sleep "$PAUSE"
  done
  bad "image digest $app: $why"
}

while read -r app digest; do
  [[ -n "$app" ]] || continue
  check_digest "$app" "$digest"
done <<<"${SMOKE_IMAGES:-}"

if ((failed)); then
  echo "smoke: FAILED"
  exit 1
fi
echo "smoke: all checks passed"
