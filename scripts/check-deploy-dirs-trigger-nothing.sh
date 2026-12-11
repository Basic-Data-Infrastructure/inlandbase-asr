#!/usr/bin/env bash
# Proves that no push-triggered workflow fires for a commit that touches only
# ctn-deploy/ or ctn-deploy-prod/.
#
#   scripts/check-deploy-dirs-trigger-nothing.sh [workflows-dir]   # default .github/workflows
#
# Each workflow file's `push` trigger is evaluated for a push to main that changes
# the sample deploy files listed in SAMPLES: for every environment the release bot writes
# (dev, tst, preview, acc under ctn-deploy/; acc and prod under ctn-deploy-prod/), each values
# file under both names a filter may target, the ones in use (asr, keycloak) and the chart names
# (bdi-asr, bdi-keycloak), plus each tree's ladder.yaml. A push trigger fires when its branch
# filter admits main (a tags or tags-ignore trigger without branches never fires on a branch
# push) and its path filter admits at least one deploy file: no path filter at all
# admits everything, `paths` is evaluated in order with the last matching pattern winning
# and `!` negating, and `paths-ignore` excludes only the files its patterns match.
#
# Output: one verdict line per workflow file ("clean" or "FINDING <file> push: <why>"), the
# file name printed without control characters.
# Exit 0: every file is clean. Exit 1: at least one finding. Exit 2: the check could not
# evaluate, and stops at the first such file (yq missing or failing, no workflow file found,
# a file that does not parse, holds more than one YAML document or a map with a duplicate
# key, an `on` or `push` of a shape the check does not read, a push filter that is not a
# string or a non-empty list of non-empty strings, or a pattern outside printable ASCII or
# whose meaning, letter case or ref form GitHub's documentation does not settle).
# Needs mikefarah yq v4 and bash >= 4.4.
set -uo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=ci/lib/workflow-triggers.sh
source "$SCRIPT_DIR/ci/lib/workflow-triggers.sh"

WORKFLOWS_DIR="${1:-.github/workflows}"
SAMPLES=(
  ctn-deploy/ladder.yaml
  ctn-deploy/envs/dev/asr.values.yaml
  ctn-deploy/envs/dev/keycloak.values.yaml
  ctn-deploy/envs/dev/bdi-asr.values.yaml
  ctn-deploy/envs/dev/bdi-keycloak.values.yaml
  ctn-deploy/envs/tst/asr.values.yaml
  ctn-deploy/envs/tst/keycloak.values.yaml
  ctn-deploy/envs/tst/bdi-asr.values.yaml
  ctn-deploy/envs/tst/bdi-keycloak.values.yaml
  ctn-deploy/envs/preview/asr.values.yaml
  ctn-deploy/envs/preview/keycloak.values.yaml
  ctn-deploy/envs/preview/bdi-asr.values.yaml
  ctn-deploy/envs/preview/bdi-keycloak.values.yaml
  ctn-deploy/envs/acc/asr.values.yaml
  ctn-deploy/envs/acc/keycloak.values.yaml
  ctn-deploy/envs/acc/bdi-asr.values.yaml
  ctn-deploy/envs/acc/bdi-keycloak.values.yaml
  ctn-deploy-prod/ladder.yaml
  ctn-deploy-prod/envs/acc/asr.values.yaml
  ctn-deploy-prod/envs/acc/keycloak.values.yaml
  ctn-deploy-prod/envs/acc/bdi-asr.values.yaml
  ctn-deploy-prod/envs/acc/bdi-keycloak.values.yaml
  ctn-deploy-prod/envs/prod/asr.values.yaml
  ctn-deploy-prod/envs/prod/keycloak.values.yaml
  ctn-deploy-prod/envs/prod/bdi-asr.values.yaml
  ctn-deploy-prod/envs/prod/bdi-keycloak.values.yaml
)

trigger_require_tools || exit 2

if [[ ! -d $WORKFLOWS_DIR ]]; then
  echo "error: no workflows directory at $WORKFLOWS_DIR (run from the repository root, or pass the directory)" >&2
  exit 2
fi
shopt -s nullglob
files=("$WORKFLOWS_DIR"/*.yml "$WORKFLOWS_DIR"/*.yaml)
if ((${#files[@]} == 0)); then
  echo "error: no workflow file (*.yml, *.yaml) in $WORKFLOWS_DIR" >&2
  exit 2
fi
WORK=$(mktemp -d) || exit 2
trap 'rm -rf "$WORK"' EXIT
status=0
for f in "${files[@]}"; do
  evaluated=$(trigger_evaluate "$f" push "${SAMPLES[@]}")
  rc=$?
  name=$(printable "$f")
  if ((rc != 0)); then
    echo "error: cannot evaluate $name${evaluated:+: $evaluated}" >&2
    exit 2
  fi
  # The first sample the push trigger fires for is the reason; no line means it fires for none.
  first=${evaluated%%$'\n'*}
  reason=${first#FIRES$'\t'*$'\t'}
  if [[ -n $evaluated ]]; then
    echo "FINDING $name push: $reason"
    status=1
  else
    echo "clean   $name"
  fi
done
exit $status
