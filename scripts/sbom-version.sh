#!/usr/bin/env bash
# Sourced by generate-sbom.sh and render-deployable-doc.sh: which version the supply-chain catalog
# carries, and whether it is a release. Only a clean checkout of a vX.Y.Z tag is a release; every
# other state (commits past the tag, uncommitted changes, no reachable tag, no git at all) is a
# draft, whose version is the last tag plus the commit distance as SemVer build metadata. A candidate
# tag vX.Y.Z-rc.N is no release: its checkout counts from the last public version, so the SBOMs of
# the public version it becomes can be made before that version's tag exists.

# Prints "<semver> <release|draft>" for the checkout at REPO, e.g. "1.2.3 release",
# "1.2.3+12 draft", "1.2.3+12.dirty draft", "0.0.0+40 draft" (no tag), "0.0.0+unknown draft".
sbom_version_state() { # repo
    local repo="$1" tag base ahead version dirty=false
    tag="$(git -C "${repo}" describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' --exclude 'v*-*' 2>/dev/null)" || tag=""
    if [[ -n "${tag}" ]]; then
        base="${tag#v}"
        ahead="$(git -C "${repo}" rev-list --count "${tag}..HEAD" 2>/dev/null)" || ahead=""
    else
        base="0.0.0"
        ahead="$(git -C "${repo}" rev-list --count HEAD 2>/dev/null)" || ahead=""
    fi
    if [[ -z "${ahead}" ]]; then
        printf '0.0.0+unknown draft\n'
        return 0
    fi
    # A status that cannot be read counts as dirty: only a provably clean tag checkout is a release.
    local status
    if ! status="$(git -C "${repo}" status --porcelain 2>/dev/null)" || [[ -n "${status}" ]]; then
        dirty=true
    fi
    if [[ -n "${tag}" && "${ahead}" -eq 0 && "${dirty}" == "false" ]]; then
        printf '%s release\n' "${base}"
        return 0
    fi
    version="${base}+${ahead}"
    [[ "${dirty}" == "true" ]] && version+=".dirty"
    printf '%s draft\n' "${version}"
}

# Writes the catalog SOURCE to DEST with its version line set to VERSION and, for a draft, the Marp
# class that paints the DRAFT watermark on every slide. Fails when SOURCE has no front matter or no
# version line, because a draft that cannot be marked must not render as a release.
sbom_render_copy() { # source dest version release|draft
    local source="$1" dest="$2" version="$3" state="$4"
    awk -v version="${version}" -v draft="$([[ "${state}" == "release" ]] && echo false || echo true)" '
        NR == 1 {
            if ($0 != "---") { exit 3 }
            print
            if (draft == "true") { print "class: draft" }
            next
        }
        !done && match($0, /\*\*Version\*\*:[[:space:]]*SemVer[[:space:]]*/) {
            $0 = substr($0, 1, RSTART + RLENGTH - 1) version
            done = 1
        }
        { print }
        END { if (!done) { exit 4 } }
    ' "${source}" >"${dest}"
}
