#!/usr/bin/env bash
# Run an asr-service verify with per-line Maven timestamps, keep the log, and record where the time
# went (tools/build-timing/analyze.py). The exit code is the build's own.
#
#   tools/build-timing/timed-verify.sh [--repo <checkout>] <rung>          # a testing-support/verify rung
#   tools/build-timing/timed-verify.sh [--repo <checkout>] -- <mvn args>   # e.g. -- clean verify
#
# --repo measures another checkout (e.g. a dedicated worktree), so a measurement never shares a
# target/ with an IDE or a peer session. Logs and history live in $BUILD_TIMING_HOME (default
# ~/.local/state/cncl-bdi/build-timing), not under target/, so `clean` does not erase earlier runs.
set -uo pipefail

tools="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "${tools}/../.." && pwd)"
if [ "${1:-}" = "--repo" ]; then
    repo="$(cd "$2" && pwd)"
    shift 2
fi
module="${repo}/asr-service"

if [ "${1:-}" = "--" ]; then
    shift
    label="mvn $*"
    cmd=(mvn -B "$@")
else
    label="${1:-standard}"
    cmd=(testing-support/verify "${label}")
fi

home="${BUILD_TIMING_HOME:-${HOME}/.local/state/cncl-bdi/build-timing}"
mkdir -p "${home}"
log="${home}/verify-$(printf '%s' "${label}" | tr -c 'A-Za-z0-9._-' '_')-$(date +%Y%m%dT%H%M%S).log"

# A second build writing into the same target/ during the ITs yields NoClassDefFoundError reds that
# look like product defects. Refuse to start next to one rather than record a poisoned measurement.
others="$(pgrep -f 'plexus-classworlds|quarkus:dev' 2>/dev/null | while read -r pid; do
    cwd="$(lsof -a -p "${pid}" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
    case "${cwd}" in "${repo}"|"${repo}"/*) echo "${pid} ${cwd}" ;; esac
done)"
if [ -n "${others}" ]; then
    echo "timed-verify: another Maven/Quarkus process is running in this checkout:" >&2
    echo "${others}" >&2
    echo "timed-verify: its compiles would overwrite target/classes mid-run; stop it first" >&2
    exit 2
fi

export MAVEN_OPTS="${MAVEN_OPTS:-} -Dorg.slf4j.simpleLogger.showDateTime=true -Dorg.slf4j.simpleLogger.dateTimeFormat=HH:mm:ss.SSS"

# What else loads the host (other worktrees' builds, containers, jdtls) decides how comparable this
# run's wall time is; sample it on both sides of the build.
host_start="${log%.log}.host-start.json"
host_end="${log%.log}.host-end.json"
python3 "${tools}/analyze.py" --snapshot > "${host_start}"

echo "timed-verify: ${label} in ${module}; log=${log}"
start=$(date +%s)
(cd "${module}" && "${cmd[@]}") 2>&1 | tee "${log}"
rc=${PIPESTATUS[0]}
echo "timed-verify: ${label} exit=${rc} wall=$(( $(date +%s) - start ))s"
python3 "${tools}/analyze.py" --snapshot > "${host_end}"

python3 "${tools}/analyze.py" "${module}" --log "${log}" --rung "${label}" --exit-code "${rc}" \
    --host-start "${host_start}" --host-end "${host_end}" \
    | tee "${log%.log}.summary.txt"
exit "${rc}"
