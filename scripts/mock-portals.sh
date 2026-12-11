#!/usr/bin/env bash
# Starts both portals' dev servers in mock mode, with no backend, for the mock toolbar's Portal switch:
# participant on http://localhost:5173, admin on http://localhost:5174. Ctrl-C stops both.
#
# A portal whose port is already taken is left alone, on the assumption that it is already running.
# The mock users are the ones bdi-core/portal-shared/src/auth/index.ts knows; override with PARTICIPANT_USER / ADMIN_USER.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PARTICIPANT_USER="${PARTICIPANT_USER:-arda}"
ADMIN_USER="${ADMIN_USER:-anneke}"

pids=()
# ${pids[@]+...}: macOS's bash 3.2 calls an empty array unbound under set -u.
trap 'kill ${pids[@]+"${pids[@]}"} 2>/dev/null || true' EXIT INT TERM

start() {
  local name="$1" dir="$2" port="$3" user="$4"
  if lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "$name: port $port is in use, assuming it is already running"
    return
  fi
  if [ ! -d "$dir/node_modules" ]; then
    echo "$name: no node_modules in $dir; run npm install there first" >&2
    exit 1
  fi
  (cd "$dir" && VITE_DATA_SOURCE=mock VITE_MOCK_USER="$user" npx vite --port "$port" --strictPort) &
  pids+=("$!")
}

start participant "$ROOT/asr-participant-portal/src/main/webui" 5173 "$PARTICIPANT_USER"
start admin "$ROOT/asr-admin-portal/src/main/webui" 5174 "$ADMIN_USER"

echo "Participant portal: http://localhost:5173   Admin portal: http://localhost:5174"
if [ "${#pids[@]}" -gt 0 ]; then
  wait
fi
