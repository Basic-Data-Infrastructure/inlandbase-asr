---
name: living-architecture
description: Create or refresh living as-built (IST) architecture docs for this repo — mermaid-in-Markdown diagrams of what the code actually implements (SPIs, seams, lifecycles, runtime flows), with implemented/stubbed/shape-only status markers kept in sync with the source via derived-from front-matter. Use when asked to generate, update, or refresh architecture diagrams/overviews or building-block docs for any subsystem, to document a new subsystem's as-built design, to refresh `bdi-spi-seam-architecture.md` or the generated data-model ERD, or after a ticket adds/changes an SPI, a lifecycle verb, a seam, a runtime flow, a Liquibase changeset, or an @Entity.
user-invocable: true
---

# Living architecture docs (as-built / IST)

Authors and maintains **living as-built (IST)** architecture docs — what the code
actually implements *now* — as the developer-facing companion to the aspirational
(SOLL) [`building-blocks.md`](../../../inlandbase/docs/arc42/05-building-blocks/building-blocks.md).
The worked exemplar is
[`bdi-spi-seam-architecture.md`](../../../bdi-core/docs/arc42/05-building-blocks/bdi-spi-seam-architecture.md)
(SPIs & seams) — copy its shape for any new subsystem doc.

**Format is settled: mermaid in Markdown, never HTML** (repo guideline §5 —
renders on GitHub/Typora, diffs as text, lives beside the code). Match arc42
conventions: kebab-case filename under the owning layer's `docs/arc42/05-building-blocks/` tree, YAML
front-matter (`status`, `lastUpdate`, **`derived-from:`**), one H1, relative
links, glossary terms from `bdi-core/docs/arc42/12-glossary/GLOSSARY.md` (never redefine).
**One exception: the generated data-model ERD** (below) ships an interactive
HTML view beside its Markdown, because a 25-table `erDiagram` is unreadable as a
static render. Both are generator output; never hand-write an HTML doc.

