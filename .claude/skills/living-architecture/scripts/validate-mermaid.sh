#!/usr/bin/env bash
# Validate every ```mermaid block in a Markdown file via mermaid.parse (no render).
# Catches the silent-killers GitHub won't warn about: a ';' inside a sequence Note,
# a reserved keyword as a node id, a malformed classDiagram generic.
#
# Usage: validate-mermaid.sh <file.md> [<file.md> ...]
# Exit:  0 = all blocks parse, 1 = at least one failed, 2 = usage / setup error.
set -euo pipefail

[ "$#" -ge 1 ] || { echo "usage: validate-mermaid.sh <file.md> [...]" >&2; exit 2; }

# Resolve every input path to absolute before we cd into the cache dir.
FILES=()
for f in "$@"; do
  case "$f" in /*) FILES+=("$f");; *) FILES+=("$PWD/$f");; esac
done

CACHE="${TMPDIR:-/tmp}/mermaid-validate-cache"
if [ ! -d "$CACHE/node_modules/mermaid" ]; then
  echo "· first run: installing mermaid + jsdom into $CACHE (cached after)…" >&2
  mkdir -p "$CACHE"
  ( cd "$CACHE" && npm init -y >/dev/null 2>&1 && npm install mermaid@11 jsdom >/dev/null 2>&1 )
fi

cat > "$CACHE/runner.mjs" <<'EOF'
import { readFileSync } from 'fs';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><body></body>', { pretendToBeVisual: true });
global.window = dom.window; global.document = dom.window.document;
const { default: mermaid } = await import('mermaid');
mermaid.initialize({ startOnLoad: false });

let failed = 0;
for (const file of process.argv.slice(2)) {
  const md = readFileSync(file, 'utf8');
  const blocks = [...md.matchAll(/```mermaid\n([\s\S]*?)```/g)].map(m => m[1]);
  for (let i = 0; i < blocks.length; i++) {
    try { await mermaid.parse(blocks[i]); }
    catch (e) {
      failed++;
      console.error(`FAIL ${file} block #${i + 1}: ${String(e.message).split('\n')[0]}`);
    }
  }
  console.log(`${file}: ${blocks.length} blocks, ${failed === 0 ? 'all OK' : 'see failures above'}`);
}
process.exit(failed ? 1 : 0);
EOF

( cd "$CACHE" && node runner.mjs "${FILES[@]}" )
