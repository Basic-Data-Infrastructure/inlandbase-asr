#!/usr/bin/env bash
# Proves that a change to a Keycloak file a test reads starts the workflow that runs the test.
#
#   scripts/ci/check-keycloak-paths-trigger-tests.sh [workflows-dir]    # default .github/workflows
#   scripts/ci/check-keycloak-paths-trigger-tests.sh --drift [test-source-root [workflows-dir]]
#                                                     # defaults asr-service/src/test, .github/workflows
#
# Run from the repository root. The table in ROWS pairs a sample path with the workflow file that
# must start for a change to only that path. For every row the check evaluates a push to main and
# a pull request against main, with the matcher in lib/workflow-triggers.sh.
#
# Rule (a), the asr-service-ci rows: every `"../<path>` literal in asr-service/src/test/** whose
# path contains "keycloak" is a file a test reads outside asr-service/. Each is listed with a file
# that exists, or, where the literal is a directory prefix, with a file under it. A path built
# by concatenation is read as a pattern: a `"../<prefix>"` literal followed by `+`, with any
# further string literals of the same expression, counts when one of its literals mentions
# "keycloak"; a row covers it when the row's file starts with the prefix and contains each
# later literal in order. The grep sees one source line at a time, so a concatenation
# continued over several lines is read only up to the end of its first line. The `--drift`
# mode re-runs that grep and fails when a path has no row.
# Rule (b), the keycloak-readonly-start rows: one existing file under each path of that
# workflow's push list, except the root build files (pom.xml, mvnw, .mvn/**). The `--drift`
# mode reads that push list from the workflow file and fails when a path has no row whose file
# the path admits. The files that workflow's start tests read are the ones it renders from
# those paths, so the list is the one source of truth; pull_request adds only the
# ctn-deploy values, which the deploy-dirs check keeps out of every push trigger.
#
# Output: one line per row and event, "ok <workflow> <event>: <sample>" or "FINDING <workflow>
# <event>: <sample> starts nothing". With --drift: "ok <path>" or "DRIFT <path>: no table row"
# per path, rule (b) paths named "<workflow> <path>".
# Exit 0: every row passes. Exit 1: at least one finding. Exit 2: the check could not evaluate
# (yq or bash too old, no workflow file for a row, a sample that does not exist, a workflow the
# matcher cannot read with certainty; the lib/workflow-triggers.sh header lists those cases).
set -uo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib/workflow-triggers.sh
source "$SCRIPT_DIR/lib/workflow-triggers.sh"

# What only KeycloakVersionPinTest reads, so a change to it does not need the whole asr-service
# build: the two deployment manifests whose image pin it compares, and the chart whose values,
# Chart.yaml and per-environment ci values it compares them with. A `../`-literal under one of
# these prefixes or equal to one of these paths gets no row.
PIN_TEST_ONLY=(
  infrastructure/azure-cluster/keycloak/deployment.yaml
  infrastructure/azure-cluster/envs/components/keycloak/master-users.yaml
  charts/bdi-keycloak/
)

RULE_A_WF=asr-service-ci.yml
RULE_B_WF=keycloak-readonly-start.yml
# The push paths of RULE_B_WF that are no Keycloak file: the root build files.
RULE_B_ROOT_BUILD=(pom.xml mvnw '.mvn/**')

