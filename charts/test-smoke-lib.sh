# shellcheck shell=bash
# Helpers for the charts' smoke Job tests (charts/*/test-render.sh); sourced after
# test-render-lib.sh, never run. Needs its pass, fail, tool and WORK.
#
# gets: check_smoke_job, check_smoke_script_readonly and smoke_run.

# check_smoke_job <label> <render file> <Job name>: the render holds exactly one Job named so, that
# Job is the only object with an argocd.argoproj.io/hook annotation, the hook is PostSync, its
# delete policy is BeforeHookCreation, and the Job has no Secret volume and no valueFrom anywhere,
# so it carries no credential.
check_smoke_job() {
  local label="$1" file="$2" name="$3" jobs hooks got
  jobs="$(tool yq eval -N 'select(.kind == "Job") | .metadata.name' "$file" | sed '/^$/d;/^null$/d' | tr '\n' ' ')"
  hooks="$(tool yq eval -N 'select((.metadata.annotations // {}) | has("argocd.argoproj.io/hook")) | .kind + "/" + .metadata.name' "$file" \
    | sed '/^$/d;/^null$/d' | tr '\n' ' ')"
  if [[ "$hooks" == "Job/$name " ]]; then
    pass "$label: Job/$name is the only Argo CD hook"
  else
    fail "$label: Argo CD hooks are '$hooks', want only 'Job/$name '"
  fi
  if [[ "$jobs" == *"$name "* && "$(grep -o "$name " <<<"$jobs" | wc -l | tr -d ' ')" == 1 ]]; then
    pass "$label: exactly one Job named $name"
  else
    fail "$label: Jobs are '$jobs', want exactly one named $name"
  fi
  got="$(tool yq eval -N "select(.kind == \"Job\" and .metadata.name == \"$name\") | .metadata.annotations.\"argocd.argoproj.io/hook\" + \" \" + .metadata.annotations.\"argocd.argoproj.io/hook-delete-policy\"" "$file" | sed '/^$/d;/^null$/d')"
  if [[ "$got" == "PostSync BeforeHookCreation" ]]; then
    pass "$label: Job/$name is a PostSync hook with delete policy BeforeHookCreation"
  else
    fail "$label: Job/$name hook and delete policy are '$got', want 'PostSync BeforeHookCreation'"
  fi
  # One line per Secret or projected volume and per valueFrom entry.
  got="$(tool yq eval -N "select(.kind == \"Job\" and .metadata.name == \"$name\")
    | (((.spec.template.spec.volumes // [])[] | select(.secret != null or .projected != null) | \"volume \" + .name),
      (.. | select(tag == \"!!map\" and has(\"valueFrom\")) | \"valueFrom \" + (.name // \"\")))" "$file" \
    | sed '/^$/d;/^null$/d' | tr '\n' ',')"
  if [[ -z "$got" ]]; then
    pass "$label: Job/$name has no Secret volume and no valueFrom"
  else
    fail "$label: Job/$name has a Secret volume or valueFrom: $got"
  fi
}

# check_smoke_script_readonly <label> <script>: no token of the script is a curl write: -X, -d, a
# cluster of short flags holding X or d, --data*, POST, PUT, PATCH or DELETE. A token is a run of
# characters between whitespace, quotes, = ; ( ) < > | & and $, so a longer word that only contains
# one of them (read-only, update) is not a hit.
check_smoke_script_readonly() {
  local label="$1" script="$2" hits
  hits="$(tr -s " \t\n\"'=;()<>|&\$" '\n' <"$script" | grep -E '^(-[A-Za-z]*[Xd][A-Za-z]*|--data.*|POST|PUT|PATCH|DELETE)$' | sort -u | tr '\n' ' ' || true)"
  if [[ -z "$hits" ]]; then
    pass "$label: the script holds no -X, -d, --data, POST, PUT, PATCH or DELETE"
  else
    fail "$label: the script holds write words: $hits"
  fi
}

# smoke_run <script> <routes file> [NAME=value ...]: runs the script under bash with the given
# variables, no retries and no pause, and its HTTP call stubbed both ways the scripts make one: a
# curl stub in front of PATH (the asr script), and an exported http_status <path> function, which
# the keycloak script takes in place of its own /dev/tcp one. Both answer by the routes file, one
# "<URL substring> <status> [<body file>]" per line, the first line whose substring is in the URL
# (or path) winning; status exit7 is an unreachable server (000, and curl's exit 7), and a URL no
# line matches counts as unreachable too. A service account directory with a token is made for it.
# The script's output is left in SMOKE_OUT and its exit status in SMOKE_STATUS.
smoke_run() {
  local script="$1" routes="$2"
  shift 2
  mkdir -p "$WORK/smoke-stub" "$WORK/smoke-sa"
  echo stub-token >"$WORK/smoke-sa/token"
  cat >"$WORK/smoke-stub/curl" <<'STUB'
#!/usr/bin/env bash
out="" url=""
while (($#)); do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -w | --max-time | --cacert | -H) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
status=exit7 body=""
while read -r pattern code file; do
  [[ -n "$pattern" && "$url" == *"$pattern"* ]] || continue
  status="$code" body="${file:-}"
  break
done <"$SMOKE_STUB_ROUTES"
if [[ "$status" == exit7 ]]; then
  printf '000'
  exit 7
fi
[[ -z "$out" || -z "$body" ]] || cat "$body" >"$out"
printf '%s' "$status"
STUB
  chmod +x "$WORK/smoke-stub/curl"
  SMOKE_STATUS=0
  SMOKE_OUT="$(
    http_status() {
      local pattern code file
      while read -r pattern code file; do
        [[ -n "$pattern" && "$1" == *"$pattern"* ]] || continue
        if [[ "$code" == exit7 ]]; then echo 000; else echo "$code"; fi
        return
      done <"$SMOKE_STUB_ROUTES"
      echo 000
    }
    export -f http_status
    env "$@" SMOKE_STUB_ROUTES="$routes" SMOKE_ATTEMPTS=1 SMOKE_PAUSE=0 SMOKE_SA_DIR="$WORK/smoke-sa" \
      PATH="$WORK/smoke-stub:$PATH" bash "$script" 2>&1
  )" || SMOKE_STATUS=$?
}

# expect_smoke <label> <want> <pattern>: SMOKE_STATUS and SMOKE_OUT, from smoke_run, as wanted:
# green is exit 0 with no FAIL line; red is exit 1 with a FAIL line matching the ERE pattern, so a
# red names the check that failed.
expect_smoke() {
  local label="$1" want="$2" pattern="${3:-}"
  if [[ "$want" == green ]]; then
    if [[ "$SMOKE_STATUS" == 0 ]] && ! grep -q '^FAIL' <<<"$SMOKE_OUT"; then
      pass "$label: green"
    else
      fail "$label: want green, got exit $SMOKE_STATUS:
$SMOKE_OUT"
    fi
  elif [[ "$SMOKE_STATUS" == 1 ]] && grep -qE "^FAIL  .*($pattern)" <<<"$SMOKE_OUT"; then
    pass "$label: red, naming '$pattern'"
    grep '^FAIL' <<<"$SMOKE_OUT" | sed 's/^/        /'
  else
    fail "$label: want red naming '$pattern', got exit $SMOKE_STATUS:
$SMOKE_OUT"
  fi
}
