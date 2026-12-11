# CTN M2M Public API — Extraction for Reimplementation

**Source**: `/Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN/` (Poort8.Dataspace.CTN — the existing CTN Association
Registry; .NET 9 + FastEndpoints)
**Extracted on**: 2026-05-28
**Scope**: Only the M2M REST API surface (`/api/*`, Bearer JWT). BFF endpoints (cookie/OIDC, `/bff/*`), Blazor Admin
Portal, and SPA portal are explicitly excluded.

## BDI terminology mapping

CTN was built before the current BDI canonical names landed. Map as follows when reimplementing in CNCL-BDI:

| CTN term (code)                                                                                            | BDI canonical (see `GLOSSARY.md`)                                                                          |
|------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| **OrganizationRegistry** / `/api/organization-registry`                                                    | **AssociationRegister (ASR)** — participant/member directory                                              |
| **AuthorizationRegistry** / `/api/authorization-registry-organizations`, `/api/resources`, `/api/policies` | Authorization model (closer to **OrchestrationRegister** for policies, but distinct — see Open Questions) |
| **Organization**                                                                                           | **Member** (BDI). Avoid "Participant" — discouraged.                                                      |
| **Adherence**                                                                                              | Membership status held by the ASR                                                                         |
| **MembershipProof (BVAD)**                                                                                 | _Not currently issued by CTN M2M API_ — see gap analysis below                                            |
| **iSHARE flows**                                                                                           | Pre-DIAC trust protocol. Useful as reference for DIAC implementation.                                     |

The CTN M2M API is essentially: (a) an Association onboarding service, (b) a registry CRUD for organizations +
employees, (c) a Resource/Policy management surface with `Enforce`-style PDP, (d) optional iSHARE delegation.

## Gaps vs. BDI architecture (for reimplementation planning)

1. **No MembershipProof (BVAD) issuance endpoint.** CTN does not issue the BDI MembershipProof — that becomes a new
   endpoint on the new ASR (likely a Keycloak SPI-backed token issuance flow, possibly via Token Exchange / RFC 8693).
2. **No ChainContextProof (BVOD)** — that belongs in the OrchestrationRegister, not the ASR. Out of scope here.
3. **No Trustlist publication endpoint.** CTN serves organizations + certificates via the OR API but does not produce
   the cryptographically-signed Trustlist artefact BDI federation requires.
4. **No cross-ASR query endpoint** (ASRF44/45 from BDI). Reimplementation will likely add this.
5. **Onboarding is country-specific (NL/BE/DE business registers).** Keep this for CTN; abstract behind an SPI for the
   BDI Core layer.

---

## 1. Authentication Model Summary

### JWT Configuration

- **Issuer**: Configured per identity provider (Auth0 or Keycloak). For BDI reimplementation: Keycloak v26 only.
- **Audience**: `CTN-Dataspace-CoreManager` (Auth0) or realm-specific (Keycloak).
- **Name claim**: `organizationId` (Auth0) / `preferred_username` (Keycloak).

### Auth Schemes

1. **Bearer** (`AuthConstants.Auth0BearerScheme = "Bearer"`): standard JWT-bearer, OAuth2 client-credentials flow.
2. **Ishare.Bearer** (`AuthConstants.IshareBearerScheme`): cookie-backed scheme created by the
   `/api/ishare/connect/token` endpoint after client-assertion validation. Not a stateless JWT — relies on `SignIn()`
   cookie state.

### Scopes & policies (from `Poort8.Dataspace.API/AuthConstants.cs`)

| Scope      | Role    | Delegated variant    | Purpose                       |
|------------|---------|----------------------|-------------------------------|
| `read:or`  | ReadOR  | `read:or:delegated`  | Read Organization Registry    |
| `write:or` | WriteOR | `write:or:delegated` | Modify Organization Registry  |
| `read:ar`  | ReadAR  | `read:ar:delegated`  | Read Authorization Registry   |
| `write:ar` | WriteAR | `write:ar:delegated` | Modify Authorization Registry |

Composite role bundles also exist: `ReadORAR`, `WriteORAR`, `ReadORARDelegated`, `WriteORARDelegated`.

ASP.NET authorization policies:

- **ReadORPolicy** — requires `read:or` or `read:or:delegated`, scheme: Bearer
- **WriteORPolicy** — requires `write:or` or `write:or:delegated`, scheme: Bearer
- **ReadARPolicy** — requires `read:ar` or `read:ar:delegated`, schemes: Bearer + Ishare.Bearer
- **WriteARPolicy** — requires `write:ar` or `write:ar:delegated`, schemes: Bearer + Ishare.Bearer

