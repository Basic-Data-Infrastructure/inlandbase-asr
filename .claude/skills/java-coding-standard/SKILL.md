---
name: java-coding-standard
description: >-
  Java coding standard (Code Complete + Pragmatic Programmer + modern-Java
  house style). Use for any substantive Java authoring or review — writing or
  refactoring Java source, PR reviews / "is this code any good?", "clean this
  up / make it maintainable", or naming/structure/error-handling/testing
  decisions — even when the user names no book or standard.
---

# Java Coding Standard

## Mindset

Both source books reduce to one idea: **the job of programming is managing
complexity so software stays easy to change** — McConnell's "Primary Technical
Imperative", Hunt & Thomas's **ETC, "Easier To Change."** Every rule serves that
goal; when a rule and the goal conflict, favor the code a future reader can
understand and safely modify.

Two modes: **authoring** — steer naming, structure, error handling, decoupling,
and idiom as you write, so the code is right the first time — and **reviewing**
— judge existing code and report per "Delivering a review" below.

## Core rules

Apply on every task. Each rule links to a reference section with fuller Java
examples and good/bad snippets.

1. **Name things for the reader.** Names describe what the entity *is* in problem
   terms (`elapsedTimeMillis`, not `t`). Classes are nouns, methods verbs,
   booleans assertions (`isEmpty`). The single biggest readability factor.
   → `references/code-complete.md §1`
2. **Small, single-purpose methods and classes.** One thing at one level of
   abstraction; high cohesion, low coupling. Extract until each unit earns its
   name. → `references/code-complete.md §2, §3`
3. **DRY.** Every piece of *knowledge* has one authoritative representation.
   Factor out duplicated logic/constants — but don't merge incidental
   look-alikes. → `references/pragmatic-programmer.md §1`
4. **Orthogonal and decoupled.** Program to interfaces, inject dependencies,
   obey the Law of Demeter, "tell don't ask." Decoupled code is testable and ETC.
   → `references/pragmatic-programmer.md §2, §3`
5. **Fail fast, program defensively.** Validate at boundaries, reject bad state
   immediately, throw specific exceptions with useful messages, never swallow
   one. Think Design by Contract: pre/postconditions, invariants.
   → `references/pragmatic-programmer.md §4, §5`, `references/code-complete.md §4`.
   For the REST boundary → `references/error-handling-and-validation.md`.
6. **Avoid null; be deliberate where unavoidable.** Non-null by default with
   JSpecify (`@NullMarked`); `@Nullable` only by contract. `Optional` as a
   *return type only*; empty collections over null; defensive copies.
   → `references/code-complete.md §4`, `references/java-conventions.md §1, §2`
7. **Prefer immutability and narrowest scope.** `final` fields, immutable model
   types (`record`, or final class + Builder), declare variables at first use,
   minimize visibility. → `references/code-complete.md §5`, `references/java-conventions.md §3`
8. **Shallow, obvious control flow.** Guard clauses and early returns over deep
   nesting; replace conditional ladders with named helpers or polymorphism. Clear
   beats clever. → `references/code-complete.md §6`
9. **Comment the *why*, not the *what* — and budget the prose.** Names and
   structure document the what; comments carry intent, rationale, caveats.
   Comments state the **current truth** in present tense — inline the invariant;
   provenance (ticket tags, supersession history) lives in git and ADRs, never
   in code — except on a test, which names the decision it pins. Javadoc is a **budgeted, stratified** contract in JDK register
   (type ≤ 3 sentences, method ≤ 2 in the *main description* — the JDK tags and a
   code example sit outside the budget; block tags earn their keep). Every public
   or seam type carries a doc comment saying what it is. **Read
   `references/doc-voice.md` before writing any doc comment**; its budgets and
   examples outrank surrounding code. Markdown `///`
   on JDK 23+. REST endpoints carry current OpenAPI annotations: `@Operation`
   summary/description, `@APIResponse` per status, examples unless unreasonable.
   → `references/doc-voice.md`, `references/code-complete.md §7`,
   `references/java-conventions.md §4`, `references/ctn-project-conventions.md §6`
