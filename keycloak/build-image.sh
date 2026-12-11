#!/usr/bin/env bash
# Builds the Keycloak image with docker buildx; called by the keycloak-image execution in pom.xml.
#   build-image.sh <docker> <image> <keycloak-version> [<platforms>] [<revision>] [<target>] [<base-image>]
# No platforms: one image for the host architecture, loaded into the local daemon.
# Platforms (e.g. linux/amd64,linux/arm64): a multi-arch image pushed to the registry named in
# <image> for ctn or <base-image> for bdi-base; a manifest list cannot be loaded into the classic
# image store.
# Revision: the image's org.opencontainers.image.revision label, as the backend images take it
# from -Dasr.image.revision. Empty: the commit the image is built from.
set -euo pipefail

docker_bin=$1 image=$2 kc_version=$3 platforms=${4:-} rev=${5:-} image_target=${6:-ctn} base_image=${7:-}

if [[ $image_target != ctn && $image_target != bdi-base ]]; then
  echo "error: image target must be 'ctn' or 'bdi-base'; got '$image_target'" >&2
  exit 2
fi

if [[ $image_target == bdi-base ]]; then
  if [[ -z $base_image || $base_image == "$image" ]]; then
    echo "error: bdi-base target requires an image tag distinct from the CTN tag" >&2
    exit 2
  fi
  image=$base_image
fi

here=$(cd "$(dirname "$0")" && pwd)

# No revision given: the commit the image is built from, "-dirty" when tracked files differ;
# "unknown" outside git.
if [[ -z $rev ]]; then
  if rev=$(git -C "$here" rev-parse HEAD 2>/dev/null); then
    git -C "$here" diff --quiet HEAD -- || rev="$rev-dirty"
  else
    rev=unknown
  fi
fi

if [[ -n $platforms ]]; then
  # A multi-arch build always pushes, so the image name must name a registry: a bare
  # bdi/keycloak would go to Docker Hub.
  registry=${image%%/*}
  if [[ $image != */* || ($registry != *.* && $registry != *:* && $registry != localhost) ]]; then
    echo "error: kc.platforms pushes, so the selected image tag must start with a registry host (e.g. localhost:5000/bdi/keycloak:tag); got '$image'" >&2
    exit 2
  fi
  target=(--platform "$platforms" --push)
else
  target=(--load)
fi

exec "$docker_bin" buildx build "${target[@]}" \
  --target "$image_target" \
  --build-arg "KC_VERSION=$kc_version" \
  --build-arg "VCS_REF=$rev" \
  --tag "$image" \
  "$here/docker"