### Ownership-check pattern

```csharp
public static bool HasScopeWithOwnershipCheck(this ClaimsPrincipal user, string baseScope, string? id) =>
    user.HasScope(baseScope) && !user.HasDelegatedScope(baseScope) && !user.IsOwner(id);
```

**Reading**: non-delegated callers are *forbidden* from acting on rows whose identifier matches their own organization (
`User.Identity.Name`). Delegated callers bypass the check. Used in: OR Create/GetAll/GetById, Policy
Create/Update/Delete, AR org listing.

This is enforced per-endpoint, not in middleware. Replicate the pattern explicitly.

---

## 2. Rate Limiting Policies (`Poort8.Dataspace.API/RateLimitingPolicies.cs`)

| Policy           | Limit                           | Window                                 | Partition key | Notes                          |
|------------------|---------------------------------|----------------------------------------|---------------|--------------------------------|
| `onboarding`     | 10 req                          | 60 s                                   | IP / user id  | Stricter — anonymous endpoints |
| `bff-search`     | 30 req                          | 60 s                                   | IP / user id  | BFF only — not in scope here   |
| Global (unnamed) | `RateLimitingRequests` (config) | `RateLimitingPeriodInSeconds` (config) | IP / user id  | Default for the rest           |

Returns HTTP 429 with `Retry-After` header on rejection. Onboarding endpoints also set `Retry-After` manually — watch
for double-write.

---

## 3. M2M Endpoints

### Onboarding

#### POST /api/onboarding — Start

- Auth: **Anonymous**, rate limit: `onboarding`
- Content type: `multipart/form-data`
- Request body:
    - `organizationName` (string, required)
    - `businessRegisterNumber` (string, required) — KvK/KBO/GLEIF number
    - `countryCode` (string, required) — ISO 3166-1 alpha-2 (NL/BE/DE supported)
    - `email`, `phoneNumber`, `firstName`, `lastName` (string, required)
    - `conditionsOfUseAcceptance` (bool, required)
    - `acceptNameMismatch` (bool, default false)
    - `businessRegisterExtract` (file, optional, PDF) — required for DE
    - `registrationCourt` (string, optional) — German court code; required when country=DE
    - `vat` (string, optional)
- Responses: 200/201 → `OrganizationRegistrationResponse` (status + nested info objects + `fieldErrors` map);
  400/409/429.
- Purpose: self-service Member onboarding; validates business register, creates org row, fires password-setup email via
  Keycloak admin API.
- Deps: `IOrganizationProvisioningService`, `IInputValidationService`, KvK/KBO/GLEIF/VIES adapters,
  `IKeycloakAdminService`.
- Source: `Poort8.Dataspace.API/Onboarding/Start/Endpoint.cs`

#### POST /api/onboarding/resend-email — ResendEmail

- Auth: **Anonymous**, rate limit: `onboarding`
- Body: `{ email: string }`
- Response: status `email_sent | error`, optional `resendAvailableAt`, `retryAfter`.
- Source: `Poort8.Dataspace.API/Onboarding/ResendEmail/Endpoint.cs`

---

### OROrganizations (Organization Registry — directory of Members)

> Routes are generated from `Endpoint.Name` via `Name.Replace(' ', '-').ToLower()` — verified in
`OROrganizations/CreateOrganization/Endpoint.cs:24`. Name="Organization Registry" → `/api/organization-registry`.

#### POST /api/organization-registry — Create

- Auth: Bearer, policy: **WriteORPolicy**
- Body: `OrganizationDto` (full nested shape — see DTO section)
- Ownership check: non-delegated `write:or` callers cannot create org with their own identifier (403)
- Responses: 201 → `OrganizationDto`; 409 (identifier collision).
- Source: `OROrganizations/CreateOrganization/Endpoint.cs`

#### GET /api/organization-registry — GetAll

- Auth: Bearer, policy: **ReadORPolicy**
- Query: `name?`, `adherenceStatus?`, `propertyKey?`, `propertyValue?` (propertyValue requires propertyKey)
- Response: 200 → `OrganizationDto[]`
- Filtering: non-delegated callers see only orgs they don't own (note: ownership filter *excludes* owner rows — see
  ownership-check pattern)
- Source: `OROrganizations/GetAllOrganizations/Endpoint.cs`

#### GET /api/organization-registry/{id} — GetById

