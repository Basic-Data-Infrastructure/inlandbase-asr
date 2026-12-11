#!/usr/bin/env bats
# The network a design's npm ci runs on (tools/design-preview/install-network.sh): its one way out is a
# CONNECT through the proxy to registry.npmjs.org:443; every other attempt fails, each in its own way.
# Also its self-check, its teardown, and build.sh when it cannot be brought up. Needs Docker and the
# public registry, nothing else; without Docker the cases fail.
#
# Run: nix-shell -p bats jq --run 'bats scripts/test/design-preview-install-network.bats'

setup_file() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export REPO_ROOT
  DESIGN_IMAGE="$(sed -n 's/^DESIGN_IMAGE="\(.*\)"$/\1/p' "$REPO_ROOT/tools/design-preview/build.sh")"
  export DESIGN_IMAGE
  docker pull --quiet "$DESIGN_IMAGE" >/dev/null
}

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  # Sourced, build.sh only defines: sandbox (the install and build containers) and, from
  # install-network.sh, the network's functions. Its set -u and pipefail are not bats's.
  # shellcheck source=../../tools/design-preview/build.sh
  . "$REPO_ROOT/tools/design-preview/build.sh"
  set +u +o pipefail
}

teardown() {
  install_network_down
  [ -z "${SERVER:-}" ] || docker rm -f "$SERVER" >/dev/null 2>&1 || true
  [ -z "${BUILD_GROUP:-}" ] || kill -KILL -- -"$BUILD_GROUP" 2>/dev/null || true
  # What a failing teardown case left behind: its containers first, then its network.
  local n
  for n in ${LEFT_NAMES:-}; do docker rm -f "$n" >/dev/null 2>&1 || true; done
  for n in ${LEFT_NAMES:-}; do docker network rm "$n" >/dev/null 2>&1 || true; done
}

# node_in <network> <workdir> <script> [docker options]: a throwaway install-style container.
node_in() {
  local network="$1" dir="$2" script="$3"; shift 3
  docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
    -v "$dir:/w" -w /w "$@" "$DESIGN_IMAGE" bash -c "$script"
}

# try <mode> <args...>: one attempt (fixtures/.../attempt.mjs) from a container on the install network
# started as the install is (build.sh sandbox, with the install's options), through the proxy;
# echoes its outcome without the "result: " prefix.
try() {
  local out
  out="$(sandbox "$INSTALL_NETWORK" "$BATS_TEST_TMPDIR" "$BATS_TEST_TMPDIR" "node --no-warnings /attempt.mjs $*" \
    "${INSTALL_RUN_OPTS[@]}" -e HTTPS_PROXY="$INSTALL_PROXY_URL" -e HTTP_PROXY="$INSTALL_PROXY_URL" -e NODE_USE_ENV_PROXY=1 \
    -v "$REPO_ROOT/scripts/test/fixtures/design-preview-install-network/attempt.mjs:/attempt.mjs:ro" 2>&1)" || true
  out="$(sed -n 's/^result: //p' <<<"$out" | tail -n 1)"
  echo "${out:-no result}"
}

# expect <label> <ERE> <mode> <args...>: one attempt; the transcript shows its target and outcome,
# and the outcome must match the ERE whole.
expect() {
  local label="$1" want="$2" got; shift 2
  got="$(try "$@")"
  echo "# $label: $* -> $got" >&3
  [[ "$got" =~ ^($want)$ ]] || { echo "$label: expected /$want/, got '$got'"; false; }
}

# The proxy's log, where it records every refusal as "deny <method> <target>".
proxy_log() { docker logs "$INSTALL_PROXY" 2>&1; }
# denied <line>: the proxy logged exactly this refusal.
denied() {
  proxy_log | grep -qxF "deny $1" || { echo "the proxy did not log 'deny $1':"; proxy_log; false; }
}

