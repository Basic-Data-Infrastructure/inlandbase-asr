# The Pragmatic Programmer — principles for Java

Andrew Hunt and David Thomas's *The Pragmatic Programmer* is about building
software that is robust and, above all, **easy to change**. Their summary test
for any design decision is **ETC — "Easier To Change."** The principles below
are mapped to Java with good/bad examples.

## Table of contents

1. DRY — Don't Repeat Yourself
2. Orthogonality and decoupling
3. The Law of Demeter ("tell, don't ask")
4. Design by Contract
5. Crash early / pragmatic paranoia
6. Don't program by coincidence
7. Refactoring and "no broken windows"
8. Testing ruthlessly
9. Configuration over hardcoding

---

## 1. DRY — Don't Repeat Yourself

> Every piece of knowledge must have a single, unambiguous, authoritative
> representation within a system.

Duplication is the enemy of changeability: when a rule lives in three places,
two of them eventually go stale. DRY is about *knowledge*, not keystrokes —
factor out the shared rule, constant, or computation.

**Bad:**
```java
double netA = grossA - grossA * 0.21;   // 0.21 VAT repeated, will drift
double netB = grossB - grossB * 0.21;
```

**Good:**
```java
private static final BigDecimal VAT_RATE = new BigDecimal("0.21");

Money net(Money gross) {
    return gross.minus(gross.times(VAT_RATE));
}
```

Note the nuance: two lines that *look* the same but encode different knowledge
are not DRY violations. Don't over-abstract incidental similarity.

---

## 2. Orthogonality and decoupling

Orthogonal components are independent: changing one doesn't force changes in
others. This makes systems easier to test, reuse, and reason about. Achieve it
by programming to interfaces, injecting dependencies, and avoiding global state.

**Bad:**
```java
public class InvoiceService {
    private final MySqlConnection db = new MySqlConnection();  // hard-wired
    private final SmtpMailer mailer = new SmtpMailer();        // can't swap/test
}
```

**Good:**
```java
public class InvoiceService {
    private final InvoiceRepository repository;   // interfaces, injected
    private final Notifier notifier;

    public InvoiceService(InvoiceRepository repository, Notifier notifier) {
        this.repository = repository;
        this.notifier = notifier;
    }
}
```

Now persistence and notification can change (or be faked in a test) without
touching `InvoiceService`.

---

## 3. The Law of Demeter ("tell, don't ask")

A method should only call methods on: itself, its parameters, objects it
creates, and its direct fields — not on objects returned by other calls.
"Train wreck" chains couple you to the internal structure of distant objects.

**Bad:**
```java
// Couples to Customer, Address, and Zone internals all at once.
String code = order.getCustomer().getAddress().getZone().getCode();
```

**Good:**
```java
// Ask the immediate collaborator to do the work; tell, don't ask.
String code = order.shippingZoneCode();
```

---

## 4. Design by Contract (DbC)

Specify each method's **preconditions** (what must be true to call it),
**postconditions** (what it guarantees on return), and **class invariants**
(what is always true of a valid instance). Stating contracts makes
responsibilities explicit and tells you exactly who to blame when something
breaks. Java has no native DbC, so encode it with guard clauses, assertions, and
Javadoc.

```java
/// Withdraws `amount` from the account.
///
/// - **Precondition:**  `amount > 0` and `amount <= balance`
/// - **Postcondition:** balance decreases by exactly `amount`
/// - **Invariant:**     balance is never negative
public void withdraw(Money amount) {
    if (amount.isNegativeOrZero()) {
        throw new IllegalArgumentException("amount must be positive: " + amount);
    }
    if (amount.isGreaterThan(balance)) {
        throw new InsufficientFundsException(balance, amount);
    }
    balance = balance.minus(amount);
    assert balance.isNonNegative() : "invariant violated: " + balance;
}
```

---

## 5. Crash early / pragmatic paranoia

> A dead program normally does a lot less damage than a crippled one.

Detect impossible states immediately and stop, rather than continuing on corrupt
data ("dead programs tell no lies"). Be a paranoid coder at trust boundaries:
validate what comes from outside, but don't litter trusted internal code with
redundant checks.

**Bad:**
```java
Config c = loadConfig();
// later, far away, NPE on c.getTimeout() with no clue why it was null
```

**Good:**
```java
Config c = Objects.requireNonNull(loadConfig(), "config failed to load");
// fails right here, at the source, with a clear message
```

Don't catch an exception just to keep going if you can't actually recover —
swallowing failures turns a loud bug into a silent one.

---

## 6. Don't program by coincidence

Rely on things because you *know* why they work, not because they happen to work
right now. Code that works by accident is a landmine.

- Don't depend on undocumented behavior, incidental ordering, or values that are
  right "by luck."
- When something breaks, **"select isn't broken"**: the odds overwhelmingly favor
  a bug in your own code over a bug in the JDK, the framework, or the OS. Check
  your assumptions first.
- Make assumptions explicit (assertions, tests) so coincidences can't hide.

**Bad:**
```java
// Works only because the list happens to be sorted upstream today.
return items.get(0);   // "the cheapest one"
```

**Good:**
```java
return items.stream()
        .min(Comparator.comparing(Item::price))
        .orElseThrow(() -> new IllegalStateException("no items"));
```

---

## 7. Refactoring and "no broken windows"

Software entropy is real: one tolerated mess invites the next. **Don't live with
broken windows** — fix small problems (a bad name, a duplicated block, a leaky
abstraction) as you find them, before they normalize decay. Refactor in small,
behavior-preserving steps, backed by tests, rather than in risky big-bang
rewrites. Refactoring is routine gardening, not a special event.

---

## 8. Testing ruthlessly

> Test early, test often, test automatically.

Pragmatic testing pins behavior so you can change code fearlessly.

- Cover edge cases and boundaries, not just the happy path.
- Tests should be fast, independent, and repeatable; no shared mutable state
  between them.
- Consider **property-based testing** for logic with invariants ("the sorted
  list has the same elements and is ordered" for any input).
- A bug found in the field deserves a test that reproduces it before the fix, so
  it can never silently return.

```java
@Test
@DisplayName("withdraw more than balance fails, balance unchanged")
void withdraw_moreThanBalance_failsAndLeavesBalanceUnchanged() {
    Account account = new Account(Money.of(50));
    assertThatThrownBy(() -> account.withdraw(Money.of(80)))
            .isInstanceOf(InsufficientFundsException.class);
    assertThat(account.balance()).isEqualTo(Money.of(50));   // unchanged on failure
}
```

(House style: AssertJ `assertThat...`, `subject_expectedBehavior` name, and a
`@DisplayName` — see `java-conventions.md §5`.)

---

## 9. Configuration over hardcoding

Push values that might change — URLs, timeouts, feature toggles, rates — out of
code and into configuration, so changing them doesn't require a recompile and so
the same binary runs in every environment. This is another face of ETC: keep
the decisions that change most often the easiest to change.

**Bad:**
```java
HttpClient.create("https://api.prod.example.com", 3000);  // baked-in
```

**Good:**
```java
HttpClient.create(config.apiBaseUrl(), config.timeoutMillis());
```
