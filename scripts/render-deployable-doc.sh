#!/usr/bin/env bash
# ==============================================================================
# render-deployable-doc.sh — Render Deployable Components & SBOM Catalog to PDF
# ==============================================================================
# Compiles the Markdown source at inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md
# into dist/bdi-asr-deployable-components-and-sbom.pdf using Marp CLI. The catalog is Inlandbase's document and
# lives in inlandbase-infra: it is read from the inlandbase-infra checkout next to the repository this script
# sits in, or wherever INLANDBASE_INFRA_DIR points, unless --input names it. --sync rewrites the file it reads.
#
# Before rendering, checks the SBOM checksums in dist/sbom/manifest.json (needs jq). On a draft, mismatches,
# a missing artifact or manifest, and an absent jq only log a warning and rendering proceeds. On a clean
# checkout of a release tag each of them fails the run: an attestation of a release must be verified.
# --skip-verify omits the check.
#
# Related Decision: inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0097-generate-sbom-for-all-components.md
# Compliance: NIS2 Article 21(2)(d) / Cyberbeveiligingswet (Cbw)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The checkout whose version and dist/sbom this render attests: the one this script sits in, unless
# SBOM_REPO_ROOT names another (see generate-sbom.sh).
REPO_ROOT="$(cd "${SBOM_REPO_ROOT:-${SCRIPT_DIR}/..}" && pwd)"
# shellcheck source=scripts/sbom-version.sh
source "${SCRIPT_DIR}/sbom-version.sh"

CATALOG_PATH="inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md"
# Next to this script's own repository, not next to the checkout SBOM_REPO_ROOT describes, which may be anywhere.
SOURCE_MD="${INLANDBASE_INFRA_DIR:-$(cd "${SCRIPT_DIR}/../.." && pwd)/inlandbase-infra}/${CATALOG_PATH}"
OUTPUT_FILE="${REPO_ROOT}/dist/bdi-asr-deployable-components-and-sbom.pdf"
FORMAT="pdf"
SKIP_VERIFY=false
SYNC=false
SYNC_ONLY=false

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

usage() {
    cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Renders the deployable components and SBOM catalog document to PDF or HTML.

Options:
  -i, --input <FILE>    Markdown source file (default: ${CATALOG_PATH} in the inlandbase-infra
                        checkout at \${INLANDBASE_INFRA_DIR}, else next to this script's repository)
  -o, --output <FILE>   Output path for compiled document (default: dist/bdi-asr-deployable-components-and-sbom.pdf)
      --pdf             Compile to PDF format (default)
      --html            Compile to standalone HTML format
  -s, --sync            Sync Markdown tables, checksums & version from manifest before rendering
      --sync-only       Sync Markdown tables from manifest and exit without rendering
      --skip-verify     Skip SBOM manifest and checksum validation
  -h, --help            Show this help message and exit

Examples:
  $(basename "$0")
  $(basename "$0") --sync
  $(basename "$0") --sync-only
  $(basename "$0") --html -o dist/bdi-asr-deployable-components-and-sbom.html
  $(basename "$0") --skip-verify
EOF
}

# Parse options
while [[ $# -gt 0 ]]; do
    case "$1" in
        -i|--input)
            SOURCE_MD="$2"
            shift 2
            ;;
        -o|--output)
            OUTPUT_FILE="$2"
            shift 2
            ;;
        --pdf)
            FORMAT="pdf"
            shift
            ;;
        --html)
            FORMAT="html"
            shift
            ;;
        -s|--sync)
            SYNC=true
            shift
            ;;
        --sync-only)
            SYNC=true
            SYNC_ONLY=true
            shift
            ;;
        --skip-verify)
            SKIP_VERIFY=true
            shift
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

if [[ ! -f "${SOURCE_MD}" ]]; then
    log_error "Source markdown file not found: ${SOURCE_MD}"
    log_error "The catalog lives in inlandbase-infra (${CATALOG_PATH}): check it out next to this repository,"
    log_error "set INLANDBASE_INFRA_DIR to its checkout, or name the file with --input."
    exit 1
fi

# Read before the sync step rewrites the tracked catalog, which would make every checkout dirty.
read -r DOC_VERSION DOC_STATE < <(sbom_version_state "${REPO_ROOT}")

MANIFEST_FILE="${REPO_ROOT}/dist/sbom/manifest.json"

