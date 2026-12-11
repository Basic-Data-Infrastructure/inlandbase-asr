#!/usr/bin/env bash
#
# One-time setup: point git at the version-controlled hooks in .githooks/.
# Run from anywhere inside the repo:  ./.githooks/setup.sh
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

git config core.hooksPath .githooks
chmod +x .githooks/commit-msg

# Make `git blame` skip pure-formatting commits (ADR-00018). The file is
# version-controlled, but git only honours it once this per-clone config points
# at it; GitHub honours it automatically.
git config blame.ignoreRevsFile .git-blame-ignore-revs

echo "✔ core.hooksPath -> .githooks"
echo "✔ commit-msg hook enabled (Conventional Commits enforcement)"
echo "✔ blame.ignoreRevsFile -> .git-blame-ignore-revs (formatting commits hidden in blame)"
