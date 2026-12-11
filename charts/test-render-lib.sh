# shellcheck shell=bash
# Helpers shared by the charts' render tests (charts/*/test-render.sh); sourced, never run.
#
# The sourcing script sets, before it sources this file:
#   CHART_DIR         the chart under test
#   ROOT              the repository root, mounted into the Docker fallback
#   WORK              its scratch directory, mounted into the Docker fallback
#   EMPTYDIR_MOUNTS   the mount paths at which every container must mount an emptyDir
# and gets pass, fail, FAILED (its exit status), tool, CONTAINERS, check_pull_policy,
# SECURITY_GAPS, EMPTYDIR_PHRASE, check_security_context, check_root_container, semver_cmp,
# SEMVER_ORDER, SEMVER_EQUAL, check_semver_cmp, RANGE_FORM, semver_satisfies and
# check_gateway_exposure.
# check_root_container also needs $CHART_DIR/ci/dev-values.yaml and the chart values key
# securityContext.container.runAsNonRoot.

# shellcheck disable=SC2034 # read by the sourcing script for its exit status
FAILED=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAILED=1; }

# mktemp makes WORK 0700. A tool image that runs as a non-root user (yq does) cannot read it
# on a Linux Docker host, which applies host permissions inside a bind mount.
chmod 755 "$WORK"

tool() { # helm|kubectl|yq, args...
  local name="$1" image
  shift
  if [ -z "${CHARTS_TOOLS_DOCKER_ONLY:-}" ] && command -v "$name" >/dev/null 2>&1; then
    "$name" "$@"
    return
  fi
  # The digests charts/check-charts.sh pins: helm 3.16.2, kubectl v1.31.2, yq 4.54.1.
  case "$name" in
    helm) image="${HELM_IMAGE:-alpine/helm@sha256:a19a2968fd672336d39771f6c899781424d725229148656dbc2a1e305003cdec}" ;;
    kubectl) image="${KUBECTL_IMAGE:-registry.k8s.io/kubectl@sha256:d31de5468fb5c0943358671e3dcf8e4d8281108027efd1f211262d09aedd5519}" ;;
    yq) image="${YQ_IMAGE:-mikefarah/yq@sha256:4b3d9475d65571d28cbb19544d3820ec2945e4c8b2f18279394282b8dc3a592e}" ;;
  esac
  # No network, as in check-charts.sh: a render that would fetch something (a remote
  # Kustomize base, a chart dependency) fails instead.
  docker run --rm -i --network none -v "$ROOT:$ROOT" -v "$WORK:$WORK" -w "$PWD" "$image" "$@"
}

CONTAINERS='select(.kind == "Deployment" or .kind == "Job") | .spec.template.spec | (.containers + (.initContainers // []))[] | .image + " " + .imagePullPolicy'

# check_pull_policy <label> <render file>: every container image rendered by digest
# (repo@sha256:...) is IfNotPresent, every one rendered by tag is Always.
check_pull_policy() {
  local label="$1" file="$2" line n=0 bad=""
  while IFS= read -r line; do
    # Blank and bare `null` lines are not containers and are not counted. CONTAINERS
    # yields "<image> <policy>" for every real container, so the skip drops no container.
    [[ -n "$line" && "$line" != null ]] || continue
    n=$((n + 1))
    if [[ "${line% *}" == *@sha256:* ]]; then
      [[ "${line##* }" == IfNotPresent ]] || bad+=" [$line: want IfNotPresent]"
    else
      [[ "${line##* }" == Always ]] || bad+=" [$line: want Always]"
    fi
  done < <(tool yq eval -N "$CONTAINERS" "$file")
  if [[ "$n" -gt 0 && -z "$bad" ]]; then
    pass "$label: all $n containers pull IfNotPresent by digest and Always by tag"
  else
    fail "$label: pull policy does not follow the image reference ($n containers):$bad"
  fi
}

