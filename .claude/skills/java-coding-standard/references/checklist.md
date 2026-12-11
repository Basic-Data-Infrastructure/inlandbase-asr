# Java review checklist

A fast sweep to run before finishing an authoring or review task. Each item maps
to a principle in `code-complete.md` (CC) or `pragmatic-programmer.md` (PP).
Don't treat it as a tick-box bureaucracy — use it to make sure no major category
was overlooked, and report issues in impact order.

## Correctness & contracts
- [ ] Inputs validated at public boundaries; preconditions explicit (PP DbC, CC defensive)
- [ ] No silent failure: exceptions aren't swallowed or hidden behind sentinels (CC)
- [ ] Fails fast and close to the source on impossible state (PP crash early)
- [ ] No reliance on coincidental ordering/values; assumptions tested (PP)
- [ ] Owner-scoped endpoint backs `@RolesAllowed` with a data-dependent ownership check, enforced below the resource layer and before state/existence (ctn-project-conventions §4)

## Naming & readability
- [ ] Names describe intent; no `tmp`/`data2`/cryptic abbreviations (CC)
- [ ] Booleans read as assertions; classes are nouns, methods are verbs (CC)
- [ ] Comments explain *why*, none merely restate code or contradict it (CC)

## Structure
- [ ] Methods do one thing at one level of abstraction; short enough to name (CC)
- [ ] Classes are cohesive; no god class doing unrelated jobs (CC)
- [ ] Control flow is shallow — guard clauses over deep nesting (CC)
- [ ] Parameter lists short; related params grouped into objects (CC)

## Change-ability (ETC)
- [ ] No duplicated knowledge/logic/constants (PP DRY)
- [ ] Depends on interfaces, dependencies injected, no hard-wired collaborators (PP orthogonality)
- [ ] No Demeter "train wrecks"; tell-don't-ask honored (PP)
- [ ] Changeable values in config, not hardcoded (PP)

## Data & safety
- [ ] Fields `private`; `final`/immutable unless mutation is required (CC)
- [ ] Variables declared at first use with tightest scope (CC)
- [ ] `Optional`/empty collections instead of returning `null`; defensive copies (CC)
- [ ] Specific types/enums instead of magic numbers or strings (CC)

## Modern idiom (see modern-java.md)
- [ ] Resources closed via try-with-resources, never manual `finally`-close
- [ ] Stream pipelines only where clearer than a loop; side-effect free
- [ ] Multi-line literal (SQL, JSON, HTML, test fixture) is a text block (`"""`), never `"\n"`-spliced concatenation
- [ ] Long prose in rendered annotation `description=`/`summary=` (OpenAPI `@Operation`, `@Schema`, `@Parameter`, `@APIResponse`) is a text block — newlines collapse on render, so they don't change the value
- [ ] Arrow `switch`/pattern matching over cast ladders; no needless `default`
- [ ] Closed variant sets modelled as `sealed` + exhaustive `switch`
- [ ] `equals`/`hashCode` overridden together over `final` fields (or use a record)
- [ ] `var` only where the initializer keeps the type obvious

## Testing
- [ ] Edge cases and boundaries covered, not just the happy path (PP)
- [ ] Tests fast, independent, repeatable; failing-field bugs get a regression test (PP)
- [ ] Owner-scoped endpoint: a test proves a same-role non-owner is rejected with `403`, not just the owner happy path (ctn-project-conventions §4, §7)

## House conventions (see java-conventions.md)
- [ ] Non-null by default (`@NullMarked`); `@Nullable` only where null is contractual
- [ ] `Optional` used only as a return type, never field or argument
- [ ] Model types immutable: `record` or final class + Builder; `List.copyOf` on input
- [ ] Javadoc written for the caller; markdown `///` on JDK 23+
- [ ] Every public or seam type carries a doc comment saying in one sentence what it is, nested and test types included — an undocumented type is a finding, not compliance (doc-voice.md §1)
- [ ] Doc main description budgeted — type ≤ 3 sentences, method ≤ 2; rationale under `@apiNote`, implementer duties under `@implSpec`, cross-type narrative linked to arc42 (doc-voice.md §1)
- [ ] Budget applied to the main description only — JDK tags unbudgeted; a 3–6-line code example and a hazard note are allowed past the cap (doc-voice.md §1)
- [ ] Doc voice per doc-voice.md: verb-phrase / "An X that…" openings, one fact per sentence, no coined jargon, describe don't argue
- [ ] Block tags earned — `@param`/`@return`/`@throws` add what name+type cannot; one thought each, wrapped where it needs the room
- [ ] Tests use JUnit Jupiter + AssertJ, real objects (no mocks), `subject_expectedBehavior` names
- [ ] Each test has a `@DisplayName` with a terse "caveman style" human-readable description
- [ ] External dependencies in integration tests run via Testcontainers, not mocks/in-memory fakes
- [ ] Established domain vocabulary used; no invented synonyms
- [ ] Log levels used correctly: TRACE removed before commit, DEBUG for flow, INFO for global impact, WARN/ERROR for non-happy paths
- [ ] WARN/ERROR logs state context, what went wrong, and mitigation; ERROR includes stack trace
- [ ] Every REST endpoint has OpenAPI annotations: accurate, up-to-date `@Operation` summary/description, `@APIResponse` per status, examples unless unreasonable in context (ctn-project-conventions §6)

## Hygiene
- [ ] No tolerated "broken windows" left behind; small messes fixed in passing (PP)