sync_markdown_document() {
    local source_file="$1"
    local manifest_path="$2"

    if [[ ! -f "${manifest_path}" ]]; then
        log_error "Cannot sync: manifest file not found at ${manifest_path}"
        log_warn "Run './scripts/generate-sbom.sh' first to generate SBOMs and manifest.json."
        exit 1
    fi

    local manifest_semver
    manifest_semver="$(sed -n -E 's/.*"semver"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p' "${manifest_path}" | head -n 1)"
    if [[ "${DOC_STATE}" == "release" && "${manifest_semver}" != "${DOC_VERSION}" ]]; then
        log_error "Manifest version ${manifest_semver:-<none>} does not match this checkout's release tag v${DOC_VERSION}"
        exit 1
    fi

    log_info "Synchronizing ${source_file} with manifest ${manifest_path}..."

    SBOM_DOC_STATE="${DOC_STATE}" node -e '
const fs = require("fs");
const sourcePath = process.argv[1];
const manifestPath = process.argv[2];

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
let content = fs.readFileSync(sourcePath, "utf8");

const semver = manifest.semver || "1.0.0";
const components = manifest.components || [];

const findComp = (pattern) => components.find(c => pattern.test(c.file));

// The version starts with a digit: "asr-service-" must not match asr-service-container-<version>.
const patterns = {
    asrService: /^asr-service-\d[\w.+-]*\.cdx\.json$/,
    adminBackend: /^asr-admin-portal-backend-\d[\w.+-]*\.cdx\.json$/,
    adminFrontend: /^asr-admin-portal-frontend-\d[\w.+-]*\.cdx\.json$/,
    participantBackend: /^asr-participant-portal-backend-\d[\w.+-]*\.cdx\.json$/,
    participantFrontend: /^asr-participant-portal-frontend-\d[\w.+-]*\.cdx\.json$/,
    keycloakBackend: /^keycloak-theme-backend-\d[\w.+-]*\.cdx\.json$/,
    keycloakFrontend: /^keycloak-theme-frontend-\d[\w.+-]*\.cdx\.json$/,
    visibilityFrontend: /^visibility-dashboard-frontend-\d[\w.+-]*\.cdx\.json$/,
    asrServiceContainer: /^asr-service-container-\d[\w.+-]*\.cdx\.json$/,
    asrParticipantContainer: /^asr-participant-portal-container-\d[\w.+-]*\.cdx\.json$/,
    asrAdminContainer: /^asr-admin-portal-container-\d[\w.+-]*\.cdx\.json$/,
    keycloakContainer: /^keycloak-iam-container-\d[\w.+-]*\.cdx\.json$/
};
const compMap = Object.fromEntries(Object.entries(patterns).map(([k, re]) => [k, findComp(re)]));

// A component the generator recorded as skipped (a --skip-* flag) is shown as skipped; one it lacks
// for any other reason is shown as not produced.
const statusEntries = manifest.componentStatus || [];
const isSkipped = (key) => statusEntries.some((e) => e.status === "skipped" && patterns[key].test(e.file));
const absentWording = (key) => isSkipped(key) ? `skipped for ${semver} (--skip-* flag); not part of this catalog.` : `not produced for ${semver}; not part of this catalog.`;
const absentCell = (key) => isSkipped(key) ? `skipped for ${semver}` : `not produced for ${semver}`;

// Every entry the catalog lists is rewritten from this manifest: a component the manifest lacks is
// marked as not produced, never left with the file name, size or checksum of another run. A pattern that
// no longer matches the catalog is an error, so the catalog cannot silently keep stale values.
const problems = [];
const fmt = (n) => n.toLocaleString("en-US");
const countOf = (text, re) => (text.match(new RegExp(re.source, re.flags.replace("g", "") + "g")) || []).length;

function replaceExactlyOnce(name, re, replacement) {
    const n = countOf(content, re);
    if (n !== 1) {
        problems.push(`${name}: expected 1 match, found ${n}`);
        return;
    }
    content = content.replace(re, replacement);
}

function replaceAtLeastOnce(name, re, replacement) {
    if (countOf(content, re) === 0) {
        problems.push(`${name}: no match`);
        return;
    }
    content = content.replace(re, replacement);
}

// The text of one slide: from its heading to the next slide break.
function withSection(heading, edit) {
    const start = content.indexOf("\n" + heading);
    if (start < 0) {
        problems.push(`${heading}: section not found`);
        return;
    }
    const next = content.indexOf("\n---\n", start + 1);
    const end = next < 0 ? content.length : next;
    content = content.slice(0, start) + edit(content.slice(start, end)) + content.slice(end);
}

function syncEntry(heading, label, key) {
    const c = compMap[key];
    withSection(heading, (section) => {
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp("^- \\*\\*" + escaped + "\\*\\*:[^\\n]*(?:\\n  - `SHA-256`:[^\\n]*)?", "m");
        const n = countOf(section, re);
        if (n !== 1) {
            problems.push(`${heading} / ${label}: expected 1 entry, found ${n}`);
            return section;
        }
        const entry = c
            ? `- **${label}**: \`dist/sbom/${c.file}\` (${fmt(c.bytes)} bytes)\n  - \`SHA-256\`: \`${c.sha256}\``
            : `- **${label}**: ${absentWording(key)}`;
        return section.replace(re, () => entry);
    });
}

// 1. Version in the header
replaceAtLeastOnce("header version", /(\*\*Version\*\*:\s*SemVer\s*)[^\n]+/g, (m, p) => p + semver);

// 2. Section 3 (ASR Core Service)
withSection("## 3. Core Backend Service", (section) => {
    const re = /### CycloneDX SBOM Artifact\n(?:- \*\*(?:Relative Path|SHA-256 Checksum|File Size)\*\*:[^\n]*(?:\n|$))+/;
    if (countOf(section, re) !== 1) {
        problems.push("## 3. Core Backend Service: SBOM artifact block not found");
        return section;
    }
    const c = compMap.asrService;
    const block = c
        ? `### CycloneDX SBOM Artifact\n- **Relative Path**: \`dist/sbom/${c.file}\`\n- **SHA-256 Checksum**: \`${c.sha256}\`\n- **File Size**: \`${fmt(c.bytes)} bytes\` (${Math.round(c.bytes / 1024)} KB)\n`
        : `### CycloneDX SBOM Artifact\n- **Relative Path**: ${absentWording("asrService")}\n`;
    return section.replace(re, () => block);
});

// 3.-6. Sections 4 to 7, one entry per component
syncEntry("## 4. Admin Portal", "BFF Backend SBOM", "adminBackend");
syncEntry("## 4. Admin Portal", "WebUI Frontend SBOM", "adminFrontend");
syncEntry("## 5. Participant Portal", "BFF Backend SBOM", "participantBackend");
syncEntry("## 5. Participant Portal", "WebUI Frontend SBOM", "participantFrontend");
syncEntry("## 6. Keycloak IAM", "Theme Backend JAR SBOM", "keycloakBackend");
syncEntry("## 6. Keycloak IAM", "Theme Frontend WebUI SBOM", "keycloakFrontend");
syncEntry("## 6. Keycloak IAM", "Keycloak Container (deployed) SBOM", "keycloakContainer");
syncEntry("## 7. PostgreSQL Database", "Frontend SBOM", "visibilityFrontend");

// 7. Section 9 (CycloneDX SBOM Inventory & Integrity Matrix Table)
const rows = [
    { title: "ASR Core Service", key: "asrService" },
    { title: "Admin Portal (Backend)", key: "adminBackend" },
    { title: "Admin Portal (WebUI)", key: "adminFrontend" },
    { title: "Participant Portal (Backend)", key: "participantBackend" },
    { title: "Participant Portal (WebUI)", key: "participantFrontend" },
    { title: "Keycloak Theme (Backend)", key: "keycloakBackend" },
    { title: "Keycloak Theme (WebUI)", key: "keycloakFrontend" },
    { title: "ASR Core Service (deployed container)", key: "asrServiceContainer" },
    { title: "Participant Portal (deployed container)", key: "asrParticipantContainer" },
    { title: "Admin Portal (deployed container)", key: "asrAdminContainer" },
    { title: "Visibility Dashboard (WebUI)", key: "visibilityFrontend" },
    { title: "Keycloak Container (deployed)", key: "keycloakContainer" }
];

let tableText = "| Component / Subsystem | Artifact Filename (`dist/sbom/`) | Size (Bytes) | SHA-256 Checksum |\n|---|---|---|---|";
for (const row of rows) {
    const c = compMap[row.key];
    tableText += c
        ? `\n| ${row.title} | \`${c.file}\` | ${fmt(c.bytes)} | \`${c.sha256}\` |`
        : `\n| ${row.title} | ${absentCell(row.key)} | — | — |`;
}
replaceExactlyOnce(
    "## 9. inventory table",
    /\| Component \/ Subsystem \| Artifact Filename \(`dist\/sbom\/`\) \| Size \(Bytes\) \| SHA-256 Checksum \|\n\|---\|---\|---\|---\|[\s\S]*?(?=\n\n---|\n\n###|\n## 10)/,
    () => tableText
);

// 7b. Container vulnerability scan table: a manifest without scans clears the counts of an earlier run.
const scans = manifest.vulnerabilityScans || [];
let vulnTable = "| Deployed Image | Report (`dist/sbom/`) | Critical | High | Medium | Low |\n|---|---|---|---|---|---|";
if (scans.length > 0) {
    for (const s of scans) {
        vulnTable += `\n| \`${s.image}\` | \`${s.file}\` | ${s.critical} | ${s.high} | ${s.medium} | ${s.low} |`;
    }
} else {
    vulnTable += `\n| — | No scan recorded for ${semver} | — | — | — | — |`;
}
replaceExactlyOnce(
    "Container Vulnerability Scan table",
    /\| Deployed Image \| Report \(`dist\/sbom\/`\) \| Critical \| High \| Medium \| Low \|\n\|---\|---\|---\|---\|---\|---\|[\s\S]*?(?=\n\n---)/,
    () => vulnTable
);

// 7c. Deployed Keycloak image digest: the catalog row is kept by hand until a scan of the image is
// recorded, which carries the digest the scan actually ran against. Without such a scan the hand-kept
// digest may belong to another release: a release catalog refuses it, a draft keeps it with a warning.
const keycloakScan = scans.find((s) => /^keycloak-iam-container-[\w.+-]+\.vuln\.json$/.test(s.file));
const keycloakDigest = keycloakScan && /@sha256:([0-9a-f]{64})$/.exec(keycloakScan.image);
if (keycloakDigest) {
    replaceExactlyOnce(
        "Container Image row",
        /(\|\s*Container Image\s*\|\s*`bdi\/keycloak@sha256:)[0-9a-f]{64}(`\s*\|)/,
        (m, before, after) => before + keycloakDigest[1] + after
    );
} else if (process.env.SBOM_DOC_STATE === "release") {
    problems.push(`Container Image row: no keycloak-iam-container scan with a sha256 digest in the manifest, so the digest of ${semver} is unknown`);
} else {
    console.error(`Catalog sync: WARNING: Container Image row kept as it is; no keycloak-iam-container scan with a sha256 digest in the manifest, so it is not verified for ${semver}.`);
}

// 8. Section 10 (Build command version)
replaceAtLeastOnce("## 10. build command version", /(\.\/scripts\/generate-sbom\.sh\s+--version\s+)[^\s]+/g, (m, p) => p + semver);

if (problems.length > 0) {
    for (const p of problems) {
        console.error("Catalog sync: " + p);
    }
    process.exit(1);
}

fs.writeFileSync(sourcePath, content, "utf8");
' "${source_file}" "${manifest_path}" || {
        log_error "Cannot sync ${source_file}: the catalog no longer matches what the sync step expects (see above); nothing was written."
        exit 1
    }

    log_success "Successfully synchronized ${source_file} with manifest!"
}

