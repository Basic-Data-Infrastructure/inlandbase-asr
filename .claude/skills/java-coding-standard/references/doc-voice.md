# Doc-comment structure and voice

How a doc comment is built and how it should *read* — the skill's digest of
`bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md` §6.4–6.5. Imitate the examples
below; they outrank the style of any surrounding code.

## Table of contents

1. Structure — contract first, stratified, budgeted
2. The exemplars — the JDK register
3. The five voice rules
4. Before → after, from this codebase
5. The cold-reader check

## 1. Structure — contract first, stratified, budgeted

Full rule: standards §6.4.

- **Every public or seam type says in one sentence what it is** — SPI interface,
  REST resource, entity, listener, service, test class — whether or not anything
  about it needs shortening, and a nested type is a type. No doc comment at all
  is a finding, not compliance.
- The main description is the **contract only**: type ≤ 3 sentences, method ≤ 2;
  the first sentence (≤ 25 words) alone must let a reader decide whether this is
  the member they want.
- Everything else moves under the JDK tags (source-level convention; no doclet
  runs): rationale/advice/comparisons → `@apiNote`, implementer obligations
  (incl. generic-parameter contracts) → `@implSpec`, this-implementation detail
  → `@implNote`.
- **The budget governs the main description alone.** The JDK tags are
  deliberately unbudgeted: stratification relocates text below the fold rather
  than deleting it, so a two-sentence main description over twenty lines of tags
  is within the standard.
- **A code example may exceed the budget.** A contract that a third sentence
  would only restate gets a 3–6-line code example instead, uncounted against the
  budget. The allowance also covers a worked example of a rule whose plain
  statement is ambiguous, and a hazard note naming what an editor could break.
- **Cross-type narrative belongs to arc42**, not to a type: a paragraph naming
  another type is architecture — tell it once in a building-block page, link it
  in one line.
- **Document what is, never what isn't** — no "carries no X", no contrast with
  rejected alternatives.
- **Earn every block tag**: `@param`/`@return`/`@throws` only when they add what
  name+type cannot (units, range, nullability, canonical case, ownership,
  empty-vs-absent). Tag text carries one thought and wraps when it needs the room;
  the formatter aligns the wrap under the tag. A second thought moves to the main
  description.
- **Keep a *why* only if an editor could break it**; a shape rationale nobody can
  violate by editing goes to the ADR/arc42.
- **Config comments track reader risk, not discovery effort**: a self-explanatory
  property gets at most a section header; prose is reserved for hazards.

## 2. The exemplars — the JDK register

The JDK register is the model. Its docs are not short — they are **stratified** (contract first,
commentary under tags) and every line is caller-actionable.

`java.util.concurrent.Executor` — a type lead:

> An object that executes submitted `Runnable` tasks. This interface provides a way of
> decoupling task submission from the mechanics of how each task will be run, including
> details of thread use, scheduling, etc. An `Executor` is normally used instead of
> explicitly creating threads.

Then it spends its remaining length on **three copy-pasteable example implementations**
— never on an argument for the design.

`java.lang.AutoCloseable.close()` — a method with a genuinely subtle contract:

> Closes this resource, relinquishing any underlying resources. This method is invoked
> automatically on objects managed by the `try`-with-resources statement.
>
> **@apiNote** While this interface method is declared to throw `Exception`, implementers
> are *strongly encouraged* to declare concrete implementations of the `close` method to
> throw more specific exceptions, or to throw no exception at all if the close operation
> cannot fail.

Two sentences of binding contract; all advice demoted under `@apiNote`, where a reader
looking up the contract skips it at a glance.

## 3. The five voice rules

1. **JDK openings.** A method doc opens with a present-tense verb phrase: "Returns…",
   "Writes…", "Derives…", "Closes this…". A type doc opens "An X that…" / "A Y for…".
   Third-person declarative throughout; "this" (not "the") for the object itself.
