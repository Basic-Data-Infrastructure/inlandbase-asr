# The failed tests of one run of the nightly workflow. Sourced, never run.
#
# failed_tests_of_run <run_id> prints the run's failed test ids, one per line, sorted and
# unique. Callers depend on that and on nothing about where the ids come from: the source
# is the Playwright summary in the log of each red job and may become a JUnit artifact.
#
# A test id is `<file> › <describe> › <title>`: the log line without its timestamp, the
# `[project] ›` prefix and the `:line:col` after the file. Only the `N failed` block of the
# summary counts; `N flaky` follows it and is not a failure.
#
# Needs: gh, jq, GITHUB_REPOSITORY. Returns non-zero, with a message on stderr, when gh fails
# or answers something that is not JSON.

# failed_tests_from_log: read a job log on stdin, print the failed test ids.
failed_tests_from_log() {
  local esc
  esc="$(printf '\033')"
  sed "s/${esc}\[[0-9;]*[A-Za-z]//g" | awk '
    { sub(/^[0-9T:.-]+Z /, "") }
    /^[[:space:]]*[0-9]+ (failed|flaky|skipped|passed|did not run|interrupted)/ {
      in_failed = ($0 ~ /^[[:space:]]*[0-9]+ failed/)
      next
    }
    in_failed && /^[[:space:]]+\[[^]]*\] › / {
      line = $0
      sub(/^[[:space:]]+\[[^]]*\] › /, "", line)
      if (match(line, /^[^ ]+:[0-9]+:[0-9]+ /)) {
        file = substr(line, 1, RLENGTH - 1)
        sub(/:[0-9]+:[0-9]+$/, "", file)
        line = file " " substr(line, RLENGTH + 1)
      }
      sub(/[[:space:]]+$/, "", line)
      print line
    }
  ' | sort -u
}

failed_tests_of_run() {
  local run_id="$1" jobs_json job_ids job_id log found=""
  jobs_json="$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs?per_page=100" 2>&1)" \
    || { echo "gh api failed for the jobs of run $run_id: $jobs_json" >&2; return 1; }
  job_ids="$(printf '%s' "$jobs_json" | jq -r -s '
    [.[] | .jobs? // empty | .[]]
    | .[] | select(.conclusion | IN("failure", "timed_out")) | .id')" \
    || { echo "unexpected jobs response for run $run_id: $jobs_json" >&2; return 1; }
  for job_id in $job_ids; do
    log="$(gh api --allow-escape-sequences "repos/$GITHUB_REPOSITORY/actions/jobs/$job_id/logs" 2>&1)" \
      || { echo "gh api failed for the log of job $job_id: $log" >&2; return 1; }
    found+="$(printf '%s\n' "$log" | failed_tests_from_log)"$'\n'
  done
  printf '%s' "$found" | sed '/^$/d' | sort -u
}
