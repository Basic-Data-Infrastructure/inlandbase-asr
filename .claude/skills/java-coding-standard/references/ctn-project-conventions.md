# CTN ASR project conventions

Project-specific house rules for the **CTN Association Register**. These are the
**authoritative override** for this repo: where they differ from the general
defaults in the other reference files, CTN rules win.

> **Canonical source.** Slimmed from
> `bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md`. That doc is the source of
> truth; this file is the in-context digest. **Drift check** — if a task hinges on
> a detail here, confirm the arc42 doc hasn't changed since `lastUpdate: 2026-07-02`.
> Stack ([ADR-00002](../../../../bdi-core/docs/arc42/09-decisions/00002-define-a-preferred-stack.md)):
> **Quarkus + PostgreSQL + Keycloak**, Java, open-source, cloud-agnostic.

## Table of contents

1. Naming (DB, API, Java)
2. Dates & timezones
3. Error handling
4. Security
5. Code organisation
6. Documentation
7. Testing
8. Commit messages

---

## 1. Naming

**Database (PostgreSQL)** — columns `snake_case`; tables `snake_case` **singular**
(`legal_entity`, not `legal_entities`). Related columns share a prefix
(`kvk_document_url`, `kvk_verified_at`, `kvk_verified_by`).

**API routes** — path segments `kebab-case` (`/v1/legal-entities/.../identifiers`);
path params `camelCase` (`{legalEntityId}`); query params `snake_case`
(`?task_type=...&assigned_to=...`).

**Java** — packages lowercase dotted (`nl.ctn.asr.participant`); classes/records/
sealed interfaces `PascalCase`; methods/variables `camelCase`; constants
`UPPER_SNAKE_CASE`; file name matches the public type inside.

**Transport DTOs** — `Req`/`Resp` suffixes sanctioned for request/response
records in `dto` packages (`CreateOnboardingReq`, `OnboardingReqResp`); the
only allowed abbreviation, suffix-only — glossary terms in names stay full
words (entity stays `OnboardingRequest`, per ADR-00004).

**Records & sealed types** — `record` for DTOs/value objects/immutable carriers;
`sealed interface` + `permits` for closed state sets (`VerificationOutcome`,
`OnboardingState`); pattern-matching `switch` over them (compiler-checked
exhaustiveness). Never expose mutable POJOs in REST layers.

## 2. Dates & timezones

- DB: **always** `TIMESTAMP WITH TIME ZONE`. Unix conversion:
  `to_timestamp($1) AT TIME ZONE 'UTC'`.
- Java: `java.time.*` only — never `java.util.Date`/`Calendar`/Joda. Persist
  `Instant` (→ `TIMESTAMP WITH TIME ZONE`) for events, `LocalDate` for calendar dates.
- API: ISO 8601 with UTC offset (`Z`); Jackson configured to match.
- Frontend: format with the **user's** locale (never hard-coded `nl-NL`/`en-GB`);
  platform relative-time formatter for "2 hours ago". Show TZ on absolute
  timestamps, omit on relative.

## 3. Error handling

Status codes: 200/201/204 success; 400 validation; 401 auth missing/invalid;
403 no permission; 404 missing; 409 conflict; 422 business-logic; 429 rate limit;
500 server. Body follows **RFC 9457 Problem Details** (`type`, `title`, `status`,
`detail`, `instance`, optional `errors[]`); use Quarkus `RestResponse<ProblemDetails>`
builders, not a custom shape.

**Mechanics → `references/error-handling-and-validation.md`.** One centralized
`@ServerExceptionMapper` (with a dedicated `ConstraintViolationException` method),
domain exceptions mapped to status in that one place (not try/catch per method),
custom `WebApplicationException` subtypes for the gaps (409), and an OTel
`traceId` in the body. Endpoints stay imperative on virtual threads — no Mutiny.

## 4. Security

- SQL: Panache or parameter-bound queries only; never concatenate user input.
- Secrets: never commit. Inject via `@ConfigProperty`; `application.properties`
  references indirectly (`${KVK_API_KEY}`), resolved at runtime by the secret store.
