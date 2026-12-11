# Error handling & validation (REST boundary)

How a REST service **rejects bad input and reports failure to callers** on the
CTN ASR stack: **Java 25, Quarkus REST, imperative code on virtual threads, RFC
9457 error bodies.**

> **No reactive.** Do not write endpoints in reactive Mutiny (`Uni<T>`,
> `.onFailure(...).transform(...)`). `Uni` chains read poorly and lose real stack
> traces when debugging. Every template below is imperative: endpoints look
> synchronous, run on virtual threads (`@RunOnVirtualThread`), and throw/return
> normally so stack traces and breakpoints work.

These rules expand SKILL core rule 5 (*fail fast, program defensively*) at the
HTTP boundary and are the CTN-authoritative detail behind
`ctn-project-conventions.md` §3 (error handling) and §7 (validation/testing).
Where this file and `ctn-project-conventions.md` agree, CTN wins on the *body
shape* (RFC 9457) and *naming*; this file owns the *mechanics*.

## Table of contents

1. Imperative endpoints on virtual threads
2. One centralized exception mapper
3. Domain exceptions, mapped — not try/catch in every method
4. Custom `WebApplicationException` subtypes (fill the 409 gap)
5. Bean Validation: groups, custom constraints, structured violations
6. Adopt vs. avoid

---

## §1 Imperative endpoints on virtual threads

Resource methods return the plain value and carry `@RunOnVirtualThread`, so the
call stack is real and steppable. Don't translate failures inline — let the
mapper in §3 own status mapping.

```java
// AVOID — reactive: failure handling buried in operators, no usable stack trace
@GET @Path("{id}")
public Uni<Participant> byId(@PathParam("id") String id) {
    return identityService.resolve(id)
        .flatMap(ctx -> participantService.findById(ctx)
            .onFailure(ParticipantNotFoundException.class)
            .transform(e -> new NotFoundException("Participant not found", e))
            .onFailure(ParticipantAccessDeniedException.class)
            .transform(e -> new ForbiddenException("Access denied", e)));
}
```

```java
// PREFER — imperative on a virtual thread: straight-line, debuggable, no manual
// failure translation at all (the mapper in §3 owns it)
@GET @Path("{id}")
@RunOnVirtualThread
public Participant byId(@PathParam("id") String id) {
    var ctx = identityService.resolve(id);          // may throw AccessDeniedException
    return participantService.findById(ctx);        // may throw a not-found domain exception
}
```

- Blocking JDBC/Panache and HTTP-client calls are fine on a virtual thread; the
  carrier thread is released while they wait. Don't wrap them in `Uni`.
- Keep `@RunOnVirtualThread` at the resource method; let services be plain
  synchronous code. No `Uni`, no `Mono`, no `CompletableFuture` plumbing.
- The payoff is debugging: a breakpoint in the service shows the resource method
  in the stack; an exception's stack trace points at the real throw site.

## §2 One centralized exception mapper

Route **every** failure through a single mapper. Resources and services never
build error `Response`s by hand; one mapper owns the translation to the wire body.

**Two gotchas to keep:**

1. Use Quarkus's `@ServerExceptionMapper` (RESTEasy Reactive style), **not** a
   `@Provider class … implements ExceptionMapper<Throwable>`. The JAX-RS provider
   form is silently bypassed for some framework-thrown exceptions.
2. `ConstraintViolationException` needs its **own** `@ServerExceptionMapper`
   method. `quarkus-hibernate-validator` installs its own handler and will catch
   the exception before a generic `Throwable` mapper sees it — declare the
   specific method so yours wins.

