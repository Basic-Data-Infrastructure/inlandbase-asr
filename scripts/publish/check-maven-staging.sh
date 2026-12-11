#!/usr/bin/env bash
# Checks a Maven folder repository staged by the reusable Maven publish workflow (in every mode,
# dry run included) before anything from it may be published:
#
#   - every artifact is under org.bdinetwork, at the one version being published;
#   - every POM resolves on its own: no ${revision}, no SNAPSHOT (beyond the unused default
#     <revision> property flattening leaves), and a parent in org.bdinetwork
#     is staged next to it (a consumer could not resolve a parent that was never published);
#   - every jar-packaged artifact has its JAR, and the JAR holds META-INF/jandex.idx, without which
#     Quarkus cannot discover its beans from an external JAR (TDR-INLANDBASE-0100 §5).
#
# Usage: scripts/publish/check-maven-staging.sh <staging-dir> <version>
# Prints one "path: finding" line per finding and exits 1; prints "OK: ..." and exits 0 when clean;
# exits 2 with a message on stderr, printing nothing on stdout, when it cannot evaluate: a missing
# argument, a missing directory, no POM in it, or no working python3.
set -euo pipefail

if (($# != 2)) || [[ -z "$1" || -z "$2" ]]; then
  echo "usage: ${0##*/} <staging-dir> <version>" >&2
  exit 2
fi
if [[ ! -d "$1" ]]; then
  echo "${0##*/}: staging directory does not exist: $1" >&2
  exit 2
fi
if ! python3 -c '' >/dev/null 2>&1; then
  echo "${0##*/}: needs a working python3 on PATH" >&2
  exit 2
fi

exec python3 - "$1" "$2" <<'PY'
import pathlib, re, sys, zipfile
import xml.etree.ElementTree as ET

root, version = pathlib.Path(sys.argv[1]), sys.argv[2]
GROUP = ("org", "bdinetwork")
poms = sorted(root.rglob("*.pom"))
if not poms:
    print(f"check-maven-staging.sh: no POM in {root}", file=sys.stderr)
    sys.exit(2)

def child(element, name):
    """The direct child called name, whatever namespace the POM declares."""
    for c in element:
        if c.tag.rsplit("}", 1)[-1] == name:
            return c
    return None

def text(element, name, default=""):
    c = child(element, name) if element is not None else None
    return (c.text or "").strip() if c is not None and c.text else default

findings = []
for pom in poms:
    rel = pom.relative_to(root)
    parts = rel.parts
    if len(parts) < 4:
        findings.append(f"{rel}: not laid out as <group>/<artifact>/<version>/<file>")
        continue
    group, artifact, staged_version = parts[:-3], parts[-3], parts[-2]
    where = "/".join(parts[:-1])
    if group != GROUP:
        findings.append(f"{'/'.join(parts[:-2])}: outside org.bdinetwork; only org.bdinetwork artifacts are published")
        continue
    if staged_version != version:
        findings.append(f"{where}: {artifact} is staged at {staged_version}, not at {version}")
    body = pom.read_text(encoding="utf-8", errors="replace")
    if "${revision}" in body:
        findings.append(f"{where}: {artifact}'s POM still holds ${{revision}}; it was not flattened")
    # The flattened POM keeps the source's default <revision>1.0.0-SNAPSHOT</revision> property: the
    # build overrides it with -Drevision and, with no ${revision} left, nothing in the POM reads it.
    # Every other SNAPSHOT counts.
    if "SNAPSHOT" in re.sub(r"<revision>[^<]*</revision>", "", body):
        findings.append(f"{where}: {artifact}'s POM names a SNAPSHOT; no SNAPSHOT may cross repositories (TDR-CORE-0092)")
    try:
        project = ET.fromstring(body)
    except ET.ParseError as e:
        findings.append(f"{where}: {artifact}'s POM is not well-formed XML ({e})")
        continue
    parent = child(project, "parent")
    if parent is not None and text(parent, "groupId") == ".".join(GROUP):
        pa, pv = text(parent, "artifactId"), text(parent, "version")
        if not (root.joinpath(*GROUP, pa, pv, f"{pa}-{pv}.pom")).is_file():
            findings.append(f"{where}: {artifact}'s parent {pa}:{pv} is not staged; a consumer could not resolve it")
    if text(project, "packaging", "jar") == "jar":
        jar = pom.with_suffix(".jar")
        if not jar.is_file():
            findings.append(f"{where}: {artifact} is jar-packaged but has no JAR")
        else:
            try:
                with zipfile.ZipFile(jar) as z:
                    if "META-INF/jandex.idx" not in z.namelist():
                        findings.append(f"{where}: {jar.name} holds no META-INF/jandex.idx; Quarkus would not discover its beans")
            except zipfile.BadZipFile:
                findings.append(f"{where}: {jar.name} is not a readable JAR")

if findings:
    print("\n".join(findings))
    sys.exit(1)
print(f"OK: {len(poms)} org.bdinetwork artifact(s) staged at {version}")
PY
