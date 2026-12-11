# ASR-conclusion-kickoff — API & modules extract

**Source**: `ASR-conclusion-kickoff.pdf` (Ramon de Noronha, intro meeting 2026-05-11). 18-page Dutch deck on lessons learned from three prototypes (DIL, Poort8, iSHARE onboarding portal) framed as an 11-step onboarding flow.
**Extracted on**: 2026-05-28. Original Dutch is preserved where critical; surrounding commentary in English.

This document captures only what the deck says about **the API surface and the module/component structure**. Process narrative, anecdotes, and lessons-learned commentary not directly bearing on those two are omitted (read the original deck for those).

---

## 1. API surface mentioned in the deck

The deck doesn't enumerate a full OpenAPI; it scatters endpoint references across the 11 onboarding steps. Pulled together:

| Step | Endpoint / API call | Auth | Purpose |
|---|---|---|---|
| 1 — Intake | `POST /applications` | **Anonymous** | First registration: KvK number, contactperson, intended role. ASR API validates syntax + duplicate-check. Creates `application` row with status `intake-submitted`. **No KvK lookup yet** (anti-scrape — verification waits for auth + document upload). |
| 2 — eHerkenning login | ASR API → IdP-mens (Keycloak) → broker → eHerkenning makelaar | OIDC redirect | Callback returns SAML response with `kvk` claim; ASR API validates `kvk` claim against `application.kvk` from step 1. **App-level validation, not in the IdP broker.** |
| 3 — Verification & enrichment | Enrichment orchestrator → queue → worker; **7 parallel register-service calls** | Internal | Per response: writes `enrichment_event` (timestamp, register, status, raw response). Normalises identifiers into `legal_entity_number`. Status = `complete` / `partial-needs-review` / `failed`. Registers: KvK, GLEIF, EORI, VIES, PEPPOL, KBO (BE), DE Handelsregister. |
| 3b — DE fallback | `DE Registry Service` call → fails → Member Portal fallback form `Upload Handelsregister-Auszug` | Per-country strategy behind one interface | Document lands in admin review queue with flag `de-handelsregister-fallback`. Admin manually validates, sets `assurance_level = MANUAL_HIGH`. |
| 4 — Admin review | Admin opens review-queue (apps in status `pending-review`) | Admin (Keycloak) | On approval: creates `legal_entity` record, copies identifiers, sets `application.status = approved`. Emits event `member.created` on internal notification bus. |
| 5 — Tier assignment | ASR API ↔ IdP-mens (Keycloak) | Admin | Admin assigns tier; ASR API attaches scopes to the tenant in IdP-mens. JWKS-validated tokens carry tenant + role claims; front-end gates features on those scopes. |
| 6 — Self-service identifiers/contacts/branding | Member-portal CRUD; ASR API live-checks against external register | Member Admin | On add: validates syntax + does live register check. On success: row in `legal_entity_number` with `verified_at`. Audit-log entry per mutation. **Soft-delete + audit-log everywhere — no DELETE FROM in production code.** |
| 7 — M2M credentials | Member Admin → ASR API → **Keycloak Admin API**: create service-account, assign scopes, issue secret | Member Admin | Secret returned to UI **once**; not stored on ASR side. Rotation: new secret visible, old remains valid for a 24h overlap window. |
| 8 — Publish endpoint | 4-step wizard | Member Admin | (1) Credentials — pick which M2M client may invoke it. (2) Publish — base URL, paths, OpenAPI-spec link, description. (3) Verify — **ASR API calls `/.well-known/asr-verify` on the endpoint with a nonce; endpoint must return a signed response.** (4) Discover — visible in discovery only after successful verify AND admin approval. |
| 9 — Discover & request access | Member User searches; results show open + restricted endpoints | Member User | For `restricted`: "Vraag toegang aan" → Member Admin of the providing org gets notified. On approval: `access_grant` record created; requester notified. **Federated variant: Token Exchange (RFC 8693) between ASR instances carrying member claims for audit.** |
| 10 — Operational | Health monitoring per registered endpoint (uptime graph); audit-log search; self-service secret rotation; **webhook subscriptions for lifecycle events** (e.g. `member.suspended`) | Member Admin / Admin | Audit-log: 90 days hot, 3 years cold. App-log and audit-log on **separate routes with separate retention**. |
| 11 — Lifecycle | `Suspend` → `status = SUSPENDED`, M2M tokens revoked, endpoints removed from discovery. `Restore` → `status = ACTIVE`, endpoints discoverable again, tokens must be re-requested. `Off-board` → `status = OFFBOARDED`, dependent rows `is_deleted=true`, tokens revoked. | Admin | **Off-board ≠ delete**: data + audit retained; batch-delete after compliance window. |

### Endpoints called out explicitly

- `POST /applications` — anonymous intake (step 1)
- `/.well-known/asr-verify` — endpoint-ownership proof, served by the **member's** endpoint, called by ASR API with a nonce (step 8)
- Keycloak Admin API — invoked by ASR API for service-account creation (step 7) and for tier→scope mapping (step 5)
- Token Exchange (RFC 8693) — between ASR instances in federation (step 9)

