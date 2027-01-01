#!/usr/bin/env bash
# Turns off direct access grants (the password grant) on every client of the Participant Realm
# (realm `asr-participant`) on a Keycloak whose realm ALREADY EXISTS. A password grant mints a user's
# token outside the browser login flow, and so outside its second factor; no client of this realm
# needs one (the realm files carry the same setting, see ParticipantRealmPasswordGrantFilesTest).
#
# Every client is swept, not a fixed list, so a live realm's runtime-created system-… clients are
# covered too. The realm files carry the same change, but `--import-realm` is skip-if-exists, so a
# realm file only reaches a fresh realm; this script is how a live realm (preview, dev, tst, acc)
# gets it. It is idempotent: a client that already refuses the grant is left untouched.
#
# Usage:
#   KEYCLOAK_URL=https://id.preview.inlandbase.com KC_ADMIN_TOKEN=<master admin access token> \
#     scripts/keycloak/disable-participant-realm-password-grants.sh [--check]
#   KEYCLOAK_URL is Keycloak's admin address, the one the admin API and the master-realm token
#   both use: the environment's public host (https://id.<env domain>) while it still serves the
#   admin console, its internal host (https://<adminConsole.internalHost> from the environment's
#   bdi-keycloak values), reachable only over the VPN, once adminConsole.onPublicHost is false
#   there. Take KC_ADMIN_TOKEN from the same address.
#
#   --check   write nothing; exit 3 when a client still offers the password grant.
#
# KC_ADMIN_TOKEN is an access token of a master-realm admin (admin-cli). A master admin-cli token
# lives about 60 seconds, so fetch it right before the run. Exit 0 means no client offers the
# grant (or, with --check, none did); any other exit means one still does.
set -euo pipefail

REALM="asr-participant"

check_only=false
case "${1:-}" in
  "") ;;
  --check) check_only=true ;;
  *) echo "usage: $0 [--check]" >&2; exit 2 ;;
esac
: "${KEYCLOAK_URL:?set KEYCLOAK_URL to Keycloak's admin address: the public host, e.g. https://id.preview.inlandbase.com, or over the VPN the internal host once the environment's adminConsole.onPublicHost is false}"
: "${KC_ADMIN_TOKEN:?set KC_ADMIN_TOKEN to a master-realm admin access token}"
base="${KEYCLOAK_URL%/}"

# method, path, [-] -> prints the body; fails on any non-2xx status. With `-` the request body is
# read from stdin. Nothing secret ever goes on an argument list, which any user on the host can
# read with `ps`: the bearer header comes from a process substitution fed by the printf builtin,
# and a body (a client representation carries the client's `secret`) is streamed through stdin.
api() {
  local method=$1 path=$2 out status
  local args=(-sS -X "$method" -H 'Content-Type: application/json' -w '\n%{http_code}')
  if [[ "${3:-}" == "-" ]]; then
    args+=(--data-binary @-)
  fi
  out="$(curl -H @<(printf 'Authorization: Bearer %s\n' "$KC_ADMIN_TOKEN") "${args[@]}" "$base$path")"
  status="$(tail -n1 <<<"$out")"
  if [[ "$status" != 2* ]]; then
    echo "error: $method $path answered $status: $(sed '$d' <<<"$out")" >&2
    return 1
  fi
  sed '$d' <<<"$out"
}

# "<id> <clientId>" for every client that offers the password grant.
offering="$(api GET "/admin/realms/$REALM/clients?max=10000" | python3 -c '
import json, sys
for client in json.load(sys.stdin):
    if client.get("directAccessGrantsEnabled"):
        print(client["id"], client["clientId"])')"

if [[ -z "$offering" ]]; then
  echo "ok       no client of realm $REALM offers the password grant"
  exit 0
fi

while read -r id client_id; do
  if $check_only; then
    echo "OFFERS   $REALM/$client_id still offers the password grant"
    continue
  fi
  # The representation carries the client's secret, so it flows GET -> python -> PUT through
  # pipes only, never through an argument list (see api).
  api GET "/admin/realms/$REALM/clients/$id" | python3 -c '
import json, sys
client = json.load(sys.stdin)
client["directAccessGrantsEnabled"] = False
print(json.dumps(client))' | api PUT "/admin/realms/$REALM/clients/$id" - >/dev/null
  echo "disabled $REALM/$client_id no longer offers the password grant"
done <<<"$offering"

if $check_only; then
  exit 3
fi
