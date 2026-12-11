# Concrete Java conventions

The book principles say *why*; this file gives the *how* — opinionated, modern
Java defaults that put those principles into practice. They are the house style
to apply when writing or reviewing Java unless a project documents something
different. Each convention traces back to a principle in `code-complete.md` (CC)
or `pragmatic-programmer.md` (PP).

## Table of contents

1. Nullability (JSpecify)
2. Optional
3. Immutable model types
4. Javadoc / documentation
5. Tests
6. Domain vocabulary
7. Logging

---

## 1. Nullability (JSpecify)

Make code **non-null by default** and mark the exceptions, so "can this be null?"
is answered by the type, not by guesswork. This operationalizes CC's defensive
programming and PP's Design by Contract — the contract is encoded in the
annotations and checked by tooling.

- Establish the default once per package with `@NullMarked` in
  `package-info.java`; bare types are then non-null.
- Add `@Nullable` only where null is genuinely part of the contract.

```java
// package-info.java
@NullMarked
package com.example.core;

import org.jspecify.annotations.NullMarked;
```

```java
// Within a @NullMarked package: String is non-null, the parameter is opt-in null.
Version resolve(String ref, @Nullable Clock clock);
```

## 2. Optional

Use `java.util.Optional` **only as a return type** to signal "maybe absent."
Never use it as a field or a method argument — for an optional argument use
`@Nullable` instead. (This is the concrete form of SKILL rule 6.)

```java
// BAD — Optional as argument
int score(Optional<Player> player);

// BAD — Optional as field
class Match {
    Optional<Player> winner;
}

// GOOD — Optional return, @Nullable for an optional argument
Optional<Player> findWinner(@Nullable Player challenger);
```

## 3. Immutable model types

Model/value types are immutable (CC encapsulation + PP "Easier To Change" and
fewer moving parts).

- Prefer a `record` for simple value carriers.
- Use a final class with a **Builder** when a type has many fields, defaults, or
  `@Nullable` members.
- Defensively copy collections on construction with `List.copyOf(...)` (and
  `Map.copyOf`, `Set.copyOf`); never expose mutable internal state.

```java
// Simple value carrier
public record CommitRange(String from, String to) {}

// Many fields / defaults / nullable members → final class + Builder
public final class NextVersionResult {
    private final Version version;
    private final List<String> breakingChanges;
    // ... built via a static Builder; collections stored as List.copyOf(...)
}
```

## 4. Javadoc / documentation

Javadoc is written for the **caller**: it answers "what does this do and when
would I use it?", not "how is it implemented." This is CC's self-documenting-code
chapter made concrete.

- Default to **markdown Javadoc** with `///` on JDK 23+ (JEP 467). Every line of
  the doc comment starts with `///`. Leave existing `/** */` HTML-style comments
  untouched unless you're rewriting the documented member anyway — don't mix the
  two forms in one comment.
- **Write the body in CommonMark markdown**, not HTML/Javadoc tags:
  - code spans with backticks: `` `ref` ``, `` `HEAD` `` — not `{@code ref}`.
  - bullet/numbered lists with `-`/`1.` — not `<ul><li>`.
  - emphasis with `*…*` / `**…**`, not `<em>`/`<b>`.
  - links to other members with the reference-link form
    `` [`Version`][Version] `` or inline `[the spec](https://…)` — instead of
    `{@link Version}`. Block tags (`@param`, `@return`, `@throws`,
    `@deprecated`) stay as-is and their text may also use markdown.
- **Public API Javadoc**: the **main description** carries intent, contract,
  preconditions and return semantics — never internal steps. Implementation
  detail is relocated, not banned: how this class does it goes under `@implNote`,
  what an implementer owes goes under `@implSpec`. Every public or seam type
  carries a doc comment, even when there is nothing to shorten.
- **Structure and voice**: budgeted, stratified, JDK register — read
  `doc-voice.md` before writing any doc comment; its budgets and examples
  outrank surrounding code. The budget applies to the main description only; the
  JDK tags and a code example are outside it.
- **Private method Javadoc**: may lean toward implementation (audience is the
  maintainer), but still lead with purpose.
- **Code comments**: should be made unnecessary by good names; when needed,
  explain *why*, not *what*.
- **Prefer named constants over comments**: instead of `// strip bullet markers`
  above a regex, name the constant `LEADING_BULLET_MARKERS` — the name *is* the
  documentation.

