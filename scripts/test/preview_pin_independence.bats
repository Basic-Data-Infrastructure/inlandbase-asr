#!/usr/bin/env bats
# The release.sh suites (preview_env.bats, preview_master_users.bats) must give the same verdicts
# whatever the image pins under ctn-deploy/envs/ are and wherever this clone's origin/main stands.
# A release commit changes only those pins, lands on main without a bats run, and moves origin/main
# ahead of every branch: a suite that reads either goes red on main or on the next branch without
# anyone having touched it.
#
# The suites run three times, each in a scratch copy of this working tree whose origin is a local
# bare repository, so no run reaches the network or moves this clone's refs:
#   main       the checkout is origin/main (a push to main)
#   behind     origin/main is one release commit ahead of the checkout (a branch behind main)
#   released   the checkout carries that release commit and is origin/main (main after it)
# The release commit replaces every sha256 digest under ctn-deploy/envs/ with another valid one.
# The test requires the three verdict lists to be identical; whether they are green is the suites'
# own business.
#
# Run: nix-shell -p bats jq yq-go --run 'bats scripts/test/preview_pin_independence.bats'

SUITES=(preview_env.bats preview_master_users.bats)

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
  export GIT_AUTHOR_NAME=bats GIT_AUTHOR_EMAIL=bats@example.invalid
  export GIT_COMMITTER_NAME=bats GIT_COMMITTER_EMAIL=bats@example.invalid
}

# Every digest under ctn-deploy/envs/ of the tree at $1 becomes another valid sha256 (each hex digit
# rotated by one). Fails unless at least one digest was found and none of the old ones is left.
replace_digests() { # tree
  local tree="$1" old new f
  local -a olds
  mapfile -t olds < <(grep -rhoE 'sha256:[0-9a-f]{64}' "$tree/ctn-deploy/envs" | sort -u)
  [ "${#olds[@]}" -gt 0 ] || { echo "no sha256 digest under $tree/ctn-deploy/envs" >&2; return 1; }
  for old in "${olds[@]}"; do
    new="sha256:$(tr '0-9a-f' '1-9a-f0' <<<"${old#sha256:}")"
    while IFS= read -r f; do
      sed -i.bak "s/$old/$new/g" "$f" && rm "$f.bak"
    done < <(grep -rlF "$old" "$tree/ctn-deploy/envs")
  done
  for old in "${olds[@]}"; do
    ! grep -rqF "$old" "$tree/ctn-deploy/envs" || { echo "digest $old was not replaced" >&2; return 1; }
  done
}

# A scratch copy of this working tree (tracked and untracked, not ignored files), committed as the
# checkout on top of an empty commit, with a local bare repository as its origin. Prints the copy's path.
scratch_copy() { # name
  local copy="$BATS_TEST_TMPDIR/$1"
  mkdir -p "$copy"
  (cd "$REPO_ROOT" && git ls-files -z -co --exclude-standard \
    | while IFS= read -r -d '' f; do [[ -e "$f" ]] && printf '%s\0' "$f"; done \
    | tar --null -T - -cf -) | tar -xf - -C "$copy"
  git -C "$copy" init -q -b main
  # A parent commit first: preview_env.bats reads HEAD~1.
  git -C "$copy" -c core.hooksPath=/dev/null commit -q --allow-empty -m base
  git -C "$copy" -c core.hooksPath=/dev/null add -A
  git -C "$copy" -c core.hooksPath=/dev/null commit -q -m checkout
  git init -q --bare "$BATS_TEST_TMPDIR/$1-origin.git"
  git -C "$copy" remote add origin "$BATS_TEST_TMPDIR/$1-origin.git"
  printf '%s\n' "$copy"
}

# Commits a release commit (every digest replaced) on top of the copy's checkout; prints its sha.
release_commit() { # copy
  replace_digests "$1" || return 1
  git -C "$1" -c core.hooksPath=/dev/null commit -q -am release || return 1
  git -C "$1" rev-parse HEAD
}

# The suites' verdicts in the copy, one "ok <name>" / "not ok <name>" line per test.
verdicts() { # copy
  local s args=()
  for s in "${SUITES[@]}"; do args+=("$1/scripts/test/$s"); done
  (cd "$1" && env -u BASH_ENV bats --tap "${args[@]}") | sed -nE 's/^(ok|not ok) [0-9]+ /\1 /p'
}

@test "the preview suites' verdicts do not depend on the image pins or on where origin/main stands" {
  local main behind released release
  main="$(scratch_copy main)"
  git -C "$main" push -q origin HEAD:refs/heads/main
  git -C "$main" fetch -q origin

  behind="$(scratch_copy behind)"
  release="$(release_commit "$behind")"
  git -C "$behind" push -q origin "$release:refs/heads/main"
  git -C "$behind" -c core.hooksPath=/dev/null reset -q --hard HEAD~1
  git -C "$behind" fetch -q origin
  [ "$(git -C "$behind" rev-parse origin/main)" = "$release" ]
  if git -C "$behind" diff --quiet HEAD origin/main -- ctn-deploy/envs; then
    echo "behind: origin/main does not differ from the checkout in ctn-deploy/envs"; false
  fi

  released="$(scratch_copy released)"
  release_commit "$released" >/dev/null
  git -C "$released" push -q origin HEAD:refs/heads/main
  git -C "$released" fetch -q origin
  if git -C "$released" diff --quiet HEAD~1 HEAD -- ctn-deploy/envs; then
    echo "released: the release commit changed nothing in ctn-deploy/envs"; false
  fi

  verdicts "$main" >"$BATS_TEST_TMPDIR/main.tap"
  verdicts "$behind" >"$BATS_TEST_TMPDIR/behind.tap"
  verdicts "$released" >"$BATS_TEST_TMPDIR/released.tap"
  [ -s "$BATS_TEST_TMPDIR/main.tap" ]
  diff -u "$BATS_TEST_TMPDIR/main.tap" "$BATS_TEST_TMPDIR/behind.tap"
  diff -u "$BATS_TEST_TMPDIR/main.tap" "$BATS_TEST_TMPDIR/released.tap"
}
