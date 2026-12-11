#!/usr/bin/env bash
# Stamps the version being published into Helm charts before the reusable OCI publish workflow
# checks and packages them, in place: run it in the workflow's own checkout, never on a working
# copy you mean to commit.
#
# Every artifact of one publish run carries the same version (TDR-INLANDBASE-0087's lockstep amendment), so:
#   - every chart's top-level `version` becomes the published version;
#   - its top-level `appVersion` too, but only for a chart named with --app-version-of: a chart that
#     deploys the application being published (bdi-asr). bdi-keycloak's appVersion stays upstream
#     Keycloak's version (TDR-CORE-0092);
#   - --image <chart>=<repository>:<tag> points the chart's default image (values.yaml's top-level
#     image.repository and image.tag) at the image published in the same run;
#   - --requires-range-of <chart> sets every `requires.<unit>` annotation of the chart to the
#     published version's x.y line: 1.3.4 gives ">=1.3.0-0 <1.4.0";
#   - --clear-images <chart> empties the chart's default images: values.yaml's top-level imageTag
#     and every entry of its top-level images block. For bdi-asr, whose committed defaults are
#     CTN's private registry at a SNAPSHOT tag and which has no neutral image to point at yet; its
#     templates then fail a render that sets no image, naming the value to set.
#
# Usage: scripts/publish/stamp-charts.sh --version <x.y.z> [--app-version-of <chart>]...
#          [--image <chart>=<repository>:<tag>]... [--requires-range-of <chart>]...
#          [--clear-images <chart>]... <chart-dir>...
# Prints "<chart> <version>" per chart and exits 0; exits 2 with a message on stderr, and no chart
# changed, on bad input.
set -euo pipefail

die() {
  echo "stamp-charts: $*" >&2
  exit 2
}

version=""
app_of=() images=() requires_of=() clear_of=() dirs=()
while (($#)); do
  case "$1" in
    --version | --app-version-of | --image | --requires-range-of | --clear-images)
      (($# >= 2)) || die "$1 needs a value"
      case "$1" in
        --version) version="$2" ;;
        --app-version-of) app_of+=("$2") ;;
        --image) images+=("$2") ;;
        --requires-range-of) requires_of+=("$2") ;;
        --clear-images) clear_of+=("$2") ;;
      esac
      shift 2
      ;;
    -*) die "unknown option: $1" ;;
    *) dirs+=("$1"); shift ;;
  esac
done

