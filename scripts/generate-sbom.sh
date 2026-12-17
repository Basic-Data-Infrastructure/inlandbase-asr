#!/usr/bin/env bash
# ==============================================================================
# generate-sbom.sh — Multi-Component CycloneDX SBOM Generator
# ==============================================================================
# Generates Software Bill of Materials (SBOM) in CycloneDX JSON format for all
# platform components:
#   - Backend Java service (asr-service)
#   - Portal BFF backends (asr-admin-portal, asr-participant-portal)
#   - Portal WebUI frontends (npm packages)
#   - Keycloak extensions/theme (keycloak-theme)
#   - Deployed container images (Keycloak and ASR workloads), given by digest with --image. Since the split
#     the values files that pin them (ctn-deploy/) live in inlandbase-infra, whose release.sh passes them;
#     an image not given is still looked up in this checkout's ctn-deploy/, which it no longer has.
#
# Fail closed: every component that should have an SBOM but has none is recorded as missing. On a clean
# checkout of a release tag the run then exits non-zero naming each one, before the catalog is synchronised or
# rendered; on a draft it exits 0 and ends with a warning naming them. A --skip-* flag is not a failure, it is
# recorded as skipped in manifest.json (componentStatus) and shown as skipped in the catalog.
#
# SemVer resolution:
#   Derives version from latest Git tag (e.g., 1.0.0). If untagged commits or
#   uncommitted changes exist, appends '-dirty' (e.g., 1.0.0-dirty).
#
# Related Decision: inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0097-generate-sbom-for-all-components.md
# Compliance: NIS2 Article 21(2)(d) / Cyberbeveiligingswet (Cbw)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The checkout whose components, version and dist/ this run describes: the one these scripts sit in, unless
# SBOM_REPO_ROOT names another, as inlandbase-infra's release.sh does to run today's scripts on an older release.
REPO_ROOT="$(cd "${SBOM_REPO_ROOT:-${SCRIPT_DIR}/..}" && pwd)"

# shellcheck source=scripts/sbom-version.sh
source "${SCRIPT_DIR}/sbom-version.sh"

# The registry credentials release.sh may hand over (when Docker is down) reach the scanner calls only, never
# mvnw or npx: they are taken out of the environment here and given back per call by with_scan_credentials.
SCAN_CREDENTIALS=()
for scan_var in TRIVY_USERNAME TRIVY_PASSWORD SYFT_REGISTRY_AUTH_AUTHORITY SYFT_REGISTRY_AUTH_USERNAME SYFT_REGISTRY_AUTH_PASSWORD; do
    [[ -z "${!scan_var:-}" ]] || SCAN_CREDENTIALS+=("${scan_var}=${!scan_var}")
    unset "${scan_var}"
done
unset scan_var
with_scan_credentials() { # command...
    env ${SCAN_CREDENTIALS[@]+"${SCAN_CREDENTIALS[@]}"} "$@"
}

# Defaults
OUTPUT_DIR="${REPO_ROOT}/dist/sbom"
read -r DETECTED_SEMVER DETECTED_STATE < <(sbom_version_state "${REPO_ROOT}")
SEMVER="${DETECTED_SEMVER}"
SKIP_CONTAINERS=false
SKIP_MAVEN=false
SKIP_NPM=false
SYNC_DOC=false
RENDER_DOC=false
KEYCLOAK_IMAGE="${KEYCLOAK_IMAGE:-}"
# The ref whose values files pin the deployed images. Empty: the release tag when it exists, else origin/main,
# so the container SBOMs can be generated before the release tag does.
PINS_REF=""
# The deployed images given with --image, each <repository>@sha256:<digest>. A given image wins over the
# values-file lookup above, which the split left with no values files to read: inlandbase-infra's release.sh,
# which knows the four digests of a version, passes them in.
GIVEN_API_IMAGE=""
GIVEN_PARTICIPANT_IMAGE=""
GIVEN_ADMIN_IMAGE=""
GIVEN_KEYCLOAK_IMAGE=""

# One "<component>|<status>" per component that should have an SBOM: generated, skipped or missing.
COMPONENT_STATUS=()
MISSING_COMPONENTS=()
SKIPPED_COMPONENTS=()
record_component() { # component status
    COMPONENT_STATUS+=("$1|$2")
    case "$2" in
        missing) MISSING_COMPONENTS+=("$1") ;;
        skipped) SKIPPED_COMPONENTS+=("$1") ;;
    esac
}

DEPLOYED_KEYCLOAK_IMAGE=""
DEPLOYED_ASR_SERVICE_IMAGE=""
DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE=""
DEPLOYED_ASR_ADMIN_PORTAL_IMAGE=""

