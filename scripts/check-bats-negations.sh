#!/usr/bin/env bash
# Flags bats shapes that read as assertions but cannot fail:
#
#   ! cmd            a negated command whose status never reaches bats. bash's errexit ignores a
#                    failing `!` pipeline, so the test goes on and stays green when cmd succeeds.
#                    Its status counts only when it is the last command of its test or helper, of
#                    a subshell `( ... )`, or of an if branch or `{ ...; }` group that is itself
#                    last in that sense. Inside a loop body it does not: a later iteration
#                    replaces it.
#   ! cmd || rhs     rhs is what fails the test, so it must be a command that always fails:
#                    `false`, `return N` or `exit N` with N not 0, or a `{ ...; }` group whose
#                    last command is one of those. `|| true`, `|| :` and `|| echo ...` cannot fail.
#   run cmd | ...    `run` as the first stage of a pipeline: it executes in a subshell, so
#                    $status, $output and $lines are never set in the test.
#
# Accepted besides: `run ! cmd`; a `!` in an if/elif/while/until condition, where it picks a branch;
# and any pipe or `!` inside quotes, a heredoc, a comment or a command substitution.
#
# Not checked, on purpose:
#   [[ ... ]] and (( ... )) mid-test   they fail under set -e on bash 4.1 and later (bats Gotchas,
#                                      "[[ ]] (or (( )) did not fail my test"); the suites' shared
#                                      helper scripts/test/hermetic-stubs.bash refuses an older bash.
#   a && b mid-test                    used in the suites only as loop control, e.g.
#                                      scripts/test/check-commit-ci-green.bats:173.
#   cmd | grep -q mid-test             the assertion can fail; it only hides a failing cmd.
#   run without a status check         checking only $output is a legitimate assertion.
#
# Usage: scripts/check-bats-negations.sh [file.bats | directory]...
# Without arguments it reads every tracked *.bats file (git ls-files '*.bats'). A directory is
# scanned for the *.bats directly in it, the way `bats <directory>` runs it.
# Prints "file:line: message" per finding. Exits 0 when clean, 1 when there is a finding, and 2
# with a message when it could not evaluate: python3 does not run, a file is missing or
# unreadable, or there is no *.bats file to read.
set -euo pipefail

if ! python3 -c '' >/dev/null 2>&1; then
  echo "error: ${0##*/} needs a working python3 on PATH, and 'python3 -c \"\"' fails" \
    "(nix-shell -p bats python3)" >&2
  exit 2
fi