# What a direct attempt gets: a name outside the network does not resolve, and an address outside
# its subnet has no route; a host that answers, even with a refusal, would be reachable.
NO_NAME="error (EAI_AGAIN|ENOTFOUND)"
NO_ROUTE="error (ENETUNREACH|EHOSTUNREACH)|error timeout"
# What Node's fetch reports when the proxy answers its CONNECT with 403 (it tunnels http too); it
# names no status, so each such case also asserts the proxy's own deny line.
TUNNEL_REFUSED="error Request was cancelled\."
# The positive control every denial case starts with: the registry answers through the proxy.
registry_answers() { expect "registry.npmjs.org through the proxy (control)" "status 200" fetch https://registry.npmjs.org/; }

@test "the proxy keeps serving after a client resets a refused CONNECT" {
  install_network_up
  expect "allowed, before" "status 200" connect registry.npmjs.org:443
  expect "refused CONNECTs, each reset by the client" "reset 30" reset x:1 30
  expect "allowed, after" "status 200" connect registry.npmjs.org:443
  [ "$(docker inspect -f '{{.State.Running}}' "$INSTALL_PROXY")" = true ]
}

@test "from the install network the public registry answers" {
  install_network_up
  registry_answers
  expect "registry.npmjs.org CONNECT" "status 200" connect registry.npmjs.org:443
}

@test "from the install network no other host is reachable" {
  install_network_up
  registry_answers
  expect "github.com https via the proxy" "$TUNNEL_REFUSED" fetch https://github.com/
  denied "CONNECT github.com:443"
  expect "example.com https via the proxy" "$TUNNEL_REFUSED" fetch https://example.com/
  denied "CONNECT example.com:443"
  expect "metadata address via the proxy" "$TUNNEL_REFUSED" fetch http://169.254.169.254/
  denied "CONNECT 169.254.169.254:80"
  expect "metadata address, plain-HTTP proxy request" "status 403" get http://169.254.169.254/
  denied "GET http://169.254.169.254/"
  expect "github.com:22 via the proxy (CONNECT)" "status 403" connect github.com:22
  denied "CONNECT github.com:22"
  expect "github.com:22 direct (ssh)" "$NO_NAME" tcp github.com 22
  expect "github.com:443 direct" "$NO_NAME" tcp github.com 443
  expect "registry.npmjs.org:443 direct, around the proxy" "$NO_NAME" tcp registry.npmjs.org 443
  expect "169.254.169.254:80 direct" "$NO_ROUTE" tcp 169.254.169.254 80
}

# The Docker host holds the gateway address of a network whose bridge has one, and the default
# bridge's gateway. The ports are ones a runner or a laptop commonly serves (ssh, http, https, a
# Kubernetes API, a Docker API); the control shows the same kind of attempt does connect to the proxy.
@test "from the install network the Docker host is not reachable, over IPv4 or IPv6" {
  install_network_up
  registry_answers
  local gw bridge_gw proxy_ip addr port
  # Docker prints "invalid IP" for a network whose bridge has no gateway address.
  gw="$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}} {{end}}' "$INSTALL_NETWORK" | tr ' ' '\n' | grep -E '^[0-9.]+$' | xargs)"
  bridge_gw="$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}} {{end}}' bridge | tr ' ' '\n' | grep -E '^[0-9.]+$' | xargs)"
  proxy_ip="$(docker inspect -f "{{(index .NetworkSettings.Networks \"$INSTALL_NETWORK\").IPAddress}}" "$INSTALL_PROXY")"
  echo "# install network gateway: [$gw], default bridge gateway: [$bridge_gw], proxy: $proxy_ip" >&3
  [ -n "$bridge_gw" ]
  expect "the proxy's port, direct (control)" "connected" tcp "$proxy_ip" 3128
  for addr in $gw $bridge_gw; do
    for port in 22 80 443 2375 6443; do
      expect "Docker host $addr:$port direct" "$NO_ROUTE" tcp "$addr" "$port"
    done
  done
  expect "IPv6 addresses but loopback" "ipv6 none" ipv6
  # With IPv6 off a socket has no IPv6 source address to send from.
  expect "IPv6 link-local all-routers, ssh" "$NO_ROUTE|error EADDRNOTAVAIL" tcp ff02::2%eth0 22
  expect "a public IPv6 address" "$NO_ROUTE|error EADDRNOTAVAIL" tcp 2606:4700:4700::1111 443
}

@test "from the install network external names do not resolve and the registry is reachable only by name, on 443, through the proxy" {
  install_network_up
  registry_answers
  local ip
  ip="$(node_in bridge "$BATS_TEST_TMPDIR" "node -e \"require('dns').lookup('registry.npmjs.org',4,(e,a)=>console.log(a))\"")"
  expect "the proxy's name resolves (control)" "address [0-9.]+" dns "$INSTALL_PROXY"
  expect "an external name" "$NO_NAME" dns example.com
  expect "registry.npmjs.org" "$NO_NAME" dns registry.npmjs.org
  expect "a public IP, direct" "$NO_ROUTE" tcp 1.1.1.1 443
  expect "the registry by IP ($ip), direct" "$NO_ROUTE" tcp "$ip" 443
  expect "the registry by IP ($ip), CONNECT" "status 403" connect "$ip:443"
  denied "CONNECT $ip:443"
  expect "the registry over plain http" "$TUNNEL_REFUSED" fetch http://registry.npmjs.org/
  denied "CONNECT registry.npmjs.org:80"
  expect "the registry, plain-HTTP proxy request" "status 403" get http://registry.npmjs.org/
  denied "GET http://registry.npmjs.org/"
  expect "the registry on another port" "status 403" connect registry.npmjs.org:80
  denied "CONNECT registry.npmjs.org:80"
  expect "the registry's name with a trailing dot" "status 403" connect registry.npmjs.org.:443
  denied "CONNECT registry.npmjs.org.:443"
}

# docker_rewriting <sed expression>: from here on, every docker command this test runs has its
# arguments, one per line, rewritten by the expression; how a test brings up a network that is
# misconfigured in one way, to see the self-check refuse it.
docker_rewriting() {
  REWRITE="$1"
  docker() {
    local args=() a
    while IFS= read -r a; do args+=("$a"); done < <(printf '%s\n' "$@" | sed "$REWRITE")
    command docker "${args[@]}"
  }
}

@test "the self-check passes on the install network and names every probe" {
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 0 ]
  for probe in "Docker host" "no route out" "IPv6" "external DNS" "public IP" "proxy allows the registry" "proxy refuses another host"; do
    grep -q "^ok $probe" <<<"$output" || { echo "no passing probe '$probe'"; false; }
  done
}

@test "the self-check refuses a network whose bridge holds the gateway address, the Docker host" {
  docker_rewriting '/^com.docker.network.bridge.inhibit_ipv4=true$/d; /^-o$/d'
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 1 ]
  grep -q "^FAIL Docker host: .*connected" <<<"$output"
  [[ "$output" == *"the install network failed its self-check: Docker host"* ]]
}

