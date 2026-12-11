#!/usr/bin/env python3
"""Summarise where a `verify` run spent its time, and append the result to a history file.

Inputs (all optional except the module dir):
  - <module>/target/surefire-reports/TEST-*.xml and failsafe-reports/TEST-*.xml
  - a Maven log written with slf4j timestamps (see timed-verify.sh), for per-mojo wall time,
    Quarkus boot counts and Testcontainers start-up times.
  - host snapshots (`--snapshot` output) taken before and after the build, for what else loaded the
    host meanwhile: load average, free RAM, the Docker VM's memory and containers, other builds.

A test class's "setup" is its suite time minus the sum of its test cases. For a @QuarkusTest that
is dominated by the application (re)start its first class pays when the test profile or resource
set changes, which is why it is reported separately from the time spent inside test methods.

History: one JSON object per run, appended to $BUILD_TIMING_HOME/history.jsonl
(default ~/.local/state/cncl-bdi/build-timing), outside target/ so `clean` does not erase it.

Python 3.9 compatible (the macOS system python3).
"""
import argparse
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

MOJO_RE = re.compile(r"^(\d\d:\d\d:\d\d\.\d{3}) \[INFO\] --- (\S+) (?:\((\S+)\) )?@ (\S+) ---")
END_RE = re.compile(r"^(\d\d:\d\d:\d\d\.\d{3}) \[INFO\] BUILD (SUCCESS|FAILURE)")
QUARKUS_START_RE = re.compile(r"started in ([0-9.]+)s\. Listening on")
QUARKUS_START_ANY_RE = re.compile(r"\bon JVM .*started in ([0-9.]+)s")
CONTAINER_RE = re.compile(r"Container (\S+) started in PT([0-9.]+)S")
STAMP_RE = re.compile(r"^(\d\d:\d\d:\d\d\.\d{3}) ")


def parse_clock(s):
    return dt.datetime.strptime(s, "%H:%M:%S.%f")


def seconds_between(a, b):
    d = (parse_clock(b) - parse_clock(a)).total_seconds()
    return d + 86400 if d < 0 else d  # crossed midnight


def read_reports(report_dir, tier):
    classes = []
    for path in sorted(glob.glob(os.path.join(report_dir, "TEST-*.xml"))):
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError:
            continue
        suites = [root] if root.tag == "testsuite" else root.findall("testsuite")
        for s in suites:
            cases = s.findall("testcase")
            case_sum = sum(float(c.get("time") or 0) for c in cases)
            suite_time = float(s.get("time") or 0)
            classes.append({
                "tier": tier,
                "class": s.get("name"),
                "time": round(suite_time, 3),
                "setup": round(max(0.0, suite_time - case_sum), 3),
                "tests": int(s.get("tests") or 0),
                "failures": int(s.get("failures") or 0),
                "errors": int(s.get("errors") or 0),
                "skipped": int(s.get("skipped") or 0),
                "mtime": os.path.getmtime(path),
            })
    return classes


def read_log(log_path):
    mojos, quarkus_boots, containers = [], [], []
    first_stamp = last_stamp = None
    current = None
    result = None
    running_re = re.compile(r"^(\d\d:\d\d:\d\d\.\d{3}) \[INFO\] Running ")
    with open(log_path, errors="replace") as fh:
        for line in fh:
            m = STAMP_RE.match(line)
            if m:
                last_stamp = m.group(1)
                first_stamp = first_stamp or last_stamp
            m = MOJO_RE.match(line)
            if m:
                if current:
                    current["seconds"] = round(seconds_between(current["start"], m.group(1)), 3)
                    mojos.append(current)
                current = {"start": m.group(1), "mojo": m.group(2), "execution": m.group(3), "module": m.group(4),
                           "augmentations": 0, "boots": 0, "first_class_s": None}
                continue
            # Quarkus augments every distinct test application (profile + resource set) during JUnit
            # discovery, before the first class runs; each augmentation writes the OpenAPI document.
            if current is not None:
                if "OpenAPI json saved" in line:
                    current["augmentations"] += 1
                if "started in" in line and "Listening on" in line:
                    current["boots"] += 1
                rm = running_re.match(line)
                if rm and current["first_class_s"] is None:
                    current["first_class_s"] = round(seconds_between(current["start"], rm.group(1)), 3)
            m = END_RE.match(line)
            if m:
                result = m.group(2)
                if current:
                    current["seconds"] = round(seconds_between(current["start"], m.group(1)), 3)
                    mojos.append(current)
                    current = None
                continue
            m = QUARKUS_START_RE.search(line) or QUARKUS_START_ANY_RE.search(line)
            if m:
                quarkus_boots.append(float(m.group(1)))
                continue
            m = CONTAINER_RE.search(line)
            if m:
                containers.append({"image": m.group(1), "seconds": float(m.group(2))})
    if current and last_stamp:  # log cut off (killed run)
        current["seconds"] = round(seconds_between(current["start"], last_stamp), 3)
        current["truncated"] = True
        mojos.append(current)
    wall = seconds_between(first_stamp, last_stamp) if first_stamp and last_stamp else None
    return {"mojos": mojos, "quarkus_boots": quarkus_boots, "containers": containers,
            "wall": wall, "result": result, "first_stamp": first_stamp}