- Auth: Bearer, policy: **ReadORPolicy**
- Response: 200 → `OrganizationDto`; 404; 403 (owner with non-delegated scope)
- Source: `OROrganizations/GetOrganizationById/Endpoint.cs`

---

### AROrganizations (Authorization Registry view of orgs + their employees)

> Name="Authorization Registry Organizations" → `/api/authorization-registry-organizations`.

#### GET /api/authorization-registry-organizations — GetAll

- Auth: Bearer | Ishare.Bearer, policy: **ReadARPolicy**
- Query: `useCase?`, `name?`, `propertyKey?`, `propertyValue?`
- Response: 200 → `AROrganizationDto[]`
- Filtering: non-delegated callers see only orgs they own (note: inverse of OR — see ownership-check pattern)
- Source: `AROrganizations/GetAllOrganizations/Endpoint.cs`

#### GET /api/authorization-registry-organizations/{id} — GetById

- Auth: Bearer | Ishare.Bearer, policy: **ReadARPolicy**
- Response: 200 → `AROrganizationDto`; 404; 403
- Source: `AROrganizations/GetOrganizationById/Endpoint.cs`

---

### Employees

#### POST /api/authorization-registry-organizations/{organizationId}/employees — Add

- Auth: Bearer | Ishare.Bearer, policy: **WriteARPolicy**
- Body: `EmployeeRequestDto`
- Response: 201 → `EmployeeResponseDto`; 404 (org); 409 (employee id collision); 400 (email domain not approved —
  `EnforcerException.EmailDomainNotApproved`)
- Source: `Employees/AddNewEmployeeToOrganization/Endpoint.cs`

(CTN only exposes employee *add*; update/delete are BFF-only — out of scope here.)

---

### Resources

All Bearer | Ishare.Bearer.

| Verb   | Route                                                          | Policy  | Body          | Notes                                  |
|--------|----------------------------------------------------------------|---------|---------------|----------------------------------------|
| POST   | `/api/resources`                                               | WriteAR | `ResourceDto` | 409 on id collision                    |
| GET    | `/api/resources`                                               | ReadAR  | —             | `?useCase=` filter                     |
| GET    | `/api/resources/{id}`                                          | ReadAR  | —             | 404                                    |
| PUT    | `/api/resources`                                               | WriteAR | `ResourceDto` | `resourceId` in body identifies target |
| DELETE | `/api/resources/{id}`                                          | WriteAR | —             | 204                                    |
| POST   | `/api/resourcegroups/{resourceGroupId}/resources`              | WriteAR | `ResourceDto` | Create+link in one call                |
| PUT    | `/api/resourcegroups/{resourceGroupId}/resources/{resourceId}` | WriteAR | —             | Link existing                          |
| DELETE | `/api/resourcegroups/{resourceGroupId}/resources/{resourceId}` | WriteAR | —             | Unlink (resource not deleted)          |

Source folder: `Poort8.Dataspace.API/Resources/`.

---

### ResourceGroups

All Bearer | Ishare.Bearer.

| Verb   | Route                      | Policy  | Body                            |
|--------|----------------------------|---------|---------------------------------|
| POST   | `/api/resourcegroups`      | WriteAR | `ResourceGroupDto`              |
| GET    | `/api/resourcegroups`      | ReadAR  | — (`?useCase=`)                 |
| GET    | `/api/resourcegroups/{id}` | ReadAR  | —                               |
| PUT    | `/api/resourcegroups`      | WriteAR | `ResourceGroupUpdateRequestDto` |
| DELETE | `/api/resourcegroups/{id}` | WriteAR | —                               |

Source folder: `Poort8.Dataspace.API/ResourceGroups/`.

---

### Policies

All Bearer | Ishare.Bearer.

| Verb   | Route                | Policy  | Body                            |
|--------|----------------------|---------|---------------------------------|
| POST   | `/api/policies`      | WriteAR | `PolicyCreateRequestDto`        |
| GET    | `/api/policies`      | ReadAR  | — (many filter params, see DTO) |
| GET    | `/api/policies/{id}` | ReadAR  | —                               |
| PUT    | `/api/policies`      | WriteAR | `PolicyUpdateRequestDto`        |
| DELETE | `/api/policies/{id}` | WriteAR | —                               |

GetAll query params (all optional): `useCase`, `issuerId`, `subjectId`, `serviceProvider`, `resourceId`, `type`,
`action`, `attribute`, `propertyKey`, `propertyValue`.