### Auth model

- **One IdP (Keycloak)** for both humans and machines. Federation to the member's IdP: Entra ID (large parties), eHerkenning (NL business), or local Keycloak account (parties without their own IdP).
- API middleware validates **one JWKS** — no dual-token logic.

---

## 2. Domain modules / entities

Inferred from the deck's references to records, tables, and status machines:

| Entity | Notes |
|---|---|
| **application** | Intake record. Statuses: `intake-submitted` → `pending-review` → `approved`. Holds `kvk`, contact, intended role until verified. |
| **legal_entity** | Created at admin approval (step 4). Identifiers copied from application. |
| **legal_entity_number** | Normalised identifier table with type lookup (KvK / GLEIF / EORI / VIES / PEPPOL / HRB / HRA…). Scales as identifier types grow. Holds `verified_at`. |
| **enrichment_event** | Per register-call log: timestamp, register, status, raw response. |
| **review_queue** | First-class concept — own table, own state machine. All status transitions flow through here. |
| **audit_log** | Separate from app-log. 90d hot, 3y cold. PII-aware retention. |
| **M2M client** | OAuth2 client-credentials. Owns scopes + rotatable secret. Secret stored only in Keycloak; ASR keeps no secret copy. |
| **endpoint** | Member-published endpoint. Has access model (`open` / `restricted` / `private`) — access is a property of the *endpoint*, not the org. Endpoint can have multiple access paths. Holds base URL, OpenAPI link, description. |
| **access_grant** | Per (requester, endpoint) authorisation record. Created on approval of an access request. |
| **tier** | Bundle of scopes/features (not a pricing label). Defined externally; mapped to scopes server-side; tokens carry claims; front-end gates on token. |
| **assurance_level** | Per-member confidence level. `MANUAL_HIGH` set when admin validates a DE Handelsregister-Auszug. |
| **notification bus** | Internal event stream (e.g. `member.created`, `member.suspended`). Drives welcome mail and webhook subscriptions. |

---

## 3. Module / service decomposition

The deck names these as distinct functional modules:

- **ASR API** — central REST service. API-first. All UIs (Member Portal + Admin Portal) talk via REST (OpenAPI). **No direct DB couplings from UI** (Blazor pattern from Poort8 explicitly rejected).
- **IdP-mens** — single Keycloak instance. Federates to Entra ID / eHerkenning / local accounts. Handles both human and machine identities.
- **Enrichment orchestrator** — queue + worker pattern. Dispatches register lookups; collects responses; writes `enrichment_event`s; normalises into `legal_entity_number`.
- **Register services** — 7 per-register implementations behind one interface: KvK (NL), KBO (BE), DE Handelsregister, GLEIF, EORI, VIES, PEPPOL.
- **Review queue** — admin-facing service over `application` rows in `pending-review`. Owns the state machine.
- **Notification bus** — internal events; mail dispatcher subscribes; webhook subscriptions ride on this.
- **Discovery service** — endpoint search for Member Users, visibility gated on verified+approved status.
- **Member Portal** — member-facing SPA.
- **Admin Portal** — admin-facing SPA. **Separate from Member Portal** (two portals, not one with role gates).

### Two portals, deliberately split

> "Twee gescheiden portals!" — step 6. Member self-service and admin review are different audiences with different security postures.

---

## 4. Architectural choices (binding for reimplementation)

From the "Architecturale keuzes" section + the four explicit principles. These have hard consequences for cloud-portability:

1. **Compute**: Container Apps over App Service — wins on portability + scale-to-zero.
2. **API stack**: Conclusion's choice is **Quarkus**. Free to pick, **provided contracts stay stack-agnostic** (OpenAPI, JWT claims, DB schema).
3. **IaC**: Terraform or Pulumi (Bicep is rejected — cloud-agnostic requirement disqualifies it).
4. **IdP**: **Keycloak only**, federated to Entra ID + eHerkenning + (optionally) local Keycloak account for small parties.
5. **One Postgres database** for the whole platform, with a **separate schema for Keycloak**. One DB to manage, back up, monitor.
6. **Containers** (Container Apps) for cloud-agnostic deploy. No runtime coupling to cloud-specific services.
7. **API-first**: all UIs over REST/OpenAPI. **No direct DB calls from a UI** (the Poort8 Blazor pattern is the anti-example).
8. **Lifecycle of end-users not managed in-house** — federate to the member's IdP for join/leave.

---

## 5. Lessons learned that bear on API / module design

Five recurring patterns from the three prototypes:

1. **Keycloak configured via UI breaks on every upgrade** → configure as code from day one.
2. **iSHARE assumptions baked into domain models** are hard to unpick → keep the domain model independent of scheme assumptions.
3. **Calling cloud services directly from app code** → thin cloud-agnostic abstraction layer between.
4. **Review / approval workflows via email** → audit becomes Swiss cheese → queue as first-class concept.
5. **Security / auditing / observability bolted on "later"** → add from sprint 1; cheaper than retro-fitting.