# If sync requested, perform synchronization first
if [[ "${SYNC}" == "true" ]]; then
    sync_markdown_document "${SOURCE_MD}" "${MANIFEST_FILE}"
    if [[ "${SYNC_ONLY}" == "true" ]]; then
        exit 0
    fi
fi

mkdir -p "$(dirname "${OUTPUT_FILE}")"

# A problem found while verifying: a draft warns and renders on; a release is not rendered, so no attestation
# of an unverified set exists.
verify_problem() {
    if [[ "${DOC_STATE}" == "release" ]]; then
        log_error "$* Release ${DOC_VERSION} is not rendered."
        exit 1
    fi
    log_warn "$*"
}

# Verify SBOM manifest and checksums if present
MANIFEST_FILE="${REPO_ROOT}/dist/sbom/manifest.json"
if [[ "${SKIP_VERIFY}" == "false" ]]; then
    log_info "Verifying SBOM manifest and artifacts in dist/sbom/..."
    if [[ ! -f "${MANIFEST_FILE}" ]]; then
        verify_problem "Manifest ${MANIFEST_FILE} not found. Run './scripts/generate-sbom.sh' to generate SBOMs."
    else
        log_info "Checking component SBOM checksums against manifest.json..."
        if command -v jq >/dev/null 2>&1; then
            ALL_VALID=true
            while IFS= read -r line; do
                EXPECTED_HASH="$(echo "${line}" | awk '{print $1}')"
                SBOM_FILENAME="$(echo "${line}" | awk '{print $2}')"
                SBOM_PATH="${REPO_ROOT}/dist/sbom/${SBOM_FILENAME}"

                if [[ ! -f "${SBOM_PATH}" ]]; then
                    verify_problem "Missing SBOM artifact: ${SBOM_PATH}"
                    ALL_VALID=false
                    continue
                fi

                if command -v shasum >/dev/null 2>&1; then
                    ACTUAL_HASH="$(shasum -a 256 "${SBOM_PATH}" | awk '{print $1}')"
                elif command -v sha256sum >/dev/null 2>&1; then
                    ACTUAL_HASH="$(sha256sum "${SBOM_PATH}" | awk '{print $1}')"
                else
                    ACTUAL_HASH=""
                fi

                if [[ -n "${ACTUAL_HASH}" && "${EXPECTED_HASH}" != "${ACTUAL_HASH}" ]]; then
                    verify_problem "SHA256 mismatch for ${SBOM_FILENAME} (expected: ${EXPECTED_HASH:0:12}..., actual: ${ACTUAL_HASH:0:12}...)"
                    ALL_VALID=false
                fi
            done < <(jq -r '.components[] | "\(.sha256) \(.file)"' "${MANIFEST_FILE}")

            if [[ "${ALL_VALID}" == "true" ]]; then
                log_success "All SBOM artifacts and SHA-256 checksums verified successfully!"
            else
                log_warn "Some SBOM checksums or files had warnings. Continuing with rendering."
            fi

            # Checksums only cover what was generated. A component the generator skipped (a --skip-* flag) or
            # failed to produce is absent from them, so the set is checked as a whole too.
            if ! NOT_GENERATED="$(jq -r '(.componentStatus // [])[] | select(.status != "generated") | "\(.component) (\(.status))"' "${MANIFEST_FILE}")"; then
                verify_problem "Manifest ${MANIFEST_FILE} cannot be read for its componentStatus."
            elif [[ -n "${NOT_GENERATED}" ]]; then
                verify_problem "The SBOM set is incomplete: $(paste -sd, - <<<"${NOT_GENERATED}" | sed 's/,/, /g')."
            fi
        else
            verify_problem "jq not installed: the SBOM checksums cannot be verified."
        fi
    fi