# SECURITY_GAPS names, as <workload>/<container>, every container of every Deployment and Job
# that does not run non-root with a read-only root filesystem, no privilege escalation, every
# capability dropped and the RuntimeDefault seccomp profile, so a dropped securityContext turns
# check_security_context red. The pod or the container may carry runAsNonRoot and the seccomp
# profile, and a container's own value wins over the pod's (yq's // would treat a false as
# unset); the rest is per container. Each container also mounts an emptyDir at every path in
# EMPTYDIR_MOUNTS: the read-only root leaves nothing else to write to. Each chart's
# test-render.sh says why it needs each of its paths.
SECURITY_GAPS='select(.kind == "Deployment" or .kind == "Job") | .metadata.name as $w | .spec.template.spec as $pod
  | ($pod.containers + ($pod.initContainers // []))[]
  | select(
      (([.securityContext.runAsNonRoot, $pod.securityContext.runAsNonRoot] | map(select(. != null)) | .[0]) != true)
      or (.securityContext.readOnlyRootFilesystem != true)
      or (.securityContext.allowPrivilegeEscalation != false)
      or ((.securityContext.capabilities.drop // [] | map(select(. == "ALL")) | length) == 0)
      or ((.securityContext.seccompProfile.type // $pod.securityContext.seccompProfile.type) != "RuntimeDefault")'
for i in "${!EMPTYDIR_MOUNTS[@]}"; do
  SECURITY_GAPS+="
      or (((.volumeMounts // []) | map(select(.mountPath == \"${EMPTYDIR_MOUNTS[$i]}\")) | .[0].name) as \$mount$i
          | ((\$pod.volumes // []) | map(select(.name == \$mount$i and .emptyDir != null)) | length) == 0)"
done
SECURITY_GAPS+=')
  | $w + "/" + .name'

# EMPTYDIR_PHRASE: "an emptyDir at /tmp", or "emptyDirs at /tmp and <path>" for more than one.
if [[ "${#EMPTYDIR_MOUNTS[@]}" -eq 1 ]]; then
  EMPTYDIR_PHRASE="an emptyDir at ${EMPTYDIR_MOUNTS[0]}"
else
  EMPTYDIR_PHRASE="emptyDirs at ${EMPTYDIR_MOUNTS[0]}"
  for ((i = 1; i < ${#EMPTYDIR_MOUNTS[@]}; i++)); do
    EMPTYDIR_PHRASE+=" and ${EMPTYDIR_MOUNTS[$i]}"
  done
fi
unset i

# check_security_context <label> <render file>: SECURITY_GAPS finds no container, and at least
# one container is rendered.
check_security_context() {
  local label="$1" file="$2" n gaps
  n="$(tool yq eval -N "$CONTAINERS" "$file" | grep -c . || true)"
  gaps="$(tool yq eval -N "$SECURITY_GAPS" "$file" | sed '/^$/d' | tr '\n' ' ')"
  if [[ "$n" -gt 0 && -z "$gaps" ]]; then
    pass "$label: all $n containers run non-root, read-only, without escalation, capabilities dropped, seccomp RuntimeDefault, with $EMPTYDIR_PHRASE"
  else
    fail "$label: containers without the restrictive securityContext and $EMPTYDIR_PHRASE ($n containers): ${gaps:-none found, but no container rendered}"
  fi
}

# check_root_container <release>: a container that sets runAsNonRoot false overrides the pod's
# true, so SECURITY_GAPS reports it as a gap, not a pass.
check_root_container() {
  local release="$1"
  tool helm template "$release" "$CHART_DIR" -f "$CHART_DIR/ci/dev-values.yaml" \
    --set securityContext.container.runAsNonRoot=false >"$WORK/root-container.yaml"
  if [[ -n "$(tool yq eval -N "$SECURITY_GAPS" "$WORK/root-container.yaml" | sed '/^$/d')" ]]; then
    pass "dev+container runAsNonRoot false: reported as a securityContext gap"
  else
    fail "dev+container runAsNonRoot false: not reported; the pod's runAsNonRoot must not stand in for a container's false"
  fi
}

# semver_cmp <a> <b>: prints -1, 0 or 1 as a has lower, equal or higher SemVer 2.0.0 precedence
# than b. Build metadata (+...) is ignored. A partial core (N or N.M, as a requires.keycloak upper
# bound may be) is padded with zeros, so 2 compares as 2.0.0. A version without a pre-release is
# higher than the same core with one; pre-release identifiers compare left to right, numeric ones
# numerically and below alphanumeric ones, alphanumeric ones in ASCII order, and a shorter list of
# otherwise equal identifiers is lower.
semver_cmp() {
  local LC_ALL=C a="${1%%+*}" b="${2%%+*}" a_pre="" b_pre="" i x y
  local -a ac bc ap bp
  [[ "$a" == *-* ]] && a_pre="${a#*-}"
  [[ "$b" == *-* ]] && b_pre="${b#*-}"
  IFS=. read -ra ac <<<"${a%%-*}"
  IFS=. read -ra bc <<<"${b%%-*}"
  for i in 0 1 2; do
    x=$((10#${ac[i]:-0}))
    y=$((10#${bc[i]:-0}))
    ((x < y)) && { echo -1; return; }
    ((x > y)) && { echo 1; return; }
  done
  [[ -z "$a_pre" && -z "$b_pre" ]] && { echo 0; return; }
  [[ -z "$a_pre" ]] && { echo 1; return; }
  [[ -z "$b_pre" ]] && { echo -1; return; }
  IFS=. read -ra ap <<<"$a_pre"
  IFS=. read -ra bp <<<"$b_pre"
  for ((i = 0; i < ${#ap[@]} && i < ${#bp[@]}; i++)); do
    x="${ap[i]}"
    y="${bp[i]}"
    [[ "$x" == "$y" ]] && continue
    if [[ "$x" =~ ^[0-9]+$ && "$y" =~ ^[0-9]+$ ]]; then
      ((10#$x < 10#$y)) && echo -1 || echo 1
    elif [[ "$x" =~ ^[0-9]+$ ]]; then
      echo -1
    elif [[ "$y" =~ ^[0-9]+$ ]]; then
      echo 1
    else
      [[ "$x" < "$y" ]] && echo -1 || echo 1
    fi
    return
  done
  if ((${#ap[@]} < ${#bp[@]})); then echo -1; elif ((${#ap[@]} > ${#bp[@]})); then echo 1; else echo 0; fi
}

# check_semver_cmp: semver_cmp orders each adjacent pair of SEMVER_ORDER lower-then-higher, in both
# argument orders, and calls each SEMVER_EQUAL pair equal. SEMVER_ORDER is SemVer 2.0.0's own
# precedence example, plus a numeric identifier of two digits after one of one (rc.2 < rc.11), the
# alphanumeric identifier '-', which ASCII sorts below a digit but SemVer above a numeric identifier,
# and partial cores between full ones; SEMVER_EQUAL covers the zero padding, leading zeros in the
# core and the ignored build metadata.
SEMVER_ORDER=(1.0.0-0 1.0.0-- 1.0.0-SNAPSHOT 1.0.0-alpha 1.0.0-alpha.1 1.0.0-alpha.beta 1.0.0-beta 1.0.0-beta.2
  1.0.0-beta.11 1.0.0-rc.1 1.0.0-rc.2 1.0.0-rc.11 1.0.0 1.0.1 1.1 1.2.0 2 2.0.1 10.0.0)
SEMVER_EQUAL=("2 2.0.0" "2.1 2.1.0" "01.0.0 1.0.0" "1.0.0+build.5 1.0.0" "1.0.0-rc.1+x 1.0.0-rc.1")
check_semver_cmp() {
  local i lo hi pair bad=""
  for ((i = 1; i < ${#SEMVER_ORDER[@]}; i++)); do
    lo="${SEMVER_ORDER[i - 1]}"
    hi="${SEMVER_ORDER[i]}"
    [[ "$(semver_cmp "$lo" "$hi")" == -1 ]] || bad+=" [$lo < $hi]"
    [[ "$(semver_cmp "$hi" "$lo")" == 1 ]] || bad+=" [$hi > $lo]"
  done
  for pair in "${SEMVER_EQUAL[@]}"; do
    [[ "$(semver_cmp "${pair% *}" "${pair#* }")" == 0 ]] || bad+=" [${pair% *} == ${pair#* }]"
  done
  if [[ -z "$bad" ]]; then
    pass "semver_cmp: ${#SEMVER_ORDER[@]} versions in SemVer 2.0.0 order, ${#SEMVER_EQUAL[@]} pairs equal"
  else
    fail "semver_cmp misorders:$bad"
  fi
}

# RANGE_FORM matches a requires.keycloak range, '>=X.Y.Z[-pre] <N[.M[.P[-pre]]]': BASH_REMATCH[1]
# is its lower bound and BASH_REMATCH[3] its upper bound. The upper bound may be a bare major, as
# TDR-INLANDBASE-0087 writes it ('<N').
RANGE_FORM='^>=([0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?) <([0-9]+(\.[0-9]+(\.[0-9]+(-[0-9A-Za-z.-]+)?)?)?)$'

# semver_satisfies <version> <range>: succeeds when range has RANGE_FORM and version is at or
# above its lower bound and below its upper bound, by semver_cmp's precedence.
semver_satisfies() {
  [[ "$2" =~ $RANGE_FORM ]] || return 1
  local lower="${BASH_REMATCH[1]}" upper="${BASH_REMATCH[3]}"
  [[ "$(semver_cmp "$1" "$lower")" != -1 && "$(semver_cmp "$1" "$upper")" == -1 ]]
}

# check_gateway_exposure <release> <values file>: with exposure gateway the chart renders the routes
# it renders with exposure ingress, as HTTPRoutes. The gateway render holds no Ingress and no
# Certificate; every HTTPRoute has one hostname and attaches to the configured Gateway listener
# alone; every rule has one backend; and the (host, path, Service:port) set equals the Ingress
# render's, every Prefix path a PathPrefix. The ingress render holds no HTTPRoute. An exposure
# other than ingress or gateway, and certificate.enabled with exposure gateway, fail the render,
# each naming its key.
check_gateway_exposure() {
  local release="$1" values="$2" ing="$WORK/exposure-ingress.yaml" gw="$WORK/exposure-gateway.yaml" want got bad
  tool helm template "$release" "$CHART_DIR" -f "$values" >"$ing"
  tool helm template "$release" "$CHART_DIR" -f "$values" --set exposure=gateway --set certificate.enabled=false >"$gw"
  want="$(tool yq eval -N 'select(.kind == "Ingress") | .spec.rules[] as $r | $r.http.paths[]
    | $r.host + " " + .pathType + " " + .path + " " + .backend.service.name + ":" + (.backend.service.port.number | tostring)' "$ing" \
    | sed '/^$/d;s/ Prefix / prefix /' | sort)"
  got="$(tool yq eval -N 'select(.kind == "HTTPRoute") | .spec.hostnames[0] as $h | .spec.rules[] as $r | $r.matches[]
    | $h + " " + .path.type + " " + .path.value + " " + $r.backendRefs[0].name + ":" + ($r.backendRefs[0].port | tostring)' "$gw" \
    | sed '/^$/d;s/ PathPrefix / prefix /' | sort)"
  if [[ -z "$want" ]]; then
    fail "exposure: the ingress render of $(basename "$values") holds no Ingress path to compare"
  elif [[ "$want" == "$got" ]]; then
    pass "exposure gateway routes every host and path of $(basename "$values") to the Service port its Ingress does"
  else
    fail "exposure gateway routes differ from the Ingress render of $(basename "$values"): want [$want] got [$got]"
  fi
  bad="$(tool yq eval -N 'select(.kind == "Ingress" or .kind == "Certificate") | .kind + " " + .metadata.name' "$gw" | sed '/^$/d')"
  bad+="$(tool yq eval -N 'select(.kind == "HTTPRoute")
    | select((.spec.hostnames | length) != 1 or (.spec.parentRefs | length) != 1 or ([.spec.rules[] | select((.backendRefs | length) != 1)] | length) != 0)
    | " HTTPRoute " + .metadata.name' "$gw" | sed '/^$/d')"
  bad+="$(tool yq eval -N 'select(.kind == "HTTPRoute") | .spec.parentRefs[0] | select(.kind != "Gateway" or .namespace != "gateways" or .name != "public" or .sectionName != "https")
    | " parentRef " + .namespace + "/" + .name + "/" + .sectionName' "$gw" | sed '/^$/d')"
  bad+="$(tool yq eval -N 'select(.kind == "HTTPRoute") | " HTTPRoute in the ingress render: " + .metadata.name' "$ing" | sed '/^$/d')"
  if [[ -z "$bad" ]]; then
    pass "exposure gateway: no Ingress or Certificate, one hostname and one parent (gateways/public/https) per HTTPRoute; no HTTPRoute with exposure ingress"
  else
    fail "exposure: $bad"
  fi
  if tool helm template "$release" "$CHART_DIR" -f "$values" --set exposure=gateway --set certificate.enabled=true >/dev/null 2>"$WORK/err"; then
    fail "certificate.enabled with exposure gateway rendered instead of failing"
  elif grep -q 'certificate.enabled must be false' "$WORK/err"; then
    pass "certificate.enabled with exposure gateway fails the render, naming certificate.enabled"
  else
    fail "certificate.enabled with exposure gateway failed without naming certificate.enabled: $(cat "$WORK/err")"
  fi
  if tool helm template "$release" "$CHART_DIR" -f "$values" --set exposure=bogus >/dev/null 2>"$WORK/err"; then
    fail "exposure bogus rendered instead of failing"
  elif grep -q 'exposure must be ingress or gateway' "$WORK/err"; then
    pass "exposure bogus fails the render, naming exposure"
  else
    fail "exposure bogus failed without naming exposure: $(cat "$WORK/err")"
  fi
}
