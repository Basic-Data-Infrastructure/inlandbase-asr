#!/usr/bin/env bash
# Shared helpers for reading/writing the CI report hand-off storage (COMP-1686). Sourced by
# publish.sh and by the workflow steps that talk to the same container directly (restoring/saving
# dashboard state, fetching a run's JUnit report for BrowserStack) — one place for the
# account/container/path pattern those call sites used to each rebuild by hand, and for how a
# storage error is reported.
#
# Requires CI_REPORTS_STORAGE_ACCOUNT and CI_REPORTS_CONTAINER in the environment, and an
# already-az-logged-in caller. A caller not logged in (continue-on-error on the login step) hits
# the same "nothing there" path as a genuinely empty prefix, just with a ::warning explaining why —
# see download_blob_prefix below.

# Downloads every blob under $CI_REPORTS_CONTAINER/<prefix> into $dest, flattened: the prefix
# itself is not reproduced under $dest. A real error (auth, network, a storage-side outage, ...) is
# reported as a ::warning instead of being swallowed silently — only "nothing matched" stays quiet,
# which az storage blob download-batch itself already treats as success (exit 0, zero files).
# Returns non-zero only when $dest ends up empty, matching what `gh run download` used to signal.
download_blob_prefix() {
  local prefix=$1 dest=$2
  local out
  if ! out=$(az storage blob download-batch \
        --account-name "$CI_REPORTS_STORAGE_ACCOUNT" --source "$CI_REPORTS_CONTAINER" \
        --destination "$dest" --pattern "$prefix/*" --auth-mode login --output none 2>&1); then
    echo "::warning::download_blob_prefix($prefix): az storage blob download-batch failed: ${out}" >&2
  fi
  if [ -d "$dest/$prefix" ]; then
    find "$dest/$prefix" -mindepth 1 -maxdepth 1 -exec mv {} "$dest/" \;
    rm -rf "${dest:?}/${prefix%%/*}"
  fi
  [ -n "$(ls -A "$dest" 2>/dev/null)" ]
}

# A suite's per-run hand-off: $CI_REPORTS_CONTAINER/runs/<run_id>/<artifact>/...
download_run_artifact() {
  local run_id=$1 artifact=$2 dest=$3
  download_blob_prefix "runs/$run_id/$artifact" "$dest"
}

# Uploads the directory $src under $CI_REPORTS_CONTAINER/<prefix>/, overwriting what is there.
upload_blob_prefix() {
  local src=$1 prefix=$2
  az storage blob upload-batch \
    --account-name "$CI_REPORTS_STORAGE_ACCOUNT" --destination "$CI_REPORTS_CONTAINER/$prefix" \
    --source "$src" --auth-mode login --overwrite
}

# A suite's per-run hand-off upload: $CI_REPORTS_CONTAINER/runs/<run_id>/<artifact>/...
upload_run_artifact() {
  local run_id=$1 artifact=$2 src=$3
  upload_blob_prefix "$src" "runs/$run_id/$artifact"
}

# Uploads a single file to $CI_REPORTS_CONTAINER/<dest-blob-name>, overwriting what is there.
upload_blob_file() {
  local file=$1 dest_blob=$2
  az storage blob upload \
    --account-name "$CI_REPORTS_STORAGE_ACCOUNT" --container-name "$CI_REPORTS_CONTAINER" \
    --name "$dest_blob" --file "$file" --auth-mode login --overwrite
}
