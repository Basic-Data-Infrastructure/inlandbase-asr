# Why the agent-written Javadoc is unreadable, and what to change

Exploration, 2026-07-29. Scope: `asr-service/src/main/java`, the
`java-coding-standard` skill, and `bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md` §6.

## Measurements

| Metric | Value |
| --- | --- |
| Java lines in `src/main/java` | 15 969 |
| Doc-comment lines (lines matching `^\s*(///\|\*\|/\*\*)`, approximate) | 4 160 (**26 %**) |
| `COMP-NNN` occurrences in `.java` | 219, across 102 files |
| `ADR-NNNNN` occurrences in `.java` | 362, across 186 files |
| Uses of `@apiNote` / `@implSpec` / `@implNote` | **0** |

Worst offenders by doc-line count: `OnboardingTransitionsImpl` (191),
`OnboardingRequestServiceImpl` (157), `EnrichmentRun` (109),
`OnboardingRequestService` (93/147 lines = 63 % doc), `OnboardingTransitions` (82/122),
`EnrichmentStep` (57/78 = **73 % doc**).

## Root cause

Every documentation rule in the standard is an *add* rule. §6.1 mandates
`@param`/`@return`/`@throws` plus full OpenAPI annotations; skill rule 9 mandates the
*why*; §6.2 mandates rationale on complex logic; §6.3 mandates inlining the invariant.
Nothing anywhere caps volume, ranks audiences, or says what to leave out.

For a human that under-specification is harmless — prose is expensive to write, so we
self-limit. For an agent prose is free, so an unbounded "document the why" instruction
resolves to *write down everything I learned while building this*. The output is a
faithful transcript of the design conversation, which is exactly the thing a reader
arriving later does not want. Hence "read the interface, none the wiser": the
information is present, but the contract is buried under its own rationale.

Note that §6.3 (present-truth, no provenance) is already merged into main and is a good
rule — it is just (a) unenforced, per the 219 + 362 tag counts, and (b) aimed at the
wrong axis. It bans *history*. The bloat is *rationale*, which is present-tense and
sails straight through.

## The seven failure modes, with evidence

**1. The contract is overwritten by the essay.** `EnrichmentStep`'s first sentence is
good ("One atomic enrichment operation: the smallest unit of derived-data production").
The next 20 lines then explain the core loop, the enricher's purity, the generic
parameter's variance, and an ADR. A reader cannot tell where the binding contract ends
and the commentary begins, so they must read all of it — or none.

**2. Design-debate residue.** `EnrichmentStep`: "A step declares only its stable name and
its enrich/write operations. It carries **no** `supports()` and **no** cost/tier."
Negative space — it answers a question only someone who watched the design debate would
ask. `OnboardingEnricher`: "(Contrast with the sibling `OnboardingEvaluator`…)" — a
comparison that helps the designer, not the caller.

**3. The same subsystem story, told three times.** `enrich -> guard.vet -> write`, "the
assembled enricher is pure composition", "list order is processing order" appear in
`EnrichmentStep`, `OnboardingEnricher` and `GuardEvaluator`. Three copies that drift
independently. DRY is rule 3 of the skill; it was never applied to prose.

**4. Implementer tutorials inside the caller's contract.** `EnrichmentStep` spends five
lines on what `F` means for the core loop and for single- vs mixed-kind steps. Real,
useful information — for an implementer, not a caller. There is no place to put it, so
it goes in the lead.

**5. Tags that restate the signature.** `@param request the loaded onboarding request
aggregate` on `enrich(OnboardingRequest request)`. `@return the stable step name`. Zero
information, pure line count. §6.1's "every public REST method" mandate generalised into
a blanket habit.

**6. Tag prose the formatter mangles.** `OnboardingTransitions.submit` and `.edit`:
after COMP-320 raised param alignment to 48 columns, multi-line `@throws` text wraps into
a right-hand column three words wide —

```
/// @throws org.bdinetwork.asr.onboarding.exceptions.DuplicateOnboardingRequestException when an edited identifier
///                                                                                      collides with another
///                                                                                      open request
```

This is a mechanical argument for one-line tag text, independent of taste.

**7. Config comments sized by discovery effort, not by reader risk.** The Keycloak
theme-jar mapping in `application.properties` earns its 11 lines — it is a genuine
footgun (name must match the JAR, prod image unbootable under DevServices). A
`%dev.quarkus.log.category."…".level=DEBUG` line earns a section header. The commit
message for the latter (`8986759a`) runs 15 lines for a 3-line diff. The volume tracked
how much was learned, not how much the reader needs.

## Exemplar: the JDK's own three-tag split

The JDK solved precisely this problem structurally, and we use none of it. Java 8
introduced `@apiNote` / `@implSpec` / `@implNote` (specified in the standard doclet's
documentation-comment spec, JDK-8068562) to stratify a doc comment by audience:

- **main description** — the contract. Binding on every implementation. Caller-facing.
- **`@apiNote`** — commentary: rationale, usage advice, comparison with alternatives.
  Explicitly *not* part of the contract.
