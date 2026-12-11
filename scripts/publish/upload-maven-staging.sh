#!/usr/bin/env bash
# Uploads the Maven folder repository that check-maven-staging.sh checked to a remote Maven
# repository, byte for byte, so the registry gets exactly what was tested and checked and nothing
# is built a second time. Used by .github/workflows/reusable-maven-publish.yml for a
# release.
#
# What it uploads: every file under the staging folder (POMs, JARs, their .md5/.sha1), with an HTTP
# PUT per file, POMs last, so a run that stops early has published no POM a consumer could resolve.
# It leaves out maven-metadata.xml: the staged one lists only this version, and replacing the
# registry's list with it would hide every earlier version; a consumer resolves a fixed version
# without it.
#
# Before it uploads anything it reads every file back from the target:
#   - a file the target already holds with the same bytes is skipped, so uploading the same staging
#     folder again completes a partial upload;
#   - a file the target holds with other bytes stops the run before any upload: that version was
#     published from another build, and GitHub Packages never overwrites a version. A re-run of the
#     workflow builds again, and the build is not reproducible, so after a partial upload it stops
#     here too: delete the package version (GitHub's REST API:
#     DELETE /orgs/<owner>/packages/maven/<group>.<artifact>/versions/<id>), then run again;
#   - a target that cannot be read stops the run before any upload as well.
# After the upload it reads every file back again and compares its sha256 with the staging folder;
# a file missing or different there fails the run.
#
# The target is https://maven.pkg.github.com/<owner>/<repo>, with MAVEN_UPLOAD_USER and
# MAVEN_UPLOAD_TOKEN as the credential, or a file:// folder repository (the tests).
#
# Usage: scripts/publish/upload-maven-staging.sh <staging-dir> <repository-url>
# Prints one line per finding and exits 1 when the target holds other bytes, an upload fails, or
# the read-back differs; prints "OK: ..." and exits 0 when every file is there with the staged bytes;
# exits 2 with a message on stderr when it cannot start: bad arguments, a missing or empty staging
# directory, an unsupported URL, no credential for https, or no curl.
set -euo pipefail
shopt -s inherit_errexit

die() {
  echo "${0##*/}: $*" >&2
  exit 2
}

(($# == 2)) && [[ -n "$1" && -n "$2" ]] || die "usage: ${0##*/} <staging-dir> <repository-url>"
staging="${1%/}" url="${2%/}"
[[ -d "$staging" ]] || die "staging directory does not exist: $staging"
command -v curl >/dev/null || die "needs curl on PATH"
command -v sha256sum >/dev/null || die "needs sha256sum on PATH"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# The credential goes to curl in a config file, never on its command line.
config="$work/curl.config"
: >"$config"
chmod 600 "$config"
case "$url" in
  https://*)
    [[ -n "${MAVEN_UPLOAD_TOKEN:-}" ]] || die "an https target needs MAVEN_UPLOAD_TOKEN (and MAVEN_UPLOAD_USER)"
    # curl unescapes \ and " in a quoted config value.
    credential="${MAVEN_UPLOAD_USER:-token}:$MAVEN_UPLOAD_TOKEN"
    credential="${credential//\\/\\\\}"
    printf 'user = "%s"\n' "${credential//\"/\\\"}" >"$config"
    ;;
  file://*) ;;
  *) die "the repository URL must be https:// or file://, got: $url" ;;
esac

# The files, relative to the staging folder: everything but the POMs first, then each POM followed
# by its own checksums, as Maven uploads a file before its checksums (a registry may refuse a
# checksum for a file it does not hold yet).
listing="$(
  cd "$staging"
  find . -type f ! -name 'maven-metadata*' | sed 's|^\./||' | sort | awk '
    /\.pom(\.[a-z0-9]+)?$/ { poms[p++] = $0; next }
    { print }
    END { for (i = 0; i < p; i++) print poms[i] }'
)" || die "cannot list $staging"
[[ -n "$listing" ]] || die "nothing to upload in $staging"
mapfile -t files <<<"$listing"