```java
public class GlobalExceptionMapper {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionMapper.class);

    // Specific method REQUIRED — otherwise quarkus-hibernate-validator's own
    // handler intercepts before the Throwable mapper below runs.
    @ServerExceptionMapper
    public RestResponse<ProblemDetails> onConstraintViolation(
            ConstraintViolationException e, RoutingContext ctx) {
        var errors = e.getConstraintViolations().stream()
            .map(GlobalExceptionMapper::toError)
            .sorted(comparing(ViolationError::field, CASE_INSENSITIVE_ORDER)
                .thenComparing(ViolationError::message))
            .toList();
        log.debug("Validation failed: {} violations on {}", errors.size(), ctx.request().path());
        return problem(BAD_REQUEST, "Validation failed", ctx, errors);
    }

    @ServerExceptionMapper
    public RestResponse<ProblemDetails> onThrowable(Throwable t, RoutingContext ctx) {
        return switch (t) {
            case WebApplicationException w -> {
                var status = Status.fromStatusCode(w.getResponse().getStatus());
                log.warn("Web application exception {} on {}", status, ctx.request().path(),
                         t.getCause() != null ? t.getCause() : t);
                yield problem(status, w.getMessage(), ctx, List.of());
            }
            default -> {
                log.error("Unexpected exception on {}", ctx.request().path(), t);
                yield problem(INTERNAL_SERVER_ERROR, "Internal Server Error", ctx, List.of());
            }
        };
    }

    private static RestResponse<ProblemDetails> problem(
            StatusType status, String detail, RoutingContext ctx, List<ViolationError> errors) {
        return RestResponse.status(status, new ProblemDetails(
            URI.create("about:blank"),                 // type — point at a docs page when one exists
            status.getReasonPhrase(),                  // title
            status.getStatusCode(),                    // status
            detail,                                    // detail
            URI.create(ctx.request().path()),          // instance
            Span.current().getSpanContext().getTraceId(),
            errors));
    }
}
```

**Body shape — RFC 9457 Problem Details**, per `ctn-project-conventions.md` §3.
This is the only error body the service emits. Either enable Quarkus's built-in
RFC 9457 support or define an immutable record:

```java
@JsonInclude(NON_EMPTY)
public record ProblemDetails(
    URI type, String title, int status, String detail, URI instance,
    String traceId,                       // extension member — OTel correlation
    List<ViolationError> errors) {}       // extension member — per-field detail
```

- Include the OpenTelemetry `traceId` so a caller's failure report maps to a
  server-side trace.
- Log at the mapper, once, at the right level: `error` for unexpected/5xx,
  `warn`/`debug` for mapped 4xx. Don't double-log in the resource.

## §3 Domain exceptions, mapped — not try/catch in every method

Services throw **domain** exceptions named for the problem, never HTTP types.
Model them as a small **unchecked** hierarchy:

```java
public class ParticipantException extends RuntimeException { … }              // base
public class ParticipantNotFoundException extends ParticipantException { … }  // → 404
public class ParticipantAccessDeniedException extends ParticipantException { … } // → 403
```

> Prefer **unchecked** domain exceptions (`extends RuntimeException`). Checked
> exceptions force noise up the call chain; with a central mapper there is no
> reason to make callers declare or catch them.

Map each domain type to its HTTP status **in the central mapper**, not by
sprinkling try/catch through every resource method:

```java
// In GlobalExceptionMapper — one place, exhaustive
@ServerExceptionMapper
public RestResponse<ProblemDetails> onDomain(ParticipantException e, RoutingContext ctx) {
    var status = switch (e) {
        case ParticipantNotFoundException ignored -> NOT_FOUND;
        case ParticipantAccessDeniedException ignored -> FORBIDDEN;
        default -> CONFLICT;                       // generic ParticipantException → 409
    };
    return problem(status, e.getMessage(), ctx, List.of());
}
```

The status mapping lives once (DRY, SKILL rule 3) instead of being repeated as a
`try/catch` ladder across every endpoint. Resource methods stay clean (§1) and the
mapping is exhaustive and testable. Use try/catch in a resource **only** when one
endpoint needs a different status for the same exception than the global rule.

## §4 Custom `WebApplicationException` subtypes (fill the 409 gap)

JAX-RS ships `NotFoundException` (404), `ForbiddenException` (403),
`BadRequestException` (400), `NotAllowedException` (405) — but **no 409**. Define
one when you need to throw an HTTP-coded conflict directly from a resource where
no domain exception fits:

```java
public class ConflictException extends ClientErrorException {
    public ConflictException(String message)              { super(message, CONFLICT); }
    public ConflictException(String message, Throwable t) { super(message, CONFLICT, t); }
}
```

Keep it minimal — two constructors. Add a `Response`-taking constructor only if a
caller actually needs to attach a body (the central mapper usually makes that
unnecessary). Prefer a **domain** exception (§3) when the service layer is the
source; reserve these for the resource layer.

