#!/usr/bin/env bash
# Case matrix for guard-generated-files.sh.
HOOK=guard-generated-files.sh
source "$(dirname "$0")/lib.sh"

wf=/repo/.claude/workflows/AfkBuild.js
sk=/repo/.claude/skills/atlassian-cli/SKILL.md

# --- must deny: a hand edit of spliced or vendored output ---
expect_deny "Edit AfkBuild.js" "$(edit_payload "$wf" "const x = 1;")"
expect_deny "Write AfkBuild.js" "$(write_payload "$wf" "export const meta = {}")"
expect_deny "MultiEdit AfkBuild.js" "$(multiedit_payload "$wf" "a" "b")"
expect_deny "Edit AfkBuild.js via relative path" "$(edit_payload ".claude/workflows/AfkBuild.js" "x")"
expect_deny "Edit vendored atlassian-cli skill" "$(edit_payload "$sk" "x")"
expect_deny "Edit vendored atlassian-cli script" "$(edit_payload /repo/.claude/skills/atlassian-cli/scripts/md-to-adf.py "x")"
expect_deny "Bash sed -i on AfkBuild.js" "$(bash_payload "sed -i 's/a/b/' .claude/workflows/AfkBuild.js")"
expect_deny "Bash redirect into AfkBuild.js" "$(bash_payload "cat patched.js > .claude/workflows/AfkBuild.js")"
expect_deny "Bash append into AfkBuild.js" "$(bash_payload "echo x >> $wf")"
expect_deny "Bash tee into AfkBuild.js" "$(bash_payload "node splice.js | tee .claude/workflows/AfkBuild.js")"
expect_deny "Bash cp over AfkBuild.js" "$(bash_payload "cp ~/tmp/AfkBuild.js .claude/workflows/AfkBuild.js")"
expect_deny "Bash python write to AfkBuild.js" "$(bash_payload "python3 -c \"open('.claude/workflows/AfkBuild.js','w').write(s)\"")"

expect_deny "vendor script in another segment is no licence" "$(bash_payload "scripts/vendor-afkbuild.sh --check; sed -i 's/a/b/' .claude/workflows/AfkBuild.js")"
expect_deny "cp onto it, stderr silenced" "$(bash_payload "cp /tmp/x.js .claude/workflows/AfkBuild.js 2>/dev/null")"
expect_deny "perl -pi in place" "$(bash_payload "perl -pi -e 's/a/b/' .claude/workflows/AfkBuild.js")"
expect_deny "sed -Ei combined flags" "$(bash_payload "sed -Ei 's/a/b/' .claude/workflows/AfkBuild.js")"
expect_deny "sed -i on a double-quoted path" "$(bash_payload "sed -i 's/a/b/' \".claude/workflows/AfkBuild.js\"")"
expect_deny "cp onto a double-quoted path" "$(bash_payload "cp /tmp/x.js \"$wf\"")"
# --- must allow ---
expect_allow "Edit the profile, not the output" "$(edit_payload /repo/.claude/afkbuild-profile.md "x")"
expect_allow "Edit another workflow file" "$(edit_payload /repo/.claude/workflows/tests/x.test.mjs "x")"
expect_allow "Edit another project skill" "$(edit_payload /repo/.claude/skills/java-coding-standard/SKILL.md "x")"
expect_allow "Bash read AfkBuild.js" "$(bash_payload "grep -n stray .claude/workflows/AfkBuild.js")"
expect_allow "Bash copy AfkBuild.js out" "$(bash_payload "cp .claude/workflows/AfkBuild.js /tmp/x.js")"
expect_allow "Bash vendor script" "$(bash_payload "~/workspaces/afkbuild/scripts/vendor-afkbuild.sh --write /repo")"
expect_allow "Bash atlassian-cli re-sync" "$(bash_payload "plugins/atlassian-cli/scripts/vendor-into-repo.sh /repo")"
expect_allow "Bash node test run" "$(bash_payload "node --test .claude/workflows/tests/")"

expect_allow "sed -n whose script mentions -i" "$(bash_payload "sed -n '/ -i/p' .claude/workflows/AfkBuild.js")"
summary