```java
/// Resolves the next version for `ref`.
///
/// Walks tags reachable from `ref` and applies the bump rules:
///
/// - a `feat:` commit bumps the **minor** version
/// - a `fix:` commit bumps the **patch** version
/// - a `BREAKING CHANGE:` footer bumps the **major** version
///
/// See [the spec](https://semver.org) for the full ordering.
///
/// @param ref the git ref to resolve, e.g. `HEAD`
/// @return the computed version, empty when no tag is reachable
Optional<Version> next(String ref);
```

## 5. Tests

Tests pin behavior so code stays changeable (PP "test ruthlessly").

- **JUnit Jupiter + AssertJ.** Assert with `assertThat(...)`; don't use JUnit's
  bare `assertEquals`.
- **No mocking framework** — test against real objects and real fixtures (e.g.
  temp-directory resources) rather than mocks, so tests exercise real behavior.
- **Use Testcontainers for external dependencies.** When a test needs a real
  backing service (database, message broker, cache, etc.), spin it up with
  Testcontainers rather than mocking it or relying on a shared/in-memory
  substitute — the test then runs against the same technology as production.
  Prefer a concrete container type (e.g. `PostgreSQLContainer`); reuse a single
  container across a test class with a `static` field and the
  `@Testcontainers`/`@Container` JUnit 5 extension so it starts once.
- **Name tests `subject_expectedBehavior`**, e.g.
  `breakingChanges_defaultsToEmptyList`.
- **Add `@DisplayName` with a human-readable "caveman style" description.** Write
  it in terse, telegraphic English — drop articles and filler, keep it scannable
  — so a failing test reads like a plain sentence in the report, e.g.
  `@DisplayName("breaking changes default empty list")`. The method name stays
  machine-friendly; the `@DisplayName` makes the report human-friendly.
- Extract shared setup into private helpers (e.g. a `minimalBuilder()`) when
  only some tests need it; reserve `@BeforeEach` for setup every test uses.

```java
@Test
@DisplayName("breaking changes default empty list")
void breakingChanges_defaultsToEmptyList() {
    NextVersionResult result = minimalBuilder().build();
    assertThat(result.breakingChanges()).isEmpty();
}
```

```java
// Integration test backed by a real database via Testcontainers.
@Testcontainers
class AccountRepositoryTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16");

    @Test
    @DisplayName("save then find by id returns same account")
    void save_thenFindById_returnsSameAccount() {
        AccountRepository repository = repositoryFor(POSTGRES);
        Account saved = repository.save(new Account(Money.of(50)));
        assertThat(repository.findById(saved.id())).contains(saved);
    }
}
```

## 6. Domain vocabulary

Use the project's established domain terms exactly when naming classes, methods,
tests, and config keys; don't invent synonyms for concepts that already have a
name (CC naming + PP orthogonality of language). Most codebases capture this
vocabulary in a context/glossary document — find it and follow it. Consistent
naming across the system is what lets a reader carry understanding from one file
to the next.

## 7. Logging

Use the appropriate log level to manage information density and help with
troubleshooting. Each level has a specific purpose and content requirement.

- **TRACE**: The free-for-all level for temporary investigation. Log whatever you
  need to debug a specific issue. **Crucial**: Remove or comment out TRACE logs
  before committing your feature or bugfix.
- **DEBUG**: Logs entry/exit conditions, flow decisions, and values of important
  variables. Each statement must be self-contained and descriptive (e.g.,
  `"the price is 12 EUR"` instead of just `"12"`). DEBUG logs should read like a
  cohesive (if dry) story of the execution flow.
- **INFO**: For events with global impact or cross-component interaction. Log
  start/stop events for applications and batch processes, wide-scoped
  transactions, or large write actions. Use INFO for what the application is
  *doing* at a high level.
- **WARN**: For managed non-happy flows (edge cases the application can handle).
  A WARN log must state:
  1. What the application was doing.
  2. What went wrong.
  3. What the application will do next (the mitigation).
  *Example*: `"When validating user login, a locked account was detected. Will show default 'incorrect credentials' message."`
- **ERROR**: For unmanaged non-happy flows that require manual intervention or
  programmer attention. Like WARN, it must state what was happening, what went
  wrong, and what the user/system will see now. **Mandatory**: Always include the
  stack trace for ERROR logs.
  *Example*: `"When retrieving user account, an exception occurred: [exception message]. Will show generic system error message."`