## §5 Bean Validation: groups, custom constraints, structured violations

### Groups — one model, per-operation rules

Validate the same DTO differently per operation via Bean Validation groups
extending `Default`:

```java
public interface OnCreate extends Default {}   // create-only constraints
public interface OnUpdate extends Default {}   // update-only constraints
```

```java
@POST
public Response create(@Valid @ConvertGroup(to = OnCreate.class) ParticipantData body) { … }
@PUT @Path("{id}")
public Response update(@PathParam("id") String id,
                       @Valid @ConvertGroup(to = OnUpdate.class) ParticipantData body) { … }
```

Constraints carrying `groups = OnCreate.class` fire only on create; plain
constraints (in `Default`, which the group extends) fire on both. Avoids a second
DTO per operation.

### Custom constraints — annotation + validator pair

For domain rules Bean Validation can't express (E.164 phone, ISO-2 country,
postal code), write a constraint annotation + `ConstraintValidator`:

```java
@Documented
@Constraint(validatedBy = PhoneNumberValidator.class)
@Target({ FIELD, PARAMETER })
@Retention(RUNTIME)
public @interface PhoneNumberE164 {
    String message() default ViolationMessages.PHONE_NUMBER_INVALID; // i18n key, see below
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
    String fallbackRegion() default "NL";          // validator parameter
}

public class PhoneNumberValidator implements ConstraintValidator<PhoneNumberE164, String> {
    private String region;
    @Override public void initialize(PhoneNumberE164 a) { this.region = a.fallbackRegion(); }
    @Override public boolean isValid(String value, ConstraintValidatorContext ctx) {
        if (value == null || value.isBlank()) return true;  // let @NotBlank own emptiness
        return value.startsWith("+") && PhoneUtil.toE164(value, region) != null;
    }
}
```

- **Null/blank is valid** in a custom validator — composability rule. Let
  `@NotNull`/`@NotBlank` own presence; the format validator owns format only.
- The validator parameter (`fallbackRegion`) is read in `initialize`.

### Structured, machine-readable violations

The mapper (§2) turns each `ConstraintViolation` into a flat record so callers can
bind errors to fields without parsing prose:

```java
public record ViolationError(String field, String message, String key) {}

private static ViolationError toError(ConstraintViolation<?> v) {
    return new ViolationError(
        simplifyPath(v.getPropertyPath()),                 // "contact.email", not "update.arg0.contact.email"
        v.getMessage(),                                    // localized text
        ViolationMessages.extractKey(v.getMessageTemplate())); // "violation.email.invalid" — stable i18n key
}
```

- **`key`** is the message *template* with `{}` stripped — a stable identifier the
  frontend keys off for its own translation, independent of server locale.
  Centralize templates as constants (a `ViolationMessages` holder) so the key set
  is discoverable and typo-proof.
- **`simplifyPath`** trims Bean Validation's method-parameter prefix
  (`update.arg0.participantData.`) down to the caller-meaningful field path. Walk
  `Path.Node`s, keep only `ElementKind.PROPERTY` names, join with `.`.
- Sort violations deterministically (by field, then message) so responses and
  tests are stable.

## §6 Adopt vs. avoid

| Adopt | Avoid |
|---|---|
| Centralized `@ServerExceptionMapper`, incl. explicit `ConstraintViolationException` method | Reactive `Uni` returns and `.onFailure().transform()` ladders |
| Unchecked domain exception hierarchy, mapped centrally to status | Per-method try/catch ladders repeating the same status mapping |
| `ConflictException` for the missing 409 — two constructors | Multi-constructor + `validate(response, status)` ceremony |
| Validation groups + custom constraint/validator pairs | A second DTO per operation |
| `ViolationError(field, message, key)` + i18n key extraction + path simplification | Raw `ConstraintViolation` prose with framework-style property paths |
| **RFC 9457 ProblemDetails** as the only error body (CTN §3), incl. OTel `traceId` | Any bespoke error-body shape |

When unsure, the test is SKILL rule 5 (*fail fast*) + ETC: does the pattern make
failure **explicit, debuggable, and uniform for callers**?
