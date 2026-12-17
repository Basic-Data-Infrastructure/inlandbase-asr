#!/usr/bin/env bash
# Adds the asr-service audience mapper (and, on Keycloak 26.8+, the bearer-only asr-service client the mapper
# needs in each realm) to the two clients whose tokens asr-service receives but
# whose clients did not name it as their audience, on a Keycloak whose realms ALREADY EXIST:
#
#   realm asr-admin, client asr-admin-portal        (the admin portal BFF)
#   realm asr-participant,   client external-claims-mapper  (the claims mapper's service account)
#
# It also gives asr-service's own Admin API account, asr-service-admin in both realms, the
# kc-admin-api default client scope: from Keycloak 26.8 the Admin REST API refuses (401) a token
# without the audience that scope adds, and the 26.8 migration adds it to admin-cli and
# security-admin-console only. A realm without the kc-admin-api scope runs a Keycloak older than
# 26.8 and needs nothing, so it is skipped; run the script again right after the 26.8 rollout.
#
# The realm files carry the same mappers, but `--import-realm` is skip-if-exists, so a realm file
# only reaches a fresh realm. This script is how a live realm (preview, dev, tst, acc) gets them.
# It is idempotent: a client that already has an oidc-audience-mapper for asr-service, the
# asr-service client, and a kc-admin-api scope already in place are left untouched, so it is safe
# to re-run.
#
# Usage:
#   KEYCLOAK_URL=https://id.preview.inlandbase.com KC_ADMIN_TOKEN=<master admin access token> \
#     scripts/keycloak/apply-asr-service-audience-mappers.sh [--check]
#   KEYCLOAK_URL is Keycloak's admin address, the one the admin API and the master-realm token
#   both use: the environment's public host (https://id.<env domain>) while it still serves the
#   admin console, its internal host (https://<adminConsole.internalHost> from the environment's
#   bdi-keycloak values), reachable only over the VPN, once adminConsole.onPublicHost is false
#   there. Take KC_ADMIN_TOKEN from the same address.
#
#   --check   write nothing; exit 3 when a client still lacks the mapper, a realm lacks the
#             bearer-only asr-service client, or asr-service-admin lacks the kc-admin-api scope;
#             exit 4 when the Participant Realm puts external-claims-mapper in a token it should
#             not be in (see below). Exit 4 wins when both hold.
#
# asr-service's Participant Realm tenant also accepts aud=external-claims-mapper, the audience of the
# claims mapper's own callback token. Keycloak puts that audience in a token only through an audience
# mapper naming it, or for a holder of one of its client roles. --check therefore also reports, as
# EXPOSED, every holder of an external-claims-mapper client role other than that client's own service
# account (a user, a group, a composite role, the default role) and every client or client scope with
# an audience mapper naming external-claims-mapper. The script never repairs either: removing a grant
# or a mapper is an administrator's call, and the apply mode does not look at them.
#
# KC_ADMIN_TOKEN is an access token of a master-realm admin (admin-cli). A master admin-cli token
# lives about 60 seconds, so fetch it right before the run. Exit 0 means everything above is in
# place (with --check: already was, and nothing is EXPOSED); any other exit means it is not.
set -euo pipefail

AUDIENCE="asr-service"
TARGETS=("asr-admin:asr-admin-portal" "asr-participant:external-claims-mapper")
ADMIN_API_SCOPE="kc-admin-api"
ADMIN_API_CLIENTS=("asr-admin:asr-service-admin" "asr-participant:asr-service-admin")

check_only=false
case "${1:-}" in
  "") ;;
  --check) check_only=true ;;
  *) echo "usage: $0 [--check]" >&2; exit 2 ;;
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

missing=0
for target in "${TARGETS[@]}"; do
  realm="${target%%:*}"
  client_id="${target#*:}"
  id="$(api GET "/admin/realms/$realm/clients?clientId=$client_id" \
    | python3 -c 'import json,sys; c=json.load(sys.stdin); print(c[0]["id"] if len(c)==1 else "")')"
  if [[ -z "$id" ]]; then
    echo "error: realm $realm has no client $client_id" >&2
    exit 1
  fi
  # Keycloak 26.8 puts an audience mapper's included.client.audience in a token only when a client of that name
  # exists in the realm (26.7 emitted it regardless), so the realm needs a bearer-only asr-service client too.
  has_audience_client="$(api GET "/admin/realms/$realm/clients?clientId=$AUDIENCE" \
    | python3 -c 'import json,sys; print(len(json.load(sys.stdin)) == 1)')"
  if [[ "$has_audience_client" == "True" ]]; then
    echo "ok       $realm has the bearer-only client $AUDIENCE"
  elif $check_only; then
    echo "MISSING  $realm has no client $AUDIENCE (Keycloak 26.8 drops aud=$AUDIENCE without it)"
    missing=$((missing + 1))
  else
    api POST "/admin/realms/$realm/clients" "$(AUDIENCE="$AUDIENCE" python3 -c '
