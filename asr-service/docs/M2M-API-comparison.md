# M2M API surface across the three BDI-adjacent repos

**Scope**: which of the three sibling repos in `/Users/hartmut/workspaces/BDI/` expose a real M2M (machine-to-machine, service-account / signed-JWT) HTTP API, and how they compare.
**Extracted on**: 2026-05-28.

Short answer: **only `Poort8.Dataspace.CTN` has an actual M2M API.** The other two either define M2M infrastructure without wiring it to data endpoints (`ctn-asr-demo`) or are purely human-facing portals that themselves *consume* an upstream M2M API (`participant-onboarding-portal`).

---

## 1. Poort8.Dataspace.CTN — full M2M producer

.NET 9 + FastEndpoints. **32 M2M endpoints** under `/api/*`, all Bearer JWT (Auth0 or Keycloak), plus an optional iSHARE-Bearer cookie scheme. See `asr-service/docs/CTN-M2M-API-extraction.md` (if regenerated) or the source for the full surface. Headline groups: Onboarding (anon), Organization Registry CRUD, Authorization Registry orgs + employees, Resources + ResourceGroups, Policies, Authorization PDP (`Enforce`, `ExplainedEnforce`, `UnsignedDelegation`), iSHARE (`ConnectToken`, `Delegation`), Context.

---

## 2. ctn-asr-demo — infra without endpoints

Express on Azure Container Apps + PostgreSQL + Mantine v8 React (DeNoronha implementation). Designed for **dual auth** — Azure AD Entra ID (humans) and Cloud-IAM Keycloak (M2M).

**M2M infrastructure exists**:
- `api/src/middleware/auth/keycloak-auth.ts` — `authenticateKeycloak`, `authenticateDual`, JWKS validation, `resolvePartyIdFromKeycloak`, `requireScopes` realm-role check.
- DB tables `ctn_m2m_credentials` + `party_reference` map Keycloak service-account `client_id` → `party_id`.
- `docs/KEYCLOAK_M2M_AUTHENTICATION.md` defines realm roles (`api.access`, `Container.Read`, `ETA.Read`, `Booking.Read/Write`, `members.read/write`) and references endpoints `/v1/containers/status`, `/v1/eta/updates`, `/v1/bookings`.

**Reality in code**: all 18 route files under `api/src/routes/v1/` (~104 authenticated endpoints) gate with `requireAuth` only — Entra ID via `validateJwtToken()`. The dual-auth middleware is **not invoked anywhere**. The container / ETA / booking endpoints **do not exist** in this codebase (presumably legacy or planned Azure Functions).

**Two truly anonymous endpoints**: `POST /v1/register-member` and `GET /.well-known/jwks` (+ `/v1/version`).

**The `m2m.routes.ts` file is misleading** — it is an admin-only (`requireAuth`, Entra ID humans) lifecycle CRUD for managing M2M *clients themselves*, not an API consumable by them:

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/legal-entities/:id/m2m-clients` | list M2M clients for org |
| POST | `/v1/legal-entities/:id/m2m-clients` | create M2M client (registers with Keycloak) |
| POST | `/v1/m2m-clients/:id/generate-secret` | rotate secret |
| PATCH | `/v1/m2m-clients/:id/scopes` | assign/update realm roles |
| DELETE | `/v1/m2m-clients/:id` | soft-delete |

**Domain emphasis (differs from Poort8.Dataspace.CTN)**:
- Onboarding + identifier enrichment is much richer: KvK, LEI, EORI, Peppol, VIES, German Handelsregister, Belgium KBO, DNS verification, KvK document upload + manual review.
- Three-tier authentication concept (tier 1 eHerkenning / tier 2 DNS-verified / tier 3 email+KVK) for member-facing access control.
- No resource / resourceGroup / policy / authorization-enforce surface.
- No iSHARE flows. No JSON-LD context endpoint.

---

## 3. participant-onboarding-portal — no M2M producer; M2M consumer

Go + Fiber backend + Next.js frontend + Keycloak + SQLite. Open-source iSHARE Foundation repo.

**Exposes any M2M API?** **No.** All ~18 endpoints are either anonymous or Keycloak human-user-token gated. Two role tiers: `Auth()` (regular user) and `RequireAdminRole()` (realm role `onboarding-admin`).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/healthcheck` | public | liveness |
| GET | `/settings` | public | portal config (registrar id, dataspace id, branding) |
| POST | `/settings` | admin | update branding |
| POST | `/settings/logo` | admin | upload logo |
| GET | `/settings/logo` | public | fetch logo |
| GET | `/registry` | public | list Authorization Registries (read-through to iSHARE Satellite) |
| POST | `/registry/certificate/validate` | public | stub (TODO) |
| POST | `/party` | user | create party in Satellite via `/ep_creation` |
| POST | `/party/propose` | user | submit onboarding proposal (multipart: JSON + CTT proof PDF) |
| GET | `/party/proposals` | admin | list all proposals |
| GET | `/party/proposals/:id` | user | get proposal |
| GET | `/party/proposals/users/:user` | user | proposal by Keycloak username |
| PUT | `/party/proposals/:id/approve` | admin | approve |
| PUT | `/party/proposals/:id/reject` | admin | reject |
| PUT | `/party/proposals/users/:user/sign` | user | upload signed agreements |
| PUT | `/party/proposals/users/:user/modify` | user | modify (handler incomplete) |
| PUT | `/party/proposals/:id/complete` | user | submit completed proposal to Satellite |
| GET | `/party/proposals/:id/agreement` | admin | download agreement PDF |