if [[ $# -eq 0 ]]; then
  if ! top="$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null)"; then
    echo "error: ${0##*/}: no arguments and not inside a git checkout, so there is no list of tracked *.bats files" >&2
    exit 2
  fi
  cd "$top"
  files=()
  while IFS= read -r -d '' f; do files+=("$f"); done < <(git ls-files -z -- '*.bats')
  if [[ ${#files[@]} -eq 0 ]]; then
    echo "error: ${0##*/}: git ls-files lists no *.bats file in $top" >&2
    exit 2
  fi
  set -- "${files[@]}"
fi

exec python3 -I - "$@" <<'PY'
import os
import sys


def tokenize(text):
    """Return [(kind, value, line)]; kind is "word" or "op" (| || && ; ;; & ( ) newline)."""
    n = len(text)
    i = 0
    line = 1
    out = []
    heredocs = []

    def skip_quoted(i, q):
        # i is just past the opening quote; return the index past the closing one.
        nonlocal line
        while i < n:
            c = text[i]
            if c == "\n":
                line += 1
            if q == "'":
                if c == "'":
                    return i + 1
            else:
                if c == "\\":
                    i += 2
                    continue
                if c == q:
                    return i + 1
                if q == '"' and c == "$" and text[i + 1:i + 2] == "(":
                    i = skip_paren(i + 2)
                    continue
                if q == '"' and c == "`":
                    i = skip_quoted(i + 1, "`")
                    continue
            i += 1
        return i

    def skip_paren(i):
        # i is just past the "(" of $( or <( ; return the index past the matching ")".
        nonlocal line
        depth = 1
        while i < n and depth:
            c = text[i]
            if c == "\n":
                line += 1
            if c == "\\":
                i += 2
                continue
            if c in "'\"`":
                i = skip_quoted(i + 1, c)
                continue
            if c == "(":
                depth += 1
            elif c == ")":
                depth -= 1
            i += 1
        return i

    def skip_braces(i):
        # i is at "${"; return the index past the matching "}".
        nonlocal line
        depth = 0
        while i < n:
            c = text[i]
            if c == "\n":
                line += 1
            if c == "\\":
                i += 2
                continue
            if c in "'\"":
                i = skip_quoted(i + 1, c)
                continue
            if c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return i + 1
            i += 1
        return i

    def read_heredocs(i):
        # i is just past the newline that ended a command line; consume the pending bodies.
        nonlocal line
        for delim, strip in heredocs:
            while i < n:
                j = text.find("\n", i)
                j = n if j < 0 else j
                body = text[i:j]
                i = min(j + 1, n)
                line += 1
                if (body.lstrip("\t") if strip else body) == delim:
                    break
        heredocs.clear()
        return i

    while i < n:
        c = text[i]
        if c == "\n":
            out.append(("op", "newline", line))
            line += 1
            i += 1
            if heredocs:
                i = read_heredocs(i)
            continue
        if c in " \t\r":
            i += 1
            continue
        if c == "\\" and text[i + 1:i + 2] == "\n":
            i += 2
            line += 1
            continue
        if c == "#":
            while i < n and text[i] != "\n":
                i += 1
            continue
        two = text[i:i + 2]
        if two in ("||", "&&", ";;"):
            out.append(("op", two, line))
            i += 2
            continue
        if c in ";|()":
            out.append(("op", c, line))
            i += 1
            continue
        if c == "&" and text[i + 1:i + 2] != ">":
            out.append(("op", "&", line))
            i += 1
            continue
        start_line = line
        word = []
        while i < n:
            c = text[i]
            if c in " \t\r\n;|()":
                break
            if c == "&" and text[i - 1:i] not in ("<", ">") and text[i + 1:i + 2] != ">" and word:
                break
            if c == "\\":
                if text[i + 1:i + 2] == "\n":
                    i += 2
                    line += 1
                    continue
                word.append(text[i:i + 2])
                i += 2
                continue
            if c in "'\"`":
                j = skip_quoted(i + 1, c)
                word.append(text[i:j])
                i = j
                continue
            if c in "$<>" and text[i + 1:i + 2] == "(":
                j = skip_paren(i + 2)
                word.append(text[i:j])
                i = j
                continue
            if c == "$" and text[i + 1:i + 2] == "{":
                j = skip_braces(i + 1)
                word.append(text[i:j])
                i = j
                continue
            if text.startswith("<<<", i):
                word.append("<<<")
                i += 3
                continue
            if text.startswith("<<", i):
                k = i + 2
                strip = text[k:k + 1] == "-"
                k += 1 if strip else 0
                while text[k:k + 1] in (" ", "\t"):
                    k += 1
                m = k
                if text[m:m + 1] in ("'", '"'):
                    e = text.find(text[m], m + 1)
                    e = n if e < 0 else e
                    delim = text[m + 1:e]
                    m = e + 1
                else:
                    while m < n and text[m] not in " \t\n;|&()<>":
                        m += 1
                    delim = text[k:m].replace("\\", "")
                heredocs.append((delim, strip))
                word.append(text[i:m])
                i = m
                continue
            word.append(c)
            i += 1
        if text.startswith("()", i):
            word.append("()")
            i += 2
        out.append(("word", "".join(word), start_line))
    return out


# The syntax tree. A List holds AndOr chains; an AndOr holds Pipelines joined by ops; a Pipeline
# holds Commands. Every node knows its parent, and a List knows its role in the enclosing command.
class List:
    def __init__(self, role, owner):
        self.role = role     # body, sub, group, branch, loop, cond, case, file
        self.owner = owner   # the Command this list belongs to (None for the file)
        self.items = []


class AndOr:
    def __init__(self, parent):
        self.parent = parent
        self.pipes = []
        self.ops = []


class Pipeline:
    def __init__(self, parent, negated, line):
        self.parent = parent
        self.negated = negated
        self.line = line
        self.cmds = []


class Command:
    def __init__(self, parent, kind, words=None, line=0):
        self.parent = parent
        self.kind = kind     # simple, if, loop, case, group, sub, func, arith
        self.words = words or []
        self.line = line
        self.lists = []


class Parser:
    def __init__(self, toks):
        self.toks = toks
        self.i = 0
        self.pipelines = []

    def peek(self, off=0):
        j = self.i + off
        return self.toks[j] if j < len(self.toks) else ("eof", None, 0)

    def is_word(self, value=None, off=0):
        k, v, _ = self.peek(off)
        return k == "word" and (value is None or v == value)

    def is_op(self, value, off=0):
        k, v, _ = self.peek(off)
        return k == "op" and v == value

    def take(self):
        t = self.peek()
        self.i += 1
        return t

    def skip_newlines(self):
        while self.is_op("newline"):
            self.i += 1

    def parse_list(self, role, owner, stop_words=(), stop_ops=()):
        lst = List(role, owner)
        if owner is not None:
            owner.lists.append(lst)
        while True:
            while self.is_op("newline") or self.is_op(";") or self.is_op("&"):
                self.i += 1
            k, v, _ = self.peek()
            if k == "eof" or (k == "word" and v in stop_words) or (k == "op" and v in stop_ops):
                return lst
            start = self.i
            andor = self.parse_andor(lst)
            if andor.pipes:
                lst.items.append(andor)
            if self.i == start:
                self.i += 1  # a token this grammar does not expect here; step over it

    def parse_andor(self, lst):
        andor = AndOr(lst)
        while True:
            if self.peek()[0] == "eof":
                return andor
            andor.pipes.append(self.parse_pipeline(andor))
            if self.is_op("||") or self.is_op("&&"):
                andor.ops.append(self.take()[1])
                self.skip_newlines()
                continue
            return andor

    def parse_pipeline(self, andor):
        negated = self.is_word("!")
        line = self.peek()[2]
        if negated:
            self.i += 1
        pipe = Pipeline(andor, negated, line)
        self.pipelines.append(pipe)
        while True:
            if self.peek()[0] == "eof":
                return pipe
            pipe.cmds.append(self.parse_command(pipe))
            if self.is_op("|"):
                self.i += 1
                self.skip_newlines()
                continue
            return pipe

    def trailing_words(self, cmd):
        # Redirections after a compound command: `done <file`, `} >&2`.
        while self.is_word():
            cmd.words.append(self.take()[1])

    def parse_body(self, cmd):
        self.skip_newlines()
        if self.is_word("{"):
            self.i += 1
            self.parse_list("body", cmd, stop_words=("}",))
            if self.is_word("}"):
                self.i += 1
        elif self.is_op("("):
            self.i += 1
            self.parse_list("body", cmd, stop_ops=(")",))
            if self.is_op(")"):
                self.i += 1
        else:
            self.parse_command(Pipeline(None, False, 0))

    def parse_command(self, pipe):
        k, v, line = self.peek()
        if k == "op" and v == "(":
            self.i += 1
            if self.is_op("("):  # (( arithmetic ))
                self.i += 1
                depth = 2
                cmd = Command(pipe, "arith", line=line)
                while depth and self.peek()[0] != "eof":
                    t = self.take()
                    if t == ("op", "(", t[2]):
                        depth += 1
                    elif t == ("op", ")", t[2]):
                        depth -= 1
                self.trailing_words(cmd)
                return cmd
            cmd = Command(pipe, "sub", line=line)
            self.parse_list("sub", cmd, stop_ops=(")",))
            if self.is_op(")"):
                self.i += 1
            self.trailing_words(cmd)
            return cmd
        if k != "word":
            return Command(pipe, "simple", line=line)
        if v in ("if",):
            cmd = Command(pipe, "if", line=line)
            self.i += 1
            self.parse_list("cond", cmd, stop_words=("then",))
            while True:
                if self.is_word("then"):
                    self.i += 1
                self.parse_list("branch", cmd, stop_words=("elif", "else", "fi"))
                if self.is_word("elif"):
                    self.i += 1
                    self.parse_list("cond", cmd, stop_words=("then",))
                    continue
                if self.is_word("else"):
                    self.i += 1
                    self.parse_list("branch", cmd, stop_words=("fi",))
                break
            if self.is_word("fi"):
                self.i += 1
            self.trailing_words(cmd)
            return cmd
        if v in ("while", "until"):
            cmd = Command(pipe, "loop", line=line)
            self.i += 1
            self.parse_list("cond", cmd, stop_words=("do",))
            return self.parse_do(cmd)
        if v in ("for", "select"):
            cmd = Command(pipe, "loop", line=line)
            self.i += 1
            while self.peek()[0] != "eof" and not self.is_word("do"):
                self.i += 1
            return self.parse_do(cmd)
        if v == "case":
            cmd = Command(pipe, "case", line=line)
            self.i += 1
            while self.peek()[0] != "eof" and not self.is_word("in"):
                self.i += 1
            self.i += 1
            while True:
                self.skip_newlines()
                if self.peek()[0] == "eof" or self.is_word("esac"):
                    break
                if self.is_op("("):
                    self.i += 1
                while self.peek()[0] != "eof" and not self.is_op(")"):
                    self.i += 1  # pattern words and the | between them
                self.i += 1
                self.parse_list("case", cmd, stop_words=("esac",), stop_ops=(";;",))
                if self.is_op(";;"):
                    self.i += 1
            if self.is_word("esac"):
                self.i += 1
            self.trailing_words(cmd)
            return cmd
        if v == "{":
            cmd = Command(pipe, "group", line=line)
            self.i += 1
            self.parse_list("group", cmd, stop_words=("}",))
            if self.is_word("}"):
                self.i += 1
            self.trailing_words(cmd)
            return cmd
        if v == "@test":
            cmd = Command(pipe, "func", line=line)
            while self.peek()[0] != "eof" and not self.is_word("{") and not self.is_op("newline"):
                self.i += 1
            self.parse_body(cmd)
            return cmd
        if v == "function":
            cmd = Command(pipe, "func", line=line)
            self.i += 2
            if self.is_op("(") and self.is_op(")", 1):
                self.i += 2
            self.parse_body(cmd)
            return cmd
        if v.endswith("()") and len(v) > 2:
            cmd = Command(pipe, "func", line=line)
            self.i += 1
            self.parse_body(cmd)
            return cmd
        if self.is_op("(", 1) and self.is_op(")", 2):  # name () { ... }
            cmd = Command(pipe, "func", line=line)
            self.i += 3
            self.parse_body(cmd)
            return cmd
        cmd = Command(pipe, "simple", line=line)
        if v == "[[":
            while self.peek()[0] != "eof" and not self.is_word("]]") and not self.is_op("newline"):
                cmd.words.append(self.take()[1])
            if self.is_word("]]"):
                cmd.words.append(self.take()[1])
        while True:
            if self.is_word():
                w = self.take()[1]
                cmd.words.append(w)
                if w.endswith("=") and self.is_op("("):  # name=( array )
                    depth = 0
                    while self.peek()[0] != "eof":
                        t = self.take()
                        if t[0] == "op" and t[1] == "(":
                            depth += 1
                        elif t[0] == "op" and t[1] == ")":
                            depth -= 1
                            if depth == 0:
                                break
                continue
            return cmd

    def parse_do(self, cmd):
        if self.is_word("do"):
            self.i += 1
        self.parse_list("loop", cmd, stop_words=("done",))
        if self.is_word("done"):
            self.i += 1
        self.trailing_words(cmd)
        return cmd


def is_assignment(w):
    name, eq, _ = w.partition("=")
    return bool(eq) and bool(name) and name.replace("_", "a").isalnum() and not name[0].isdigit()


def always_fails(pipe):
    """True when the pipeline is a command that always fails the test."""
    if pipe.negated or len(pipe.cmds) != 1:
        return False
    cmd = pipe.cmds[0]
    if cmd.kind == "group":
        last = cmd.lists[0].items[-1] if cmd.lists and cmd.lists[0].items else None
        return last is not None and len(last.pipes) == 1 and always_fails(last.pipes[0])
    if cmd.kind != "simple" or not cmd.words:
        return False
    w = cmd.words
    if w == ["false"]:
        return True
    if len(w) == 2 and w[0] in ("return", "exit"):
        return w[1].isdigit() and int(w[1]) != 0
    return False


def chain_fails(pipe, errexit):
    """Does a failure of this pipeline fail the test? errexit: bash's -e applies to it."""
    andor = pipe.parent
    if andor is None:
        return False
    i = andor.pipes.index(pipe)
    if i < len(andor.pipes) - 1:
        if andor.ops[i] == "||":
            return i + 1 == len(andor.pipes) - 1 and always_fails(andor.pipes[i + 1])
        return list_fails(andor)  # `&&` stops the chain with this status; -e ignores it
    return True if errexit else list_fails(andor)


def list_fails(andor):
    """The chain ended with a failure that -e ignored: does that status still reach bats?"""
    lst = andor.parent
    if lst.items[-1] is not andor:
        return False
    if lst.role in ("body", "cond"):
        return True
    if lst.role == "sub":
        return command_fails(lst.owner, errexit=True)
    if lst.role in ("group", "branch", "case"):
        return command_fails(lst.owner, errexit=False)
    return False  # loop body, file level


def command_fails(cmd, errexit):
    pipe = cmd.parent
    if pipe is None or pipe.negated or pipe.cmds[-1] is not cmd:
        return False
    return chain_fails(pipe, errexit)


def scan(text):
    parser = Parser(tokenize(text))
    parser.parse_list("file", None)
    findings = []
    for pipe in parser.pipelines:
        if pipe.parent is None or not pipe.cmds:
            continue
        first = pipe.cmds[0]
        if len(pipe.cmds) > 1 and first.kind == "simple":
            name = next((w for w in first.words if not is_assignment(w)), "")
            if name == "run":
                findings.append((first.line, "run is the first stage of a pipeline, so $status and $output are never set; put the pipe inside run bash -c, or pipe $output"))
        if not pipe.negated:
            continue
        andor = pipe.parent
        i = andor.pipes.index(pipe)
        if i < len(andor.pipes) - 1 and andor.ops[i] == "||":
            if not chain_fails(pipe, errexit=False):
                findings.append((pipe.line, "the right-hand side of ! cmd || ... cannot fail; write || false"))
        elif not chain_fails(pipe, errexit=False):
            findings.append((pipe.line, "a non-final negated command cannot fail the test; write run ! cmd or ! cmd || false"))
    return sorted(set(findings))


def main(args):
    files = []
    errors = []
    for a in args:
        if os.path.isdir(a):
            try:
                found = sorted(os.path.join(a, f) for f in os.listdir(a) if f.endswith(".bats"))
            except OSError as e:
                errors.append(f"cannot read directory {a}: {e.strerror}")
                continue
            if not found:
                errors.append(f"no *.bats file in directory {a}")
            files += found
        else:
            files.append(a)
    status = 0
    for f in files:
        try:
            with open(f, encoding="utf-8") as fh:
                text = fh.read()
        except OSError as e:
            errors.append(f"cannot read {f}: {e.strerror}")
            continue
        except UnicodeDecodeError:
            errors.append(f"cannot read {f}: not UTF-8 text")
            continue
        try:
            found = scan(text)
        except (RecursionError, ValueError, IndexError) as e:
            errors.append(f"cannot parse {f}: {type(e).__name__}")
            continue
        for ln, msg in found:
            print(f"{f}:{ln}: {msg}")
            status = 1
    for e in errors:
        print(f"error: check-bats-negations.sh: {e}", file=sys.stderr)
    return 2 if errors else status


sys.exit(main(sys.argv[1:]))
PY