fi

# Render document via Marp CLI
RENDER_DIR="$(mktemp -d "${TMPDIR:-/tmp}/sbom-render.XXXXXX")"
trap 'rm -rf "${RENDER_DIR}"' EXIT
RENDER_MD="${RENDER_DIR}/$(basename "${SOURCE_MD}")"
if ! sbom_render_copy "${SOURCE_MD}" "${RENDER_MD}" "${DOC_VERSION}" "${DOC_STATE}"; then
    log_error "Cannot mark ${SOURCE_MD} as version ${DOC_VERSION} (${DOC_STATE}): it needs front matter and a '**Version**: SemVer' line."
    exit 1
fi
if [[ "${DOC_STATE}" == "release" ]]; then
    log_info "Release ${DOC_VERSION}: clean checkout of tag v${DOC_VERSION}, rendering without the DRAFT watermark."
else
    log_warn "Draft ${DOC_VERSION}: not a clean checkout of a release tag, rendering with the DRAFT watermark."
fi

log_info "Rendering ${SOURCE_MD} -> ${OUTPUT_FILE} (format: ${FORMAT})..."

EXTRA_FLAGS=()
if [[ "${FORMAT}" == "pdf" ]]; then
    EXTRA_FLAGS+=("--pdf")
fi

npx -y @marp-team/marp-cli \
    --no-stdin \
    "${RENDER_MD}" \
    --allow-local-files \
    --html \
    ${EXTRA_FLAGS[@]+"${EXTRA_FLAGS[@]}"} \
    -o "${OUTPUT_FILE}"

log_success "Document compiled successfully: ${OUTPUT_FILE}"