Ownership: non-delegated callers cannot create/update/delete policies where `issuerId == self`. GetAll/GetById restrict
non-delegated visibility to policies the caller is issuer, subject, or service-provider for.

Source folder: `Poort8.Dataspace.API/Policies/`.

---

### Authorization (PDP — Policy Decision Point)

#### GET /api/authorization/enforce — yes/no decision

- Auth: **Anonymous**
- Query: `subject`, `resource`, `action` (all required), `useCase?` (default `"default"`)
- Response: `{ allowed: bool }`
- Source: `Authorization/Enforce/Endpoint.cs`

#### GET /api/authorization/explained-enforce — decision + matching policies

- Auth: **Anonymous**
- Query: `subject`, `resource`, `action` (required), plus iSHARE-extended: `useCase?`, `issuer?` (default `*`),
  `serviceProvider?` (`*`), `type?` (`*`), `attribute?` (`*`), `context?` (`""`)
- Response: `{ allowed: bool, explainPolicies: PolicyResponseDto[] }`
- Polymorphic — three authorization models selected via `useCase`:
    1. `default` — `(subject, resource, action)`
    2. `ishare` — 7-tuple `(issuer, subject, serviceProvider, action, resource, type, attribute)`
    3. `isharerules` — 7-tuple + `context` (rule-based)
- Source: `Authorization/ExplainedEnforce/Endpoint.cs`

#### POST /api/authorization/unsigned-delegation — unsigned delegation evidence

- Auth: Bearer | Ishare.Bearer
- Body: `DelegationMask` (type from `Poort8.Ishare.Core.Models`) — contains a `DelegationRequest` with `policyIssuer`,
  `target.accessSubject`,
  `policySets[].policies[].target.{environment.serviceProviders,actions,resource.{identifiers,type,attributes}}`
- Response: `DelegationEvidence` (iSHARE-format JSON) — `notBefore`, `notOnOrAfter`, `policyIssuer`, `accessSubject`,
  `policySets[]`, `obligations[]`
- Source: `Authorization/UnsignedDelegation/Endpoint.cs`

---

### iSHARE (conditional — gated by `IshareEnabled` config flag)

Filter in `Poort8.Dataspace.API/EndpointsConfiguration.cs:18` excludes routes under `/api/ishare/` when the flag is
off → they 404.

#### POST /api/ishare/connect/token — OAuth2 token endpoint

- Auth: **Anonymous**
- Content type: `application/x-www-form-urlencoded`
- Form: `grant_type=client_credentials`, `scope`, `client_id` (EORI),
  `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`, `client_assertion` (signed JWT with
  client cert)
- Response: 302 + `Ishare.Bearer` cookie (claims: `name=client_id`, `scope` from config `IshareTokenRoles`)
- **`ResponseModificationMiddleware`** rewrites the response body into standard OAuth2 token JSON (`access_token`,
  `token_type`, `expires_in`). Middleware ordering is load-bearing — must run *after* FastEndpoints but *before*
  serialization.
- Source: `Ishare/ConnectToken/Endpoint.cs` + `ResponseModificationMiddleware.cs`

#### POST /api/ishare/delegation — signed delegation evidence

- Auth: **Ishare.Bearer** (requires prior `connect/token` call)
- Body: `DelegationMask` (same as `/unsigned-delegation`)
- Response: `{ delegationToken: string }` — JWT signed with dataspace private key; claims include `delegationEvidence` (
  JSON-typed claim) and `policyId`
- Source: `Ishare/Delegation/Endpoint.cs`

---

### Context (RDF/JSON-LD context documents)

#### GET /api/v1/context/{id}

- Auth: **Anonymous**
- Path: `id` ∈ {`dsgo`, `dvu`, `dcl`} — case-insensitive
- Response: 200 → JSON-LD document; 404 otherwise
- Static hardcoded mappings in `Context/GetContext/Context.cs`
- Source: `Context/GetContext/Endpoint.cs`

---

## 4. DTO Inventory

> All records live in `Poort8.Dataspace.API.DTO/`. Property nullability per the C# source.

### Organization Registry