**Interesting**: the backend is itself an **M2M client of the iSHARE Satellite** — `createSatelliteOwnerAccessToken()` builds a signed JWT client-assertion, exchanges it via OAuth2 client-credentials at the Satellite `/connect/token`, then calls `/ep_creation` and `/parties?role=AuthorisationRegistry`. So it consumes the iSHARE M2M API but does not expose one.

**Adds vs. a registry CRUD**: proposal workflow with explicit state machine `pending → signed → approved/rejected → completed`, file uploads for CTT proof + signed agreements, branding settings, registrar-ID + dataspace-ID config.

**Lacks vs. an ASR**: no resource/policy/employee CRUD, no `/authorization/enforce`, no trustlist publication, no certificate lifecycle (no ACME), no audit log, no webhooks.

---

## 4. Side-by-side comparison

| Aspect | Poort8.Dataspace.CTN | ctn-asr-demo | participant-onboarding-portal |
|---|---|---|---|
| Stack | .NET 9 + FastEndpoints | Node + Express | Go + Fiber |
| **Active M2M endpoints** | **32** (`/api/*` Bearer JWT) | **0** (infra exists, not wired to routes) | **0** |
| Anonymous endpoints | Onboarding (2), Authorization/Enforce (2), iSHARE/ConnectToken, Context, JWKS | 2 (register-member, JWKS) | 5 (healthcheck, GET /settings, GET /settings/logo, /registry, certificate/validate) |
| Identity providers | Auth0 OR Keycloak (one per deployment) | **Dual**: Entra ID humans + Keycloak M2M (infra only) | Keycloak only |
| Member onboarding | NL/BE/DE (KvK/KBO/GLEIF/VIES) | Richest: + DNS verify, KvK doc upload, 3 tiers, Peppol, LEI, manual review | Proposal + admin approval workflow |
| Resource / ResourceGroup CRUD | Yes | No | No |
| Policy CRUD | Yes | No | No |
| Authorization PDP | `enforce`, `explained-enforce` | No | No |
| Delegation evidence | Signed + unsigned (iSHARE format) | No | No |
| iSHARE `/connect/token` | Yes (conditional) | No | No (consumes Satellite token internally) |
| Trustlist publication | No | No | No |
| Cross-ASR / federation query | No | No | No |
| Employee management | Add only (POST) | `contacts` (human-auth) | No |
| Acts as iSHARE Satellite client | No (CTN is the registry) | No | **Yes** |
| Domain bias | Generic dataspace registry | Container logistics / terminal ops | iSHARE foundation onboarding |

---

## 5. Where they agree, where they differ

**Agree**:
- **Onboarding is a first-class concern** in all three. Each models org self-registration with country-specific business-register lookups and explicit administrator review.
- **Anonymous endpoints exist in all three** — JWKS, healthcheck, basic config — though Poort8.Dataspace.CTN also exposes anonymous PDP (`Enforce`), which is unusual.
- **Keycloak as IdP** is supported by all three (Poort8 has Auth0 alternative; ctn-asr-demo pairs it with Entra ID).

**Differ**:
- **M2M data API**: only Poort8.Dataspace.CTN actually has one. ctn-asr-demo has the auth scaffolding but no endpoints; participant-onboarding-portal is purely human-facing.
- **Scope of "Association Register"**: Poort8.Dataspace.CTN bundles ASR + authorization registry + policy store + PDP in one service. ctn-asr-demo splits responsibilities — DocuFlow and Orchestration-Register are in separate repos per its README. participant-onboarding-portal is *just* onboarding; it doesn't claim to be the ASR.
- **iSHARE relationship**: Poort8.Dataspace.CTN *implements* iSHARE flows (token endpoint, delegation evidence). participant-onboarding-portal *uses* iSHARE Satellite as a downstream M2M client. ctn-asr-demo ignores iSHARE entirely.
- **Identifier enrichment**: ctn-asr-demo has the deepest enrichment surface (LEI, Peppol, EORI, VIES, plus DE/BE registries). Poort8.Dataspace.CTN covers NL/BE/DE only. participant-onboarding-portal delegates this to iSHARE Satellite.
- **Workflow model**: participant-onboarding-portal makes the proposal/approval state machine explicit and human-driven. Poort8.Dataspace.CTN exposes the same logical flow more synchronously through `Onboarding/Start`. ctn-asr-demo uses an admin-tasks queue (`tasks.routes.ts`) — closer to the proposal model.

---

## 6. Implications for CNCL-BDI reimplementation

1. **Only Poort8.Dataspace.CTN is a usable M2M API contract reference.** The other two inform onboarding UX and workflow, not the wire-level M2M surface.
2. **Borrow ctn-asr-demo's identifier-enrichment palette** (LEI, Peppol, EORI, VIES, DE Handelsregister, BE KBO + KvK document upload + DNS verification) — broader than CTN's NL-centric defaults; relevant for BDI federation across countries.
3. **Borrow participant-onboarding-portal's explicit proposal state machine** (`pending → signed → approved/rejected → completed`) if auditable, asynchronous onboarding is a BDI requirement. CTN's synchronous version is simpler but harder to audit.
4. **Adopt ctn-asr-demo's separation of M2M *client lifecycle* CRUD from M2M *data API*** — humans manage credentials (`m2m.routes.ts`-style endpoints in the ASR), service accounts call the data plane elsewhere. CTN currently does not have this separation.
5. **Reuse participant-onboarding-portal's "backend as iSHARE Satellite M2M client" pattern** when BDI federation needs to call out across AssociationRegisters via DIAC — the `createSatelliteOwnerAccessToken` + OAuth2 client-credentials approach is a good reference.
