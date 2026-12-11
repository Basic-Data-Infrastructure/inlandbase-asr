#!/usr/bin/env bash
# The network a design's npm ci runs on: a Docker --internal network whose bridge holds no address,
# so it has no route out and does not reach the Docker host, plus an allow-listing forward proxy
# (egress-proxy/proxy.mjs) attached to it and to the default bridge. External names do not resolve on
# it. The one way out is a CONNECT through the proxy to registry.npmjs.org:443: an opaque TLS tunnel
# to the address that name resolves to, which is a CDN's. What travels inside the tunnel is the
# client's choice, server name included, so another site the CDN serves from that address is
# reachable too, and the registry itself can carry data out. Any other host or port (a git remote
# over ssh or https, a tarball URL, the Docker host, the runner's network, the cloud metadata
# address) is not, whatever the lockfile or package.json say.
# Sourced by build.sh; needs DESIGN_IMAGE and Docker, and no secret.
#
#   install_network_up      first removes what an earlier, killed run left behind (install_network_sweep),
#                           then creates the network and the proxy, sets INSTALL_NETWORK and INSTALL_PROXY_URL
#   install_network_check   probes the network from a container started as the install is (build.sh)
#   install_network_down    removes every container on the network or with its label, then the network;
#                           safe to call twice, or when up failed halfway
INSTALL_NETWORK=""
INSTALL_LABEL=""
INSTALL_PROXY=""
INSTALL_PROXY_URL=""
# The docker run options of every container on the install network but the proxy: the proxy settings,
# IPv6 off, and the label teardown finds them by.
INSTALL_RUN_OPTS=()

