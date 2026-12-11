#!/usr/bin/env bats
# tools/design-preview/checkout-designs.sh: lists the open design pull requests of this repository and
# checks each out in its own worktree. Hermetic: a local origin, a stub gh, and a git config whose
# lfs filter behaves as git-lfs does, which is the program that reads GIT_LFS_SKIP_SMUDGE.
#
# Run: nix-shell -p bats jq --run 'bats scripts/test/design-preview-checkout-designs.bats'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  T="$BATS_TEST_TMPDIR"
  mkdir -p "$T/bin" "$T/home"

  # The smudge filter of a repository that tracks files in LFS: it fetches the object from the LFS
  # server unless GIT_LFS_SKIP_SMUDGE=1. The marker stands for that fetch.
  cat >"$T/bin/lfs-smudge" <<STUB
#!/usr/bin/env bash
[ "\${GIT_LFS_SKIP_SMUDGE:-}" = 1 ] || echo smudged >>"$T/smudge-marker"
cat
STUB
  chmod +x "$T/bin/lfs-smudge"
  export HOME="$T/home"
  export GIT_CONFIG_GLOBAL="$T/gitconfig"
  git config --global user.name test
  git config --global user.email test@example.invalid
  git config --global init.defaultBranch main
  git config --global filter.lfs.smudge "$T/bin/lfs-smudge %f"
  git config --global filter.lfs.clean cat
  git config --global filter.lfs.required true

  git init -q "$T/origin"
  echo '* filter=lfs' >"$T/origin/.gitattributes"
  echo asset >"$T/origin/asset.bin"
  git -C "$T/origin" add -A
  git -C "$T/origin" commit -q -m "a design"
  SHA="$(git -C "$T/origin" rev-parse HEAD)"

  git clone -q "file://$T/origin" "$T/clone"
  # Only what the script's own checkout writes counts.
  rm -f "$T/smudge-marker"

  # gh prints what its --jq filter would: one same-repository design under design-review, none otherwise.
  cat >"$T/bin/gh" <<STUB
#!/usr/bin/env bash
case "\$*" in
  *design-review*) echo '[{"number":7,"title":"t","url":"u","headRefOid":"$SHA","label":"design-review"}]' ;;
  *) echo '[]' ;;
esac
STUB
  chmod +x "$T/bin/gh"
  export PATH="$T/bin:$PATH" GH_TOKEN=dummy DESIGNS_DIR="$T/designs"
}

@test "a design is checked out without fetching its LFS objects" {
  cd "$T/clone"
  run "$REPO_ROOT/tools/design-preview/checkout-designs.sh"
  echo "$output"
  [ "$status" -eq 0 ]
  [ "$(jq -r '.[0].dir' "$DESIGNS_DIR/designs.json")" = "$DESIGNS_DIR/7" ]
  [ -f "$DESIGNS_DIR/7/asset.bin" ]
  [ ! -e "$T/smudge-marker" ]
}