2. **One fact per sentence, ≤ 25 words.** A sentence carrying an em-dash apposition
   *and* a colon-chained clause *and* a parenthetical is three sentences.
3. **Concrete subject, plain verb.** The subject is the object or the caller ("the step
   returns facts"), never an abstraction ("derived-data production"). Prefer *returns,
   calls, runs, creates, writes, throws, loads*; treat *surfaces, composes,
   orchestrates, vets* as smells to unpack.
4. **No coined jargon.** Use only domain-glossary terms and standard Java vocabulary. A
   compound noun not in the domain model is either a real concept (add it to the
   glossary, then use it) or padding (unpack it into plain words).
5. **Describe, don't argue.** No bold for emphasis, no "never" / "nothing but" /
   "exactly as", no "therefore/hence" chains. A sentence that persuades is rationale —
   move it under `@apiNote` or into the ADR. Typographic calm signals a settled
   contract.

## 4. Before → after, from this codebase

**A type lead — drop the nominalization, keep the concrete examples:**

```java
// Before
/// One atomic enrichment operation: the smallest unit of derived-data production —
/// minting an EUID from a stored national identifier, polling a register for an
/// RSIN/VAT/LEI, validating a VAT number.

// After
/// One atomic enrichment operation — mint an EUID, poll a register for an
/// RSIN/VAT/LEI, validate a VAT number.
```

**A method — advocacy register to plain implementer note:**

```java
// Before
/// The enricher's stable identity: the name recorded on the Enrichment Run per-enricher
/// outcome. It must be **independent of the CDI scope**: deriving it from `getClass()`
/// would, for a normal-scoped bean, surface the generated `_ClientProxy` alias — neither
/// stable across Quarkus versions nor the documented name. Implementations therefore
/// return a fixed value, by convention the enricher's simple class name.
///
/// @return the stable enricher name (never proxy-derived)

// After
/// Returns this enricher's stable name, recorded on the Enrichment Run outcome.
///
/// @implSpec Return a fixed value, by convention the simple class name. A
///           `getClass()`-derived name surfaces the CDI `_ClientProxy` alias.
String getName();
```

**Negative space — document what is, never what isn't:**

```java
// Before
/// A step declares only its stable name and its enrich/write operations. It carries
/// **no** `supports()` and **no** cost/tier: country resolution and the trigger family
/// belong to the assembled enricher that composes it.

// After (under @apiNote on the type)
/// @apiNote Country resolution and trigger family belong to the [OnboardingEnricher]
///          that composes the step.
```

**Block tags — earn them or drop them:**

```java
// Before
/// @param request the loaded onboarding request aggregate
/// @return the derived facts (empty when nothing could be derived)
EnrichmentResult<F> enrich(OnboardingRequest request);

// After — the param restates its type: drop it; the return's empty-case earns its keep
/// @return the derived facts, empty when nothing could be derived
EnrichmentResult<F> enrich(OnboardingRequest request);
```

**Cross-type narrative — a pointer, not a retelling:**

```java
// Before (told again, in full, on each of three interfaces)
/// The core loop runs the per-step triple `enrich -> guard.vet -> write`, so the
/// assembled enricher is pure composition and never touches persistence. [#enrich]
/// stays side-effect free with respect to persistence — it returns facts; the guarded
/// survivors flow back through [#write]. See ADR-00030 for the rationale behind this
/// shape.

// After (once, on the type most concerned; others link the same page)
/// @apiNote How the run drives steps and guards:
///          `bdi-core/docs/arc42/05-building-blocks/onboarding-enrichment-seam.md`.
```

## 5. The cold-reader check

After writing, re-read every doc comment as a stranger who has not seen the design
conversation:

- Read the **first sentence alone**. Can you now decide whether this is the member you
  want? If not, rewrite the first sentence — nothing after it can rescue it.
- Any sentence you had to read twice → split it (rule 2).
- Any sentence that defends a decision → `@apiNote` or delete (rule 5).
- Any word a competent new hire couldn't act on → unpack or delete (rule 4).
