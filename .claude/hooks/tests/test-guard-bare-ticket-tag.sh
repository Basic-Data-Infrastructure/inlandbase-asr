#!/usr/bin/env bash
# Case matrix for guard-bare-ticket-tag.sh.
HOOK=guard-bare-ticket-tag.sh
source "$(dirname "$0")/lib.sh"

nl=$'\n'

# --- must deny: every spelling of a tag, in every source file type ---
expect_deny "parenthesised, Java Javadoc" "$(write_payload src/A.java "/** Keeps it (COMP-42). */")"
expect_deny "prefix form, // in .vue" "$(edit_payload src/A.vue "// COMP-1168: pins the lifecycle wiring")"
expect_deny "prefix form, * in .ts" "$(edit_payload src/a.ts " * COMP-1201: one app-wide rule")"
expect_deny "unclosed paren across lines" "$(edit_payload src/A.vue "(COMP-192's own joining,${nl}which spans lines)")"
expect_deny "test title literal" "$(edit_payload src/a.spec.ts "describe('token endpoint (COMP-1091)', () => {")"
expect_deny ".properties comment" "$(write_payload src/main/resources/application.properties "# COMP-1161: the session cookie's Max-Age")"
expect_deny ".css comment" "$(edit_payload src/assets/main.css "/* COMP-1196: token for the rail */")"
expect_deny ".yaml comment" "$(edit_payload db/changelog/002.yaml "# COMP-985: the attribute schema")"
expect_deny ".yml comment" "$(edit_payload .github/workflows/ci.yml "# build (COMP-233)")"
expect_deny ".sql comment" "$(write_payload db/seed.sql "-- COMP-714: seed rows")"
expect_deny "MultiEdit, tag in second edit" "$(multiedit_payload src/A.java "int a = 1;" "// COMP-7: why")"
expect_deny "Bash heredoc into .properties" "$(bash_payload "cat > src/app.properties <<'EOF'${nl}# COMP-1: x${nl}EOF")"
expect_deny "Bash append into .ts" "$(bash_payload "echo '// COMP-12: x' >> src/a.ts")"

expect_deny "scenario-id shape outside test-automation" "$(edit_payload src/a.spec.ts "test('COMP-22-02: corrects a detail', () => {")"
expect_deny "hyphenated suffix on a real tag" "$(edit_payload src/a.ts "// COMP-1168-2: pins wiring")"
expect_deny "trailing hyphen at end of line" "$(edit_payload src/a.ts "// see COMP-12-")"
expect_deny "Bash write whose command also names a branch" "$(bash_payload "git switch -c chore/COMP-1259-x; echo '// COMP-12: x' >> src/A.java")"
# --- must allow ---
expect_allow "clean Java edit" "$(edit_payload src/A.java "int answer = 42;")"
expect_allow "Markdown doc cites a ticket" "$(write_payload docs/x.md "Decided under COMP-12 (see COMP-13).")"
expect_allow "shell script is out of scope" "$(write_payload scripts/x.sh "# COMP-12: fixture branch")"
expect_allow "Liquibase changeset author" "$(edit_payload db/changelog/002.yaml "    author: COMP-714")"
expect_allow "Liquibase author in list item" "$(edit_payload db/changelog/002.yaml "  - author: COMP-714")"
expect_allow "test-automation scenario id" "$(edit_payload test-automation/tests/a.test.ts "test('COMP-22-02: the applicant corrects a detail', async () => {")"
expect_allow "escape hatch" "$(edit_payload src/a.spec.ts "register('_Where: x (COMP-1)._') // ticket-tag-ok")"
expect_allow "longer token is not a ticket" "$(edit_payload src/a.ts "const id = 'XCOMP-12'")"
expect_allow "Bash commit subject" "$(bash_payload 'git commit -m "fix(COMP-1259): widen the guard"')"
expect_allow "Bash read-only grep" "$(bash_payload "grep -rn 'COMP-12' src/")"
expect_allow "Bash redirect of a clean line" "$(bash_payload "echo 'int a = 1;' >> src/A.java")"

expect_allow "Liquibase formatted-SQL changeset header" "$(write_payload db/changelog/003.sql "--changeset COMP-714:seed-rows")"
expect_allow "Bash write alongside a branch name" "$(bash_payload "git switch -c chore/COMP-1259-x; echo 'int a;' >> src/A.java")"
summary
