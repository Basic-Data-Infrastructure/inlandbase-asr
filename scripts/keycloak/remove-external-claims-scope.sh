#!/usr/bin/env bash
# Removes the dead `external-claims` client scope from the Participant Realm (asr-participant) of a Keycloak
# whose realm ALREADY EXISTS. The realm files do not define the scope, but `--import-realm` is
# skip-if-exists, so a live realm (preview, dev, tst, acc) keeps it until this script runs.
#
# Usage:
#   KEYCLOAK_URL=https://id.preview.inlandbase.com KC_ADMIN_TOKEN=<master admin access token> \
#     scripts/keycloak/remove-external-claims-scope.sh [--check | --apply]
#   KEYCLOAK_URL is Keycloak's admin address, the one the admin API and the master-realm token
#   both use: the environment's public host (https://id.<env domain>) while it still serves the
#   admin console, its internal host (https://<adminConsole.internalHost> from the environment's
#   bdi-keycloak values), reachable only over the VPN, once adminConsole.onPublicHost is false
#   there. Take KC_ADMIN_TOKEN from the same address.
#
#   --check   (default) write nothing; report whether the scope is PRESENT or absent. Exit 3 while
#             the scope is present, exit 0 once it is absent.
#   --apply   remove the scope from the realm's default and optional default client scopes, from every client, then
#             delete it. A run on a realm without the scope changes nothing and exits 0.
#
# A request that answers non-2xx stops the script with exit 1 and an `error: <METHOD> <path> answered <status>`
# line. Every lookup runs before the first write, so a failed lookup changes nothing.
#
# The `legal_identifiers` scope and the `external-claims-mapper` client are not touched.
#
# KC_ADMIN_TOKEN is an access token of a master-realm admin (admin-cli). A master admin-cli token
# lives about 60 seconds, so fetch it right before the run.
set -euo pipefail

REALM="asr-participant"
SCOPE="external-claims"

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
  # The token goes in through a file descriptor, not argv, so it never shows in the process list.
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

# Realm default scope membership, and the clients that have the scope as a default or optional scope.
in_realm_list() { # default | optional -> True when the scope is in that realm default list
  api GET "$realm_path/default-$1-client-scopes" | SCOPE="$SCOPE" python3 -c '
import json, os, sys
print(any(s.get("name") == os.environ["SCOPE"] for s in json.load(sys.stdin)))'
}
default_scope=false
optional_default_scope=false
# Plain assignments, so a failed lookup aborts the script (errexit does not fire inside `[[ ]]`) before any write.
realm_default="$(in_realm_list default)"
realm_optional_default="$(in_realm_list optional)"
[[ "$realm_default" == "True" ]] && default_scope=true
[[ "$realm_optional_default" == "True" ]] && optional_default_scope=true
attached="$(api GET "$realm_path/clients" | SCOPE="$SCOPE" python3 -c '
import json, os, sys
scope = os.environ["SCOPE"]
for c in json.load(sys.stdin):
    for kind, key in (("default", "defaultClientScopes"), ("optional", "optionalClientScopes")):
        if scope in (c.get(key) or []):
            print(c["id"], kind, c["clientId"])')"

if ! $apply; then
  echo "PRESENT  $REALM has client scope $SCOPE"
  if $default_scope; then echo "PRESENT  $SCOPE is a realm default client scope"; fi
  if $optional_default_scope; then echo "PRESENT  $SCOPE is a realm optional default client scope"; fi
  while read -r _ kind client_id; do
    if [[ -n "$kind" ]]; then echo "PRESENT  $SCOPE is a $kind scope of client $client_id"; fi
  done <<<"$attached"
  exit 3
fi

if $default_scope; then
  api DELETE "$realm_path/default-default-client-scopes/$scope_id" >/dev/null
  echo "removed  $SCOPE from the realm default client scopes"
fi
if $optional_default_scope; then
  api DELETE "$realm_path/default-optional-client-scopes/$scope_id" >/dev/null
  echo "removed  $SCOPE from the realm optional default client scopes"
fi
while IFS= read -r line; do
  [[ -z "$line" ]] && continue
  client_uuid="${line%% *}"
  rest="${line#* }"
  kind="${rest%% *}"
  api DELETE "$realm_path/clients/$client_uuid/${kind}-client-scopes/$scope_id" >/dev/null
  echo "removed  $SCOPE from client ${rest#* } ($kind)"
done <<<"$attached"
api DELETE "$realm_path/client-scopes/$scope_id" >/dev/null
echo "deleted  client scope $SCOPE from $REALM"