import json, os
print(json.dumps({
    "clientId": os.environ["AUDIENCE"],
    "name": "asr-service (bearer-only audience anchor)",
    "enabled": True,
    "bearerOnly": True,
    "publicClient": False,
    "standardFlowEnabled": False,
    "implicitFlowEnabled": False,
    "directAccessGrantsEnabled": False,
    "serviceAccountsEnabled": False,
    "fullScopeAllowed": False,
}))')" >/dev/null
    echo "added    $realm now has the bearer-only client $AUDIENCE"
  fi
  present="$(api GET "/admin/realms/$realm/clients/$id/protocol-mappers/models" | AUDIENCE="$AUDIENCE" python3 -c '
import json, os, sys
aud = os.environ["AUDIENCE"]
print(any(m.get("protocolMapper") == "oidc-audience-mapper"
          and aud in (m.get("config", {}).get("included.client.audience"),
                      m.get("config", {}).get("included.custom.audience"))
          for m in json.load(sys.stdin)))')"
  if [[ "$present" == "True" ]]; then
    echo "ok       $realm/$client_id already carries aud=$AUDIENCE"
    continue
  fi
  if $check_only; then
    echo "MISSING  $realm/$client_id has no aud=$AUDIENCE mapper"
    missing=$((missing + 1))
    continue
  fi
  api POST "/admin/realms/$realm/clients/$id/protocol-mappers/models" "$(AUDIENCE="$AUDIENCE" python3 -c '
import json, os
print(json.dumps({
    "name": "asr-service-audience",
    "protocol": "openid-connect",
    "protocolMapper": "oidc-audience-mapper",
    "consentRequired": False,
    "config": {
        "included.client.audience": os.environ["AUDIENCE"],
        "id.token.claim": "false",
        "access.token.claim": "true",
    },
}))')" >/dev/null
  echo "added    $realm/$client_id now carries aud=$AUDIENCE"
done

for target in "${ADMIN_API_CLIENTS[@]}"; do
  realm="${target%%:*}"
  client_id="${target#*:}"
  scope_id="$(api GET "/admin/realms/$realm/client-scopes" | SCOPE="$ADMIN_API_SCOPE" python3 -c '
import json, os, sys
print(next((s["id"] for s in json.load(sys.stdin) if s["name"] == os.environ["SCOPE"]), ""))')"
  if [[ -z "$scope_id" ]]; then
    echo "skip     $realm has no $ADMIN_API_SCOPE scope (Keycloak before 26.8 needs none)"
    continue
  fi
  id="$(api GET "/admin/realms/$realm/clients?clientId=$client_id" \
    | python3 -c 'import json,sys; c=json.load(sys.stdin); print(c[0]["id"] if len(c)==1 else "")')"
  if [[ -z "$id" ]]; then
    echo "error: realm $realm has no client $client_id" >&2
    exit 1
  fi
  has_scope="$(api GET "/admin/realms/$realm/clients/$id/default-client-scopes" | SCOPE="$ADMIN_API_SCOPE" python3 -c '
import json, os, sys
print(any(s["name"] == os.environ["SCOPE"] for s in json.load(sys.stdin)))')"
  if [[ "$has_scope" == "True" ]]; then
    echo "ok       $realm/$client_id already has the $ADMIN_API_SCOPE scope"
  elif $check_only; then
    echo "MISSING  $realm/$client_id has no $ADMIN_API_SCOPE scope (Keycloak 26.8 refuses its Admin API calls)"
    missing=$((missing + 1))
  else
    api PUT "/admin/realms/$realm/clients/$id/default-client-scopes/$scope_id" >/dev/null
    echo "added    $realm/$client_id now has the $ADMIN_API_SCOPE scope"
  fi
done

if ! $check_only; then
  exit 0
fi

# The client whose audience asr-service's Participant Realm tenant accepts, and its realm.
GUARD_REALM="asr-participant"
GUARD_CLIENT="external-claims-mapper"
PAGE=100