- Auth: `quarkus-oidc` resource-server against Keycloak (ADR-00002, TDR-CORE-0108);
  endpoints carry `@Authenticated`, `@RolesAllowed`, `@PermissionsAllowed`.
- **Object-level authorization (ownership).** `@RolesAllowed` is coarse role
  gating only — it does not answer "may *this* caller touch *this* record?" An
  endpoint exposing user-owned data must back the role check with a
  **data-dependent ownership check** (caller's Keycloak `sub` == record owner),
  enforced **below the resource layer** (service/transition shell) so no endpoint
  can forget it, and evaluated **before** state/existence so a non-owner gets a
  uniform `403` (never a `404`/`409` that leaks whether the record exists or its
  state). Example — `OnboardingRequest`: after (anonymous) creation only the
  creator (`applicantUserId == sub`) and the `ASSOCIATION_ADMIN` may read/modify;
  the shell's `findOwned`/`enrich`/`resubmit` throw `SecurityException` (→ 403)
  on a `sub` mismatch.

## 5. Code organisation

**Domain-first** package layout (`participant/`, `identifier/`, `token/`,
`endpoint/`) — each holds its resource + service + record + repository. **Not**
layer-first (no top-level `controllers/`, `services/`, `repositories/`). Liquibase
YAML changelogs under `resources/db/changelog/` (TDR-CORE-0001).

**Module seam pattern ([ADR-00022](../../../../bdi-core/docs/arc42/09-decisions/00022-module-seam-pattern.md)).**
Each top-level business package (`audit`, `document`, `verification`, `onboarding`)
is a **module** with a small explicit **seam**; everything else is hidden. Boundary
is by **package placement**, enforced by an ArchUnit allow-list (`ModuleBoundaryTest`),
**not** the compiler (CDI/JAX-RS force types `public`). Audit is the pilot; others
migrate as touched. Three zones:

- **Seam = module root + `dto/` + `exceptions/`** — the only surface other modules
  may reach. Cross-module calls go through the root **service interface** (inject the
  interface, never the impl). `dto/` holds the interface's own `record` types; seam
  enums/value types go at the **root**, not `dto/`. Create `dto`/`exceptions` lazily.
- **`rest/`** — the module's HTTP boundary (JAX-RS resource + `rest/dto` wire types),
  a **sibling of `internal`, not seam, not injectable** by other modules. Deliberate
  deviation from the source spec's `internal.rest`: HTTP surface is externally
  significant, so it sits at top level, but the allow-list still forbids sibling
  injection. A resource may consume its own module's `internal` (same-module = allowed).
- **`internal/`** — hidden impl subtree; `internal.persistence` holds JPA entities +
  repositories. Add hidden packages under `internal.*` freely. `model`/`repository`
  parking packages dissolve into each module's `internal.persistence` on migration.

Tests are exempt (`ImportOption.DoNotIncludeTests`): same-module tests may touch
`internal`; cross-module tests go through HTTP, not Java imports. **Watch the
`{@link}` trap**: a cross-module `{@link ...internal.persistence.Entity}` (and its
`import`) passes the bytecode-only boundary test yet still couples the source — in
cross-module Javadoc reference the **seam** type or use prose, and keep no production
`import` of another module's `internal..`.

Import order: (1) standard library, (2) third-party/Quarkus/Jakarta, (3) project.
No wildcard or unused imports; static imports only for test assertions / obvious helpers.

## 6. Documentation

Every public REST method has Javadoc covering *what* and *why*; block tags only
where they earn their keep (`doc-voice.md` §1). Comment non-obvious logic
with its rationale.

**Comments state the current truth** — present tense, written as if the current
code is the only code that ever existed. Keep the *why*, drop the *when/who*:

- **Inline the invariant + rationale** ("`survivors` have already passed the
  write-guard, so `write` never reaches an unguarded write path") — the
  constraint an editor must know before touching the code, as a timeless fact.
- **No provenance**: no "used to" / "moved here by" / pre-X contrasts, no
  supersession chains — history is the ADR log's and `git log`'s job.
- **No bare `(COMP-NNN)` tags**: ticket linkage lives in the commit scope and
  `git blame`. If deleting the number loses information, state the missing
  invariant instead of keeping the address.
- **A test names the decision it pins** — "unit test of the Submission BE VAT
  enricher (ADR-00026)" is the test's subject, not its history, and tells whoever deletes
  the test which decision goes unguarded. Production code states the invariant
  instead, since there the invariant is what an editor can break.
- **ADR citation only as optional depth** (decision genuinely contestable *and*
  rationale too large to inline) — one pointer, never a chain; the comment must
  stand alone without fetching it.

Inline invariants are what an agent actually applies mid-edit; a bare ticket
number with the invariant unstated invites pattern-matching that silently
violates it. Full rule + before/after example:
`bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md` §6.3.

**Structure and voice** (standards §6.4–6.5): doc comments are budgeted,
stratified, and in JDK register. Read `doc-voice.md` **before writing any doc
comment** — its budgets and examples outrank the style of surrounding code. Two
limits on the budget: it governs the main description only, and a code example is
allowed past it. Every public or seam type carries a doc comment, including the
ones with nothing to shorten.

OpenAPI is generated (`quarkus-smallrye-openapi`) and is the consumer contract —
the generated spec *is* the API documentation, so **every endpoint carries
OpenAPI annotations**:

- `@Operation(summary, description)` on each endpoint method — a current,
  accurate description of behaviour, not a restated method name. Update on every
  behaviour change; a stale description is a review finding.
- `@APIResponse` per producible status (success + §3 error statuses), with typed
  `@Schema` content.
- `@Parameter`/`@RequestBody` descriptions where name+type don't make the input obvious.
- **Examples** (`@ExampleObject` on content, or `example` on `@Schema` fields)
  unless unreasonable in context (trivial primitives, binary payloads).
- `@Tag` on each resource class.

## 7. Testing

- Unit: JUnit 5, Mockito only where unavoidable.
- Integration: `@QuarkusTest` + RestAssured, Dev Services PostgreSQL (Testcontainers).
- **≥70% line coverage** on business-logic packages; gated in CI.
- Contract: `OpenApiContractSnapshotTest` fails the build when `asr-participant-portal`'s
  committed `openapi/openapi.json` is not what asr-service generates, or when the
  published contract offers an outbound third-party client path. Refresh that
  snapshot with `npm run sync-api` after an asr-service build — **never hand-edit
  it** (standards §7.3).
- Tier placement: frontend behaviour is proven by vitest on a stubbed backend, not
  by a new `*BrowserE2EIT` (standards §7.0, ADR-00023, `bdi-core/docs/agents/test-tiers.md`).
- **Authorization tests are mandatory for owner-scoped endpoints.** An owner
  happy-path test never exercises the deny path, so a missing ownership check
  (§4) passes CI silently. Every endpoint exposing user-owned data needs a test
  proving a **same-role non-owner is rejected with `403`** (e.g.
  `get_asNonOwningRequestor_returns403()` with `@TestSecurity`), plus, where
  ordering matters, that the non-owner gets `403` even in a state that would
  otherwise yield `404`/`409` (deny-before-leak). Tests sit next to the
  resource/shell they protect and carry `@Tag("requires-database")` when they hit the DB.
- Input validation: Bean Validation with **groups** (per-operation rules on one
  DTO) and **custom constraint/validator pairs** for domain formats; structured
  per-field violations with stable i18n keys. See
  `references/error-handling-and-validation.md` §5.

## 8. Commit messages

Conventional Commits: `<type>(COMP-<n>[; extra]): <short description>` with optional
body/footer. Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
`build`, `ci`, `chore`, `revert`, `proto` (throwaway prototype commits, never merged).
The Jira ticket id `COMP-<n>` in the scope is MANDATORY — enforced by
`.githooks/commit-msg`, which is the source of truth for this list
(`feat(COMP-18): …`, `fix(COMP-42; identifier_uri): …`).