- **`@implSpec`** — what an implementer must guarantee.
- **`@implNote`** — how this particular implementation does it.

`java.lang.AutoCloseable` is the model. Its main description is three sentences of pure
contract; the two paragraphs of advice about which exceptions to declare and why
`try`-with-resources is sometimes unnecessary sit under `@apiNote`, where a reader
looking up the contract skips them at a glance. `java.util.concurrent.Executor` is long,
too — but its length is three copy-pasteable implementations, not an argument for the
design. **JDK javadoc is not short; it is stratified, and every line is
caller-actionable.** That is the real difference, and "shorter" is a consequence rather
than the goal.

Ours reads long *and* undifferentiated: contract, rationale, implementer notes and design
history in one flat run of paragraphs.

## Proposed rules

To add to `ctn-coding-standards.md` §6 (authoritative) and digest into the skill
(`references/java-conventions.md` §4, `references/ctn-project-conventions.md` §6,
SKILL.md rule 9, `references/checklist.md`).

**D1 — The first sentence is the deliverable.** One sentence, ≤ 25 words, saying what the
thing is and what a caller gets. If a reader who stops there cannot decide whether this
is the type/method they want, the comment has failed regardless of what follows.

**D2 — Stratify by audience; adopt the JDK tags.** Main description = contract only.
Rationale, sibling comparisons and "why this shape" → `@apiNote`. Implementer obligations
(including generic-parameter contracts) → `@implSpec`. This-implementation detail →
`@implNote`. Nothing is lost; it stops competing with the contract.

**D3 — Budget, stated as a number.** Type main description ≤ 3 sentences; method main
description ≤ 2. Anything longer moves under a tag or into arc42. An explicit cap is the
only form an agent reliably respects, since its own cost of writing is zero.

**D4 — Cross-type narrative belongs to arc42, not to a type.** Test: *does this paragraph
name a type other than the one being documented?* If yes it is probably architecture →
`docs/arc42/05-building-blocks/` or the ADR, with at most a one-line pointer from the
code. This is DRY applied to prose, and it is what kills failure mode 3.

**D5 — Document what is, never what isn't.** No "carries no `supports()`", no
"unlike the previous shape", no contrast with a rejected alternative. If the absence
matters, state the positive fact that replaces it.

**D6 — Earn every block tag.** Include `@param`/`@return`/`@throws` only when they carry
what the type and name cannot: units, ranges, nullability, canonical case, ownership,
empty-vs-absent. Keep the text to one line — the formatter makes longer text unreadable
(failure mode 6). A `@throws` condition needing a paragraph belongs in the main
description. Narrow §6.1's blanket mandate accordingly.

**D7 — Keep a *why* only if an editor could break it.** Sharper filter than §6.3's.
"`survivors` have already passed the write-guard, so `write` never reaches an unguarded
write path" — keep; someone could break it. "See ADR-00030 for the rationale behind this
shape" — drop; nobody breaks a shape rationale by editing a method.

**D8 — Non-Java files: comment volume tracks reader risk, not discovery effort.** A
property whose key and value state their own meaning gets a section header. Reserve prose
for a hazard: a value that must match something elsewhere, a footgun, a non-obvious
ordering. Test: *would a competent reader do the wrong thing without this?* No → delete.
The same test applies to commit-message length.

## Worked example

`EnrichmentStep` as it stands: 57 doc lines. Under D1–D7, with nothing dropped that a
caller or implementer needs:

```java
/// One atomic enrichment operation — mint an EUID, poll a register for an RSIN/VAT/LEI,
/// validate a VAT number. A step derives its own facts and persists its own survivors.
///
/// @apiNote Country resolution and trigger family belong to the [OnboardingEnricher]
///          that composes the step, never to the step itself.
///          Architecture: `docs/arc42/05-building-blocks/enrichment-run.md`.
/// @param <F> the kind of fact this step emits — [EnrichmentFact] for a mixed-kind step
public interface EnrichmentStep<F extends EnrichmentFact> {

    /// This step's stable identity, independent of CDI scope.
    ///
    /// @implSpec Return a fixed value, by convention the simple class name; a
    ///           `getClass()`-derived name surfaces the `_ClientProxy` alias.
    String getName();

    /// Derives what it can from the request and its evidence. Persists nothing.
    EnrichmentResult<F> enrich(OnboardingRequest request);

    /// Derives with a per-call time budget.
    ///
    /// @implSpec A synchronous step ignores `timeout` (this default delegates). A step
    ///           that waits on something asynchronous caps that wait and returns
    ///           [EnrichmentResult#timedOut()], which the loop retries next pass.
    default EnrichmentResult<F> enrich(OnboardingRequest request, Duration timeout) { … }

    /// Writes this step's surviving facts back to the request, in the order given.
    ///
    /// `survivors` have already passed the [GuardEvaluator], so `write` never reaches an
    /// unguarded write path, and they arrive as this step's own kind `F` — no
    /// `instanceof` needed. Default is a no-op.
    void write(List<F> survivors, OnboardingRequest request) { … }
}
```

