# Modern Java idioms

The book principles are language-agnostic; this file applies them with the
constructs modern Java (17+, with notes for 21+) gives you. Reach for these
instead of the older verbose forms — they usually make code shorter, safer, and
**Easier To Change** (PP) while lowering complexity (CC). Each convention traces
back to a principle in `code-complete.md` (CC) or `pragmatic-programmer.md` (PP).

## Table of contents

1. Resource safety — try-with-resources
2. Streams and lambdas
3. `switch` expressions and pattern matching
4. Sealed types and exhaustive modelling
5. `equals`/`hashCode` and value semantics
6. Text blocks
7. `var` for local type inference

---

## 1. Resource safety — try-with-resources

Anything holding an OS resource (files, sockets, streams, JDBC, `ExecutorService`
shutdown) must be closed deterministically. Use **try-with-resources** — never a
manual `finally { close(); }`, which leaks on early return and swallows the
primary exception (CC defensive programming, PP crash early).

**Bad:**
```java
BufferedReader reader = Files.newBufferedReader(path);
try {
    return reader.readLine();
} finally {
    reader.close();   // a throw here masks the real exception
}
```

**Good:**
```java
try (BufferedReader reader = Files.newBufferedReader(path)) {
    return reader.readLine();
}   // closed automatically; original exception is preserved, close-failure suppressed
```

---

## 2. Streams and lambdas

Prefer a stream pipeline over a manual loop **when it reads more clearly** — a
declarative `filter`/`map`/`reduce` that names each step beats index arithmetic.
But streams are a tool, not a goal: a plain `for` loop is fine, and often
clearer, for side-effecting or short logic. Clarity wins (CC control structures).

- Keep pipelines **side-effect free**: map/filter should be pure; don't mutate
  external state inside them. If you need a side effect per element, use a loop.
- Use **method references** when they read better (`Item::price`), a lambda when
  they don't.
- Terminate with `.toList()` (Java 16+) for an unmodifiable list, or a
  `Collectors` form when you need a specific structure.
- Don't build a multi-line, multi-`peek` monster; extract a named helper method
  for any non-trivial step (CC: one level of abstraction).

**Bad:**
```java
List<String> names = new ArrayList<>();
for (User user : users) {
    if (user.isActive()) {
        names.add(user.name().toUpperCase(Locale.ROOT));
    }
}
```

**Good:**
```java
List<String> activeNames = users.stream()
        .filter(User::isActive)
        .map(user -> user.name().toUpperCase(Locale.ROOT))
        .toList();
```

---

## 3. `switch` expressions and pattern matching

Use **arrow `switch` expressions** (Java 14+) over fall-through statement
switches: they return a value, can't fall through by accident, and the compiler
checks exhaustiveness. Use **pattern matching for `instanceof`** (Java 16+) to
drop the cast, and **type patterns in `switch`** (Java 21+) to dispatch on type
without an `if`/`else if` ladder (CC: replace conditionals; PP: don't program by
coincidence — let the compiler prove completeness).

**Bad:**
```java
String label;
switch (status) {
    case ACTIVE:  label = "on";  break;
    case PAUSED:  label = "off"; break;
    default:      label = "?";   break;   // silently absorbs new enum constants
}

if (shape instanceof Circle) {
    Circle c = (Circle) shape;            // redundant cast
    return Math.PI * c.radius() * c.radius();
}
```

**Good:**
```java
String label = switch (status) {
    case ACTIVE -> "on";
    case PAUSED -> "off";
};   // no default: compiler forces a case when a new constant is added

double area = switch (shape) {            // Java 21 type patterns
    case Circle c    -> Math.PI * c.radius() * c.radius();
    case Rectangle r -> r.width() * r.height();
};

if (shape instanceof Circle c) {          // pattern variable, no cast
    return Math.PI * c.radius() * c.radius();
}
```

---

## 4. Sealed types and exhaustive modelling

