#!/usr/bin/env bash
# Read-only smoke check of a deployed keycloak release, run by the PostSync Job (templates/smoke.yaml).
# Every request is a plain GET. It prints one OK or FAIL line per check, runs all of them, and
# exits 0 when every check passed and 1 when any failed, so a failed check fails the Argo CD sync.
#
# Keycloak serves its health endpoints on a management port that no Service exposes, and this Job
# has no right to read pods, so readiness is the master realm's OIDC discovery document: it is
# served only once Keycloak has started.
#
# The Job runs on the Keycloak image, which has bash but no curl: http_status speaks HTTP/1.1 over
# bash's /dev/tcp and reads only the status line. It is the script's one HTTP call; a caller that
# already defines a function of that name (the chart's script test) replaces it.
#
# Environment:
#   SMOKE_HOST      host name of the keycloak Service
#   SMOKE_PORT      its HTTP port (default 8080)
#   SMOKE_REALMS    space-separated realms whose OIDC discovery document must answer 200
#   SMOKE_ATTEMPTS  tries per check (default 3)
#   SMOKE_PAUSE     seconds between tries (default 5)
#   SMOKE_MAX_TIME  seconds one request may take, connect included (default 5)
set -u

HOST="${SMOKE_HOST:-}"
PORT="${SMOKE_PORT:-8080}"
ATTEMPTS="${SMOKE_ATTEMPTS:-3}"
PAUSE="${SMOKE_PAUSE:-5}"
MAX_TIME="${SMOKE_MAX_TIME:-5}"
failed=0

ok() { echo "OK    $*"; }
bad() { echo "FAIL  $*"; failed=1; }

# http_status <path>: GET http://$HOST:$PORT<path>; prints the status code, or 000 when nothing
# answers with a status line within MAX_TIME.
if ! declare -F http_status >/dev/null; then
  http_status() {
    local line=""
    # shellcheck disable=SC2016 # the inner script expands its own positional parameters
    line="$(timeout "$MAX_TIME" bash -c '
      exec 3<>"/dev/tcp/$1/$2" || exit 1
      printf "GET %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n" "$3" "$1" >&3
      IFS= read -r line <&3 && printf "%s" "$line"
    ' smoke-http "$HOST" "$PORT" "$1" 2>/dev/null)" || true
    if [[ "$line" =~ ^HTTP/[0-9.]+\ ([0-9]{3}) ]]; then
      echo "${BASH_REMATCH[1]}"
    else
      echo 000
    fi
  }
fi

# check_http <name> <path>: 200 within the attempts; an unreachable server counts as 000.
check_http() {
  local name="$1" path="$2" url="http://$HOST:$PORT$2" code="" i
  for ((i = 1; i <= ATTEMPTS; i++)); do
    code="$(http_status "$path")"
    if [[ "$code" == 200 ]]; then
      ok "$name: $url answered 200"
      return
    fi
    ((i < ATTEMPTS)) && sleep "$PAUSE"
  done
  bad "$name: $url answered ${code:-000}, want 200"
}

check_http "keycloak ready" "/realms/master/.well-known/openid-configuration"
read -r -a realms <<<"${SMOKE_REALMS:-}"
for realm in ${realms[@]+"${realms[@]}"}; do
  check_http "oidc discovery $realm" "/realms/$realm/.well-known/openid-configuration"
done

if ((failed)); then
  echo "smoke: FAILED"
  exit 1
fi
echo "smoke: all checks passed"