((${#dirs[@]})) || die "usage: stamp-charts.sh --version <version> [--app-version-of <chart>]... [--image <chart>=<repository>:<tag>]... [--requires-range-of <chart>]... [--clear-images <chart>]... <chart-dir>..."
# A plain x.y.z release, only numbers and dots: no prerelease part, build metadata or SNAPSHOT is
# ever published (TDR-CORE-0092), and Helm needs exactly three numbers.
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] \
  || die "--version must be a plain x.y.z release, got: '$version'"
range="\">=${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.0-0 <${BASH_REMATCH[1]}.$((BASH_REMATCH[2] + 1)).0\""

# Everything is checked before any chart is written, so bad input leaves every chart untouched.
names=()
for dir in "${dirs[@]}"; do
  [[ -f "$dir/Chart.yaml" ]] || die "no Chart.yaml in $dir"
  grep -q '^version:' "$dir/Chart.yaml" || die "$dir/Chart.yaml has no top-level version line"
  names+=("$(sed -n 's/^name: *//p' "$dir/Chart.yaml")")
done

dir_of() { # chart-name option: the directory of the named chart, or die
  local i
  for i in "${!names[@]}"; do
    [[ "${names[$i]}" == "$1" ]] && { echo "${dirs[$i]}"; return; }
  done
  die "$2 $1 names no chart among the given directories"
}

# The lines of values.yaml's top-level <key>: block, up to the next top-level key.
top_level_block() { # values-file key
  sed -n "/^$2:/,/^[^ #]/{/^$2:/b;/^[^ #]/b;p}" "$1"
}

for want in "${app_of[@]}"; do
  file="$(dir_of "$want" --app-version-of)/Chart.yaml"
  grep -q '^appVersion:' "$file" || die "$file has no top-level appVersion line"
done
# An optional host[:port]/, a lowercase repository path and a tag, as OCI allows them: no character
# that the sed replacement below would read as & or as its | delimiter gets through.
image_ref='^([A-Za-z0-9.-]+(:[0-9]+)?/)?[a-z0-9]([a-z0-9._/-]*[a-z0-9])?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$'
for spec in "${images[@]}"; do
  chart="${spec%%=*}" ref="${spec#*=}"
  [[ "$spec" == *=* && "$ref" =~ $image_ref ]] \
    || die "--image must be <chart>=<repository>:<tag>, got: '$spec'"
  values="$(dir_of "$chart" --image)/values.yaml"
  # The block first, then the search: `top_level_block | grep -q` lets grep stop at the first match,
  # sed dies writing to the closed pipe, and pipefail would turn a present key into a missing one.
  block=""
  [[ -f "$values" ]] && block="$(top_level_block "$values" image)"
  grep -q '^  repository:' <<<"$block" && grep -q '^  tag:' <<<"$block" \
    || die "--image $chart: $values has no top-level image block with repository and tag"
done
for want in "${requires_of[@]}"; do
  file="$(dir_of "$want" --requires-range-of)/Chart.yaml"
  grep -q '^  requires\.[A-Za-z0-9_-]*:' "$file" || die "--requires-range-of $want: $file has no requires.* annotation"
done
for want in "${clear_of[@]}"; do
  values="$(dir_of "$want" --clear-images)/values.yaml"
  block=""
  [[ -f "$values" ]] && block="$(top_level_block "$values" images)"
  grep -q '^imageTag:' "$values" 2>/dev/null && grep -qE '^  [A-Za-z0-9_]+:' <<<"$block" \
    || die "--clear-images $want: $values has no top-level imageTag line and images block with entries"
  # Each entry is blanked on its own line, by the key pattern below: a nested entry would leave its
  # children behind, and a key outside it would keep its value. Blank and comment lines stay as they are.
  bad="$(grep -vE '^[[:space:]]*(#.*)?$|^  [A-Za-z0-9_]+:( .*)?$' <<<"$block" || true)"
  [[ -z "$bad" ]] \
    || die "--clear-images $want: $values has an images entry it cannot empty (nested, or a key outside [A-Za-z0-9_]): ${bad%%$'\n'*}"
  # imageTag is blanked on its line too: a block scalar or a value continued on the next line
  # would leave its rest behind.
  [[ -z "$(top_level_block "$values" imageTag | grep -vE '^[[:space:]]*(#.*)?$' || true)" ]] \
    && ! grep -qE '^imageTag:[[:space:]]*[|>]' "$values" \
    || die "--clear-images $want: $values writes imageTag over more than one line; it must be one line"
done

for i in "${!dirs[@]}"; do
  file="${dirs[$i]}/Chart.yaml"
  sed -i "s/^version:.*/version: $version/" "$file"
  for want in "${app_of[@]}"; do
    [[ "${names[$i]}" == "$want" ]] && sed -i "s/^appVersion:.*/appVersion: \"$version\"/" "$file"
  done
  for want in "${requires_of[@]}"; do
    [[ "${names[$i]}" == "$want" ]] && sed -i "s/^\(  requires\.[A-Za-z0-9_-]*:\).*/\1 $range/" "$file"
  done
  for spec in "${images[@]}"; do
    [[ "${names[$i]}" == "${spec%%=*}" ]] || continue
    ref="${spec#*=}"
    sed -i "/^image:/,/^[^ #]/{s|^  repository:.*|  repository: ${ref%:*}|;s|^  tag:.*|  tag: ${ref##*:}|}" "${dirs[$i]}/values.yaml"
  done
  for want in "${clear_of[@]}"; do
    [[ "${names[$i]}" == "$want" ]] || continue
    sed -i 's/^imageTag:.*/imageTag: ""/;/^images:/,/^[^ #]/s/^\(  [A-Za-z0-9_][A-Za-z0-9_]*:\).*/\1 ""/' "${dirs[$i]}/values.yaml"
  done
  echo "${names[$i]} $version"
done