```csharp
record OrganizationDto(
    string Identifier,                                          // EORI / KvK / KBO / DE court id
    string Name,
    AdherenceDto Adherence,
    AdditionalDetailsDto AdditionalDetails,
    ICollection<AgreementDto> Agreements,
    ICollection<AuthorizationRegistryDto> AuthorizationRegistries,
    ICollection<CertificateDto> Certificates,
    ICollection<OrganizationRoleDto> Roles,
    ICollection<OrganizationPropertyDto> Properties,
    ICollection<ServiceDto> Services);

record AdherenceDto(string Status, DateOnly ValidFrom, DateOnly ValidUntil);

record AdditionalDetailsDto(
    string? Description, string? WebsiteUrl, string? CapabilitiesUrl,
    string? LogoUrl, AddressDto? Address,
    string? CompanyEmail, string? CompanyPhone, string? Tags,
    bool? PubliclyPublishable,
    ICollection<string> CountriesOfOperation,
    ICollection<string> Sectors);

record AddressDto(
    string Street, int HouseNumber, string PostalCode, string City, string Country,
    string? HouseLetter, string? HouseNumberAddition, string? AddressAddition);

record AgreementDto(
    string AgreementId, string Type, string Title, string Status,
    DateOnly DateOfSigning, DateOnly DateOfExpiry,
    string Framework,
    byte[] ContractFile,                  // binary PDF — beware memory
    string HashOfSignedContract,          // SHA-256
    bool? CompliancyVerified,
    string? DataspaceId);

record AuthorizationRegistryDto(
    string AuthorizationRegistryId,
    string AuthorizationRegistryOrganizationId,
    string AuthorizationRegistryUrl,
    string? DataspaceId);

record CertificateDto(
    string CertificateId,
    byte[] CertificateFile,               // X.509 DER or PEM
    DateOnly EnabledFrom);

record OrganizationRoleDto(
    string RoleId, string Role,
    DateOnly StartDate, DateOnly EndDate,
    string LoA,                           // Level of Assurance, e.g. "3"
    bool LegalAdherence, bool CompliancyVerified);

record ServiceDto(
    string ServiceId, string Name,
    string? Description, string? Url, string? LogoUrl, string? Color);

record OrganizationPropertyDto(string Key, string Value, bool IsIdentifier);
```

### Authorization Registry (AR — namespaced separately; same names, different types)

```csharp
namespace Poort8.Dataspace.API.DTO.AROrganizations;

record OrganizationDto(
    string Identifier, string UseCase, string Name, string Url,
    string Representative, string InvoicingContact,
    ICollection<EmployeeResponseDto> Employees,
    ICollection<OrganizationPropertyDto> Properties);

record EmployeeRequestDto(
    string EmployeeId, string UseCase,
    string GivenName, string FamilyName,
    string Telephone, string Email,
    ICollection<EmployeePropertyDto>? Properties);

record EmployeeResponseDto(
    string EmployeeId, string UseCase,
    string GivenName, string FamilyName,
    string Telephone, string Email,
    ICollection<EmployeePropertyDto> Properties);

record EmployeePropertyDto(string Key, string Value, bool IsIdentifier);
record OrganizationPropertyDto(string Key, string Value, bool IsIdentifier);
```

### Resources

```csharp
record ResourceDto(
    string ResourceId, string UseCase,
    string Name, string Description,
    ICollection<ResourcePropertyDto>? Properties);

record ResourcePropertyDto(string Key, string Value, bool IsIdentifier);
```

### ResourceGroups

```csharp
record ResourceGroupDto(
    string ResourceGroupId, string UseCase,
    string Name, string Description,
    string? Provider, string? Url,
    ICollection<ResourceDto>? Resources,
    ICollection<ResourceGroupPropertyDto>? Properties);

record ResourceGroupUpdateRequestDto(
    string ResourceGroupId, string UseCase,
    string Name, string Description,
    string? Provider, string? Url,
    ICollection<ResourceGroupPropertyDto>? Properties);   // no Resources here

record ResourceGroupPropertyDto(string Key, string Value, bool IsIdentifier);
```

### Policies

```csharp
record PolicyCreateRequestDto(
    string? UseCase,                      // default "default"
    long? IssuedAt,                       // Unix seconds; default now
    long? NotBefore,                      // Unix seconds; default now
    long? Expiration,                     // Unix seconds; default now+1y
    string? IssuerId,                     // default = caller's org id
    string SubjectId,                     // required
    string? ServiceProvider,
    string Action,                        // required
    string ResourceId,                    // required
    string? Type,
    string? Attribute,
    string? License,
    string? Rules,                        // JSON or DSL
    ICollection<PolicyPropertyDto>? Properties);

record PolicyResponseDto(
    string PolicyId,                      // generated server-side
    string UseCase,
    long IssuedAt, long NotBefore, long Expiration,
    string IssuerId, string SubjectId, string? ServiceProvider,
    string Action, string ResourceId,
    string? Type, string? Attribute, string? License, string? Rules,
    ICollection<PolicyPropertyDto> Properties);

record PolicyUpdateRequestDto(
    string PolicyId,                      // required — target id
    string UseCase,
    long IssuedAt, long NotBefore, long Expiration,
    string IssuerId, string SubjectId, string? ServiceProvider,
    string Action, string ResourceId,
    string? Type, string? Attribute, string? License, string? Rules,
    ICollection<PolicyPropertyDto>? Properties);

record PolicyPropertyDto(string Key, string Value, bool IsIdentifier);
```