ROWS=(
  # Rule (a)
  asr-service-ci.yml:infrastructure/azure-cluster/envs/acc/keycloak/ctn-members.json
  asr-service-ci.yml:infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-admin-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-participant-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/envs/dev/keycloak/realms/asr-participant-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/envs/tst/keycloak/realms/asr-participant-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/keycloak/apply-email-as-username.sh
  asr-service-ci.yml:infrastructure/azure-cluster/keycloak/realms/asr-admin-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json
  asr-service-ci.yml:infrastructure/azure-cluster/keycloak/realms/eherkenning-sim-realm.json
  asr-service-ci.yml:keycloak/core-realms/asr-admin.yaml
  asr-service-ci.yml:keycloak/core-realms/asr-participant.yaml
  asr-service-ci.yml:keycloak/realms/asr-participant.yaml
  asr-service-ci.yml:scripts/keycloak/apply-asr-service-audience-mappers.sh
  asr-service-ci.yml:scripts/keycloak/disable-participant-realm-password-grants.sh
  asr-service-ci.yml:scripts/keycloak/remove-external-claims-scope.sh
  asr-service-ci.yml:scripts/keycloak/remove-service-account-mappers.sh
  # Rule (b)
  keycloak-readonly-start.yml:charts/bdi-keycloak/Chart.yaml
  keycloak-readonly-start.yml:charts/render-argo-app.sh
  keycloak-readonly-start.yml:keycloak/build-image.sh
  keycloak-readonly-start.yml:keycloak-theme/build.sh
  keycloak-readonly-start.yml:asr-service/src/dev-services/keycloak/asr-participant-realm.json
  keycloak-readonly-start.yml:infrastructure/azure-cluster/apps/keycloak.yaml
  keycloak-readonly-start.yml:infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json
  keycloak-readonly-start.yml:infrastructure/azure-cluster/envs/dev/keycloak/realms/asr-participant-realm.json
  keycloak-readonly-start.yml:.github/workflows/keycloak-readonly-start.yml
)

row_wf() { printf '%s' "${1%%:*}"; }
row_sample() { printf '%s' "${1#*:}"; }

# samples_of <workflow>: fills SAMPLES with the table's sample paths for the workflow.
samples_of() {
  local row
  SAMPLES=()
  for row in "${ROWS[@]}"; do
    [[ $(row_wf "$row") == "$1" ]] && SAMPLES+=("$(row_sample "$row")")
  done
  return 0
}

# is_pin_test_only <path>: the path, `../` stripped, is one only KeycloakVersionPinTest reads.
is_pin_test_only() {
  local p=$1 x
  for x in "${PIN_TEST_ONLY[@]}"; do
    if [[ $x == */ ]]; then [[ $p == "$x"* ]] && return 0; else [[ $p == "$x" ]] && return 0; fi
  done
  return 1
}