yaml_section_value() {
    local yaml="$1" section="$2" key="$3"
    printf '%s\n' "${yaml}" | awk -v section="${section}" -v key="${key}" '
        $0 ~ "^" section ":[[:space:]]*(#.*)?$" { in_section = 1; next }
        in_section && /^[^[:space:]#][^:]*:/ { in_section = 0 }
        in_section && $0 ~ "^[[:space:]]+" key ":[[:space:]]*" {
            value = $0
            sub("^[[:space:]]+" key ":[[:space:]]*", "", value)
            sub(/[[:space:]]+#.*/, "", value)
            gsub(/"/, "", value)
            gsub(/\047/, "", value)
            print value
            exit
        }
    '
}

normalize_digest() {
    local digest="${1#sha256:}"
    if [[ "${digest}" =~ ^[[:xdigit:]]{64}$ ]]; then
        printf 'sha256:%s' "${digest}"
    fi
}

# release.sh tags the built commit, then pushes on top of it the release commit that pins the new dev digests.
# So the images a release shipped are pinned not at its tag (that still pins the previous release) but in that
# release commit: the tag as its first parent, and a change to nothing but ctn-deploy/envs/dev/.
is_release_pins_commit() { # tag-commit commit
    local parent files
    parent="$(git -C "${REPO_ROOT}" rev-parse --verify "$2^1" 2>/dev/null)" || return 1
    [[ "${parent}" == "$1" ]] || return 1
    files="$(git -C "${REPO_ROOT}" diff --name-only "$1" "$2" 2>/dev/null)" || return 1
    [[ -n "${files}" ]] && ! grep -qv '^ctn-deploy/envs/dev/' <<<"${files}"
}

# The release commit of a tag, found among the tag's children on origin/main. -> its sha, or 1 when none
release_pins_commit() { # tag
    local tag_commit candidate
    tag_commit="$(git -C "${REPO_ROOT}" rev-parse --verify "refs/tags/$1^{commit}" 2>/dev/null)" || return 1
    git -C "${REPO_ROOT}" rev-parse --verify "refs/remotes/origin/main^{commit}" >/dev/null 2>&1 || return 1
    while read -r candidate; do
        if is_release_pins_commit "${tag_commit}" "${candidate}"; then
            printf '%s' "${candidate}"
            return 0
        fi
    done < <(git -C "${REPO_ROOT}" rev-list --reverse --ancestry-path "${tag_commit}..refs/remotes/origin/main" 2>/dev/null)
    return 1
}

resolve_deployed_images() {
    local release_tag="v${1:-${SEMVER}}" pins_ref="${PINS_REF:-}" tag_commit keycloak_values asr_values keycloak_chart asr_chart
    local keycloak_digest api_digest participant_digest admin_digest keycloak_repo api_repo participant_repo admin_repo

    DEPLOYED_KEYCLOAK_IMAGE=""
    DEPLOYED_ASR_SERVICE_IMAGE=""
    DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE=""
    DEPLOYED_ASR_ADMIN_PORTAL_IMAGE=""

    if [[ -z "${pins_ref}" ]]; then
        if git -C "${REPO_ROOT}" rev-parse --verify "refs/tags/${release_tag}^{commit}" >/dev/null 2>&1; then
            if ! pins_ref="$(release_pins_commit "${release_tag}")"; then
                pins_ref=""
                printf '[WARN] No release commit after %s on origin/main (git fetch origin main); the tag itself pins the previous release.\n' "${release_tag}" >&2
                if [[ "${DETECTED_STATE:-}" == "release" ]]; then
                    printf '[WARN] Skipping deployed container scans: a release scans only the images it shipped.\n' >&2
                    return 0
                fi
                pins_ref="${release_tag}"
            fi
        elif git -C "${REPO_ROOT}" rev-parse --verify "refs/remotes/origin/main^{commit}" >/dev/null 2>&1; then
            pins_ref="origin/main"
        fi
    fi
    if [[ -z "${pins_ref}" ]]; then
        printf '[WARN] Neither release tag %s nor origin/main is available; skipping deployed container scans.\n' "${release_tag}" >&2
        return 0
    fi
    if ! tag_commit="$(git -C "${REPO_ROOT}" rev-parse --verify "${pins_ref}^{commit}" 2>/dev/null)"; then
        printf '[WARN] Pins ref %s is unavailable; skipping deployed container scans.\n' "${pins_ref}" >&2
        return 0
    fi
    release_tag="${pins_ref}"

    keycloak_values="$(git -C "${REPO_ROOT}" show "${release_tag}:ctn-deploy/envs/dev/keycloak.values.yaml" 2>/dev/null)" || {
        printf '[WARN] Keycloak values are unavailable at %s; skipping deployed container scans.\n' "${release_tag}" >&2
        return 0
    }
    asr_values="$(git -C "${REPO_ROOT}" show "${release_tag}:ctn-deploy/envs/dev/asr.values.yaml" 2>/dev/null)" || {
        printf '[WARN] ASR values are unavailable at %s; skipping deployed container scans.\n' "${release_tag}" >&2
        return 0
    }
    keycloak_chart="$(git -C "${REPO_ROOT}" show "${release_tag}:charts/bdi-keycloak/values.yaml" 2>/dev/null)" || {
        printf '[WARN] Keycloak chart values are unavailable at %s; skipping deployed container scans.\n' "${release_tag}" >&2
        return 0
    }
    asr_chart="$(git -C "${REPO_ROOT}" show "${release_tag}:charts/bdi-asr/values.yaml" 2>/dev/null)" || {
        printf '[WARN] ASR chart values are unavailable at %s; skipping deployed container scans.\n' "${release_tag}" >&2
        return 0
    }

    keycloak_digest="$(normalize_digest "$(yaml_section_value "${keycloak_values}" image digest)")"
    api_digest="$(normalize_digest "$(yaml_section_value "${asr_values}" imageDigests api)")"
    participant_digest="$(normalize_digest "$(yaml_section_value "${asr_values}" imageDigests participantPortal)")"
    admin_digest="$(normalize_digest "$(yaml_section_value "${asr_values}" imageDigests adminPortal)")"

    keycloak_repo="${KEYCLOAK_IMAGE:-$(yaml_section_value "${keycloak_chart}" image repository)}"
    api_repo="$(yaml_section_value "${asr_chart}" images api)"
    participant_repo="$(yaml_section_value "${asr_chart}" images participantPortal)"
    admin_repo="$(yaml_section_value "${asr_chart}" images adminPortal)"

    if [[ -n "${keycloak_digest}" && -n "${keycloak_repo}" ]]; then
        DEPLOYED_KEYCLOAK_IMAGE="${keycloak_repo}@${keycloak_digest}"
    else
        printf '[WARN] Keycloak image repository or digest is missing at %s; skipping Keycloak scan.\n' "${release_tag}" >&2
    fi
    if [[ -n "${api_digest}" && -n "${api_repo}" ]]; then
        DEPLOYED_ASR_SERVICE_IMAGE="${api_repo}@${api_digest}"
    else
        printf '[WARN] ASR API image repository or digest is missing at %s; skipping ASR service scan.\n' "${release_tag}" >&2
    fi
    if [[ -n "${participant_digest}" && -n "${participant_repo}" ]]; then
        DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE="${participant_repo}@${participant_digest}"
    else
        printf '[WARN] ASR participant portal image repository or digest is missing at %s; skipping participant portal scan.\n' "${release_tag}" >&2
    fi
    if [[ -n "${admin_digest}" && -n "${admin_repo}" ]]; then
        DEPLOYED_ASR_ADMIN_PORTAL_IMAGE="${admin_repo}@${admin_digest}"
    else
        printf '[WARN] ASR admin portal image repository or digest is missing at %s; skipping admin portal scan.\n' "${release_tag}" >&2
    fi
}

# --image NAME=<repository>@sha256:<64 lowercase hex>: sets the given image NAME (api, frontend or its alias
# participant, admin, keycloak). Anything else, or a second, different value for one image, is a usage error.
given_image() { # NAME=REF
    local arg="$1" name ref var
    if [[ "${arg}" != *=* ]]; then
        echo "ERROR: --image ${arg}: expected NAME=<repository>@sha256:<digest>, NAME one of api, frontend (participant), admin, keycloak" >&2
        return 1
    fi
    name="${arg%%=*}"
    ref="${arg#*=}"
    case "${name}" in
        api) var=GIVEN_API_IMAGE ;;
        frontend|participant) var=GIVEN_PARTICIPANT_IMAGE ;;
        admin) var=GIVEN_ADMIN_IMAGE ;;
        keycloak) var=GIVEN_KEYCLOAK_IMAGE ;;
        *)
            echo "ERROR: --image ${arg}: unknown image '${name}'; expected api, frontend (participant), admin or keycloak" >&2
            return 1
            ;;
    esac
    if [[ ! "${ref}" =~ ^[a-z0-9][a-z0-9._:/-]*@sha256:[0-9a-f]{64}$ ]]; then
        echo "ERROR: --image ${arg}: not <repository>@sha256:<64 lowercase hex digits>; an image is named by its digest, never by a tag" >&2
        return 1
    fi
    if [[ -n "${!var}" && "${!var}" != "${ref}" ]]; then
        echo "ERROR: --image ${name}: given twice, as ${!var} and ${ref}" >&2
        return 1
    fi
    printf -v "${var}" '%s' "${ref}"
}