10. **Don't program by coincidence; test ruthlessly.** Know *why* code works.
    JUnit Jupiter + AssertJ, real objects over mocks (Testcontainers for real
    backing services), `subject_expectedBehavior` names + caveman `@DisplayName`.
    Fix "broken windows" early. → `references/pragmatic-programmer.md §6, §8`, `references/java-conventions.md §5`
11. **Use modern Java idioms.** try-with-resources for any resource; stream
    pipelines when they read clearer than a loop; arrow `switch` and pattern
    matching over cast ladders; sealed types for closed variant sets; text
    blocks (`"""`) for every multi-line literal — including rendered annotation
    prose — never `"\n"`-spliced concatenation; `var` only when the type stays
    obvious. → `references/modern-java.md` (§ per construct)
12. **Log with intent and structure.** Choose the right level (TRACE for temp
    debug, DEBUG for flow, INFO for global events, WARN for handled issues,
    ERROR for unhandled). Statements must be self-contained; WARN/ERROR must
    state context, error, and mitigation. → `references/java-conventions.md §7`

## How to apply (agentic workflow)

1. **Scope first.** For a review, read the diff/files in question before judging.
   For authoring, find and follow the project's existing conventions and domain
   vocabulary (often in a context/glossary doc) — house consistency outranks this
   skill's defaults where a project documents something different. In the CTN
   ASR repo, `references/ctn-project-conventions.md` is that documented override —
   read it for any Quarkus/PostgreSQL/Keycloak work and let it win on conflicts.
2. **Pull the right reference — by section, not whole file.** Rule pointers name
   a file and section (e.g. `references/code-complete.md §4`); the table under
   "Reference files" maps topics to files. Read the file's table of contents,
   then `Read` just the pointed-to section by offset/limit. Open a second file
   only when the task genuinely spans it.
3. **Edit in small, behavior-preserving steps**, matching the surrounding code's
   idiom and naming. Exception — doc comments take their density and voice from
   `references/doc-voice.md`, even when surrounding code is bloated; existing
   bloat otherwise trains every future edit.
4. **Verify before claiming done.** Build and run the tests (or say explicitly you
   did not). "Select isn't broken" — suspect your own change first when something
   fails.
5. **Sweep with `references/checklist.md`** — done only when every category
   (naming, structure, error handling, decoupling, null-safety, modern idiom,
   testing) is accounted for.

## Delivering a review

1. **Summary** — a sentence or two: overall quality and the biggest risk.
2. **Findings, ordered by impact** (correctness → decoupling/error-handling →
   readability). For each: location, the principle violated (name the
   book/concept), *why* it raises cost or risk, and a concrete fix — ideally a
   short corrected snippet. Cite the reasoning, not just "this is wrong";
   engineers follow advice they understand the motivation for.
3. **What's already good** — reinforce sound patterns so they're kept.

A real correctness or coupling defect outranks any number of style nits.

## Reference files

- `references/code-complete.md` — naming, routines, classes, defensive
  programming, variables, control flow, comments.
- `references/pragmatic-programmer.md` — DRY, orthogonality, Demeter, Design by
  Contract, fail-fast, testing, no coincidence.
- `references/java-conventions.md` — house style: JSpecify nullability,
  `Optional` usage, immutable records/builders, markdown Javadoc, JUnit+AssertJ
  tests, logging.
- `references/modern-java.md` — try-with-resources, streams, `switch`/pattern
  matching, sealed types, `equals`/`hashCode`, text blocks, `var`.
- `references/error-handling-and-validation.md` — REST-boundary error handling &
  validation (imperative, Java 25 virtual threads, no Mutiny): centralized
  `@ServerExceptionMapper`, domain-exception → status, Bean Validation groups +
  custom constraints, RFC 9457 bodies.
- `references/doc-voice.md` — doc-comment structure + voice: budgets and JDK-tag
  stratification, JDK exemplars, the six voice rules, before→after rewrites from
  this codebase, the cold-reader check. Read before writing any doc comment.
- `references/checklist.md` — condensed review checklist for the final sweep.
- `references/ctn-project-conventions.md` — CTN ASR house rules (DB/API naming,
  dates, RFC 9457 errors, Quarkus security, layout, testing, commits); the
  authoritative override from workflow step 1. Digest of
  `bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md`.