def git(module_dir, *args):
    try:
        return subprocess.run(["git", "-C", module_dir, *args], capture_output=True, text=True,
                              timeout=10).stdout.strip()
    except Exception:
        return ""


def machine():
    info = {"host": os.uname().nodename, "os": os.uname().sysname, "arch": os.uname().machine,
            "cpus": os.cpu_count()}
    try:
        info["cpu"] = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True,
                                     text=True, timeout=5).stdout.strip()
    except Exception:
        pass
    return info


def run_cmd(cmd, timeout=15):
    """The finished process, or None when the command is missing or hangs."""
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except Exception:
        return None


def host_memory():
    """Host RAM in MiB. `available` counts free, inactive and speculative pages: memory macOS hands
    out without swapping."""
    if os.uname().sysname == "Darwin":
        total, stat = run_cmd(["sysctl", "-n", "hw.memsize"]), run_cmd(["vm_stat"])
        if not total or total.returncode or not stat or stat.returncode:
            return None
        page = re.search(r"page size of (\d+) bytes", stat.stdout)
        pages = dict((k, int(v)) for k, v in re.findall(r"^Pages (\w+):\s+(\d+)\.", stat.stdout, re.M))
        if not page or not {"free", "inactive", "speculative"} <= set(pages):
            return None
        available = (pages["free"] + pages["inactive"] + pages["speculative"]) * int(page.group(1))
        return {"total_mb": int(total.stdout) // 2 ** 20, "available_mb": available // 2 ** 20}
    try:
        with open("/proc/meminfo") as fh:
            info = dict(re.findall(r"^(\w+):\s+(\d+) kB", fh.read(), re.M))
        return {"total_mb": int(info["MemTotal"]) // 1024, "available_mb": int(info["MemAvailable"]) // 1024}
    except (OSError, KeyError):
        return None


MEM_UNITS = {"B": 1, "kB": 1e3, "KiB": 2 ** 10, "MB": 1e6, "MiB": 2 ** 20, "GB": 1e9, "GiB": 2 ** 30}


def mem_to_mb(text):
    m = re.match(r"\s*([0-9.]+)\s*([A-Za-z]+)", text)
    if not m or m.group(2) not in MEM_UNITS:
        return None
    return float(m.group(1)) * MEM_UNITS[m.group(2)] / 2 ** 20


def docker_context():
    """The Docker VM's size and load, or None when no daemon answers.

    `running` counts every container, including a local Kubernetes' system pods; `testcontainers`
    counts only containers a test run started, by image name without registry or tag."""
    ps = run_cmd(["docker", "ps", "--format", '{{.Image}}\t{{.Label "org.testcontainers"}}'])
    if not ps or ps.returncode:
        return None
    rows = [line.split("\t") for line in ps.stdout.splitlines() if line]
    testcontainers = {}
    for image, label in rows:
        if label == "true":
            name = image.rsplit("/", 1)[-1].split(":")[0]
            testcontainers[name] = testcontainers.get(name, 0) + 1
    ctx = {"running": len(rows), "testcontainers": testcontainers, "vm_total_mb": None, "vm_used_mb": None}
    info = run_cmd(["docker", "info", "--format", "{{.MemTotal}}"])
    if info and not info.returncode and info.stdout.strip().isdigit():
        ctx["vm_total_mb"] = int(info.stdout) // 2 ** 20
    stats = run_cmd(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}"], timeout=30)
    if stats and not stats.returncode:
        used = [mem_to_mb(line.split("/")[0]) for line in stats.stdout.splitlines() if line]
        if all(u is not None for u in used):
            ctx["vm_used_mb"] = int(sum(used))
    return ctx


def pids(pattern):
    """PIDs whose command line matches; [] when none do, None when pgrep itself fails."""
    p = run_cmd(["pgrep", "-f", pattern])
    if not p or p.returncode > 1:
        return None
    return [int(x) for x in p.stdout.split()]


def build_processes():
    """Other builds competing for this host, in any checkout: Maven launchers with their working
    directories, forked surefire/failsafe test JVMs, and jdtls, which compiles in the background."""
    maven, test_jvms, jdtls = pids("plexus-classworlds"), pids("surefirebooter"), pids("org.eclipse.jdt.ls.core")
    cwds = None
    if maven is not None:
        cwds = []
        for pid in maven:
            lsof = run_cmd(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"])
            cwd = [l[1:] for l in lsof.stdout.splitlines() if l.startswith("n")] if lsof else []
            cwds.append(cwd[0] if cwd else None)
    return {"maven": cwds, "test_jvms": None if test_jvms is None else len(test_jvms),
            "jdtls": None if jdtls is None else len(jdtls)}


def host_context():
    """What else loaded this host at one instant. A source that cannot be read is None, never 0, so a
    failed sample cannot pass for a quiet host."""
    try:
        load = [round(x, 2) for x in os.getloadavg()]
    except OSError:
        load = None
    return {"taken_at": dt.datetime.now().isoformat(timespec="seconds"), "load": load,
            "memory": host_memory(), "docker": docker_context(), "processes": build_processes()}


def read_snapshot(path):
    try:
        with open(path) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def concurrent_write_check(module_dir, log):
    """Flag class files rewritten after this run's last compile mojo finished.

    A second build (IDE, peer agent session, another terminal) compiling into the same target/
    while failsafe runs replaces every .class file; a test JVM that lazily loads a class inside that
    window fails with NoClassDefFoundError (typically an `Outer$1` switch-map class).
    """
    if not log or not log["mojos"] or not log["first_stamp"]:
        return None
    compiles = [m for m in log["mojos"] if m["mojo"].startswith("compiler:")]
    if not compiles:
        return None
    last = compiles[-1]
    run_day = dt.date.today()  # the log carries clock time only; runs are analysed right after
    end_clock = parse_clock(last["start"]) + dt.timedelta(seconds=last.get("seconds", 0))
    compile_end = dt.datetime.combine(run_day, end_clock.time()).timestamp()
    newest = 0.0
    for sub in ("classes", "test-classes"):
        for root, _, files in os.walk(os.path.join(module_dir, "target", sub)):
            for f in files:
                if f.endswith(".class"):
                    newest = max(newest, os.path.getmtime(os.path.join(root, f)))
    # 5 s grace for the compiler's own writes landing after its last log line.
    late = newest - compile_end
    return {"newest_class_after_compile_s": round(late, 1), "suspect": late > 5}


def fmt_s(s):
    s = float(s)
    return "%dm%02ds" % (s // 60, s % 60) if s >= 60 else "%.1fs" % s


def describe_host(h):
    if not h:
        return "absent"

    def val(v, fmt="%s"):
        return "absent" if v is None else fmt % v

    parts = ["load %s" % ("/".join("%.1f" % x for x in h["load"]) if h.get("load") else "absent")]
    mem = h.get("memory")
    parts.append("RAM available %s" % (
        "%.1f of %.1f GiB" % (mem["available_mb"] / 1024, mem["total_mb"] / 1024) if mem else "absent"))
    d = h.get("docker")
    if d:
        tc = ", ".join("%s %d" % kv for kv in sorted(d["testcontainers"].items())) or "none"
        parts.append("docker VM used %s of %s MiB, %d running (testcontainers: %s)" % (
            val(d["vm_used_mb"]), val(d["vm_total_mb"]), d["running"], tc))
    else:
        parts.append("docker absent")
    pr = h.get("processes") or {}
    maven = pr.get("maven")
    parts.append("other Maven %s, test JVMs %s, jdtls %s" % (
        "absent" if maven is None else "%d%s" % (len(maven), " (%s)" % ", ".join(
            os.path.basename(c or "?") for c in maven) if maven else ""),
        val(pr.get("test_jvms")), val(pr.get("jdtls"))))
    return ";  ".join(parts)


def report(run):
    out = []
    p = out.append
    p("== build timing: %s  rung=%s  git=%s%s  result=%s" % (
        run["timestamp"], run.get("rung") or "-", run["git"]["sha"][:9],
        " (dirty)" if run["git"]["dirty"] else "", run.get("result") or "-"))
    if run.get("wall") is not None:
        p("wall (Maven log): %s" % fmt_s(run["wall"]))

    if run.get("mojos"):
        p("\n-- mojos, slowest first (wall)")
        for m in sorted(run["mojos"], key=lambda m: -m["seconds"])[:15]:
            extra = ""
            if m.get("augmentations") or m.get("boots"):
                extra = "  [%d augmentations, %d boots, first class after %s]" % (
                    m["augmentations"], m["boots"],
                    fmt_s(m["first_class_s"]) if m["first_class_s"] is not None else "never")
            p("  %8s  %s (%s)%s%s" % (fmt_s(m["seconds"]), m["mojo"], m["execution"] or "-", extra,
                                     "  [truncated]" if m.get("truncated") else ""))
        by_plugin = {}
        for m in run["mojos"]:
            key = m["mojo"].split(":")[0]
            by_plugin[key] = by_plugin.get(key, 0) + m["seconds"]
        p("  by plugin: " + ", ".join("%s %s" % (k, fmt_s(v)) for k, v in
                                       sorted(by_plugin.items(), key=lambda kv: -kv[1])[:8]))

    for tier in ("surefire", "failsafe"):
        t = run["tiers"].get(tier)
        if not t:
            continue
        p("\n-- %s: %d classes, %d tests (%d fail, %d err, %d skip)" % (
            tier, t["classes"], t["tests"], t["failures"], t["errors"], t["skipped"]))
        p("  sum of class time %s = in-method %s + setup %s;  report-file span %s" % (
            fmt_s(t["sum_time"]), fmt_s(t["sum_time"] - t["sum_setup"]), fmt_s(t["sum_setup"]),
            fmt_s(t["mtime_span"])))
        p("  classes with setup > 2s (≈ Quarkus restarts): %d, costing %s" % (
            t["heavy_setup_classes"], fmt_s(t["heavy_setup_sum"])))
        p("  slowest classes (total / setup):")
        for c in t["top"]:
            p("    %8s / %7s  %s%s" % (fmt_s(c["time"]), fmt_s(c["setup"]), c["class"].rsplit(".", 1)[-1],
                                       "  ✗" if c["failures"] or c["errors"] else ""))

    qb = run.get("quarkus_boots") or []
    if qb:
        p("\n-- Quarkus boots in log: %d, sum %s, max %s" % (len(qb), fmt_s(sum(qb)), fmt_s(max(qb))))
    ct = run.get("containers") or []
    if ct:
        p("-- containers started: %d, sum %s" % (len(ct), fmt_s(sum(c["seconds"] for c in ct))))
        agg = {}
        for c in ct:
            agg.setdefault(c["image"], []).append(c["seconds"])
        for img, xs in sorted(agg.items(), key=lambda kv: -sum(kv[1])):
            p("    %2dx %8s  %s" % (len(xs), fmt_s(sum(xs)), img))
    if "host_start" in run or "host_end" in run:
        p("\n-- host context (\"absent\" = could not be read)")
        for when in ("start", "end"):
            p("  %-5s %s" % (when, describe_host(run.get("host_" + when))))
    cw = run.get("concurrent_write")
    if cw and cw["suspect"]:
        p("\n!! class files were rewritten %ss after this run's last compile finished — another build "
          "wrote into target/ during the tests. Failures from this run (NoClassDefFoundError) are "
          "not trustworthy." % cw["newest_class_after_compile_s"])
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("module_dir", nargs="?", help="Maven module whose target/ holds the reports, e.g. asr-service")
    ap.add_argument("--snapshot", action="store_true",
                    help="print this host's current load, memory, containers and builds as JSON, and exit")
    ap.add_argument("--host-start", help="host snapshot (--snapshot output) taken before the build started")
    ap.add_argument("--host-end", help="host snapshot taken after the build ended")
    ap.add_argument("--log", help="timestamped Maven log of the same run")
    ap.add_argument("--rung", help="label, e.g. the testing-support/verify rung")
    ap.add_argument("--exit-code", type=int)
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--no-history", action="store_true", help="print only; do not append to history")
    args = ap.parse_args()
    if args.snapshot:
        print(json.dumps(host_context()))
        return 0
    if not args.module_dir:
        ap.error("module_dir is required unless --snapshot is given")

    module_dir = os.path.abspath(args.module_dir)
    run = {
        "timestamp": dt.datetime.now().isoformat(timespec="seconds"),
        "module": os.path.basename(module_dir),
        "rung": args.rung,
        "exit_code": args.exit_code,
        "git": {"sha": git(module_dir, "rev-parse", "HEAD"),
                "branch": git(module_dir, "rev-parse", "--abbrev-ref", "HEAD"),
                "dirty": bool(git(module_dir, "status", "--porcelain", "--untracked-files=no"))},
        "machine": machine(),
        "tiers": {},
    }

    all_classes = []
    for tier in ("surefire", "failsafe"):
        classes = read_reports(os.path.join(module_dir, "target", tier + "-reports"), tier)
        if not classes:
            continue
        all_classes.extend(classes)
        heavy = [c for c in classes if c["setup"] > 2]
        mt = [c["mtime"] for c in classes]
        run["tiers"][tier] = {
            "classes": len(classes),
            "tests": sum(c["tests"] for c in classes),
            "failures": sum(c["failures"] for c in classes),
            "errors": sum(c["errors"] for c in classes),
            "skipped": sum(c["skipped"] for c in classes),
            "sum_time": round(sum(c["time"] for c in classes), 1),
            "sum_setup": round(sum(c["setup"] for c in classes), 1),
            "mtime_span": round(max(mt) - min(mt), 1),
            "heavy_setup_classes": len(heavy),
            "heavy_setup_sum": round(sum(c["setup"] for c in heavy), 1),
            "top": sorted(classes, key=lambda c: -c["time"])[:args.top],
        }

    if args.log and os.path.exists(args.log):
        log = read_log(args.log)
        run.update({k: log[k] for k in ("mojos", "quarkus_boots", "containers", "wall", "result")})
        run["log"] = os.path.abspath(args.log)
        run["concurrent_write"] = concurrent_write_check(module_dir, log)
    for when in ("start", "end"):
        path = getattr(args, "host_" + when)
        if path:
            run["host_" + when] = read_snapshot(path)

    print(report(run))

    if not args.no_history:
        home = os.environ.get("BUILD_TIMING_HOME", os.path.expanduser("~/.local/state/cncl-bdi/build-timing"))
        os.makedirs(home, exist_ok=True)
        for t in run["tiers"].values():  # keep "top" small in history, the full list goes to classes file
            for c in t["top"]:
                c.pop("mtime", None)
        stamp = run["timestamp"].replace(":", "")
        with open(os.path.join(home, "classes-%s.jsonl" % stamp), "w") as fh:
            for c in all_classes:
                c.pop("mtime", None)
                fh.write(json.dumps(c) + "\n")
        with open(os.path.join(home, "history.jsonl"), "a") as fh:
            fh.write(json.dumps(run) + "\n")
        print("\nhistory: %s/history.jsonl  (per-class: classes-%s.jsonl)" % (home, stamp))


if __name__ == "__main__":
    sys.exit(main())