# Every deployed image comes from --image when given there, else from the values-file lookup.
resolve_images() { # semver
    if [[ -n "${GIVEN_API_IMAGE}" && -n "${GIVEN_PARTICIPANT_IMAGE}" && -n "${GIVEN_ADMIN_IMAGE}" && -n "${GIVEN_KEYCLOAK_IMAGE}" ]]; then
        printf '[INFO] Deployed images as given with --image; no values files are read.\n'
    else
        resolve_deployed_images "$1"
    fi
    DEPLOYED_ASR_SERVICE_IMAGE="${GIVEN_API_IMAGE:-${DEPLOYED_ASR_SERVICE_IMAGE}}"
    DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE="${GIVEN_PARTICIPANT_IMAGE:-${DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE}}"
    DEPLOYED_ASR_ADMIN_PORTAL_IMAGE="${GIVEN_ADMIN_IMAGE:-${DEPLOYED_ASR_ADMIN_PORTAL_IMAGE}}"
    DEPLOYED_KEYCLOAK_IMAGE="${GIVEN_KEYCLOAK_IMAGE:-${DEPLOYED_KEYCLOAK_IMAGE}}"
    # A release can no longer check a given digest against pins of its own: say so, and the manifest records it.
    local given=() prefix
    for prefix in keycloak-iam-container asr-service-container asr-participant-portal-container asr-admin-portal-container; do
        [[ "$(image_source_of "${prefix}")" == "--image" ]] && given+=("${prefix}")
    done
    if [[ "${DETECTED_STATE:-}" == "release" && ${#given[@]} -gt 0 ]]; then
        printf '[INFO] Release %s scans images given with --image, not checked against any pins: %s\n' \
            "${SEMVER}" "$(IFS=,; echo "${given[*]}" | sed 's/,/, /g')"
    fi
}

# Where the image of a container SBOM came from: "--image" when it was given, else "pins" (the values files).
image_source_of() { # prefix
    local given=""
    case "$1" in
        keycloak-iam-container) given="${GIVEN_KEYCLOAK_IMAGE}" ;;
        asr-service-container) given="${GIVEN_API_IMAGE}" ;;
        asr-participant-portal-container) given="${GIVEN_PARTICIPANT_IMAGE}" ;;
        asr-admin-portal-container) given="${GIVEN_ADMIN_IMAGE}" ;;
    esac
    if [[ -n "${given}" ]]; then echo "--image"; else echo "pins"; fi
}

usage() {
    cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Generates CycloneDX SBOMs for all CNCL-BDI / ASR components into a target directory.

Options:
  -v, --version <SEMVER>      Version in the SBOM file names (default: ${SEMVER}, detected from git).
                              Only a clean checkout of tag v<SEMVER> renders the catalog without DRAFT.
  -o, --output-dir <DIR>      Output directory for generated SBOMs (default: dist/sbom)
      --skip-containers       Skip deployed container image scanning (SBOM and Trivy vulnerability gate)
      --skip-maven            Skip Java / Maven dependency SBOM generation
      --skip-npm              Skip JavaScript / NPM dependency SBOM generation
                              On a release checkout a --skip-* flag refuses --sync-doc and --render: a release's
                              catalog attests the whole set.
      --pins-ref <REF>        Ref whose values files pin the deployed images (default: the release commit after
                              tag v<SEMVER> if the tag exists, else origin/main). On a release checkout only that
                              release commit or the tag is accepted.
  -s, --sync-doc              Synchronize deployable doc (Markdown tables) with generated manifest
  -r, --render                Synchronize deployable doc and compile to PDF (via render-deployable-doc.sh)
      --keycloak-image <REPO> Keycloak image repository override (the release digest is retained)
      --image <NAME>=<REPO>@sha256:<DIGEST>
                              A deployed image to scan, by digest; repeat for each. NAME is api, frontend
                              (or participant), admin or keycloak. A given image wins over the values files
                              (--pins-ref); with all four given none are read.
  -h, --help                  Show this help message and exit

Examples:
  $(basename "$0")
  $(basename "$0") --sync-doc
  $(basename "$0") --render
  $(basename "$0") --version 1.0.0 --skip-containers -o /tmp/sbom-export
  $(basename "$0") --version 1.0.4 --image api=<registry>/bdi/asr@sha256:<digest> --image frontend=... \\
      --image admin=... --image keycloak=...
EOF
}