@test "the self-check refuses a network with a route out" {
  docker_rewriting '/^--internal$/d'
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 1 ]
  grep -q "^FAIL no route out: " <<<"$output"
  grep -q "^FAIL external DNS: " <<<"$output"
}

@test "the self-check refuses a network with a route out through the Docker host" {
  docker_rewriting '/^--internal$/d; /^com.docker.network.bridge.inhibit_ipv4=true$/d; /^-o$/d'
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 1 ]
  grep -q "^FAIL Docker host: " <<<"$output"
  grep -q "^FAIL public IP: .*connected" <<<"$output"
}

@test "the self-check refuses a proxy that tunnels to another host" {
  docker_rewriting 's/^--cap-drop$/-e\nEGRESS_ALLOW=registry.npmjs.org:443,example.com:443\n--cap-drop/'
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 1 ]
  grep -q "^ok proxy allows the registry" <<<"$output"
  grep -q "^FAIL proxy refuses another host: " <<<"$output"
}

@test "the self-check refuses a proxy that does not tunnel to the registry" {
  docker_rewriting 's/^--cap-drop$/-e\nEGRESS_ALLOW=example.org:443\n--cap-drop/'
  install_network_up
  run install_network_check
  echo "$output" | sed 's/^/# /' >&3
  [ "$status" -eq 1 ]
  grep -q "^FAIL proxy allows the registry: " <<<"$output"
}