Specific design hints scattered through the steps:

- Intake (step 1) **must not** trigger external register calls — anti-scrape. Verification waits for auth + document upload.
- Endpoint ownership (step 8) **must be proven by an HTTP roundtrip on the endpoint itself** (`/.well-known/asr-verify` with nonce + signed response). DNS-only ownership is insufficient.
- Access model (step 9): binary open/private doesn't reflect reality — three-state `open / restricted / private` with explicit grants for `restricted` is what gets used.
- Tier logic (step 5): never hardcode tiers in the front-end (every tier change becomes a release) — drive from token claims.
- Secret rotation (step 7): first-class self-service, never a ticket. Overlap window (24h) avoids cutover incidents.
- Off-boarding (step 11): never hard-delete. Soft-delete + tombstones; compliance window before any batch removal.

---

## 6. Step ↔ ASRF / Annex mapping (from appendix)

The deck's final table maps each onboarding step to BDI Reference Architecture annexes — useful for cross-referencing the new ASR's coverage to the official spec.

| Step | Annex 12 (ASRF) | Annex 14 (process / functionality) | Annex 13 (NFR theme) |
|---|---|---|---|
| 1 Aanmelden | ASRF01 | Zelfregistratie nieuwe organisatie | Open-source UI; gegevensminimalisatie |
| 2 eHerkenning | ASRF01 · 24 · 26 | Beslissingsbevoegde vertegenwoordiger via eHerkenning | Vendor-neutraal IdP; federatief identiteitsbeheer |
| 3 Verificatie | ASRF08 · 09 · 14 · 15 · 16 · 17 · 18 · 19 | Verificatie tegen bronregisters (KvK / KBO / HR / GLEIF / EORI) | Documentatie & spec van bronkoppelingen |
| 3b Duitsland | ASRF14 · 18 · 20–23 | Verificatie tegen Handelsregister DE (HRB / HRA) | Backwards-compat fallback (DNS-validatie) |
| 4 Admin-review | ASRF12 · 39 · 40 · 42 | Beoordeling aanmelding door beheerder (tweeledig portaal) | Audit trail; documentatie 4-eyes |
| 5 Tier | ASRF04 · 25 | Activatie + role-based access (tier-bundeling) | Versiebeheer scope-mappings |
| 6 Self-service | ASRF09 · 41 | Uitnodigen tech medewerkers; AVG inzage/correctie | Open-source Member Portal; gegevensminimalisatie |
| 7 M2M | ASRF11 · 30 · 31 · 32 · 33 | M2M-credentials uitgifte; certificaatuitgifte; trustlists | Cryptografische standaarden; release-process |
| 8 Publish | ASRF27 · 28 · 29 | Registratie data-providing endpoint | API-spec versiebeheer; backwards compat |
| 9 Discover | ASRF34 · 35 · 43 · 44 · 45 · 47 | Discovery service; federatie van associaties | Interoperabiliteit; vendor-neutraal protocol |
| 10 Operationeel | ASRF12 · 13 · 37 · 46 · 48 · 49 | Logging & monitoring; periodieke herverificatie; misbruik-melding | Open-source observability; release-criteria |
| 11 Lifecycle | ASRF04 · 12 · 19 · 37 | Offboarding; recht op vergetelheid; bewaartermijnen | Documentatie wijzigingsbeheer; backwards compat |

**ASRF for M2M (step 7)**: ASRF11, 30, 31, 32, 33 — these are the spec references for M2M credential issuance, certificate issuance, trustlists. Worth pulling those annex sections when scoping the new M2M surface.

---

## 7. Implications for CNCL-BDI implementation

1. **The 11-step flow is the de-facto API roadmap** for the new ASR. Each step ≈ one cluster of endpoints + one or two modules.
2. **Anti-scrape intake** is a hard requirement — first KvK call only happens after eHerkenning auth. The Poort8.Dataspace.CTN `POST /api/onboarding` does this in one anonymous call; new design must split.
3. **Endpoint-publication wizard with `/.well-known/asr-verify`** is novel vs. Poort8.Dataspace.CTN (which has no endpoint-ownership proof). Must be designed into the new surface.
4. **Restricted access model + per-endpoint access_grants** is novel vs. all three existing prototypes. Closer to a custom proto than to iSHARE delegation evidence.
5. **Token Exchange (RFC 8693) between ASR instances** is the federation primitive. Replaces the cross-ASR queries discussed in BDI architecture (ASRF44/45) with a Keycloak-native mechanism.
6. **Webhook subscriptions for lifecycle events** is a new concept — not present in any of the three prototypes inspected.
7. **One Keycloak for humans + machines** means the new ASR uses a **single JWKS** for both kinds of token. Diverges from `ctn-asr-demo`'s dual Entra+Keycloak design; aligns with the Poort8.Dataspace.CTN Keycloak deployment variant.
8. **Quarkus stack** is the working assumption (Conclusion's call). API contracts must stay stack-agnostic so Poort8.Dataspace.CTN (.NET) and the new Quarkus ASR can co-exist via OpenAPI + JWT claims + DB schema.