# If sourced in a shell or test, exit cleanly after initializing defaults and functions
if (return 0 2>/dev/null); then
    return 0
fi

# Parse arguments
while [[ $# -gt 0 ]]; do
    case "$1" in
        -v|--version)
            SEMVER="$2"
            shift 2
            ;;
        -o|--output-dir)
            OUTPUT_DIR="$2"
            shift 2
            ;;
        --skip-containers)
            SKIP_CONTAINERS=true
            shift
            ;;
        --skip-maven)
            SKIP_MAVEN=true
            shift
            ;;
        --skip-npm)
            SKIP_NPM=true
            shift
            ;;
        -s|--sync-doc)
            SYNC_DOC=true
            shift
            ;;
        -r|--render)
            RENDER_DOC=true
            shift
            ;;
        --keycloak-image)
            KEYCLOAK_IMAGE="$2"
            shift 2
            ;;
        --image)
            [[ $# -ge 2 ]] || { echo "ERROR: --image needs NAME=<repository>@sha256:<digest>" >&2; exit 1; }
            given_image "$2" || exit 1
            shift 2
            ;;
        --image=*)
            given_image "${1#--image=}" || exit 1
            shift
            ;;
        --pins-ref)
            PINS_REF="$2"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "ERROR: Unknown option '$1'" >&2
            usage >&2
            exit 1
            ;;
    esac
done

# On a release checkout the files must carry that release's version: a release PDF listing other names is a lie.
if [[ "${DETECTED_STATE}" == "release" && "${SEMVER}" != "${DETECTED_SEMVER}" ]]; then
    echo "ERROR: --version ${SEMVER} does not match this checkout's release tag v${DETECTED_SEMVER}" >&2
    exit 1
fi
# Likewise its images: a release attestation scans the digests its own release pinned, never another ref's.
# The pins ref may be the release commit after the tag (see is_release_pins_commit) or the tag itself.
if [[ "${DETECTED_STATE}" == "release" && -n "${PINS_REF:-}" ]]; then
    release_tag_commit="$(git -C "${REPO_ROOT}" rev-parse --verify "refs/tags/v${DETECTED_SEMVER}^{commit}" 2>/dev/null || true)"
    pins_ref_commit="$(git -C "${REPO_ROOT}" rev-parse --verify "${PINS_REF}^{commit}" 2>/dev/null || true)"
    if [[ -z "${release_tag_commit}" || -z "${pins_ref_commit}" ]] \
        || { [[ "${pins_ref_commit}" != "${release_tag_commit}" ]] \
            && ! is_release_pins_commit "${release_tag_commit}" "${pins_ref_commit}"; }; then
        echo "ERROR: --pins-ref ${PINS_REF} is neither this checkout's release tag v${DETECTED_SEMVER} nor the release commit that pins its images" >&2
        exit 1
    fi
fi

mkdir -p "${OUTPUT_DIR}"
OUTPUT_DIR="$(cd "${OUTPUT_DIR}" && pwd)"

log_info() {
    echo -e "\033[1;34m[INFO]\033[0m $*"
}

log_success() {
    echo -e "\033[1;32m[SUCCESS]\033[0m $*"
}

log_warn() {
    echo -e "\033[1;33m[WARN]\033[0m $*"
}

log_error() {
    echo -e "\033[1;31m[ERROR]\033[0m $*" >&2
}

# Detect the container runtime and the container SBOM scanner (trivy, syft, or a containerised Trivy).
# The runtime is detected on its own: Syft makes SBOMs but cannot scan for vulnerabilities, so with Syft and
# no native Trivy the vulnerability scan still needs a runtime to run Trivy in.
CONTAINER_SCANNER=""
CONTAINER_RUNNER=""
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    CONTAINER_RUNNER="docker"
elif command -v podman >/dev/null 2>&1; then
    CONTAINER_RUNNER="podman"
fi
if command -v trivy >/dev/null 2>&1; then
    CONTAINER_SCANNER="trivy"
elif command -v syft >/dev/null 2>&1; then
    CONTAINER_SCANNER="syft"
elif [[ -n "${CONTAINER_RUNNER}" ]]; then
    CONTAINER_SCANNER="${CONTAINER_RUNNER}-trivy"
fi

GIT_COMMIT="$(git -C "${REPO_ROOT}" rev-parse HEAD 2>/dev/null || echo "unknown")"
GIT_BRANCH="$(git -C "${REPO_ROOT}" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "unknown")"

log_info "Starting SBOM generation across all platform components"
log_info "SemVer: ${SEMVER} (Git commit: ${GIT_COMMIT:0:8} on ${GIT_BRANCH})"
log_info "Output directory: ${OUTPUT_DIR}"

GENERATED_FILES=()
VULN_SCANS=()
VULN_GATE_FAILURES=()

if [[ "${SKIP_CONTAINERS}" == "false" ]] && ! command -v jq >/dev/null 2>&1; then
    log_error "jq is required to read the Trivy vulnerability reports (or pass --skip-containers)."
    exit 1
fi