≈ 22 doc lines. The `enrich -> guard.vet -> write` loop story, the "pure composition"
rationale and the ADR-00030 pointer move to the arc42 building-block page, where they are
told once for the whole subsystem instead of three times across three interfaces.

## Voice: the language itself

D1–D8 govern *what goes where*. They do not stop a two-sentence contract from reading
like this:

> "One atomic enrichment operation: the smallest unit of derived-data production —
> minting an EUID from a stored national identifier, polling a register for an
> RSIN/VAT/LEI, validating a VAT number."

versus the JDK:

> "An object that executes submitted `Runnable` tasks."

Diffing the two voices yields checkable differences, not taste:

| Axis | JDK | Ours |
| --- | --- | --- |
| Sentence shape | Subject–verb–object, one fact per sentence | Colon + em-dash + parenthetical, 2–3 facts per sentence |
| Opening | Verb phrase for methods ("Returns the…"), "An X that…" for types | Abstract nominalization ("the smallest unit of derived-data production") |
| Vocabulary | Plain verbs (runs, calls, returns) + standard Java nouns | Coined per-subsystem jargon ("trigger family", "write vocabulary", "the per-step triple") defined nowhere |
| Register | Descriptive | Argumentative — bold, "never", "exactly as", "nothing but": prose written to persuade a reviewer |
| Complexity handling | A code example (`Executor` ships three) | Another qualifying clause |

Root cause of the register: the agent writes the doc while still justifying its design
to itself — curse of knowledge plus advocacy. And the voice **self-propagates**: the
skill workflow instructs "match the surrounding code's idiom and comment density", so
every existing dense comment trains the next agent.

### Voice rules

**V1 — JDK opening conventions** (Oracle, *How to Write Doc Comments*). Method docs
open with a present-tense verb phrase: "Returns…", "Writes…", "Derives…". Type docs
open "An X that…" / "A Y for…". Third-person declarative throughout.

**V2 — One fact per sentence.** A sentence carrying an em-dash apposition *and* a
colon-chained clause *and* a parenthetical is three sentences. Target ≤ 25 words; a
reader should never have to re-read.

**V3 — Concrete subject, plain verb.** The subject is the object or the caller ("the
step returns facts"), never an abstraction ("derived-data production"). Prefer returns
/ calls / runs / creates / writes / throws / loads; treat "surfaces", "composes",
"orchestrates", "vets" as smells to unpack.

**V4 — No coined jargon.** Use only glossary/domain-model terms and standard Java
vocabulary. A compound noun not in the domain model is either a real concept (add it to
the glossary, then use it) or padding (unpack it into plain words).

**V5 — Describe, don't argue.** No bold for emphasis, no "never"/"nothing but"/"exactly
as", no "therefore/hence" chains. A sentence that persuades is rationale → `@apiNote`
or the ADR. Typographic calm is itself a signal the contract is settled.

**V6 — Example over abstraction.** When a contract needs a third explanatory sentence,
replace it with a 3–6-line code example. This is how the JDK spends length.

### Getting an agent to actually write this way

Rules alone under-deliver on voice — style transfers through examples far better than
through instructions. Three levers, in order of effect:

1. **Few-shot voice card.** A `references/doc-voice.md` in the skill: the two JDK
   exemplars (`Executor` lead, `AutoCloseable.close`) plus ~5 before→after sentence
   rewrites taken from our own code. Agents imitate what they are shown; today the
   only examples in the skill's Javadoc section are house-voice ones.
2. **Cold-reader rewrite pass.** A final workflow step (or subagent given *only* the
   code, not the design conversation): re-read every doc comment as a stranger and
   rewrite per V1–V6. The drafting context is what produces the advocacy register;
   removing it is cheaper than resisting it. Concrete check: read the first sentence
   alone — does it stand without the rest?
3. **Break the self-propagation loop.** The sweep ticket (Enforcement §3) matters
   doubly: existing comments are the de-facto few-shot examples every future agent
   sees, and "match surrounding idiom" makes imitation mandatory. Rewriting the ~15
   seam/SPI interfaces resets what gets imitated.

## Enforcement

The rules will not hold on instruction alone — §6.3 has been merged for days and 219
`COMP-NNN` tags are still in the tree. Suggested, in order of leverage:

1. **A mechanical gate on the cheap half.** Fail the build (or a PreToolUse hook) on
   `COMP-\d+` in `.java`. Matches the house preference for hooks over instructions.
2. **A checklist line with a number in it** — `checklist.md` currently has two soft
   Javadoc lines and no cap. Add: "type doc ≤ 3 sentences, method doc ≤ 2, commentary
   under `@apiNote`/`@implSpec`."
3. **A sweep ticket** for the 15 SPI/seam interfaces that carry the design essays, done
   alongside a D4 arc42 building-block page for the enrichment subsystem so the prose has
   somewhere to land.

## Open question

D3's caps are a judgement call. 3/2 sentences fits everything inspected here, but a
genuinely subtle contract (`AutoCloseable.close` is the JDK's own example) may need
four. The cap is deliberately mechanical rather than right in every case — the failure it
prevents is far more common than the failure it causes.
