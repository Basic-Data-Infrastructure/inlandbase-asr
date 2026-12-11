#!/usr/bin/env python3
"""Rank methods by CRAP score, read from a JaCoCo XML report.

    CRAP(m) = complexity(m)^2 * (1 - coverage(m))^3 + complexity(m)

Complexity is JaCoCo's cyclomatic COMPLEXITY counter. Coverage defaults to branch coverage — the
closest JaCoCo has to the basis-path coverage the metric was defined on — and falls back to line
coverage for a method without branches (whose complexity is 1, so the choice barely matters there).

A method scoring at or above the threshold (default 30, the conventional cut-off) is too complex
for how well it is tested: either cover it or split it. Report-only: the exit code is 0 whatever
the scores, like the JaCoCo report itself, which has no threshold either.

Input: asr-service/target/site/jacoco/jacoco.xml, written by `-Pcoverage verify`.

Python 3.9 compatible (the macOS system python3).
"""
import argparse
import os
import re
import sys
import xml.etree.ElementTree as ET

DEFAULT_XML = "asr-service/target/site/jacoco/jacoco.xml"
DESCRIPTOR_TYPE_RE = re.compile(r"\[*(?:[BCDFIJSZ]|L[^;]+;)")
PRIMITIVES = {"B": "byte", "C": "char", "D": "double", "F": "float",
              "I": "int", "J": "long", "S": "short", "Z": "boolean"}


def counter(element, kind):
    """(missed, covered) for one counter type, or None when JaCoCo did not emit it."""
    for c in element.findall("counter"):
        if c.get("type") == kind:
            return int(c.get("missed")), int(c.get("covered"))
    return None


def coverage_ratio(method, metric):
    counts = counter(method, metric.upper())
    if counts is None and metric == "branch":
        counts = counter(method, "LINE")
    if counts is None or sum(counts) == 0:
        return 0.0
    missed, covered = counts
    return covered / (missed + covered)


def crap(complexity, cov):
    return complexity ** 2 * (1 - cov) ** 3 + complexity


def parameter_list(descriptor):
    """`(Ljava/lang/String;[I)V` -> `String, int[]`."""
    params = descriptor[1:descriptor.index(")")]
    names = []
    for token in DESCRIPTOR_TYPE_RE.findall(params):
        dims = token.count("[")
        base = token.lstrip("[")
        name = PRIMITIVES.get(base) or base[1:-1].rsplit("/", 1)[-1]
        names.append(name + "[]" * dims)
    return ", ".join(names)


def source_location(module_dir, package, sourcefile, line):
    """An IDE-clickable `path:line` when the source file exists, else None."""
    if not sourcefile:
        return None
    path = os.path.join(module_dir, "src", "main", "java", package, sourcefile)
    if not os.path.isfile(path):
        return None
    return "%s:%s" % (os.path.relpath(path), line or 1)


def analyse(xml_path, metric, package_prefix):
    # target/site/jacoco/jacoco.xml -> the module directory holding src/.
    module_dir = os.path.abspath(os.path.join(os.path.dirname(xml_path), "..", "..", ".."))
    rows = []
    for pkg in ET.parse(xml_path).getroot().iter("package"):
        package = pkg.get("name")
        if package_prefix and not package.replace("/", ".").startswith(package_prefix):
            continue
        for cls in pkg.findall("class"):
            simple_class = cls.get("name").rsplit("/", 1)[-1]
            for method in cls.findall("method"):
                complexity_counts = counter(method, "COMPLEXITY")
                if complexity_counts is None:
                    continue
                complexity = sum(complexity_counts)
                cov = coverage_ratio(method, metric)
                signature = "%s.%s(%s)" % (simple_class, method.get("name"),
                                           parameter_list(method.get("desc")))
                rows.append({
                    "crap": crap(complexity, cov),
                    "complexity": complexity,
                    "coverage": cov,
                    "signature": signature,
                    "location": source_location(module_dir, package, cls.get("sourcefilename"),
                                                method.get("line")),
                })
    rows.sort(key=lambda r: (-r["crap"], r["signature"]))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("xml", nargs="?", default=DEFAULT_XML,
                        help="JaCoCo XML report (default: %(default)s)")
    parser.add_argument("--coverage", choices=["branch", "line", "instruction"], default="branch",
                        help="coverage counter to score with (default: %(default)s)")
    parser.add_argument("--threshold", type=float, default=30.0,
                        help="list methods scoring at or above this (default: %(default)s)")
    parser.add_argument("--top", type=int, default=25,
                        help="cap the listing at N methods; 0 lists all (default: %(default)s)")
    parser.add_argument("--package", metavar="PREFIX",
                        help="only packages starting with this dotted prefix")
    parser.add_argument("--tsv", action="store_true",
                        help="print every method as tab-separated values instead of the listing")
    args = parser.parse_args()

    if not os.path.isfile(args.xml):
        sys.exit("error: %s not found — run `mvn -f asr-service/pom.xml -Pcoverage verify` first"
                 % args.xml)
    rows = analyse(args.xml, args.coverage, args.package)

    if args.tsv:
        print("crap\tcomplexity\tcoverage\tmethod\tlocation")
        for r in rows:
            print("%.1f\t%d\t%.3f\t%s\t%s" % (r["crap"], r["complexity"], r["coverage"],
                                              r["signature"], r["location"] or ""))
        return

    over = [r for r in rows if r["crap"] >= args.threshold]
    shown = over if args.top == 0 else over[:args.top]
    print("%d methods analysed (%s coverage); %d at or above CRAP %g"
          % (len(rows), args.coverage, len(over), args.threshold))
    if not shown:
        return
    print()
    print("%7s %4s %6s  %s" % ("CRAP", "CC", "COV", "METHOD"))
    for r in shown:
        print("%7.1f %4d %5.0f%%  %s" % (r["crap"], r["complexity"], r["coverage"] * 100,
                                        r["signature"]))
        if r["location"]:
            print("%20s%s" % ("", r["location"]))
    if len(shown) < len(over):
        print("\n... %d more; --top 0 lists all" % (len(over) - len(shown)))


if __name__ == "__main__":
    main()
