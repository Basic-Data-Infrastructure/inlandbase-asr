Generic place for this project's **own** skills. `skills` is a symlink to
`../.claude/skills`, so link to this directory from your favourite AI tool and it
sees `build-afkbuild`, `configure-grill-with-docs`, `java-coding-standard` and
`living-architecture`.

The mattpocock/skills collection is **not** here and is no longer vendored in the
repo (dropped 2026-08-06): install it globally once, as the `mattpocock-skills`
plugin (`/plugin` in Claude Code, or https://github.com/mattpocock/skills), and it
serves every repo. Repo-specific overrides for those skills live in project skills
here (e.g. `configure-grill-with-docs`, the doc targets for `grill-with-docs` /
`domain-modeling`), in [`AGENTS.md`](../AGENTS.md) and in
[`bdi-core/docs/agents/`](../bdi-core/docs/agents/) — never edit an installed skill.