**Link every referenced file (in-repo, relative).** Each ADR, source file, SPI
interface, realm JSON, or sibling doc named in prose or a table is a **relative
link** to the real file — `../09-decisions/000NN-*.md` for ADRs,
`../../../asr-service/src/main/java/...` for source (the doc sits three levels
below the repo root). This makes the doc a navigable index of the code, and a
moved/renamed target surfaces as a broken link in review. **Exception: mermaid
node labels cannot hold markdown links** (GitHub renders them literally and
strips `click` directives) — keep diagrams link-free and put the links in the
prose/tables/lists around them. `derived-from:` stays plain paths (it's YAML).

## Two modes

**Refresh an existing doc** — read it first; its `derived-from:` front-matter is
the watch-list of source paths + ADRs. Update *in place*: preserve structure,
change only what the code changed.

**Author a new subsystem doc** — pick the subsystem's seams/contracts, build the
diagram set, wire it into the owning layer's building-block view, leave
`status: Draft` for the board to promote via PR. Reuse the exemplar's section
spine and the living-document machinery below.

## Workflow

1. **Map the code** under `asr-service/src/main/java` (or the subsystem's root).
   Find the seam-bearing parts: SPI interfaces + value types (the contracts),
   their implementors across layers (`org.bdinetwork.asr` core /
   `org.bdinetwork.marketplace.asr` / `nl.ctn.asr`), state machines, runtime
   entry points. Grep `implements`, `interface`, `@ApplicationScoped`,
   `@All List`, `@Path`, `transitionTo`.
2. **For each diagram, derive from its `<!-- derived-from -->` comment.** On a
   refresh, diff: add new contracts/verbs/implementors, remove gone ones, and
   **flip status markers** (legend below) — that sync is the whole point.
3. **Choose diagram kinds by what the subsystem is** (don't force the seven):
   C4 L1 context · C4 L2 layered packages / the seam boundary · C4 L3
   classDiagram of the contracts · stateDiagram for a lifecycle · sequence for a
   runtime flow · a seam/status summary table. The SPI/seam doc uses all of
   these; a simpler subsystem may need three.
4. **Validate** (mandatory — see Gotchas):
   - mermaid blocks: `scripts/validate-mermaid.sh <path-to-doc.md>` (accepts multiple files).
   - relative links resolve: from the doc's dir, every `](path)` target must
     exist on disk — a one-liner `grep`/`test` loop catches a renamed ADR or
     moved source file before it ships as a dead link.
5. **Front-matter**: bump `lastUpdate` to today; ensure `derived-from:` lists
   every source path + ADR the diagrams reflect.
6. **Discoverability**: link any new doc from the owning layer's building-block view.

## Generated: the as-built data-model ERD

[`asr-data-model-erd-as-built.md`](../../../inlandbase/docs/arc42/05-building-blocks/asr-data-model-erd-as-built.md)
and its interactive
[`.html`](../../../inlandbase/docs/arc42/05-building-blocks/asr-data-model-erd-as-built.html)
are **generated, never edited** — derived from the schema Liquibase builds, not
from reading code. Every refresh of this skill also runs the freshness check:

```bash
.claude/skills/living-architecture/scripts/asr-erd/generate.sh --check   # exit 1 = stale
.claude/skills/living-architecture/scripts/asr-erd/generate.sh           # rewrite both
```

Regenerate (and commit both files together) whenever a changeset lands in
`asr-service/src/main/resources/db/changelog/`, or an `@Entity` is added,
removed or moved to another package — groups are the owning Java module, and
the doc's *Drift from the code* section lists entities without a table and
tables without an entity.

- **Edit the generator, not the output.** Prose outside the `<!-- erd:*:begin/end -->`
  markers is hand-written and survives; everything inside them, and the whole
  HTML file, is overwritten. Layout/interaction lives in
  [`template.html`](scripts/asr-erd/template.html); config in
  [`build.py`](scripts/asr-erd/build.py).
- **A `WARN unclassified uuid column without FK` must be resolved, not ignored**:
  add the column to `KEYCLOAK_REFS`, `LOGICAL_REFS` or `NOTES` in `build.py`.
  The catalog cannot tell a Keycloak id from a forgotten FK — you decide.
- **Generate from a clean checkout of the branch you commit on.** The script
  migrates the *working tree's* changelog, so uncommitted or staged changesets
  leak into the diagram.
- Needs Docker; it starts and removes its own `postgres:17` and uses the
  Liquibase image `generate.sh` pins (5.x lacks the PostgreSQL driver).

## Status markers (part of every diagram — keep them honest)

| Marker | Meaning |
|--------|---------|
| ✅ implemented | code exists and is wired into a runtime path |
| 🟡 stubbed | wired, but the external edge is faked (e.g. broker claims from a test source) |
| ⚪ shape-only | interface/contract defined, **no implementor** yet |
| 🔒 core-only | exists in the pure core but no driver (endpoint/scheduler) wired |

These markers are the entire difference between an IST doc and the SOLL one. A
seam going 🟡→✅ or ⚪→🟡 is the most common real update.

## Gotchas

- **Always run `validate-mermaid.sh`.** GitHub renders silently-broken diagrams
  as error boxes, no warning. The script catches what review misses — most often
  a `;` inside a sequence-diagram `Note` (semicolon is a statement separator
  there: use `—` or `,`), a reserved word as a node id, a bad `classDiagram` generic.
  If it crashes with `Cannot find package …/jsdom/index.js` for *every* doc, its
  cache holds a half-finished install: `rm -rf "${TMPDIR:-/tmp}/mermaid-validate-cache"`
  and rerun.
- **`derived-from` is a contract, not decoration.** A PR touching any listed
  path should touch its doc in the same PR — that is what makes it *living*.
- **Don't fold IST into SOLL.** `building-blocks.md` is the target system;
  living docs are the running system. They stay separate and cross-link.
