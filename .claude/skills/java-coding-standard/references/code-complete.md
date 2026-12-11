# Code Complete — Construction principles for Java

Steve McConnell's *Code Complete* (2nd ed.) treats software construction as the
discipline of **managing complexity**. The principles below are his most durable
construction guidance, mapped to Java with good/bad examples. Read the section
relevant to the task at hand.

## Table of contents

1. Naming
2. High-quality routines (methods)
3. High-quality classes
4. Defensive programming
5. Variables, scope, and data
6. Control structures and complexity
7. Comments and self-documenting code
8. The Pseudocode Programming Process

---

## 1. Naming

The name is the most important documentation a piece of code has. A good name is
specific, problem-oriented, and as long as it needs to be to be clear — research
McConnell cites suggests names of ~10–16 characters are often the readability
sweet spot, but clarity always wins over brevity.

- Variables describe *what they hold*, not their type or a vague role.
- Methods are verbs/verb phrases describing what they do or return.
- Booleans read as a true/false assertion: `isReady`, `hasErrors`, `canRetry`.
- Loop indices get real names when scope is non-trivial; `i`/`j` only for tight,
  obvious loops.
- Avoid misleading names, meaningless distinctions (`data`, `data2`, `info`),
  and "noise" suffixes.

**Bad:**
```java
List<Account> l = repo.find();           // what is l?
for (int x = 0; x < l.size(); x++) {     // x indexes what?
    if (l.get(x).b) total += l.get(x).a; // b? a?
}
```

**Good:**
```java
List<Account> activeAccounts = repo.findActive();
for (Account account : activeAccounts) {
    if (account.isOverdrawn()) {
        overdraftTotal += account.balance();
    }
}
```

---

## 2. High-quality routines (methods)

A routine should have **functional cohesion**: it does exactly one well-defined
thing that its name fully describes. If you can't name it without "and" or
"manager", it probably does too much.

- One job, one level of abstraction. Don't mix high-level orchestration with
  low-level byte-twiddling in the same method.
- Keep parameter lists short (roughly ≤ 7, ideally fewer); group related
  parameters into a value object. Order parameters consistently (e.g.
  input → modify → output) and don't use parameters as scratch variables.
- A method should have a single, clear reason to exist. Valid reasons include
  reducing complexity, hiding a tricky operation, removing duplication, and
  improving readability — not just "the method got long."
- Guard clauses at the top; return early for invalid/edge cases.

**Bad:**
```java
// Does parsing, validation, persistence, and notification all at once.
void process(String csvLine) {
    String[] parts = csvLine.split(",");
    if (parts.length == 3 && !parts[0].isEmpty()) {
        db.insert(parts[0], Integer.parseInt(parts[1]));
        mailer.send(parts[2], "done");
    }
}
```

**Good:**
```java
void process(String csvLine) {
    Order order = parseOrder(csvLine);   // one level of abstraction each
    validate(order);
    orderRepository.save(order);
    notifier.confirm(order);
}
```

---

## 3. High-quality classes

A class is an **abstraction barrier**: its public interface should present a
single coherent concept and hide the implementation behind it.

- **High cohesion**: every field and method serves the class's one
  responsibility. A class touched for unrelated reasons should be split.
- **Low coupling**: depend on abstractions (interfaces), not concretions;
  minimize the surface a class exposes to others.
- **Encapsulate**: fields `private`; expose behavior, not raw data. Don't add
  getters/setters reflexively — they leak the internal representation.
- Keep inheritance shallow and meaningful (is-a); prefer composition for reuse.
- Protect invariants: construct objects fully valid, and never let a caller put
  the object into an illegal state.

**Bad:**
```java
public class Order {
    public List<Item> items;          // exposed, mutable, no invariant control
    public double total;              // can drift out of sync with items
}
```

**Good:**
```java
public final class Order {
    private final List<Item> items;

    public Order(List<Item> items) {
        this.items = List.copyOf(items);   // defensive copy, immutable
    }

    public List<Item> items() {
        return items;                       // already unmodifiable
    }

    public Money total() {                  // derived, always consistent
        return items.stream().map(Item::price).reduce(Money.ZERO, Money::plus);
    }
}
```

---

## 4. Defensive programming