### Onboarding

```csharp
// POST /api/onboarding — multipart
record Request(
    string OrganizationName, string BusinessRegisterNumber,
    string CountryCode, string Email, string PhoneNumber,
    string FirstName, string LastName,
    bool ConditionsOfUseAcceptance,
    bool AcceptNameMismatch = false,
    IFormFile? BusinessRegisterExtract = null,
    string? RegistrationCourt = null,
    string? Vat = null);

record Response(
    string Status,                        // "email_sent" | "name_mismatch" | "error"
    BusinessRegisterInfo? BusinessRegister,
    EmailInfo? Email,
    ErrorInfo? Error,
    RecoveryInfo? Recovery,
    int? RetryAfter,
    Dictionary<string, string>? FieldErrors);

record BusinessRegisterInfo(string BusinessRegisterNumber, string OfficialName, string? ProvidedName);
record EmailInfo(string SentTo);
record ErrorInfo(string Code, string Title, string Message);
record RecoveryInfo(string? ContactEmail);

// POST /api/onboarding/resend-email
record ResendRequest(string Email);
record ResendResponse(string Status, EmailInfo? Email, DateTime? ResendAvailableAt, ErrorInfo? Error, int? RetryAfter);
```

---

## 5. iSHARE specifics (for reference / DIAC inspiration)

- **Feature flag**: `dataspaceOptions.IshareEnabled` — when false, all `/api/ishare/*` routes 404.
- **`ConnectToken`** — accepts client-signed JWT assertions (RFC 7521 client_assertion); on success, issues a
  cookie-bound `Ishare.Bearer` scheme via `SignIn()`. Response body is rewritten to standard OAuth2 token JSON via
  `ResponseModificationMiddleware`. **Not a stateless JWT bearer flow** — replicating requires preserving the
  cookie/signed-in mechanic.
- **Scope mapping**: `IshareTokenRoles` config, format `"EORI:Role|EORI:Role|..."`. Reimplementation should externalize
  this to Keycloak roles.
- **Delegation evidence**: iSHARE-standard structure: `notBefore`, `notOnOrAfter`, `policyIssuer`, `accessSubject`,
  `policySets[]`, `obligations[]`.
- **Signed delegation**: signed JWT with `delegationEvidence` and `policyId` claims; `delegationEvidence` is a
  JSON-typed claim (`JsonClaimValueTypes.Json`) — JWT libraries must preserve nested-object claim structure.
- **`DelegationMask` / `DelegationRequest`** types are from external lib `Poort8.Ishare.Core.Models` — port or replace.

---

## 6. Domain glossary (inferred from DTOs + endpoints)

- **Organization (CTN OR)** — a participant identified by EORI / business register number. Carries adherence, roles,
  certificates, services, agreements. Maps to **BDI Member**.
- **Adherence** — membership status (active/suspended) with valid-from / valid-until.
- **Employee (CTN AR)** — human within an organization (given/family name, telephone, email). Email domain validated
  against an allow-list at create time.
- **Resource** — addressable data asset or API; tagged with `useCase`, owns `Properties`.
- **ResourceGroup** — collection of resources sharing provider/url metadata.
- **Policy** — `(issuer, subject, serviceProvider?, action, resource, type?, attribute?, license?, rules?)` with
  Unix-second timestamps `(issuedAt, notBefore, expiration)`. Evaluated by Enforce / ExplainedEnforce.
- **Agreement** — signed framework participation document with binary contract file + SHA-256 hash.
- **Service** — branded data-provider endpoint (name, description, URL, logo, color).
- **UseCase** — first-class tenancy/context discriminator on Resource, ResourceGroup, Policy, AR Organization. Default
  value: `"default"`. Filterable on all `GetAll` endpoints.

---

## 7. Source documentation references in CTN repo

Worth a read before reimplementing — describe access model and validations:

- `docs/ctn/requesting-api-access.md`
- `docs/ctn/validating-api-tokens.md`
- `docs/ctn/validations.md`
- `docs/ctn/README.md`
- `docs/noodlebar/README.md`

Internal architecture:

- `docs-internal/ctn/` (full architecture, data model, Keycloak integration)

---

## 8. Open questions / gotchas for reimplementation

### Architecture

1. **Ownership check** is per-endpoint (`HasScopeWithOwnershipCheck`), not middleware. Easy to forget — write a test per
   endpoint.
2. **Delegated vs non-delegated scope semantics differ between OR and AR**: OR GetAll hides owned rows from
   non-delegated callers; AR GetAll shows *only* owned rows. Verify which behavior is intended in CNCL-BDI.
3. **FastEndpoints filter** in `EndpointsConfiguration.ConfigureFilters` conditionally excludes (a) iSHARE endpoints
   when flag off, (b) any endpoint type listed in `excludeEndpoints`. Onboarding endpoints are also conditionally
   excluded if Keycloak is not the IdP (they need `IKeycloakAdminService`).
4. **iSHARE response middleware order** is load-bearing — must run after FastEndpoints, before final serialization.
5. **`Ishare.Bearer` is cookie-based**, not stateless JWT. Token-exchange (RFC 8693) flow in BDI Core makes this
   approach largely obsolete; replace rather than port.

### Routing

1. Most routes are generated from `Endpoint.Name` via `Name.Replace(' ', '-').ToLower()`. Examples:
    - `"Organization Registry"` → `/api/organization-registry`
    - `"Authorization Registry Organizations"` → `/api/authorization-registry-organizations`
    - `"Onboarding"` → `/api/onboarding`
2. Policy and Resource endpoints **don't** use the tag-based generator — they hardcode routes.
3. `Context` uses `/api/v1/context/{id}` — the only versioned path.

### Validation & error handling

1. **`RepositoryException` is string-prefix-matched** — `e.Message.StartsWith(RepositoryException.IdNotUnique)`.
   Fragile; consider strongly-typed exceptions in reimplementation.
2. `EnforcerException.EmailDomainNotApproved` comes from iSHARE Core (`Poort8.Ishare.Core`) — different exception family
   in a clean rewrite.
3. **`Retry-After` double-write risk**: rate limiter sets it; onboarding endpoints also set it manually.

### Data model

1. **`useCase` is everywhere** — Resource, ResourceGroup, Policy, AR Organization. Treat as tenancy axis from day 1.
   Default `"default"`.
2. **`IsIdentifier` on Property** flags searchable/indexed properties — used by filter query params (`propertyKey`/
   `propertyValue`).
3. **Policy timestamps are `long` Unix seconds**, not `DateTimeOffset`. Watch JSON/EF mapping.
4. **`AgreementDto.ContractFile`** and **`CertificateDto.CertificateFile`** are `byte[]` — large objects, no streaming.
   For BDI consider an attachment-id indirection (CTN already has Azure Blob; the M2M API doesn't yet use it for these
   fields).
5. **Delegation evidence is a nested JSON claim** inside a JWT — JWT library must support `JsonClaimValueTypes.Json`.

### Infrastructure

1. **Database migrations run on startup** (OR + AR contexts). Reimplementation must ensure DB reachable at boot or fail
   fast.
2. **External lookups are conditional** on Keycloak being enabled — KvK / KBO / GLEIF / VIES adapters wire up only in
   that branch.
3. **Forwarded headers `ForwardLimit=1`** — only the immediate proxy is trusted. Adjust per CNCL-BDI deployment
   topology.
4. **`/health` is unrate-limited** by explicit `DisableRateLimiting()`.

### Logging

- `GlobalRequestLogger` / `GlobalResponseLogger` are added to every endpoint via the FastEndpoints configurator. Be
  careful with PII (employee emails, organization properties).

---

## 9. Endpoint summary (the whole surface at a glance)