# ==============================================================================
# 1. Maven / Java Components
# ==============================================================================
if [[ "${SKIP_MAVEN}" == "false" ]]; then
    log_info "--- Generating Maven / Java SBOMs (CycloneDX Maven Plugin) ---"

    generate_maven_sbom() {
        local module_path="$1"
        local output_prefix="$2"
        local output_name="${output_prefix}-${SEMVER}"
        local target_file="${OUTPUT_DIR}/${output_name}.cdx.json"

        if [[ -f "${REPO_ROOT}/${module_path}/pom.xml" ]]; then
            log_info "Generating SBOM for ${module_path} (version: ${SEMVER})..."
            # A file left by an earlier run must not pass for this run's output.
            rm -f "${target_file}" "${OUTPUT_DIR}/${output_prefix}.cdx.json"
            local rc=0
            "${REPO_ROOT}/mvnw" -f "${REPO_ROOT}/${module_path}/pom.xml" \
                org.cyclonedx:cyclonedx-maven-plugin:makeBom \
                -Dcyclonedx.skipNotDeployed=false \
                -DoutputFormat=json \
                -DoutputDirectory="${OUTPUT_DIR}" \
                -DoutputName="${output_name}.cdx" \
                -DschemaVersion=1.5 \
                -DskipTests=true \
                -q || rc=$?

            # A failed run leaves no file behind: whatever it wrote, and whatever an earlier build left in
            # target/, would pass for this run's output.
            if (( rc != 0 )); then
                rm -f "${target_file}" "${OUTPUT_DIR}/${output_prefix}.cdx.json"
                log_warn "Could not generate Maven SBOM for ${module_path}: mvnw exited with status ${rc}"
                record_component "${output_prefix}" missing
                return 0
            fi

            # If the plugin produced a file with default or prefix name, normalize to target_file
            if [[ -f "${target_file}" ]]; then
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
                record_component "${output_prefix}" generated
            elif [[ -f "${OUTPUT_DIR}/${output_prefix}.cdx.json" ]]; then
                mv "${OUTPUT_DIR}/${output_prefix}.cdx.json" "${target_file}"
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
                record_component "${output_prefix}" generated
            elif [[ -f "${REPO_ROOT}/${module_path}/target/${output_prefix}.cdx.json" ]]; then
                cp "${REPO_ROOT}/${module_path}/target/${output_prefix}.cdx.json" "${target_file}"
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
                record_component "${output_prefix}" generated
            elif [[ -f "${REPO_ROOT}/${module_path}/target/bom.json" ]]; then
                cp "${REPO_ROOT}/${module_path}/target/bom.json" "${target_file}"
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
                record_component "${output_prefix}" generated
            else
                log_warn "Could not generate Maven SBOM for ${module_path}: the plugin wrote no SBOM"
                record_component "${output_prefix}" missing
            fi
        else
            log_warn "Module ${module_path}/pom.xml not found, skipping."
        fi
    }

    generate_maven_sbom "asr-service" "asr-service"
    generate_maven_sbom "asr-admin-portal" "asr-admin-portal-backend"
    generate_maven_sbom "asr-participant-portal" "asr-participant-portal-backend"
    if [[ -d "${REPO_ROOT}/keycloak-theme" ]]; then
        generate_maven_sbom "keycloak-theme" "keycloak-theme-backend"
    fi
else
    log_info "Skipping Maven SBOM generation (--skip-maven)"
    record_component "asr-service" skipped
    record_component "asr-admin-portal-backend" skipped
    record_component "asr-participant-portal-backend" skipped
    if [[ -d "${REPO_ROOT}/keycloak-theme" ]]; then
        record_component "keycloak-theme-backend" skipped
    fi
fi

# ==============================================================================
# 2. Frontend / NPM Components
# ==============================================================================
if [[ "${SKIP_NPM}" == "false" ]]; then
    log_info "--- Generating Frontend / NPM SBOMs (CycloneDX NPM) ---"

    # cyclonedx-npm and 'npm sbom' read only an npm lockfile; a yarn project (keycloak-theme) gets its
    # SBOM from Trivy, which reads yarn.lock. Only the manifest and the lockfile are scanned, so the
    # Maven pom.xml next to them cannot leak into the npm SBOM.
    generate_yarn_sbom() {
        local project_dir="$1" target_file="$2" scan_dir
        scan_dir="$(mktemp -d "${TMPDIR:-/tmp}/sbom-yarn.XXXXXX")"
        cp "${project_dir}/package.json" "${project_dir}/yarn.lock" "${scan_dir}/"
        if command -v trivy >/dev/null 2>&1; then
            trivy fs --quiet --format cyclonedx --include-dev-deps --output "${target_file}" "${scan_dir}" ||
                log_warn "Trivy could not scan ${project_dir}/yarn.lock"
        elif [[ -n "${CONTAINER_RUNNER}" ]]; then
            "${CONTAINER_RUNNER}" run --rm \
                -v "${scan_dir}:/src:ro" \
                -v "$(dirname "${target_file}"):/out" \
                aquasec/trivy:latest fs --quiet --format cyclonedx --include-dev-deps \
                --output "/out/$(basename "${target_file}")" /src ||
                log_warn "${CONTAINER_RUNNER} Trivy could not scan ${project_dir}/yarn.lock"
        else
            log_warn "${project_dir} is a yarn project: its SBOM needs Trivy, or Docker/Podman to run it."
        fi
        rm -rf "${scan_dir}"
    }

    generate_npm_sbom() {
        local webui_path="$1"
        local output_prefix="$2"
        local output_name="${output_prefix}-${SEMVER}"
        local target_file="${OUTPUT_DIR}/${output_name}.cdx.json"

        if [[ -f "${REPO_ROOT}/${webui_path}/package.json" ]]; then
            log_info "Generating NPM SBOM for ${webui_path}..."
            # A file left by an earlier run must not pass for this run's output.
            rm -f "${target_file}"
            if [[ -f "${REPO_ROOT}/${webui_path}/yarn.lock" && ! -f "${REPO_ROOT}/${webui_path}/package-lock.json" ]]; then
                log_info "${webui_path} is a yarn project; generating its SBOM from yarn.lock with Trivy..."
                generate_yarn_sbom "${REPO_ROOT}/${webui_path}" "${target_file}"
            else
            (
                cd "${REPO_ROOT}/${webui_path}"
                if command -v npx >/dev/null 2>&1; then
                    npx --yes @cyclonedx/cyclonedx-npm --output-file "${target_file}" --package-lock-only --ignore-npm-errors || {
                        npx --yes @cyclonedx/cyclonedx-npm --output-file "${target_file}" --ignore-npm-errors ||
                            log_warn "cyclonedx-npm failed for ${webui_path}; its error is above"
                    }
                fi

                if [[ ! -f "${target_file}" ]] && npm --version >/dev/null 2>&1; then
                    log_info "Falling back to 'npm sbom' for ${webui_path}..."
                    npm sbom --package-lock-only --sbom-format cyclonedx > "${target_file}" ||
                        log_warn "npm sbom failed for ${webui_path}; its error is above"
                fi
            )
            fi

            # A failed generator can leave an empty or truncated file behind; it would still match the
            # release upload glob, so only a file that reads as a CycloneDX document stays.
            if [[ -s "${target_file}" ]] && grep -q '"bomFormat"' "${target_file}"; then
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
                record_component "${output_prefix}" generated
            else
                rm -f "${target_file}"
                log_warn "Could not generate NPM SBOM for ${webui_path}"
                record_component "${output_prefix}" missing
            fi
        else
            log_warn "Path ${webui_path}/package.json not found, skipping."
        fi
    }

    generate_npm_sbom "asr-admin-portal/src/main/webui" "asr-admin-portal-frontend"
    generate_npm_sbom "asr-participant-portal/src/main/webui" "asr-participant-portal-frontend"
    if [[ -f "${REPO_ROOT}/keycloak-theme/package.json" ]]; then
        generate_npm_sbom "keycloak-theme" "keycloak-theme-frontend"
    fi
    if [[ -f "${REPO_ROOT}/visibility-dashboard/frontend/package.json" ]]; then
        generate_npm_sbom "visibility-dashboard/frontend" "visibility-dashboard-frontend"
    fi
