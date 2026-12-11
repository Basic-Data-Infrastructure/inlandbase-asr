---
sessionId: session-260825-124205-1xtm
---

# Requirements

### Overview & Goals
The goal is to refactor the error handling strategy to be decentralized and domain-driven, ensuring that domain modules do not depend on REST-layer concerns (like Jackson or JAX-RS) while still providing rich, RFC 9457-compliant error responses.

### Scope
- **In Scope**:
    - Refactoring `GlobalExceptionMapper` to a generic implementation.
    - Moving shared error models (`ViolationError`, `ProblemDetailProvider`) to a domain-safe package.
    - Introducing a `Failures` utility for standardized exception creation.
    - Migrating all domain exceptions to implement the new provider interface.
    - Architectural enforcement via ArchUnit.
- **Out of Scope**:
    - Changing the actual API response format (RFC 9457 stays).
    - Implementing i18n on the server (translation remains a client concern via keys).

### Functional Requirements
- Domain exceptions must carry their own HTTP status, URN type, and field-level violations.
- The REST layer must automatically serialize any exception implementing the provider interface into a `ProblemDetails` response.
- Business rules failing at the source (e.g., validation checks) must be thrown as typed exceptions carrying their specific violations.
- URNs must follow the `urn:asr:problem:<slug>` pattern.


# Technical Design

### Current Implementation
- `GlobalExceptionMapper` is a large central registry importing all domain exceptions.
- `ViolationError` and `ProblemDetails` are in the `error` package but carry REST-specific baggage (Jackson, Jakarta Validation).
- Domain exceptions like `EnrichmentIncompleteException` already carry violations but rely on the central mapper for URN and status mapping.

### Proposed Changes
#### 1. Generalization of Error Models
- **`org.bdinetwork.asr.error.ProblemDetailProvider`**: A new interface that defines the metadata for a problem response.
- **`org.bdinetwork.asr.error.ViolationError`**: A pure record `(field, message, key)` moved out of the REST context. Factory methods depending on `jakarta.validation` are moved to a `ConstraintViolationMapper` in the `rest` package.
- **`org.bdinetwork.asr.error.rest.ProblemDetails`**: A REST-specific DTO with Jackson annotations that wraps the provider data.

#### 2. Decentralized Mapping Logic
- `GlobalExceptionMapper` becomes a generic handler:
  ```java
  @ServerExceptionMapper
  public RestResponse<ProblemDetails> onProblem(ProblemDetailProvider e) {
      return RestResponse.status(e.getStatus(), ProblemDetails.from(e));
  }
  ```
- This removes the need for the mapper to know about specific domain modules.

#### 3. Exception Utility (`Failures`)
- A central utility in `org.bdinetwork.asr.error` to ensure consistency:
  - `Failures.urn(slug)` -> `urn:asr:problem:slug`
  - `Failures.conflict(message, slug)` -> new `ConflictProblemException`
  - `Failures.from(CheckResult)` -> `ViolationError`

#### 4. Typed Exceptions at Source
- Domain services will throw specific exceptions implementing `ProblemDetailProvider`.
- Example: `EnrichmentIncompleteException` will directly provide its 409 status and its specific URN.

### Architecture Diagram
```mermaid
graph TD
    Domain[Domain Module] -->|throws| DE[Domain Exception]
    DE -->|implements| PDP[ProblemDetailProvider]
    PDP -->|shared| VM[ViolationError]
    
    REST[REST Layer] -->|catches| GEM[GlobalExceptionMapper]
    GEM -->|maps generic| PDP
    GEM -->|serializes| PD[ProblemDetails DTO]
    
    PD -.->|RFC 9457| Client[API Client]
    
    subgraph "org.bdinetwork.asr.error"
        PDP
        VM
        Failures
    end
    
    subgraph "org.bdinetwork.asr.error.rest"
        GEM
        PD
    end
```

### Risks & Mitigations
- **Risk**: Missing implementation of the interface in a new exception leads to 500 errors.
- **Mitigation**: Add an ArchUnit rule that requires all classes in `*.exceptions` packages to implement `ProblemDetailProvider` (or be explicitly excluded).


# Testing

### Validation Approach
- **Unit Tests**: Verify that domain exceptions correctly implement `ProblemDetailProvider` and return expected URNs/statuses.
- **Integration Tests**: Verify that `GlobalExceptionMapper` correctly serializes domain exceptions into RFC 9457 responses.
- **Architecture Tests**: Verify ArchUnit rules for interface implementation and dependency boundaries.

### Key Scenarios
- Throw `DuplicateOnboardingRequestException` -> verify 409 response with URN `urn:asr:problem:duplicate-request`.
- Throw `EnrichmentIncompleteException` with violations -> verify 409 with `errors` array.
- Catch `ConstraintViolationException` -> verify it is wrapped and mapped to 400 with field errors.


# Delivery Steps

### ✓ Step 1: Refactor Shared Error Models and Provider Interface
Generalize the shared error models and define the provider interface.
- Move `ViolationError` to `org.bdinetwork.asr.error` and remove the `jakarta.validation` dependency (move factory to `rest` package).
- Define the `ProblemDetailProvider` interface in `org.bdinetwork.asr.error` to hold RFC 9457 metadata (type, title, status, detail, errors).
- Move Jackson annotations from `ProblemDetails` to a REST-layer DTO or use Mixins to keep the domain record pure.

### ✓ Step 2: Implement Exception and Violation Utilities (Failures)
Introduce a utility class for standardized exception and violation creation.
- Create `org.bdinetwork.asr.error.Failures` (or expand existing `org.bdinetwork.asr.common.Failures`) to provide static helpers for:
    - Constructing URNs (e.g., `urn:asr:problem:<slug>`).
    - Mapping `CheckResult` to `ViolationError`.
    - Creating common domain violations with translation keys.

### ✓ Step 3: Decentralize GlobalExceptionMapper and Implement Generic Mapping
Refactor the central mapper to handle exceptions generically via the provider interface.
- Update `GlobalExceptionMapper` to use a single `@ServerExceptionMapper` for `ProblemDetailProvider`.
- Remove all module-specific exception imports and mapping methods.
- Implement a `ConstraintViolationMapper` in the `rest` package to bridge Bean Validation to the generic provider.

### ✓ Step 4: Migrate Domain Exceptions to Decentralized Mapping
Migrate domain exceptions to the new decentralized model.
- Update business exceptions in `onboarding`, `participant`, `document`, etc., to implement `ProblemDetailProvider`.
- Use the `Failures` utility to ensure exceptions carry their violations and context directly from the source.
- Introduce base classes (e.g., `ConflictProblemException`) to simplify common status mappings.

### ✓ Step 5: Finalize Documentation and Architecture Enforcement
Ensure architectural integrity and update documentation.
- Add ArchUnit rules to `ArchitectureTest` ensuring all classes in `*.exceptions` implement `ProblemDetailProvider`.
- Update `TDR-0045` and `docs/ai/GLOSSARY.md` to reflect the generalized model and the new `Failures` utility.
