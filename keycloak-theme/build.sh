#!/usr/bin/env bash
# Thin wrapper over Maven (the build lives in pom.xml, with Node/Yarn pinned there), kept for
# asr-service/testing-support/verify and muscle memory. Builds the theme jar into dist_keycloak/ and
# stages it for the bdi/keycloak image; verify installs the DevServices copy.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec ./mvnw -B -Pimages -pl keycloak-theme package