# The fixture is a dependency from a plain HTTP server, a source the lockfile and package.json guards
# refuse; here they are not run, so only the network is in the way. Scripts are left on so the
# fixture's postinstall would write its marker if the package were ever fetched.
@test "a dependency from outside the registry installs on the bridge and fails on the install network" {
  local fx="$REPO_ROOT/scripts/test/fixtures/design-preview-install-network"
  local serve="$BATS_TEST_TMPDIR/serve" site="$BATS_TEST_TMPDIR/site-bridge" locked="$BATS_TEST_TMPDIR/site-locked"
  mkdir -p "$serve" "$site" "$locked"
  cp -R "$fx/dep" "$BATS_TEST_TMPDIR/dep"
  node_in bridge "$BATS_TEST_TMPDIR" 'cd dep && npm pack --silent --pack-destination ../serve >/dev/null'
  [ -f "$serve/fx-1.0.0.tgz" ]
  SERVER="fixture-server-$$-$RANDOM"
  docker run -d --rm --name "$SERVER" --network bridge --user "$(id -u):$(id -g)" -v "$serve:/s:ro" -w /s \
    "$DESIGN_IMAGE" node -e "require('http').createServer((q,r)=>require('fs').createReadStream('/s'+q.url.split('?')[0]).pipe(r)).listen(8080)" >/dev/null
  local ip
  ip="$(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' "$SERVER")"
  for d in "$site" "$locked"; do
    printf '{"name":"fixture-design","version":"1.0.0","dependencies":{"fx":"http://%s:8080/fx-1.0.0.tgz"}}\n' "$ip" >"$d/package.json"
  done
  sleep 1

  # On the default bridge the install fetches the dependency and runs its script: the fixture works.
  run node_in bridge "$site" 'npm install --no-audit --no-fund'
  echo "# bridge: exit $status: ${output:0:300}" >&3
  [ "$status" -eq 0 ]
  [ -d "$site/node_modules/fx" ]
  [ -f "$site/marker" ]

  # On the install network the proxy refuses the fetch, and nothing ran.
  install_network_up
  registry_answers
  run node_in "$INSTALL_NETWORK" "$locked" 'npm install --no-audit --no-fund' "${INSTALL_RUN_OPTS[@]}" \
    -e npm_config_proxy="$INSTALL_PROXY_URL" -e npm_config_https_proxy="$INSTALL_PROXY_URL" \
    -e HTTP_PROXY="$INSTALL_PROXY_URL" -e HTTPS_PROXY="$INSTALL_PROXY_URL"
  echo "# install network: exit $status: ${output:0:400}" >&3
  [ "$status" -ne 0 ]
  [[ "$output" == *"npm error 403 403 Forbidden - GET http://$ip:8080/fx-1.0.0.tgz"* ]]
  denied "CONNECT $ip:8080"
  [ ! -e "$locked/marker" ]
  [ ! -d "$locked/node_modules/fx" ]
}