When a type has a **closed, known set** of subtypes (a result that is either
success or failure, a shape that is circle/rectangle/triangle), model it with a
`sealed interface` and `record` implementations. The compiler then enforces
exhaustive `switch` — adding a variant turns every unhandled `switch` into a
compile error, not a runtime surprise (CC high-quality classes; PP orthogonality
and crash early).

```java
public sealed interface Shape permits Circle, Rectangle {}
public record Circle(double radius) implements Shape {}
public record Rectangle(double width, double height) implements Shape {}

double area(Shape shape) {
    return switch (shape) {                // exhaustive, checked at compile time
        case Circle c    -> Math.PI * c.radius() * c.radius();
        case Rectangle r -> r.width() * r.height();
    };
}
```

Prefer this over an `enum` + `instanceof` chain, and over a class hierarchy with
an `abstract` method when the behaviour lives *outside* the type (e.g. in a
renderer or serializer that shouldn't be a method on the model).

---

## 5. `equals`/`hashCode` and value semantics

For value types, prefer a `record` — it generates correct `equals`, `hashCode`,
and `toString` from the components, so they can't drift (CC: keep representation
consistent). When you must hand-write a non-record class with value semantics:

- Override `equals` and `hashCode` **together**, over the same fields. One
  without the other breaks `HashMap`/`HashSet` (PP: don't program by coincidence).
- Use `Objects.equals(...)` and `Objects.hash(...)` rather than hand-rolled
  null-checks.
- Keep the fields used for equality `final`, or you create mutable map keys —
  a classic silent bug.

**Good (when a record won't do):**
```java
@Override
public boolean equals(Object other) {
    if (this == other) return true;
    if (!(other instanceof Money money)) return false;
    return amountMinor == money.amountMinor && currency.equals(money.currency);
}

@Override
public int hashCode() {
    return Objects.hash(amountMinor, currency);
}
```

---

## 6. Text blocks

Use **text blocks** (`"""`, Java 15+) for any multi-line literal — SQL, JSON,
HTML, expected test fixtures — instead of `"\n"`-spliced concatenation. The
content stays readable and diff-friendly (CC: self-documenting code).

**Bad:**
```java
String query = "SELECT id, name\n" +
               "FROM account\n" +
               "WHERE active = true";
```

**Good:**
```java
String query = """
        SELECT id, name
        FROM account
        WHERE active = true""";
```

### Rendered annotation prose is also a text block

For long prose in **rendered** annotation attributes — OpenAPI `@Operation`,
`@Schema`, `@Parameter`, `@APIResponse` `description=` (and `summary=`),
`@Tag`, etc. — wrap to a text block too. The usual objection ("a text block
injects literal `\n`, changing the string's value") does not apply here: the
consumer renders the text as Markdown/HTML and collapses intra-paragraph
newlines, so the wrapped value is equivalent to the one-line value. Prefer the
text block for readability and diff-friendliness; do **not** refuse the
conversion over the newlines.

```java
@Operation(
    summary = "Read an onboarding application by id",
    description = """
            Returns the full application view. Restricted to the association
            back office: applications carry personal data, and the
            applicant's confirmation is the POST response itself.""")
```

Keep a deliberate blank line (`\n\n` — a real paragraph break in Markdown) when
you actually want separate paragraphs. If a consumer renders the description
*verbatim* (rare), treat it like an ordinary literal and keep it single-line.

---

## 7. `var` for local type inference

Use `var` for local variables **when the initializer makes the type obvious** and
it removes noisy repetition (`var accounts = new ArrayList<Account>();`). Don't
use it when it hides the type a reader needs (`var result = service.run();` —
what is `result`?). `var` is about reducing redundancy, not hiding information
(CC naming: the reader must still know what they're holding).

**Reasonable:**
```java
var accountsById = new HashMap<AccountId, Account>();   // type stutters without var
for (var entry : accountsById.entrySet()) { ... }
```

**Avoid:**
```java
var x = repository.lookup(key);   // type is unclear at the call site
```
</content>
</invoke>
