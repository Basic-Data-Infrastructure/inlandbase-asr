#!/usr/bin/env bash
# Removes the default `Client Host`, `Client ID`, and `Client IP Address` protocol mappers from the
# `service_account` client scope in the Participant Realm (asr-participant) of a Keycloak whose realm ALREADY EXISTS.
#
# Usage:
#   KEYCLOAK_URL=https://id.preview.inlandbase.com KC_ADMIN_TOKEN=<master admin access token> \
#     scripts/keycloak/remove-service-account-mappers.sh [--check | --apply]
#   KEYCLOAK_URL is Keycloak's admin address, the one the admin API and the master-realm token
#   both use: the environment's public host (https://id.<env domain>) while it still serves the
#   admin console, its internal host (https://<adminConsole.internalHost> from the environment's
#   bdi-keycloak values), reachable only over the VPN, once adminConsole.onPublicHost is false
#   there. Take KC_ADMIN_TOKEN from the same address.
#
#   --check   (default) write nothing; report whether the mappers are PRESENT or absent. Exit 3 while
#             any target mapper is present, exit 0 once all are absent.
#   --apply   delete the target mappers from the service_account client scope. A run on a realm without
#             these mappers changes nothing and exits 0.
#
# A request that answers non-2xx stops the script with exit 1 and an `error: <METHOD> <path> answered <status>`
# line. All lookups finish before the first DELETE, but --apply deletes one mapper at a time: a failure part-way (a
# master admin-cli token lives about 60 seconds) leaves the rest in place. Fetch a fresh token and rerun; a rerun
# removes only what is still there.
set -euo pipefail

REALM="asr-participant"
SCOPE="service_account"
# The default mappers to remove, as "<mapper name>=<session note it reads>". A mapper is removed only when BOTH its name
# and its session note match one entry, so a custom mapper reading the same note under another name is left alone.
TARGET_MAPPERS=("Client Host=clientHost" "Client ID=client_id" "Client IP Address=clientAddress")

apply=false
case "${1:-}" in
  ""|--check) ;;
  --apply) apply=true ;;
  *) echo "usage: $0 [--check | --apply]" >&2; exit 2 ;;
esac
: "${KEYCLOAK_URL:?set KEYCLOAK_URL to Keycloak's admin address: the public host, e.g. https://id.preview.inlandbase.com, or over the VPN the internal host once the environment's adminConsole.onPublicHost is false}"
: "${KC_ADMIN_TOKEN:?set KC_ADMIN_TOKEN to a master-realm admin access token}"
base="${KEYCLOAK_URL%/}"

# method, path, [body] -> prints the body; fails on any non-2xx status.
api() {
  local method=$1 path=$2 body=${3:-} out status
  local args=(-sS -X "$method" -H 'Content-Type: application/json' -w '\n%{http_code}')
  [[ -n "$body" ]] && args+=(--data "$body")
  out="$(curl "${args[@]}" -H @<(printf 'Authorization: Bearer %s\n' "$KC_ADMIN_TOKEN") "$base$path")"
  status="$(tail -n1 <<<"$out")"
  if [[ "$status" != 2* ]]; then
    echo "error: $method $path answered $status: $(sed '$d' <<<"$out")" >&2
    return 1
  fi
  sed '$d' <<<"$out"
}

realm_path="/admin/realms/$REALM"

scope_id="$(api GET "$realm_path/client-scopes" | SCOPE="$SCOPE" python3 -c '
import json, os, sys
ids = [s["id"] for s in json.load(sys.stdin) if s.get("name") == os.environ["SCOPE"]]
print(ids[0] if ids else "")')"

if [[ -z "$scope_id" ]]; then
  echo "absent   $REALM has no client scope $SCOPE"
  exit 0
fi

mappers_to_remove="$(api GET "$realm_path/client-scopes/$scope_id/protocol-mappers/models" \
  | TARGETS="$(printf '%s\n' "${TARGET_MAPPERS[@]}")" python3 -c '
import json, os, sys
targets = dict(line.split("=", 1) for line in os.environ["TARGETS"].splitlines() if line)
for m in json.load(sys.stdin):
    name = m.get("name", "")
    note = (m.get("config") or {}).get("user.session.note", "")
    if name in targets and targets[name] == note:
        print(m["id"], name)
')"

if [[ -z "$mappers_to_remove" ]]; then
  echo "absent   $SCOPE client scope has no default session note mappers"
  exit 0
fi

if ! $apply; then
  while read -r mapper_id name; do
    echo "PRESENT  $SCOPE scope has mapper \"$name\" ($mapper_id)"
  done <<<"$mappers_to_remove"
  exit 3
fi

while read -r mapper_id name; do
  api DELETE "$realm_path/client-scopes/$scope_id/protocol-mappers/models/$mapper_id" >/dev/null
  echo "removed  mapper \"$name\" ($mapper_id) from $SCOPE scope"
done <<<"$mappers_to_remove"

echo "done     all default session note mappers removed from $SCOPE in $REALM"