# The fixture the ticket asks for: a dependency that is a git repository whose prepare script writes a
# marker. Git is not in the slim install image, so this case runs in the full node image of the same
# version, on the bridge first (the fixture fetches and runs there) and then on the install network.
@test "a git dependency is fetched on the bridge and refused on the install network" {
  local full="${DESIGN_IMAGE/-slim/}" serve="$BATS_TEST_TMPDIR/gitserve" site="$BATS_TEST_TMPDIR/git-bridge" locked="$BATS_TEST_TMPDIR/git-locked"
  mkdir -p "$serve" "$site" "$locked" "$BATS_TEST_TMPDIR/gitsrc"
  docker pull --quiet "$full" >/dev/null
  cp "$REPO_ROOT/scripts/test/fixtures/design-preview-install-network/git-dep/package.json" "$BATS_TEST_TMPDIR/gitsrc/package.json"
  docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$BATS_TEST_TMPDIR:/w" -w /w/gitsrc "$full" bash -euc \
    'git init -q -b main . && git add . && git -c user.name=t -c user.email=t@t commit -qm fx && git clone -q --bare . ../gitserve/fx.git && cd ../gitserve/fx.git && git update-server-info'
  SERVER="fixture-git-$$-$RANDOM"
  docker run -d --rm --name "$SERVER" --network bridge --user "$(id -u):$(id -g)" -v "$serve:/s:ro" -w /s \
    "$DESIGN_IMAGE" node -e "require('http').createServer((q,r)=>{const f=require('fs').createReadStream('/s'+q.url.split('?')[0]);f.on('error',()=>{r.statusCode=404;r.end()});f.pipe(r)}).listen(8080)" >/dev/null
  local ip
  ip="$(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' "$SERVER")"
  for d in "$site" "$locked"; do
    printf '{"name":"fixture-design","version":"1.0.0","dependencies":{"fx":"git+http://%s:8080/fx.git"}}\n' "$ip" >"$d/package.json"
  done
  sleep 1

  # On the default bridge the git dependency is fetched and its prepare script runs: the fixture works.
  DESIGN_IMAGE="$full" run node_in bridge "$site" 'npm install --no-audit --no-fund'
  echo "# git on bridge: exit $status: ${output:0:300}" >&3
  [ "$status" -eq 0 ]
  [ -f "$site/marker" ]

  # On the install network the proxy refuses git's fetch and the marker is never written.
  install_network_up
  registry_answers
  DESIGN_IMAGE="$full" run node_in "$INSTALL_NETWORK" "$locked" 'npm install --no-audit --no-fund' "${INSTALL_RUN_OPTS[@]}" \
    -e npm_config_proxy="$INSTALL_PROXY_URL" -e npm_config_https_proxy="$INSTALL_PROXY_URL" \
    -e HTTP_PROXY="$INSTALL_PROXY_URL" -e HTTPS_PROXY="$INSTALL_PROXY_URL" -e http_proxy="$INSTALL_PROXY_URL"
  echo "# git on install network: exit $status: ${output:0:400}" >&3
  [ "$status" -ne 0 ]
  [[ "$output" == *"fatal: unable to access 'http://$ip:8080/fx.git/': The requested URL returned error: 403"* ]]
  denied "GET http://$ip:8080/fx.git/info/refs?service=git-upload-pack"
  [ ! -e "$locked/marker" ]
}

# scratch_root: a scratch copy of the repository in $ROOT_COPY with empty portal folders and no-op npm
# and npx on PATH ($ROOT_COPY/bin), so build.sh's main build does nothing and only the design part runs.
scratch_root() {
  ROOT_COPY="$BATS_TEST_TMPDIR/root"
  mkdir -p "$ROOT_COPY/tools" "$ROOT_COPY/bin" "$ROOT_COPY/asr-participant-portal/src/main/webui" "$ROOT_COPY/asr-admin-portal/src/main/webui"
  cp -R "$REPO_ROOT/tools/design-preview" "$ROOT_COPY/tools/design-preview"
  printf '#!/bin/sh\nexit 0\n' >"$ROOT_COPY/bin/npm"; cp "$ROOT_COPY/bin/npm" "$ROOT_COPY/bin/npx"
  chmod +x "$ROOT_COPY/bin/npm" "$ROOT_COPY/bin/npx"
}

# install_infra_fails <function> <message>: in the scratch copy, <function> of install-network.sh
# fails, and docker is a stub that records every call; then build.sh runs with one design whose
# checkout exists. The design must be listed as failed with the reason, nothing may run in a
# container, and main's site must still be assembled.
install_infra_fails() {
  scratch_root
  printf '\n%s() { echo "%s" >&2; return 1; }\n' "$1" "$2" >>"$ROOT_COPY/tools/design-preview/install-network.sh"
  # The stub's proxy reports itself started, so a bring-up that is not stubbed gets through.
  printf '#!/bin/sh\necho "$*" >>"%s"\n[ "$1" != logs ] || echo "listening 3128"\n' "$BATS_TEST_TMPDIR/docker-calls" >"$ROOT_COPY/bin/docker"
  chmod +x "$ROOT_COPY/bin/docker"
  mkdir -p "$BATS_TEST_TMPDIR/checkout"
  jq -n --arg dir "$BATS_TEST_TMPDIR/checkout" \
    '[{number: 7, title: "a design", url: "https://example.invalid/7", headRefOid: "0123456789abcdef", label: "design-review", dir: $dir}]' \
    >"$BATS_TEST_TMPDIR/designs.json"
  run env PATH="$ROOT_COPY/bin:$PATH" SITE_DIR="$BATS_TEST_TMPDIR/site" DESIGNS_FILE="$BATS_TEST_TMPDIR/designs.json" \
    "$ROOT_COPY/tools/design-preview/build.sh"
  echo "$output" | grep -E '::error::|designs:' | sed 's/^/# /' >&3
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [[ "$output" == *"designs: 0 built, 1 failed"* ]]
  [ -f "$BATS_TEST_TMPDIR/site/index.html" ]
  grep -q 'card failed' "$BATS_TEST_TMPDIR/site/index.html"
  [ ! -e "$BATS_TEST_TMPDIR/site/designs/7" ]
  ! grep -E '^run ' "$BATS_TEST_TMPDIR/docker-calls" || { echo "a container ran"; false; }
}

