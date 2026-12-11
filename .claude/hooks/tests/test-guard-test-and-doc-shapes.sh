#!/usr/bin/env bash
# Case matrix for guard-test-and-doc-shapes.sh.
HOOK=guard-test-and-doc-shapes.sh
source "$(dirname "$0")/lib.sh"

nl=$'\n'
jt=asr-service/src/test/java/org/x/FooTest.java
jm=asr-service/src/main/java/org/x/Foo.java
spec=asr-participant-portal/src/main/webui/src/a.spec.ts

# On-disk fixtures for edits that land inside an existing comment block.
fixtures="$(mktemp -d "${TMPDIR:-/tmp}/doc-shapes.XXXXXX")"
trap 'rm -rf "$fixtures"' EXIT
doc_file="$fixtures/Doc.java"
printf '/**\n * Summary.\n * @apiNote first\n * x\n */\nclass Doc {}\n' > "$doc_file"
old_repeat_file="$fixtures/Old.java"
printf '/// @apiNote a\n/// @apiNote b\nclass Old {\n    int untouched = 0;\n}\n' > "$old_repeat_file"

# --- rule 1: working-directory-relative paths in Java tests ---
expect_deny "Path.of pom.xml in a test" "$(edit_payload "$jt" 'private static final Path POM = Path.of("pom.xml");')"
expect_deny "Path.of src/ in a test" "$(edit_payload "$jt" 'var dir = Path.of("src/main/java");')"
expect_deny "Paths.get target/ in a test" "$(edit_payload "$jt" 'Paths.get("target/classes")')"
expect_deny "Path.of ../ sibling module in a test" "$(edit_payload "$jt" 'Path.of("../asr-participant-portal/package.json")')"
expect_deny "Paths.get target as its own segment" "$(edit_payload "$jt" 'Paths.get("target", "classes")')"
expect_deny "Path.of src then resolve" "$(edit_payload "$jt" 'Path.of("src").resolve("main")')"
expect_allow "ModuleFiles.at is the fix" "$(edit_payload "$jt" 'var pom = ModuleFiles.at("pom.xml");')"
expect_allow "ModuleFiles itself" "$(edit_payload asr-service/src/test/java/org/x/testsupport/ModuleFiles.java 'Path.of("pom.xml")')"
expect_allow "Path.of in main source" "$(edit_payload "$jm" 'Path.of("target/out")')"
expect_allow "Path.of over data, not the cwd" "$(edit_payload "$jt" 'resolvePath("docs/x.md", Path.of("asr-participant-portal/README.md"))')"
expect_allow "absolute temp path" "$(edit_payload "$jt" 'Path.of("/tmp/x")')"

# --- rule 2: a test that compares a call with itself ---
expect_deny "vitest toBe self" "$(edit_payload "$spec" "expect(readSources()).toBe(readSources())")"
expect_deny "vitest toEqual self with args" "$(edit_payload "$spec" "expect(options('nl')).toEqual(options('nl'))")"
expect_deny "AssertJ isEqualTo self" "$(edit_payload "$jt" "assertThat(registerCourtOptions()).isEqualTo(registerCourtOptions());")"
expect_deny "AssertJ isSameAs self" "$(edit_payload "$jt" "assertThat(cache.get(key)).isSameAs(cache.get(key));")"
expect_deny "AssertJ self comparison wrapped by spotless" "$(edit_payload "$jt" "assertThat(registerCourtOptions())${nl}        .isEqualTo(registerCourtOptions());")"
expect_allow "different calls" "$(edit_payload "$spec" "expect(readSources()).toBe(readSourcesAgain())")"
expect_allow "same call, different args" "$(edit_payload "$spec" "expect(options('nl')).toEqual(options('be'))")"
expect_allow "self comparison outside a test file" "$(edit_payload asr-participant-portal/src/main/webui/src/a.ts "expect(a()).toBe(a())")"

# --- rule 3: the same doc tag twice in one comment block ---
expect_deny "two @apiNote in one /** block" "$(edit_payload "$spec" "/**${nl} * Summary.${nl} * @apiNote one${nl} * @apiNote two${nl} */")"
expect_deny "two @implNote in one /// run" "$(edit_payload "$jm" "/// Summary.${nl}///${nl}/// @implNote one${nl}/// @implNote two${nl}public void x() {}")"
expect_deny "two @implSpec in a .vue block" "$(edit_payload asr-participant-portal/src/main/webui/src/A.vue "/** @implSpec a${nl} * @implSpec b */")"
expect_deny "MultiEdit, repeat inside the second edit" "$(multiedit_payload "$jm" "int a;" "/// @apiNote a${nl}/// @apiNote b")"
expect_deny "Edit adds a second tag to a block already on disk" "$(jq -cn --arg f "$doc_file" '{tool_name: "Edit", tool_input: {file_path: $f, old_string: " * x", new_string: " * @apiNote second"}}')"
expect_allow "one of each tag" "$(edit_payload "$jm" "/// Summary.${nl}/// @apiNote a${nl}/// @implNote b${nl}/// @implSpec c")"
expect_allow "same tag in two separate blocks" "$(edit_payload "$jm" "/// @apiNote a${nl}void x() {}${nl}/// @apiNote b${nl}void y() {}")"
expect_allow "two /** blocks each with one tag" "$(edit_payload "$spec" "/** @apiNote a */${nl}const x = 1${nl}/** @apiNote b */")"
expect_allow "MultiEdit, one tag in each of two separate edits" "$(multiedit_payload "$jm" "/// @apiNote a" "/// @apiNote b")"
expect_allow "Edit into a block on disk that stays single-tag" "$(jq -cn --arg f "$doc_file" '{tool_name: "Edit", tool_input: {file_path: $f, old_string: " * x", new_string: " * plain second line"}}')"
expect_allow "Edit elsewhere in a file with an old repeat" "$(jq -cn --arg f "$old_repeat_file" '{tool_name: "Edit", tool_input: {file_path: $f, old_string: "int untouched = 0;", new_string: "int untouched = 1;"}}')"
expect_allow "tag named in prose, not as a tag" "$(edit_payload "$jm" "/// Use @apiNote and then @apiNote again, per the standard.")"
expect_allow "Markdown file out of scope" "$(write_payload docs/x.md "@apiNote a${nl}@apiNote b")"

summary