# row_covers <row-sample> <prefix> [<literal>...]: the sample is the prefix, or a file under the
# prefix read as a directory, and for a concatenated path also contains each literal in order.
row_covers() {
  local sample=$1 prefix=$2 rest lit
  shift 2
  if (($# == 0)); then
    [[ $sample == "$prefix" || $sample == "${prefix%/}/"* ]]
    return
  fi
  [[ $sample == "$prefix"* ]] || return 1
  rest=${sample#"$prefix"}
  for lit in "$@"; do
    [[ $rest == *"$lit"* ]] || return 1
    rest=${rest#*"$lit"}
  done
}

# path_literals: the literals to check, one per line, a concatenated path as its string
# literals joined by a tab, the first being the prefix.
path_literals() {
  local root=$1 expr lits l
  grep -rhoE '"\.\./[^"]*"[[:space:]]*\+[^;)]*' "$root" | while IFS= read -r expr; do
    lits=$(grep -oE '"[^"]*"' <<<"$expr" | tr -d '"' | paste -sd$'\t' -)
    [[ $lits == *keycloak* ]] || continue
    l=${lits#../}
    printf '%s\n' "$l"
  done
  grep -rhoE '"\.\./[^"]*keycloak[^"]*' "$root" | sed 's/^"\.\.\///'
}

# drift_sources <root>: every keycloak path read by a test under <root> has a rule (a) row.
drift_sources() {
  local root=$1 entry p sample covered status=0 found=false
  local -a parts
  samples_of "$RULE_A_WF"
  while IFS= read -r entry; do
    IFS=$'\t' read -ra parts <<<"$entry"
    p=${parts[0]}
    is_pin_test_only "$p" && continue
    found=true
    covered=false
    for sample in "${SAMPLES[@]}"; do
      if row_covers "$sample" "${parts[@]}"; then covered=true; break; fi
    done
    if $covered; then
      echo "ok ${entry//$'\t'/ + }"
    else
      echo "DRIFT ${entry//$'\t'/ + }: no table row"
      status=1
    fi
  done < <(path_literals "$root" | sort -u)
  if ! $found; then
    echo "error: no keycloak path literal under $root, the rule (a) grep matched nothing" >&2
    return 2
  fi
  return $status
}

# drift_workflow <workflows-dir>: every Keycloak push path of RULE_B_WF admits a rule (b) row's
# file.
drift_workflow() {
  local file=$1/$RULE_B_WF paths p sample covered status=0 root
  if [[ ! -f $file ]]; then
    echo "error: no workflow file $file" >&2
    return 2
  fi
  paths=$(yq_items "$file" '.on.push.paths') || { echo "error: cannot read the push paths of $file" >&2; return 2; }
  if [[ -z $paths ]]; then
    echo "error: $file lists no push paths" >&2
    return 2
  fi
  samples_of "$RULE_B_WF"
  TRIGGER_SAMPLES=("${SAMPLES[@]}")
  while IFS= read -r p; do
    for root in "${RULE_B_ROOT_BUILD[@]}"; do [[ $p == "$root" ]] && continue 2; done
    check_pattern "$p" "$p" path >&2 || { echo "error: cannot read the push path $(printable "$p") of $file" >&2; return 2; }
    covered=false
    for sample in "${SAMPLES[@]}"; do
      if glob_matches "$p" "$sample"; then covered=true; break; fi
    done
    if $covered; then
      echo "ok $RULE_B_WF $p"
    else
      echo "DRIFT $RULE_B_WF $p: no table row"
      status=1
    fi
  done <<<"$paths"
  return $status
}

# drift <test-source-root> <workflows-dir>: both directions; the worst status wins.
drift() {
  local a b
  [[ -d $1 ]] || {
    echo "error: no test source directory at $1 (run from the repository root, or pass the directory)" >&2
    return 2
  }
  trigger_require_tools || return 2
  drift_sources "$1"; a=$?
  drift_workflow "$2"; b=$?
  ((a == 2 || b == 2)) && return 2
  return $((a | b))
}

if [[ ${1:-} == --drift ]]; then
  drift "${2:-asr-service/src/test}" "${3:-.github/workflows}"
  exit $?
fi

WORKFLOWS_DIR="${1:-.github/workflows}"
trigger_require_tools || exit 2
if [[ ! -d $WORKFLOWS_DIR ]]; then
  echo "error: no workflows directory at $WORKFLOWS_DIR (run from the repository root, or pass the directory)" >&2
  exit 2
fi

workflows=()
for row in "${ROWS[@]}"; do
  [[ " ${workflows[*]:-} " == *" $(row_wf "$row") "* ]] || workflows+=("$(row_wf "$row")")
  if [[ ! -e $(row_sample "$row") ]]; then
    echo "error: sample $(row_sample "$row") does not exist (run from the repository root)" >&2
    exit 2
  fi
done

WORK=$(mktemp -d) || exit 2
trap 'rm -rf "$WORK"' EXIT
status=0
for wf in "${workflows[@]}"; do
  file=$WORKFLOWS_DIR/$wf
  if [[ ! -f $file ]]; then
    echo "error: no workflow file $file" >&2
    exit 2
  fi
  samples_of "$wf"
  samples=("${SAMPLES[@]}")
  for event in push pull_request; do
    evaluated=$(trigger_evaluate "$file" "$event" "${samples[@]}")
    rc=$?
    if ((rc != 0)); then
      echo "error: cannot evaluate $(printable "$file")${evaluated:+: $evaluated}" >&2
      exit 2
    fi
    for s in "${samples[@]}"; do
      if [[ $'\n'$evaluated == *$'\n'"FIRES"$'\t'"$s"$'\t'* ]]; then
        echo "ok $wf $event: $s"
      else
        echo "FINDING $wf $event: $s starts nothing"
        status=1
      fi
    done
  done
done
exit $status
