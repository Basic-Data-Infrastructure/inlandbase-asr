#!/usr/bin/env python3
"""Move a JSON file through a GitHub Actions run log (COMP-1341).

The repository's artifact storage quota is regularly exhausted, so small JSON results travel in the
run log as gzip+base64 between marker lines.

  read_run_payload.py --emit <name> <file>   (in CI) print <file> to the log
  read_run_payload.py <run-id> <name> [out]  (locally) read it back via `gh run view --log`
"""
import base64
import gzip
import re
import subprocess
import sys

BEGIN, END = "@@payload-begin {}@@", "@@payload-end {}@@"


def emit(name: str, path: str) -> None:
    data = base64.b64encode(gzip.compress(open(path, "rb").read())).decode()
    print(BEGIN.format(name))
    for i in range(0, len(data), 1000):
        print(data[i:i + 1000])
    print(END.format(name))


def read(run_id: str, name: str) -> bytes:
    log = subprocess.run(["gh", "run", "view", run_id, "--log"], check=True, capture_output=True, text=True).stdout
    lines = [re.sub(r"^.*?\d{4}-\d\d-\d\dT[\d:.]+Z ", "", line) for line in log.splitlines()]
    begin, end = BEGIN.format(name), END.format(name)
    # The step's script echo also contains the markers' format string, never the literal begin line.
    start = max(i for i, line in enumerate(lines) if line.strip() == begin)
    stop = next(i for i in range(start, len(lines)) if lines[i].strip() == end)
    return gzip.decompress(base64.b64decode("".join(line.strip() for line in lines[start + 1:stop])))


def main() -> int:
    if sys.argv[1] == "--emit":
        emit(sys.argv[2], sys.argv[3])
        return 0
    payload = read(sys.argv[1], sys.argv[2])
    if len(sys.argv) > 3:
        open(sys.argv[3], "wb").write(payload)
    else:
        sys.stdout.buffer.write(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