else
    log_info "Skipping NPM SBOM generation (--skip-npm)"
    record_component "asr-admin-portal-frontend" skipped
    record_component "asr-participant-portal-frontend" skipped
    if [[ -f "${REPO_ROOT}/keycloak-theme/package.json" ]]; then
        record_component "keycloak-theme-frontend" skipped
    fi
    if [[ -f "${REPO_ROOT}/visibility-dashboard/frontend/package.json" ]]; then
        record_component "visibility-dashboard-frontend" skipped
    fi
fi

# ==============================================================================
# 3. Deployed Container Images
# ==============================================================================
if [[ "${SKIP_CONTAINERS}" == "false" ]]; then
    log_info "--- Generating deployed container image SBOMs ---"

    rm -f "${OUTPUT_DIR}/postgres-database-container-${SEMVER}.cdx.json"

    if [[ -z "${CONTAINER_SCANNER}" ]]; then
        log_warn "Neither 'trivy', 'syft', nor container runtime (docker/podman) is available. Skipping container image scans."
        log_warn "Install Trivy (https://aquasecurity.github.io/trivy/) or start Docker to include container OS/runtime SBOMs."
        for prefix in keycloak-iam-container asr-service-container asr-participant-portal-container asr-admin-portal-container; do
            record_component "${prefix}" missing
        done
    else
        log_info "Using container scanner mode: ${CONTAINER_SCANNER}"

        # A containerised Trivy pulls through the host's Docker socket when there is one, else from the registry
        # itself, with the credentials release.sh exports as TRIVY_USERNAME/TRIVY_PASSWORD when Docker is down
        # (-e passes a variable only when it is set). Podman without Docker has no socket to mount.
        TRIVY_CONTAINER_ARGS=(-e TRIVY_USERNAME -e TRIVY_PASSWORD)
        [[ -S /var/run/docker.sock ]] && TRIVY_CONTAINER_ARGS+=(-v /var/run/docker.sock:/var/run/docker.sock)

        # Trivy vulnerability scan of one deployed image: writes <prefix>-<version>.vuln.json, records its
        # severity counts for the manifest, and marks the gate failed on any CRITICAL finding or on a scan
        # that could not run. Syft cannot scan for vulnerabilities, so the vulnerability scan always uses Trivy.
        scan_container_vulnerabilities() {
            local image_ref="$1" output_prefix="$2"
            local report_name="${output_prefix}-${SEMVER}.vuln.json"
            local report_file="${OUTPUT_DIR}/${report_name}"
            local counts critical high medium low

            rm -f "${report_file}"
            log_info "Scanning ${image_ref} for vulnerabilities (Trivy) -> ${report_name}..."
            if command -v trivy >/dev/null 2>&1; then
                with_scan_credentials trivy image --scanners vuln --format json --output "${report_file}" "${image_ref}" || true
            elif [[ -n "${CONTAINER_RUNNER}" ]]; then
                with_scan_credentials "${CONTAINER_RUNNER}" run --rm \
                    "${TRIVY_CONTAINER_ARGS[@]}" \
                    -v "${OUTPUT_DIR}:/out" \
                    aquasec/trivy:latest image \
                    --scanners vuln \
                    --format json \
                    --output "/out/${report_name}" \
                    "${image_ref}" || true
            fi
            if [[ ! -s "${report_file}" ]] || ! counts="$(jq -r '
                    [.Results[]?.Vulnerabilities[]?.Severity] as $s
                    | ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
                    | map(. as $level | $s | map(select(. == $level)) | length)
                    | @tsv' "${report_file}" 2>/dev/null)"; then
                log_error "Vulnerability scan of ${image_ref} produced no readable Trivy report."
                VULN_GATE_FAILURES+=("${output_prefix}: no vulnerability report")
                return
            fi
            read -r critical high medium low <<<"${counts}"
            GENERATED_FILES+=("${report_file}")
            VULN_SCANS+=("$(jq -cn --arg image "${image_ref}" --arg source "$(image_source_of "${output_prefix}")" \
                --arg file "${report_name}" \
                --argjson critical "${critical}" --argjson high "${high}" \
                --argjson medium "${medium}" --argjson low "${low}" \
                '{image: $image, imageSource: $source, file: $file, critical: $critical, high: $high, medium: $medium, low: $low}')")
            if (( critical > 0 )); then
                log_error "${image_ref}: ${critical} CRITICAL vulnerabilities (${high} HIGH)."
                VULN_GATE_FAILURES+=("${output_prefix}: ${critical} CRITICAL")
            else
                log_success "${image_ref}: no CRITICAL vulnerabilities (${high} HIGH, ${medium} MEDIUM, ${low} LOW)."
            fi
        }

        scan_container_image() {
            local image_ref="$1"
            local output_prefix="$2"
            local output_name="${output_prefix}-${SEMVER}"
            local target_file="${OUTPUT_DIR}/${output_name}.cdx.json"
            local target_filename="${output_name}.cdx.json"

            rm -f "${target_file}"
            log_info "Scanning container image ${image_ref} -> ${target_filename}..."
            if [[ "${CONTAINER_SCANNER}" == "trivy" ]]; then
                with_scan_credentials trivy image --format cyclonedx --output "${target_file}" "${image_ref}" || {
                    log_warn "Trivy failed to scan image ${image_ref}"
                    return
                }
            elif [[ "${CONTAINER_SCANNER}" == "syft" ]]; then
                with_scan_credentials syft "${image_ref}" -o "cyclonedx-json=${target_file}" || {
                    log_warn "Syft failed to scan image ${image_ref}"
                    return
                }
            elif [[ "${CONTAINER_SCANNER}" == "docker-trivy" || "${CONTAINER_SCANNER}" == "podman-trivy" ]]; then
                if ! with_scan_credentials "${CONTAINER_RUNNER}" pull "${image_ref}"; then
                    log_warn "${CONTAINER_RUNNER} could not pull image ${image_ref}"
                    return
                fi
                with_scan_credentials "${CONTAINER_RUNNER}" run --rm \
                    "${TRIVY_CONTAINER_ARGS[@]}" \
                    -v "${OUTPUT_DIR}:/out" \
                    aquasec/trivy:latest image \
                    --format cyclonedx \
                    --output "/out/${target_filename}" \
                    "${image_ref}" || {
                    log_warn "${CONTAINER_RUNNER} Trivy failed to scan image ${image_ref}"
                    return
                }
            fi

            if [[ -f "${target_file}" && -s "${target_file}" ]]; then
                log_success "Created: ${target_file}"
                GENERATED_FILES+=("${target_file}")
            fi
        }

        resolve_images "${SEMVER}"
        # A component is generated only when its scan left an SBOM; an image that could not be resolved
        # or scanned is missing.
        scan_deployed_image() { # image-or-empty prefix
            local image_ref="$1" output_prefix="$2"
            if [[ -n "${image_ref}" ]]; then
                scan_container_image "${image_ref}" "${output_prefix}"
                scan_container_vulnerabilities "${image_ref}" "${output_prefix}"
            fi
            if [[ -s "${OUTPUT_DIR}/${output_prefix}-${SEMVER}.cdx.json" ]]; then
                record_component "${output_prefix}" generated
            else
                log_warn "No SBOM for ${output_prefix}${image_ref:+ (${image_ref})}"
                record_component "${output_prefix}" missing
            fi
        }
        scan_deployed_image "${DEPLOYED_KEYCLOAK_IMAGE}" "keycloak-iam-container"
        scan_deployed_image "${DEPLOYED_ASR_SERVICE_IMAGE}" "asr-service-container"
        scan_deployed_image "${DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE}" "asr-participant-portal-container"
        scan_deployed_image "${DEPLOYED_ASR_ADMIN_PORTAL_IMAGE}" "asr-admin-portal-container"
    fi
    # A release is gated on all four deployed images; a scan that never ran must not pass as clean.
    if [[ "${DETECTED_STATE}" == "release" ]]; then
        [[ -n "${CONTAINER_SCANNER}" ]] || VULN_GATE_FAILURES+=("no container scanner (trivy, syft, docker or podman)")
        command -v trivy >/dev/null 2>&1 || [[ -n "${CONTAINER_RUNNER}" ]] \
            || VULN_GATE_FAILURES+=("no Trivy for the vulnerability scan (trivy, docker or podman; syft cannot scan for vulnerabilities)")
        [[ -n "${DEPLOYED_KEYCLOAK_IMAGE:-}" ]] || VULN_GATE_FAILURES+=("keycloak-iam-container: image not resolved")
        [[ -n "${DEPLOYED_ASR_SERVICE_IMAGE:-}" ]] || VULN_GATE_FAILURES+=("asr-service-container: image not resolved")
        [[ -n "${DEPLOYED_ASR_PARTICIPANT_PORTAL_IMAGE:-}" ]] || VULN_GATE_FAILURES+=("asr-participant-portal-container: image not resolved")
        [[ -n "${DEPLOYED_ASR_ADMIN_PORTAL_IMAGE:-}" ]] || VULN_GATE_FAILURES+=("asr-admin-portal-container: image not resolved")
    fi