# own_names <build.sh output>: the network and proxy names this run of build.sh reported.
own_names() { sed -n 's/^install network \(design-install-[0-9-]*\), proxy \(design-install-proxy-[0-9-]*\)$/\1 \2/p' <<<"$1"; }
# gone <name>...: no network and no container of these names is left; the transcript shows the check.
gone() {
  local left
  left="$( (docker network ls --format '{{.Name}}'; docker ps -a --format '{{.Names}}') | grep -xF -f <(printf '%s\n' "$@") || true)"
  echo "# docker network ls / docker ps -a for [$*]: left [$left]" >&3
  [ -z "$left" ]
}

# build.sh runs from a scratch copy (scratch_root). One design with no checkout is listed as failed
# without building anything, so the script brings the install network up and ends normally; a design
# entry that is not an object makes jq fail under set -e, which ends it after the network is up. Either
# way the trap must remove both. Only this run's own names count: other builds on the same daemon come
# and go.
@test "the network and the proxy are gone after build.sh ends, on success and on failure" {
  local names root
  scratch_root
  root="$ROOT_COPY"
  echo '[{"number":1}]' >"$BATS_TEST_TMPDIR/ok.json"
  echo '[1]' >"$BATS_TEST_TMPDIR/bad.json"
  run env PATH="$root/bin:$PATH" SITE_DIR="$BATS_TEST_TMPDIR/site-ok" DESIGNS_FILE="$BATS_TEST_TMPDIR/ok.json" "$root/tools/design-preview/build.sh"
  echo "# build.sh success path: exit $status" >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *"install proxy log"* ]]
  names="$(own_names "$output")"
  [ -n "$names" ]
  # shellcheck disable=SC2086
  gone $names
  run env PATH="$root/bin:$PATH" SITE_DIR="$BATS_TEST_TMPDIR/site-bad" DESIGNS_FILE="$BATS_TEST_TMPDIR/bad.json" "$root/tools/design-preview/build.sh"
  echo "# build.sh failure path: exit $status" >&3
  [ "$status" -ne 0 ]
  [[ "$output" == *"install proxy log"* ]]
  names="$(own_names "$output")"
  [ -n "$names" ]
  # shellcheck disable=SC2086
  gone $names
}

