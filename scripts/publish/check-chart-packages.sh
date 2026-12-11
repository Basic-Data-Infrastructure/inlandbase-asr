#!/usr/bin/env bash
# Checks the packaged Helm charts before the reusable OCI publish workflow pushes them:
#
#   - no file of any package names a SNAPSHOT (none crosses repositories, TDR-CORE-0092) or azurecr.io
#     (CTN's private registry, which no other association can pull from);
#   - a chart named with --needs-images names no default image, so `helm template` of its package
#     with no values must fail, naming the value to set (images.<key> or imageTag). bdi-asr until
#     neutral images of the backend and portals are published (TDR-INLANDBASE-0100 §6).
#
# Usage: scripts/publish/check-chart-packages.sh [--needs-images <chart>]... <package-dir>
# Prints one "<chart>: finding" line per finding and exits 1; prints "OK: ..." and exits 0 when
# clean; exits 2 with a message on stderr, printing nothing on stdout, when it cannot evaluate: a
# missing argument, no *.tgz in the directory, an unreadable package, a --needs-images chart
# without a package, or no tar/helm.
set -euo pipefail

die() {
  echo "${0##*/}: $*" >&2
  exit 2
}

needs_images=() dir=""
while (($#)); do
  case "$1" in
    --needs-images)
      (($# >= 2)) || die "$1 needs a value"
      needs_images+=("$2")
      shift 2
      ;;
    -*) die "unknown option: $1" ;;
    *)
      [[ -z "$dir" ]] || die "usage: ${0##*/} [--needs-images <chart>]... <package-dir>"
      dir="$1"
      shift
      ;;
  esac
done
[[ -n "$dir" ]] || die "usage: ${0##*/} [--needs-images <chart>]... <package-dir>"
for tool in tar helm; do
  command -v "$tool" >/dev/null || die "needs $tool on PATH"
done
shopt -s nullglob
packages=("$dir"/*.tgz)
((${#packages[@]})) || die "no chart package (*.tgz) in $dir"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Every package is unpacked before any finding, so an unreadable one stops the check.
declare -A package_of=()
for pkg in "${packages[@]}"; do
  out="$work/${pkg##*/}"
  mkdir -p "$out"
  tar -xzf "$pkg" -C "$out" 2>/dev/null || die "cannot unpack $pkg"
  for chart_dir in "$out"/*/; do
    chart="$(basename "$chart_dir")"
    # One package per chart: with two, only one would get the render check, and the push takes both.
    [[ -z "${package_of[$chart]:-}" ]] \
      || die "$chart is in more than one package in $dir: ${package_of[$chart]##*/} and ${pkg##*/}"
    package_of[$chart]="$pkg"
  done
done
for chart in "${needs_images[@]}"; do
  [[ -n "${package_of[$chart]:-}" ]] || die "--needs-images $chart: no package of that chart in $dir"
done

findings=()
for pkg in "${packages[@]}"; do
  out="$work/${pkg##*/}"
  # -a: a binary file's match is a line like any other, not a "binary file matches" on stderr.
  # -i: a "-snapshot" tag or an "AzureCR.io" registry is the same leak.
  # Exit 1 is "no match"; 2 is a file grep could not read, which must not pass as clean.
  status=0
  (cd "$out" && grep -rnaiE 'SNAPSHOT|azurecr\.io' .) >"$work/hits" || status=$?
  ((status <= 1)) || die "cannot search the files of $pkg"
  while IFS= read -r hit; do
    hit="${hit#./}" # <chart>/<file>:<line>:<text>
    # A binary file's "line" may hold control bytes and run for kilobytes: neither reaches the log.
    hit="${hit//[^[:print:]]/?}"
    ((${#hit} <= 200)) || hit="${hit:0:200}..."
    findings+=("${hit%%/*}: ${hit#*/}; names a SNAPSHOT or azurecr.io, which no other association can pull")
  done <"$work/hits"
done
for chart in "${needs_images[@]}"; do
  if helm template probe "${package_of[$chart]}" >/dev/null 2>"$work/err"; then
    findings+=("$chart: renders with no image set; a consumer that sets none would deploy an image it cannot pull")
  # The wording of bdi-asr.imageOf's own failure, so an unrelated error that mentions a value is no pass.
  elif ! grep -qE '(images\.[A-Za-z0-9_]+|imageTag) is empty: set it' "$work/err"; then
    findings+=("$chart: fails the render without naming the value to set: $(tr '\n' ' ' <"$work/err")")
  fi
done

if ((${#findings[@]})); then
  printf '%s\n' "${findings[@]}"
  exit 1
fi
echo "OK: ${#packages[@]} chart package(s), none names a SNAPSHOT or azurecr.io${needs_images:+; ${needs_images[*]} refuse(s) a render without images}"