else
    log_info "Skipping container image scans (--skip-containers)"
    for prefix in keycloak-iam-container asr-service-container asr-participant-portal-container asr-admin-portal-container; do
        record_component "${prefix}" skipped
    done
fi

# ==============================================================================
# 4. Generate Manifest and Summary
# ==============================================================================
log_info "--- Generating SBOM Summary Manifest ---"
MANIFEST_FILE="${OUTPUT_DIR}/manifest.json"

cat <<EOF > "${MANIFEST_FILE}"
{
  "timestamp": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "semver": "${SEMVER}",
  "git": {
    "commit": "${GIT_COMMIT}",
    "branch": "${GIT_BRANCH}"
  },
  "generator": "scripts/generate-sbom.sh",
  "standard": "CycloneDX 1.5",
  "components": [
EOF

FIRST=true
if [[ ${#GENERATED_FILES[@]} -gt 0 ]]; then
    for file in "${GENERATED_FILES[@]}"; do
        if [[ -f "${file}" ]]; then
            FILENAME="$(basename "${file}")"
            FILESIZE="$(wc -c < "${file}" | tr -d ' ')"
            if command -v shasum >/dev/null 2>&1; then
                CHECKSUM="$(shasum -a 256 "${file}" | awk '{print $1}')"
            elif command -v sha256sum >/dev/null 2>&1; then
                CHECKSUM="$(sha256sum "${file}" | awk '{print $1}')"
            else
                CHECKSUM="unavailable"
            fi

            if [[ "${FIRST}" == "true" ]]; then
                FIRST=false
            else
                echo "," >> "${MANIFEST_FILE}"
            fi

            cat <<EOF >> "${MANIFEST_FILE}"
    {
      "file": "${FILENAME}",
      "bytes": ${FILESIZE},
      "sha256": "${CHECKSUM}"
    }
EOF
        fi
    done
fi

# Every component that should have an SBOM, with what became of it: generated, skipped (a --skip-* flag) or
# missing (its generator failed). The catalog and release.sh read this to tell the three apart.
{
    echo "  ],"
    echo '  "componentStatus": ['
    status_sep=""
    if [[ ${#COMPONENT_STATUS[@]} -gt 0 ]]; then
        for entry in "${COMPONENT_STATUS[@]}"; do
            printf '%s    {"component": "%s", "file": "%s-%s.cdx.json", "status": "%s"}' \
                "${status_sep}" "${entry%%|*}" "${entry%%|*}" "${SEMVER}" "${entry##*|}"
            status_sep=$',\n'
        done
        echo ""
    fi
    echo "  ]"
    echo "}"
} >> "${MANIFEST_FILE}"

if [[ "${SKIP_CONTAINERS}" == "false" ]]; then
    MANIFEST_TMP="${MANIFEST_FILE}.tmp"
    printf '%s\n' ${VULN_SCANS[@]+"${VULN_SCANS[@]}"} \
        | jq -s --slurpfile manifest "${MANIFEST_FILE}" '$manifest[0] + {vulnerabilityScans: .}' >"${MANIFEST_TMP}"
    mv "${MANIFEST_TMP}" "${MANIFEST_FILE}"
fi

log_success "SBOM generation complete for version ${SEMVER}!"
log_success "Manifest written to: ${MANIFEST_FILE}"
echo ""
echo "Summary of Generated SBOMs (${#GENERATED_FILES[@]} artifacts in ${OUTPUT_DIR}):"
if [[ ${#GENERATED_FILES[@]} -gt 0 ]]; then
    for file in "${GENERATED_FILES[@]}"; do
        echo "  - $(basename "${file}")"
    done
fi
echo "  - $(basename "${MANIFEST_FILE}") (manifest)"

# ==============================================================================
# 5. Optional Documentation Synchronization & PDF Rendering
# ==============================================================================
# ==============================================================================
# Vulnerability gate: any CRITICAL finding, or a scan that could not run, fails the run before the
# catalog is synchronised or rendered. The reports and manifest stay in place for inspection.
# ==============================================================================
GATE_FAILED=false
if ((${#VULN_GATE_FAILURES[@]} > 0)); then
    log_error "Vulnerability gate failed:"
    for failure in "${VULN_GATE_FAILURES[@]}"; do
        log_error "  - ${failure}"
    done
    GATE_FAILED=true
fi
# A release is complete or it is not a release: one missing SBOM fails the run, naming the component.
if [[ "${DETECTED_STATE}" == "release" && ${#MISSING_COMPONENTS[@]} -gt 0 ]]; then
    log_error "SBOM generation failed for ${#MISSING_COMPONENTS[@]} component(s) of release ${SEMVER}:"
    for component in "${MISSING_COMPONENTS[@]}"; do
        log_error "  - ${component}"
    done
    GATE_FAILED=true
fi
# Nor is a catalog of a release that leaves components out: rendered from a clean tag checkout it carries no
# DRAFT watermark, so a --skip-* flag would make an incomplete set (with --skip-containers, one that never passed
# the vulnerability gate) look like the release's attestation. The SBOMs themselves are still written.
if [[ "${DETECTED_STATE}" == "release" && ( "${RENDER_DOC}" == "true" || "${SYNC_DOC}" == "true" ) \
    && ${#SKIPPED_COMPONENTS[@]} -gt 0 ]]; then
    log_error "Release ${SEMVER}'s catalog is not synchronised or rendered: a --skip-* flag left out ${#SKIPPED_COMPONENTS[@]} component(s):"
    for component in "${SKIPPED_COMPONENTS[@]}"; do
        log_error "  - ${component}"
    done
    GATE_FAILED=true
fi
if [[ "${GATE_FAILED}" == "true" ]]; then
    exit 1
fi

RENDER_SCRIPT="${SCRIPT_DIR}/render-deployable-doc.sh"
export SBOM_REPO_ROOT="${REPO_ROOT}"
if [[ -f "${RENDER_SCRIPT}" ]]; then
    if [[ "${RENDER_DOC}" == "true" ]]; then
        echo ""
        log_info "Triggering document synchronization and PDF rendering..."
        "${RENDER_SCRIPT}" --sync
    elif [[ "${SYNC_DOC}" == "true" ]]; then
        echo ""
        log_info "Triggering document synchronization..."
        "${RENDER_SCRIPT}" --sync-only
    fi
fi

# On a draft a missing SBOM does not fail the run, but it is the last thing said: a release would refuse.
if [[ ${#MISSING_COMPONENTS[@]} -gt 0 ]]; then
    log_warn "Draft ${SEMVER}: missing SBOM for $(IFS=,; echo "${MISSING_COMPONENTS[*]}" | sed 's/,/, /g'); a release checkout would fail on it."
fi