| #  | Area           | Operation          | Method + Route                                                              | Auth          | Scope/Policy | Rate limit |
|----|----------------|--------------------|-----------------------------------------------------------------------------|---------------|--------------|------------|
| 1  | Onboarding     | Start              | POST `/api/onboarding`                                                      | Anon          | —            | onboarding |
| 2  | Onboarding     | ResendEmail        | POST `/api/onboarding/resend-email`                                         | Anon          | —            | onboarding |
| 3  | OROrgs         | Create             | POST `/api/organization-registry`                                           | Bearer        | WriteOR      | Global     |
| 4  | OROrgs         | GetAll             | GET `/api/organization-registry`                                            | Bearer        | ReadOR       | Global     |
| 5  | OROrgs         | GetById            | GET `/api/organization-registry/{id}`                                       | Bearer        | ReadOR       | Global     |
| 6  | AROrgs         | GetAll             | GET `/api/authorization-registry-organizations`                             | Bearer/iSHARE | ReadAR       | Global     |
| 7  | AROrgs         | GetById            | GET `/api/authorization-registry-organizations/{id}`                        | Bearer/iSHARE | ReadAR       | Global     |
| 8  | Employees      | Add                | POST `/api/authorization-registry-organizations/{organizationId}/employees` | Bearer/iSHARE | WriteAR      | Global     |
| 9  | Resources      | Create             | POST `/api/resources`                                                       | Bearer/iSHARE | WriteAR      | Global     |
| 10 | Resources      | GetAll             | GET `/api/resources`                                                        | Bearer/iSHARE | ReadAR       | Global     |
| 11 | Resources      | GetById            | GET `/api/resources/{id}`                                                   | Bearer/iSHARE | ReadAR       | Global     |
| 12 | Resources      | Update             | PUT `/api/resources`                                                        | Bearer/iSHARE | WriteAR      | Global     |
| 13 | Resources      | Delete             | DELETE `/api/resources/{id}`                                                | Bearer/iSHARE | WriteAR      | Global     |
| 14 | Resources      | AddNewToGroup      | POST `/api/resourcegroups/{rgId}/resources`                                 | Bearer/iSHARE | WriteAR      | Global     |
| 15 | Resources      | AddExistingToGroup | PUT `/api/resourcegroups/{rgId}/resources/{rId}`                            | Bearer/iSHARE | WriteAR      | Global     |
| 16 | Resources      | RemoveFromGroup    | DELETE `/api/resourcegroups/{rgId}/resources/{rId}`                         | Bearer/iSHARE | WriteAR      | Global     |
| 17 | ResourceGroups | Create             | POST `/api/resourcegroups`                                                  | Bearer/iSHARE | WriteAR      | Global     |
| 18 | ResourceGroups | GetAll             | GET `/api/resourcegroups`                                                   | Bearer/iSHARE | ReadAR       | Global     |
| 19 | ResourceGroups | GetById            | GET `/api/resourcegroups/{id}`                                              | Bearer/iSHARE | ReadAR       | Global     |
| 20 | ResourceGroups | Update             | PUT `/api/resourcegroups`                                                   | Bearer/iSHARE | WriteAR      | Global     |
| 21 | ResourceGroups | Delete             | DELETE `/api/resourcegroups/{id}`                                           | Bearer/iSHARE | WriteAR      | Global     |
| 22 | Policies       | Create             | POST `/api/policies`                                                        | Bearer/iSHARE | WriteAR      | Global     |
| 23 | Policies       | GetAll             | GET `/api/policies`                                                         | Bearer/iSHARE | ReadAR       | Global     |
| 24 | Policies       | GetById            | GET `/api/policies/{id}`                                                    | Bearer/iSHARE | ReadAR       | Global     |
| 25 | Policies       | Update             | PUT `/api/policies`                                                         | Bearer/iSHARE | WriteAR      | Global     |
| 26 | Policies       | Delete             | DELETE `/api/policies/{id}`                                                 | Bearer/iSHARE | WriteAR      | Global     |
| 27 | Authorization  | Enforce            | GET `/api/authorization/enforce`                                            | Anon          | —            | Global     |
| 28 | Authorization  | ExplainedEnforce   | GET `/api/authorization/explained-enforce`                                  | Anon          | —            | Global     |
| 29 | Authorization  | UnsignedDelegation | POST `/api/authorization/unsigned-delegation`                               | Bearer/iSHARE | —            | Global     |
| 30 | iSHARE         | ConnectToken       | POST `/api/ishare/connect/token`                                            | Anon          | —            | Global     |
| 31 | iSHARE         | Delegation         | POST `/api/ishare/delegation`                                               | iSHARE        | —            | Global     |
| 32 | Context        | GetContext         | GET `/api/v1/context/{id}`                                                  | Anon          | —            | Global     |

**32 endpoints total.** iSHARE rows (and 8 cross-scheme endpoints whose policy lists both `Bearer` + `Ishare.Bearer`)
gated by `IshareEnabled` config flag.