# rfc3339_epoch <timestamp>: prints the Unix time of an RFC 3339 timestamp as Docker prints it (a
# container's Created ends in Z, a network's in an offset like +01:00; fractions are dropped). Plain
# bash arithmetic, so it needs neither GNU date -d nor BSD date -j and runs the same on the Linux
# runner and a macOS dev box. Returns 1 for anything else.
rfc3339_epoch() {
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(\.[0-9]+)?(Z|([+-])([0-9]{2}):([0-9]{2}))$'
  local y m d off=0 era yoe doy days
  [[ $1 =~ $re ]] || return 1
  y=$((10#${BASH_REMATCH[1]})) m=$((10#${BASH_REMATCH[2]})) d=$((10#${BASH_REMATCH[3]}))
  if [ "${BASH_REMATCH[8]}" != Z ]; then
    off=$((10#${BASH_REMATCH[10]} * 3600 + 10#${BASH_REMATCH[11]} * 60))
    [ "${BASH_REMATCH[9]}" = + ] || off=$((-off))
  fi
  # Days since 1970-01-01 of a civil date (Howard Hinnant's days_from_civil).
  [ "$m" -gt 2 ] || y=$((y - 1))
  era=$((y / 400))
  yoe=$((y - era * 400))
  doy=$(((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1))
  days=$((era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468))
  echo $((days * 86400 + 10#${BASH_REMATCH[4]} * 3600 + 10#${BASH_REMATCH[5]} * 60 + 10#${BASH_REMATCH[6]} - off))
}

# install_network_sweep: removes the containers, then the networks, labelled design-preview.install
# that are at least ${INSTALL_SWEEP_MIN_AGE:-7200} seconds old, logging each. A run whose script was
# killed before install_network_down leaves them behind on a self-hosted runner, and a network
# nobody removes keeps its address pool. The age keeps a run in progress on the same host out of
# reach: its resources are minutes old, a leftover's are not. INSTALL_SWEEP_LABEL narrows the sweep to
# one label (key or key=value); a test sets it so it only ever touches its own resources. Never fails the caller.
install_network_sweep() {
  local min_age="${INSTALL_SWEEP_MIN_AGE:-7200}" sweep_label="${INSTALL_SWEEP_LABEL:-design-preview.install}" now kind ids id created epoch name
  now="$(date +%s)"
  for kind in container network; do
    if [ "$kind" = container ]; then
      ids="$(docker ps -aq --filter "label=$sweep_label" 2>/dev/null || true)"
    else
      ids="$(docker network ls -q --filter "label=$sweep_label" 2>/dev/null || true)"
    fi
    for id in $ids; do
      if [ "$kind" = container ]; then
        created="$(docker inspect -f '{{.Created}}' "$id" 2>/dev/null || true)"
        name="$(docker inspect -f '{{.Name}}' "$id" 2>/dev/null || true)"
      else
        created="$(docker network inspect -f '{{json .Created}}' "$id" 2>/dev/null || true)"
        name="$(docker network inspect -f '{{.Name}}' "$id" 2>/dev/null || true)"
      fi
      created="${created//\"/}"
      # A timestamp that cannot be read is no proof of age: the resource is left alone.
      epoch="$(rfc3339_epoch "$created")" || continue
      [ $((now - epoch)) -ge "$min_age" ] || continue
      echo "sweeping leftover $kind ${name#/} ($id), created $created"
      if [ "$kind" = container ]; then docker rm -f "$id" >/dev/null 2>&1; else docker network rm "$id" >/dev/null 2>&1; fi ||
        echo "::warning::could not remove the leftover $kind ${name#/}"
    done
  done
}

install_network_up() {
  local here suffix i
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  install_network_sweep
  suffix="$$-$RANDOM"
  INSTALL_LABEL="design-preview.install=$suffix"
  INSTALL_PROXY="design-install-proxy-$suffix"
  # --internal gives the network no route out. inhibit_ipv4 leaves the bridge without the network's
  # gateway address; with it, that address is the Docker host, which an internal network still reaches
  # (ssh, a web server, a Kubernetes API). The bridge driver has had the option since December 2018
  # (moby commit 10027e8); Docker's release notes name no version for it, which is one reason
  # install_network_check probes the network instead of trusting the Engine version.
  # The network has no IPv6 (no --ipv6), and its containers turn IPv6 off with a namespaced sysctl,
  # which needs no privilege, so no link-local address on the bridge reaches the host either.
  docker network create --internal -o com.docker.network.bridge.inhibit_ipv4=true \
    --label "$INSTALL_LABEL" "design-install-$suffix" >/dev/null || return 1
  # Set once the network exists, so teardown never reports a network that was never made.
  INSTALL_NETWORK="design-install-$suffix"
  echo "install network $INSTALL_NETWORK, proxy $INSTALL_PROXY"
  # Created on the bridge, which gives it a route out; the internal network is added before it starts.
  docker create --name "$INSTALL_PROXY" --label "$INSTALL_LABEL" --network bridge --cap-drop ALL \
    --security-opt no-new-privileges --pids-limit 256 --read-only --user "$(id -u):$(id -g)" \
    -v "$here/egress-proxy/proxy.mjs:/proxy.mjs:ro" "$DESIGN_IMAGE" node /proxy.mjs >/dev/null || return 1
  docker network connect --alias "$INSTALL_PROXY" "$INSTALL_NETWORK" "$INSTALL_PROXY" || return 1
  docker start "$INSTALL_PROXY" >/dev/null || return 1
  # The log is read into a variable first: under pipefail, grep -q leaving early can hand docker logs a
  # SIGPIPE, which would report a started proxy as failed.
  local log=""
  for i in $(seq 1 60); do
    log="$(docker logs "$INSTALL_PROXY" 2>&1)" || true
    case "$log" in listening*) break ;; esac
    sleep 0.5
  done
  case "$log" in listening*) ;; *) echo "the install proxy did not start" >&2; return 1 ;; esac
  INSTALL_PROXY_URL="http://$INSTALL_PROXY:3128"
  INSTALL_RUN_OPTS=(--label "$INSTALL_LABEL" --sysctl net.ipv6.conf.all.disable_ipv6=1
    -e npm_config_proxy="$INSTALL_PROXY_URL" -e npm_config_https_proxy="$INSTALL_PROXY_URL"
    -e HTTP_PROXY="$INSTALL_PROXY_URL" -e HTTPS_PROXY="$INSTALL_PROXY_URL")
}

# Runs install-check.mjs on the install network, in a container started as a design's install is
# (build.sh sandbox, with INSTALL_RUN_OPTS), and returns 1 with the failed probes named when any fails.
# What it proves does not depend on the Docker version: an Engine before 26 forwards external DNS from
# an internal network, and one that ignores inhibit_ipv4 leaves the host reachable; both fail it.
install_network_check() {
  local here empty hosts out status=0
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # Docker prints "invalid IP" for a bridge without a gateway address; only addresses are kept.
  hosts="$( { docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}} {{end}}' "$INSTALL_NETWORK" bridge || true; } |
    tr ' ' '\n' | grep -E '^[0-9.]+$|:' | sort -u | xargs)"
  empty="$(mktemp -d)"
  # shellcheck disable=SC2086 # one argument per address
  out="$(sandbox "$INSTALL_NETWORK" "$empty" "$empty" "node /install-check.mjs $hosts" "${INSTALL_RUN_OPTS[@]}" \
    -v "$here/install-check.mjs:/install-check.mjs:ro" 2>&1)" || status=$?
  rmdir "$empty" 2>/dev/null || true
  printf '%s\n' "$out"
  if [ "$status" -ne 0 ]; then
    echo "the install network failed its self-check: $(sed -n 's/^FAIL \([^:]*\):.*/\1/p' <<<"$out" | paste -sd, - | sed 's/,/, /g')"
    return 1
  fi
}

install_network_down() {
  local ids err
  # The proxy logs every host it refused; without this, a failed install shows only npm's E403.
  if [ -n "$INSTALL_PROXY" ] && docker inspect "$INSTALL_PROXY" >/dev/null 2>&1; then
    echo "::group::install proxy log"
    docker logs "$INSTALL_PROXY" 2>&1 || true
    echo "::endgroup::"
  fi
  # Every container on the network or with its label goes first: the proxy, and also an install or
  # self-check container whose docker run was killed with this script, which Docker keeps running
  # and which would keep the network in use.
  if [ -n "$INSTALL_LABEL" ]; then
    ids="$( {
      [ -z "$INSTALL_NETWORK" ] || docker ps -aq --filter "network=$INSTALL_NETWORK"
      docker ps -aq --filter "label=$INSTALL_LABEL"
    } 2>/dev/null | sort -u)" || true
    # shellcheck disable=SC2086 # one argument per id
    [ -z "$ids" ] || err="$(docker rm -f $ids 2>&1 >/dev/null)" ||
      echo "::error::could not remove the install network's containers: $err"
  fi
  if [ -n "$INSTALL_NETWORK" ] && ! err="$(docker network rm "$INSTALL_NETWORK" 2>&1 >/dev/null)"; then
    echo "::error::could not remove the install network $INSTALL_NETWORK: $err"
  fi
  INSTALL_PROXY=""
  INSTALL_NETWORK=""
  INSTALL_LABEL=""
  INSTALL_RUN_OPTS=()
}