# Reads <rel> from the target into <dest>: 0 when it is there, 1 when it is not, 2 when the target
# gave no clear answer. A download may be redirected; curl sends the credential to the first host only.
fetch() { # rel dest
  local code rc=0
  if [[ "$url" == file://* ]]; then
    curl -sS -o "$2" "$url/$1" 2>/dev/null || rc=$?
    case "$rc" in 0) return 0 ;; 37) return 1 ;; *) return 2 ;; esac
  fi
  code="$(curl -sS -L --retry 3 -K "$config" -o "$2" -w '%{http_code}' "$url/$1")" || return 2
  # A registry may answer a file of a version it does not hold yet with 400 or 410 instead of 404;
  # 401 and 403 are a credential it refuses, never "not there".
  case "$code" in 200) return 0 ;; 400 | 404 | 410) return 1 ;; *) return 2 ;; esac
}

# curl's --retry repeats an https request on a timeout, a 408, a 429 or a 5xx; a registry that drops
# one request mid-release would otherwise leave a version that only a manual delete can finish.
put() { # rel
  # curl writes a file:// URL but does not create its directories.
  if [[ "$url" == file://* ]]; then
    mkdir -p "$(dirname "${url#file://}/$1")"
    curl -sS --fail -T "$staging/$1" "$url/$1"
  else
    curl -sS --fail --retry 3 -K "$config" -T "$staging/$1" "$url/$1"
  fi
}

# After the upload a registry may answer a file it just took with a 404 or a 5xx for a while: the
# final read-back asks an https target again, for about a minute, before it fails a release whose
# every upload went through (a failed run skips the tag, and the next run clashes with these files).
fetch_settled() { # rel dest
  local attempt rc
  for attempt in 1 2 3 4 5 6; do
    rc=0
    fetch "$1" "$2" || rc=$?
    if ((rc == 0)) || [[ "$url" == file://* ]] || ((attempt == 6)); then return "$rc"; fi
    sleep 10
  done
}

sha() { sha256sum "$1" | cut -d' ' -f1; }

# Whether the target holds <rel> with the staged bytes: an upload that failed after the registry
# stored the file (a lost answer, then a retry refused as an overwrite) still counts.
stored() { # rel
  fetch_settled "$1" "$work/stored" && [[ "$(sha "$work/stored")" == "$(sha "$staging/$1")" ]]
}

# Reads every file back; prints a finding per file that is not there with the staged bytes.
# With "missing-ok", a file that is not there is listed in $work/absent instead.
compare() { # [missing-ok]
  local rel got="$work/got" rc
  : >"$work/absent"
  for rel in "${files[@]}"; do
    rc=0
    if [[ "${1:-}" == missing-ok ]]; then fetch "$rel" "$got" || rc=$?; else fetch_settled "$rel" "$got" || rc=$?; fi
    case "$rc" in
      0) [[ "$(sha "$got")" == "$(sha "$staging/$rel")" ]] || echo "$rel: the target holds other bytes than the staging folder" ;;
      1) if [[ "${1:-}" == missing-ok ]]; then echo "$rel" >>"$work/absent"; else echo "$rel: not in the target"; fi ;;
      *) echo "$rel: could not be read from the target" ;;
    esac
  done
}

findings="$(compare missing-ok)"
if [[ -n "$findings" ]]; then
  echo "$findings"
  echo "Nothing uploaded."
  if [[ "$findings" == *"other bytes"* ]]; then
    echo "This version is already in the target from another build; delete it there and run again."
  fi
  if [[ "$findings" == *"could not be read"* ]]; then
    echo "The target could not be read for every file."
  fi
  exit 1
fi

mapfile -t absent <"$work/absent"
for rel in "${absent[@]}"; do
  put "$rel" || stored "$rel" || { echo "$rel: upload failed"; exit 1; }
done

findings="$(compare)"
if [[ -n "$findings" ]]; then
  echo "$findings"
  exit 1
fi
echo "OK: ${#absent[@]} file(s) uploaded, $((${#files[@]} - ${#absent[@]})) already there; all ${#files[@]} match the staging folder by sha256"