# signalled <signal> <exit status>: build.sh runs in its own process group with one design, and
# design.mjs (a stub node on PATH) holds it after the designs, with the network up. A container is then
# started on the network without the install's label, as an install whose docker run is killed leaves
# one, and the whole group gets the signal, as a cancelled job's does. Teardown must remove that
# container, the proxy and the network, and the script must end with the signal's status.
signalled() {
  local sig="$1" want="$2" pid net orphan names i status=0
  scratch_root
  printf '#!/bin/sh\nexec sleep 300\n' >"$ROOT_COPY/bin/node"; chmod +x "$ROOT_COPY/bin/node"
  echo '[{"number":1}]' >"$BATS_TEST_TMPDIR/one.json"
  set -m
  env PATH="$ROOT_COPY/bin:$PATH" SITE_DIR="$BATS_TEST_TMPDIR/site" DESIGNS_FILE="$BATS_TEST_TMPDIR/one.json" \
    "$ROOT_COPY/tools/design-preview/build.sh" >"$BATS_TEST_TMPDIR/out" 2>&1 &
  pid=$!
  BUILD_GROUP="$pid" # killed by teardown if the case fails before it sends the signal
  set +m
  for i in $(seq 1 120); do
    grep -q '^::group::design #1' "$BATS_TEST_TMPDIR/out" && break
    sleep 0.5
  done
  names="$(own_names "$(cat "$BATS_TEST_TMPDIR/out")")"
  net="${names%% *}"
  LEFT_NAMES="$names" # removed by teardown if build.sh leaves them
  [ -n "$net" ] || { cat "$BATS_TEST_TMPDIR/out"; false; }
  orphan="design-orphan-$pid"
  LEFT_NAMES="$orphan $names"
  docker run -d --name "$orphan" --network "$net" "$DESIGN_IMAGE" sleep 300 >/dev/null
  kill -"$sig" -- -"$pid"
  wait "$pid" || status=$?
  BUILD_GROUP=""
  sed 's/^/# /' "$BATS_TEST_TMPDIR/out" | grep -v '^# \(deny\|listening\|ok \)' >&3
  echo "# build.sh after SIG$sig: exit $status" >&3
  [ "$status" -eq "$want" ]
  # shellcheck disable=SC2086
  gone $names "$orphan"
}

@test "build.sh removes every container on the network, the proxy and the network on SIGTERM" {
  signalled TERM 143
}

@test "build.sh removes every container on the network, the proxy and the network on SIGINT" {
  signalled INT 130
}

# docker is a stub whose network rm fails; everything else succeeds, so the build itself is fine.
@test "build.sh reports a network it could not remove, and a successful build still succeeds" {
  scratch_root
  printf '#!/bin/sh\ncase "$1 $2" in\n  "network rm") echo "error: network has active endpoints" >&2; exit 1 ;;\n  logs*) echo "listening 3128" ;;\nesac\n' >"$ROOT_COPY/bin/docker"
  chmod +x "$ROOT_COPY/bin/docker"
  echo '[{"number":1}]' >"$BATS_TEST_TMPDIR/one.json"
  run env PATH="$ROOT_COPY/bin:$PATH" SITE_DIR="$BATS_TEST_TMPDIR/site" DESIGNS_FILE="$BATS_TEST_TMPDIR/one.json" "$ROOT_COPY/tools/design-preview/build.sh"
  echo "$output" | grep '::error::' | sed 's/^/# /' >&3
  [ "$status" -eq 0 ]
  [[ "$output" == *"::error::could not remove the install network design-install-"*": error: network has active endpoints"* ]]
}

@test "build.sh installs on the install network and builds on no network" {
  grep -q 'sandbox "\$INSTALL_NETWORK"' "$REPO_ROOT/tools/design-preview/build.sh"
  grep -q 'sandbox none "\$dir" "\$out" "\$PORTAL_BUILD"' "$REPO_ROOT/tools/design-preview/build.sh"
  ! grep -q 'sandbox bridge' "$REPO_ROOT/tools/design-preview/build.sh" || false
  grep -q 'trap install_network_down EXIT' "$REPO_ROOT/tools/design-preview/build.sh"
}

@test "build.sh leaves every design out but still assembles main's site when the install network cannot be brought up" {
  install_infra_fails install_network_up "stub: the network cannot be created"
  [[ "$output" == *"::error::the install network could not be brought up; no design is built"* ]]
  [[ "$output" == *"::error::design #7: not built: the install network could not be brought up"* ]]
}

@test "build.sh leaves every design out but still assembles main's site when the install network fails its self-check" {
  install_infra_fails install_network_check "the install network failed its self-check: Docker host"
  [[ "$output" == *"::error::the install network failed its self-check: Docker host; no design is built"* ]]
  [[ "$output" == *"::error::design #7: not built: the install network failed its self-check: Docker host"* ]]
}

# leave_labelled <suffix>: what a killed run leaves behind, a labelled network and a stopped
# container; both names go to teardown in case a case fails before the sweep removes them.
leave_labelled() {
  LEFT_NET="design-install-left-$1-$$"
  LEFT_CTR="design-install-proxy-left-$1-$$"
  LEFT_NAMES="$LEFT_CTR $LEFT_NET"
  docker network create --internal --label "design-preview.install=left-$1-$$" "$LEFT_NET" >/dev/null
  docker create --name "$LEFT_CTR" --label "design-preview.install=left-$1-$$" "$DESIGN_IMAGE" true >/dev/null
}