Protect a routine from being broken by bad inputs. McConnell's metaphors: build
**barricades** (validate at trust boundaries, trust data inside), and decide
deliberately how to handle each kind of bad input.

- Validate inputs at public boundaries; use `Objects.requireNonNull` for
  contractually non-null parameters.
- Use **assertions** for conditions that should *never* happen (programmer
  errors / internal invariants), and **exceptions** for conditions that *can*
  happen at runtime (bad external input, I/O failure).
- Throw specific exceptions with actionable messages; don't throw bare
  `RuntimeException` or `Exception`.
- Never swallow exceptions. Catching and ignoring hides defects; at minimum log
  with context, and prefer letting it propagate if you can't handle it.
- Fail fast: detect the error close to its source, not three layers away where
  the cause is unrecoverable.

**Bad:**
```java
int parseAge(String s) {
    try {
        return Integer.parseInt(s);
    } catch (Exception e) {
        return -1;            // sentinel that callers will forget to check
    }
}
```

**Good:**
```java
int parseAge(String s) {
    Objects.requireNonNull(s, "age string");
    int age = Integer.parseInt(s);            // let NumberFormatException surface
    if (age < 0 || age > 150) {
        throw new IllegalArgumentException("age out of range: " + age);
    }
    return age;
}
```

---

## 5. Variables, scope, and data

- **Minimize scope.** Declare a variable immediately before its first use, not
  at the top of the method. Short *span* (lines between references) and short
  *live time* (first to last reference) reduce the mental load.
- **One purpose per variable.** Don't reuse a variable for two unrelated things,
  and avoid "hybrid coupling" where a value means different things at different
  times.
- **Prefer `final`.** Make variables and fields `final` unless they must change;
  immutability removes a whole class of bugs.
- Initialize each variable as it's declared where possible.
- Use the most specific, restrictive type that fits (e.g. `List` not `Object`,
  an enum not an `int` of magic codes).

**Bad:**
```java
int temp;                       // declared early, reused for two meanings
temp = a + b;
result.setSum(temp);
temp = repo.count();            // now "temp" means something else
result.setCount(temp);
```

**Good:**
```java
int sum = a + b;
result.setSum(sum);

int recordCount = repo.count();
result.setCount(recordCount);
```

---

## 6. Control structures and complexity

Readability falls as nesting and boolean complexity rise. McConnell ties defect
rate to decision density (akin to cyclomatic complexity).

- Use guard clauses / early return to keep the happy path un-indented.
- Replace complex conditionals with well-named boolean methods or variables.
- Prefer polymorphism / a `Map`/enum dispatch over long `if-else` or `switch`
  chains on a type code.
- Keep loops short and single-purpose; extract the body into a method if it
  grows. Avoid deep nesting (> 2–3 levels is a smell).

**Bad:**
```java
if (user != null) {
    if (user.isActive()) {
        if (user.hasRole("admin")) {
            if (request.isValid()) {
                grant();
            }
        }
    }
}
```

**Good:**
```java
if (user == null || !user.isActive()) return;
if (!user.hasRole("admin")) return;
if (!request.isValid()) return;
grant();
```

---

## 7. Comments and self-documenting code

The best comment is a good name. Comments should add information the code can't
carry: *why* a choice was made, what a non-obvious algorithm is doing, what the
contract or caveat is.

- Don't restate the code (`i++; // increment i`).
- Never let a comment lie — an out-of-date comment is worse than none.
- Use Javadoc on public API to state preconditions, postconditions, return
  meaning, and thrown exceptions.
- Replace a "what" comment with a better-named method when you can.

**Bad:**
```java
// loop over users and if balance is negative add to list
for (User u : users) { if (u.bal() < 0) flagged.add(u); }
```

**Good:**
```java
// Regulators require flagging accounts that went negative intraday,
// even if they recovered by close (see policy FIN-204).
List<User> flagged = users.stream()
        .filter(User::wentNegativeIntraday)
        .toList();
```

---

## 8. The Pseudocode Programming Process

Before writing a non-trivial method, write its logic as precise English
pseudocode comments at the level of intent. Refine until each line maps to a few
lines of code, then fill in the code beneath each line. The pseudocode that
survives becomes the comments; the rest is deleted. This catches design problems
before they're buried in syntax and yields naturally well-commented routines.
