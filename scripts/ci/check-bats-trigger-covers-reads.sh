#!/usr/bin/env bash
# Proves that a change to a repository file a bats test reads starts the bats workflow.
#
#   scripts/ci/check-bats-trigger-covers-reads.sh [--workflow FILE] [--bats PATH]...
#                                                 # defaults .github/workflows/bats.yml,
#                                                 # scripts/test and infrastructure/bootstrap-runner/test
#
# Run from the repository root. The reads are derived, not listed: every `$REPO_ROOT/<path>`,
# `$ROOT/<path>` and `$ROOT_COPY/<path>` word in a *.bats or *.bash file under the --bats paths
# names a file the test opens, runs or copies. A word that names an existing file is a read.
# A word that names a directory, or nothing in this checkout (a file the test creates in its
# scratch directory), is not. For every read the check evaluates a push to main and a pull
# request against main with the matcher in lib/workflow-triggers.sh.
#
# A read under ctn-deploy/ or ctn-deploy-prod/ is excluded from the push evaluation only: the push
# trigger must never admit those directories (scripts/check-deploy-dirs-trigger-nothing.sh). It is
# still evaluated against the pull_request list.
#
# The derivation recognises only the three root variables named above. A read through another root
# variable, or through an alias assigned from one of them and later used without the prefix, is
# not seen; the inventory is exactly as complete as that pattern.
#
# Output: "ok <workflow> <event>: <path>", "excluded <path>: <why>" (push only) or
# "FINDING <workflow> <event>: <path> starts nothing", one line per read and event.
# Exit 0: every read starts the workflow. Exit 1: at least one finding. Exit 2: the check could
# not evaluate (yq or bash too old, no workflow file, no bats file, no read found, a workflow the
# matcher cannot read with certainty; the lib/workflow-triggers.sh header lists those cases).
set -uo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib/workflow-triggers.sh
source "$SCRIPT_DIR/lib/workflow-triggers.sh"

WORKFLOW=.github/workflows/bats.yml
BATS_PATHS=()
while (($# > 0)); do
  case $1 in
    --workflow) WORKFLOW=${2:-}; shift 2 || break ;;
    --bats) BATS_PATHS+=("${2:-}"); shift 2 || break ;;
    *) echo "error: unknown argument $1" >&2; exit 2 ;;
  esac
done
((${#BATS_PATHS[@]})) || BATS_PATHS=(scripts/test infrastructure/bootstrap-runner/test)

trigger_require_tools || exit 2
if [[ ! -f $WORKFLOW ]]; then
  echo "error: no workflow file $WORKFLOW (run from the repository root, or pass --workflow)" >&2
  exit 2
fi

for p in "${BATS_PATHS[@]}"; do
  if [[ ! -d $p && ! -f $p ]]; then
    echo "error: no bats file or directory at $p" >&2
    exit 2
  fi
done

# reads_of <path>...: the repository files the bats sources under the paths read, one per line.
# Returns 2, with the reason on stderr, when a source cannot be listed or read: a skipped source
# would hide its reads and let the check pass on an incomplete inventory. grep's status 1 (no
# match anywhere) is not an error; its status 2 (a file it could not read) is.
reads_of() {
  local p f words raw rc listing errors
  local -a sources=()
  listing=$(mktemp) || return 2
  errors=$(mktemp) || { rm -f "$listing"; return 2; }
  for p in "$@"; do
    if [[ -d $p ]]; then
      if ! find "$p" -type f \( -name '*.bats' -o -name '*.bash' \) -print0 >"$listing" 2>"$errors"; then
        echo "error: cannot read a bats source: cannot list $(printable "$p"): $(head -n 1 "$errors")" >&2
        rm -f "$listing" "$errors"
        return 2
      fi
      while IFS= read -r -d '' f; do sources+=("$f"); done <"$listing"
    elif [[ -f $p ]]; then
      sources+=("$p")
    fi
  done
  if ((${#sources[@]} == 0)); then
    rm -f "$listing" "$errors"
    return 0
  fi
  raw=$(grep -ohE '\$\{?(REPO_ROOT|ROOT|ROOT_COPY)\}?/[A-Za-z0-9_./@-]+' -- "${sources[@]}" 2>"$errors")
  rc=$?
  if ((rc > 1)); then
    echo "error: cannot read a bats source: $(head -n 1 "$errors")" >&2
    rm -f "$listing" "$errors"
    return 2
  fi
  rm -f "$listing" "$errors"
  [[ -n $raw ]] || return 0
  printf '%s\n' "$raw" | sed -E 's/^[^/]*\///; s/[./]+$//' | sort -u | while IFS= read -r words; do
    [[ -f $words ]] && printf '%s\n' "$words"
  done
  return 0
}

reads=$(reads_of "${BATS_PATHS[@]}") || exit 2
if [[ -z $reads ]]; then
  echo "error: no repository file read by a bats test under ${BATS_PATHS[*]}, the derivation matched nothing" >&2
  exit 2
fi

status=0
push_samples=()
all_samples=()
while IFS= read -r r; do
  all_samples+=("$r")
  case $r in
    ctn-deploy/* | ctn-deploy-prod/*)
      echo "excluded $r: deploy directories are held out of the push trigger" ;;
    *) push_samples+=("$r") ;;
  esac
done <<<"$reads"

WORK=$(mktemp -d) || exit 2
trap 'rm -rf "$WORK"' EXIT
name=${WORKFLOW##*/}
for event in push pull_request; do
  if [[ $event == push ]]; then samples=("${push_samples[@]}"); else samples=("${all_samples[@]}"); fi
  ((${#samples[@]})) || continue
  evaluated=$(trigger_evaluate "$WORKFLOW" "$event" "${samples[@]}")
  rc=$?
  if ((rc != 0)); then
    echo "error: cannot evaluate $(printable "$WORKFLOW")${evaluated:+: $evaluated}" >&2
    exit 2
  fi
  for s in "${samples[@]}"; do
    if [[ $'\n'$evaluated == *$'\n'"FIRES"$'\t'"$s"$'\t'* ]]; then
      echo "ok $name $event: $s"
    else
      echo "FINDING $name $event: $s starts nothing"
      status=1
    fi
  done
done
exit $status