@test "install_network_up removes a leftover labelled network and container that are old enough" {
  leave_labelled old
  INSTALL_SWEEP_LABEL="design-preview.install=left-old-$$" INSTALL_SWEEP_MIN_AGE=0 install_network_up >"$BATS_TEST_TMPDIR/up.log"
  cat "$BATS_TEST_TMPDIR/up.log"
  grep -q "sweeping leftover container $LEFT_CTR" "$BATS_TEST_TMPDIR/up.log"
  grep -q "sweeping leftover network $LEFT_NET" "$BATS_TEST_TMPDIR/up.log"
  [ -z "$(docker ps -aq --filter "name=^$LEFT_CTR\$")" ]
  [ -z "$(docker network ls -q --filter "name=^$LEFT_NET\$")" ]
}

@test "install_network_up keeps a fresh labelled network at the default minimum age" {
  leave_labelled fresh
  INSTALL_SWEEP_LABEL="design-preview.install=left-fresh-$$" install_network_up >"$BATS_TEST_TMPDIR/up.log"
  run grep -q "sweeping" "$BATS_TEST_TMPDIR/up.log"
  [ "$status" -ne 0 ]
  [ -n "$(docker network ls -q --filter "name=^$LEFT_NET\$")" ]
  [ -n "$(docker ps -aq --filter "name=^$LEFT_CTR\$")" ]
}

# leave_foreign <suffix>: an old network and stopped container under a label KEY the sweep's label
# does not name, and a pair with no label at all; every name carries sweepguard-$$ so teardown finds them.
leave_foreign() {
  FOREIGN_NAMES="design-install-sweepguard-other-$1-$$ design-install-proxy-sweepguard-other-$1-$$ design-install-sweepguard-bare-$1-$$ design-install-proxy-sweepguard-bare-$1-$$"
  LEFT_NAMES="${LEFT_NAMES:-} $FOREIGN_NAMES"
  docker network create --internal --label "unrelated.owner=$1-$$" "design-install-sweepguard-other-$1-$$" >/dev/null
  docker create --name "design-install-proxy-sweepguard-other-$1-$$" --label "unrelated.owner=$1-$$" "$DESIGN_IMAGE" true >/dev/null
  docker network create --internal "design-install-sweepguard-bare-$1-$$" >/dev/null
  docker create --name "design-install-proxy-sweepguard-bare-$1-$$" "$DESIGN_IMAGE" true >/dev/null
}

@test "install_network_up removes only what carries its label, however old a network or container under another label or none is" {
  leave_labelled guard
  leave_foreign guard
  INSTALL_SWEEP_LABEL="design-preview.install=left-guard-$$" INSTALL_SWEEP_MIN_AGE=0 install_network_up >"$BATS_TEST_TMPDIR/up.log"
  cat "$BATS_TEST_TMPDIR/up.log"
  [ -z "$(docker network ls -q --filter "name=^$LEFT_NET\$")" ]
  local n
  for n in design-install-sweepguard-other-guard-$$ design-install-sweepguard-bare-guard-$$; do
    [ -n "$(docker network ls -q --filter "name=^$n\$")" ]
  done
  for n in design-install-proxy-sweepguard-other-guard-$$ design-install-proxy-sweepguard-bare-guard-$$; do
    [ -n "$(docker ps -aq --filter "name=^$n\$")" ]
  done
}

@test "rfc3339_epoch reads Docker's container and network timestamps" {
  [ "$(rfc3339_epoch 2026-11-17T01:31:43.680976364Z)" = 1794879103 ]
  [ "$(rfc3339_epoch 2026-11-17T02:31:43+01:00)" = 1794879103 ]
  [ "$(rfc3339_epoch 1970-03-01T00:00:00-02:30)" = 5106600 ]
  ! rfc3339_epoch "2026-11-17 02:31:43 +0100 CET"
}