# One URL path segment, percent-encoded.
enc() { python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"; }

# path (with a query string) -> prints every page of a paged admin collection, one JSON array per line.
api_pages() {
  local path=$1 first=0 page
  while :; do
    page="$(api GET "$path&first=$first&max=$PAGE")"
    printf '%s\n' "$page"
    (($(python3 -c 'import json, sys; print(len(json.load(sys.stdin)))' <<<"$page") < PAGE)) && break
    first=$((first + PAGE))
  done
}

exposed=0
expose() {
  echo "EXPOSED  $GUARD_REALM $*"
  exposed=$((exposed + 1))
}

realm_path="/admin/realms/$GUARD_REALM"
guard_id="$(api GET "$realm_path/clients?clientId=$GUARD_CLIENT" \
  | python3 -c 'import json,sys; c=json.load(sys.stdin); print(c[0]["id"] if len(c)==1 else "")')"
if [[ -z "$guard_id" ]]; then
  echo "error: realm $GUARD_REALM has no client $GUARD_CLIENT" >&2
  exit 1
fi
own_account="$(api GET "$realm_path/clients/$guard_id/service-account-user" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')"

# Holders of an external-claims-mapper client role: the users and groups holding it directly, and
# every realm or client role that includes it as a composite (the default role is one of those).
roles_exposed=$exposed
guard_roles="$(api GET "$realm_path/clients/$guard_id/roles" | python3 -c '
import json, sys
for r in json.load(sys.stdin):
    print(r["name"])')"
while IFS= read -r role; do
  [[ -z "$role" ]] && continue
  role_path="$realm_path/clients/$guard_id/roles/$(enc "$role")"
  users="$(api_pages "$role_path/users?briefRepresentation=true" | OWN="$own_account" python3 -c '
import json, os, sys
for line in sys.stdin:
    for u in json.loads(line):
        if u["id"] != os.environ["OWN"]:
            print(u["username"])')"
  while IFS= read -r user; do
    [[ -n "$user" ]] && expose "user $user holds $GUARD_CLIENT/$role"
  done <<<"$users"
  groups="$(api_pages "$role_path/groups?briefRepresentation=true" | python3 -c '
import json, sys
for line in sys.stdin:
    for g in json.loads(line):
        print(g.get("path") or g["name"])')"
  while IFS= read -r group; do
    [[ -n "$group" ]] && expose "group $group holds $GUARD_CLIENT/$role"
  done <<<"$groups"
done <<<"$guard_roles"

clients="$(api GET "$realm_path/clients")"
# "<role id> <label>" for every composite role of the realm and of each of its clients.
composites="$(api GET "$realm_path/roles?briefRepresentation=false" | python3 -c '
import json, sys
for r in json.load(sys.stdin):
    if r.get("composite"):
        kind = "default role " if r["name"].startswith("default-roles-") else "realm role "
        print(r["id"], kind + r["name"])')"
client_list="$(python3 -c '
import json, sys
for c in json.load(sys.stdin):
    print(c["id"], c["clientId"])' <<<"$clients")"
while IFS= read -r client; do
  composites+=$'\n'"$(api GET "$realm_path/clients/${client%% *}/roles?briefRepresentation=false" \
    | CLIENT="${client#* }" python3 -c '
import json, os, sys
for r in json.load(sys.stdin):
    if r.get("composite"):
        print(r["id"], "client role " + os.environ["CLIENT"] + "/" + r["name"])')"
done <<<"$client_list"
while IFS= read -r composite; do
  [[ -z "$composite" ]] && continue
  included="$(api GET "$realm_path/roles-by-id/${composite%% *}/composites/clients/$guard_id" \
    | python3 -c '
import json, sys
for r in json.load(sys.stdin):
    print(r["name"])')"
  while IFS= read -r role; do
    [[ -n "$role" ]] && expose "${composite#* } includes $GUARD_CLIENT/$role"
  done <<<"$included"
done <<<"$composites"
if ((exposed == roles_exposed)); then
  echo "ok       $GUARD_REALM/$GUARD_CLIENT roles are held by its own service account only"
fi

# Audience mappers naming external-claims-mapper, on any client or client scope. The two collections
# go to python through files: a realm's full JSON can outgrow the per-argument limit of argv.
mappers_exposed=$exposed
scan_dir="$(mktemp -d)"
trap 'rm -rf "$scan_dir"' EXIT
printf '%s' "$clients" >"$scan_dir/clients.json"
api GET "$realm_path/client-scopes" >"$scan_dir/scopes.json"
owners="$(GUARD="$GUARD_CLIENT" python3 -c '
import json, os, sys
def names_guard(owner):
    return any(m.get("protocolMapper") == "oidc-audience-mapper"
               and os.environ["GUARD"] in (m.get("config", {}).get("included.client.audience"),
                                           m.get("config", {}).get("included.custom.audience"))
               for m in owner.get("protocolMappers") or [])
with open(sys.argv[1]) as f:
    clients = json.load(f)
with open(sys.argv[2]) as f:
    scopes = json.load(f)
for c in clients:
    if names_guard(c):
        print("client " + c["clientId"])
for s in scopes:
    if names_guard(s):
        print("client scope " + s["name"])' "$scan_dir/clients.json" "$scan_dir/scopes.json")"
while IFS= read -r owner; do
  [[ -n "$owner" ]] && expose "$owner has an audience mapper naming $GUARD_CLIENT"
done <<<"$owners"
if ((exposed == mappers_exposed)); then
  echo "ok       $GUARD_REALM has no audience mapper naming $GUARD_CLIENT"
fi

if ((exposed > 0)); then
  exit 4
fi
if ((missing > 0)); then
  exit 3
fi
