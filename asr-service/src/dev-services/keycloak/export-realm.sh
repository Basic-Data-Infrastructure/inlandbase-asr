#!/usr/bin/env sh
# Export a realm (including users) from a running Keycloak dev-services container.
#
# The running server holds a lock on the H2 file, so kc.sh export cannot use it
# directly. Workaround: copy the H2 db inside the container and export from the copy.
#
# Usage: export-realm.sh [-c|--credentials] [container] [realm] [outfile]
#   -c, --credentials  keep credential material in the export (plaintext client
#                      secrets, user password hashes). Default: strip user
#                      credentials and mask client secrets (requires jq).
#   container  docker container name/id   (default: auto-detect keycloak image)
#   realm      realm name                 (default: asr-participant)
#   outfile    output file on host        (default: <script dir>/<realm>-realm-export.json)
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

WITH_CREDENTIALS=0
while [ $# -gt 0 ]; do
    case $1 in
        -c|--credentials) WITH_CREDENTIALS=1; shift ;;
        -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        --) shift; break ;;
        -*) echo "ERROR: unknown option '$1' (see --help)" >&2; exit 1 ;;
        *) break ;;
    esac
done

CONTAINER=${1:-}
REALM=${2:-asr-participant}
OUTFILE=${3:-"$SCRIPT_DIR/$REALM-realm-export.json"}

if [ "$WITH_CREDENTIALS" -eq 0 ] && ! command -v jq >/dev/null 2>&1; then
    echo "ERROR: jq required to strip credentials (or use -c to keep them)" >&2
    exit 1
fi

if [ -z "$CONTAINER" ]; then
    CANDIDATES=$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /keycloak/ {print $1}')
    if [ -z "$CANDIDATES" ]; then
        echo "ERROR: no running keycloak container found" >&2
        exit 1
    fi
    # shellcheck disable=SC2086 # container names contain no whitespace
    set -- $CANDIDATES
    if [ "$#" -gt 1 ]; then
        echo "ERROR: multiple keycloak containers found, pass one explicitly:" >&2
        echo "$CANDIDATES" >&2
        exit 1
    fi
    CONTAINER=$1
fi

echo "Exporting realm '$REALM' from container '$CONTAINER' ..."

TMP_EXPORT=/tmp/realm-export-$$.json
docker exec "$CONTAINER" sh -c "
    set -eu
    mkdir -p /tmp/h2copy-$$
    cp /opt/keycloak/data/h2/keycloakdb.mv.db /tmp/h2copy-$$/
    /opt/keycloak/bin/kc.sh export \
        --realm '$REALM' \
        --file '$TMP_EXPORT' \
        --users same_file \
        --db dev-file \
        --db-url 'jdbc:h2:file:/tmp/h2copy-$$/keycloakdb;NON_KEYWORDS=VALUE'
" >/dev/null 2>&1 || {
    echo "ERROR: export failed, rerunning verbose:" >&2
    docker exec "$CONTAINER" /opt/keycloak/bin/kc.sh export \
        --realm "$REALM" --file "$TMP_EXPORT" --users same_file \
        --db dev-file --db-url "jdbc:h2:file:/tmp/h2copy-$$/keycloakdb;NON_KEYWORDS=VALUE" >&2 || true
    docker exec "$CONTAINER" rm -rf "/tmp/h2copy-$$" "$TMP_EXPORT"
    exit 1
}

docker cp "$CONTAINER:$TMP_EXPORT" "$OUTFILE"
docker exec "$CONTAINER" rm -rf "/tmp/h2copy-$$" "$TMP_EXPORT"

if [ "$WITH_CREDENTIALS" -eq 0 ]; then
    jq 'del(.users[]?.credentials)
        | (.clients[]? | select(has("secret")) | .secret) = "**********"' \
        "$OUTFILE" > "$OUTFILE.tmp"
    mv "$OUTFILE.tmp" "$OUTFILE"
    echo "Stripped user credentials, masked client secrets (use -c to keep them)."
fi

echo "Wrote $OUTFILE"
if [ "$WITH_CREDENTIALS" -eq 1 ]; then
    echo "NOTE: export contains plaintext client secrets and user password hashes."
    echo "      Fine for dev-services realm import; do not commit real credentials."
fi
