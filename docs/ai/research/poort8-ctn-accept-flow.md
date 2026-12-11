---
title: What Poort8 CTN does on accepting a new participant (reference for asr-service)
date: 2026-07-14
branch: feat/t206
author: research agent (team-lead task)
status: research note — primary-source survey of the sibling Poort8.Dataspace.CTN repo
scope: read-only survey of /Users/hartmut/workspaces/BDI/Poort8.Dataspace.CTN
---

# Poort8 CTN — participant onboarding & acceptance flow

Reference research for our own `asr-service`, where "approve" currently only flips a
status and sends mail. This documents what the **Poort8.Dataspace.CTN** .NET reference
implementation actually materialises.

All claims are from primary source (C#/Blazor/TSX/EF migrations/docs). Every claim is
cited `path:line`. Where I infer beyond the text I mark **[INFER]**.

Repo layout used below (all under `Poort8.Dataspace.CTN/`):
`OrganizationRegistry` = OR (business data, EF Core), `AuthorizationRegistry` = AR
(Casbin policies), `Services` = domain/provisioning/Keycloak services,
`CoreManager` = Blazor admin app + BFF, `API` = FastEndpoints REST + iSHARE,
`portal-src` = React participant portal.

---

## 1. TL;DR

- **The single most important finding: in Poort8 CTN the organization is fully
  materialised at self-service *registration* time, NOT on admin approval.** A prospective
  participant self-registers (anonymous `POST /api/onboarding`), and that one call
  creates the Keycloak organization, the OR `Organization` row (adherence
  `"Pending"`), all automatic + organization verifications, the first Keycloak user,
  org membership, the `org-admin` realm role, and sends the password-setup email.
  (`OrganizationProvisioningService.ProvisionOrganizationAsync`, lines 64–271.)
- **The admin "approve" action does almost nothing by comparison — it is a single
  verification flip with one side-effect.** An admin approves in the CoreManager
  AdminPortal; that calls `UpdateVerification(OnboardingApproval → Approved)`, whose only
  materialising effect is to flip the OR `Organization.Adherence.Status` from `"Pending"`
  to `"Active"` (`OrganizationRegistry.cs:510-529`). **No new entity is created on
  approval. No email is sent on approval. No AR entry, no API key, no certificate, no
  Keycloak change happens on approval.**
- **"Active" adherence is purely a gate.** After it flips to `"Active"` the participant's
  users are allowed past the portal's `ApprovedRoute` guard and may register
  applications/APIs and request API access. Pending/Rejected/Revoked users are blocked
  from those features but the org and user already exist and can log in.
- **Two identity stores, split by concern** (documented design): Keycloak owns identity,
  membership, credentials, and the business identifiers (as org attributes); OR stores
  business data (adherence, agreements, certificates, services, verifications, audit).
  `docs-internal/ctn/asr-data-model.md` §2.
- **No iSHARE `/parties` satellite endpoint exists.** iSHARE surface is only
  `/connect/token` (M2M token) + `/delegation`. Adherence is exposed only via the plain
  OR REST API (`GET /api/organization-registry...`). There is no VAD/party-adherence
  attestation endpoint. **[INFER: this is a gap vs the BDI/iSHARE satellite pattern.]**
- Contrast for asr-service: Poort8 front-loads all materialisation into intake and treats
  approval as a lightweight gate flip; asr-service currently splits intake from a
  Participant materialisation step that is not yet wired. See §6.

---

## 2. Acceptance flow as implemented

### 2a. Intake / registration (where everything is created)

Two entry points, both landing on the same service method:

- **Anonymous public API** `POST /api/onboarding` — `AllowAnonymous()`
  (`API/Onboarding/Start/Endpoint.cs:14,30`), maps the DTO and calls
  `provisioningService.ProvisionOrganizationAsync(...)` (`Endpoint.cs:40`).
- **CoreManager BFF** also calls `ProvisionOrganizationAsync`
  (`CoreManager/Extensions/BffEndpointsExtension.cs`, grep hit for the call).
- **Portal** self-service signup UI is `portal-src/src/pages/Signup.tsx`; there is a
  companion `ResendEmail` endpoint (`API/Onboarding/ResendEmail/`).

`ProvisionOrganizationAsync` (`Services/OrganizationProvisioning/OrganizationProvisioningService.cs:64-271`)
does, in order:

1. **Country-specific register lookup + EUID derivation**
   (`:73-104`): NL → KvK API (`kvkService.GetKvkInfo`), EUID from KvK number; BE → KBO API,
   EUID from KBO number, default VAT `BE<number>`; DE → EUID from court+HRB, GLEIF LEI
   lookup. Each country sets which verification types to *exclude* (`:82,92,99`).
2. **Duplicate check** against Keycloak (org by EUID, user by email)
   (`CheckForDuplicatesAsync :29-62`, called `:108`). 409 on collision.
3. **Name-match gate** between the applicant-typed name and the official register name
   (`:115-127`); mismatch returns `NameMismatch` unless `acceptNameMismatch` was passed.
4. **Create Keycloak organization** `keycloakAdminService.CreateOrganization(...)`
   (`:138`) → returns the KC org id, used as the OR primary key.
5. **Create OR `Organization`** with `new Adherence("Pending", now, now+1yr)` and
   `CompanyEmail/CompanyPhone/Address` on `AdditionalDetails` (`:147-152`).
6. **Create + auto-run verifications** for every configured type minus the excluded set
   (`:155-223`): KVK/KBO name-match → Approved/Rejected; LEI (GLEIF) → Approved if found;
   VAT (VIES) → Approved/Rejected with trader-name evidence; ConditionsOfUseAcceptance →
   Approved (handledBy = applicant email); BusinessRegisterExtract → uploaded PDF +
   Approved. Each is linked via `LinkVerificationToOrganization` (`:222`). The
   `OnboardingApproval` (Admin category) verification is created here too and stays
   `Pending`.
7. **Create Keycloak user** (`:225`), **add as org member** (`:235`), **assign `org-admin`
   realm role** (`:244`), **send password-setup email** (`:250`).
8. Full **rollback** (reverse order: user, verifications, OR org, KC org) on any exception
   (`RollbackProvisioningAsync :674-735`).

So at the end of intake the participant already exists end-to-end and can log in; it just
sits at adherence `"Pending"`.

### 2b. Admin acceptance (the "approve" action)

- **UI**: CoreManager Blazor `AdminPortal/Pages/OrganizationDetail.razor` shows an
  Approve/Reject confirm dialog wired to `HandleOnboardingApproval(true/false)`
  (`OrganizationDetail.razor:341,348`). A pending `OnboardingApproval` verification is the
  actionable item (`AdminPortal/Components/VerificationChecksCard.razor:53`,
  `PendingTasksList.razor`).
- **Handler** `OrganizationDetail.razor.cs:267-278`: finds the `OnboardingApproval`
  verification id and calls
  `OrganizationRegistry.UpdateVerification(id, Approved|Rejected, adminUserName, null, null)`.
  That is the entire approve action — no other service call.
- **Side-effect that materialises acceptance**
  (`OrganizationRegistry.cs:501-541`): when a verification of type `OnboardingApproval`
  changes status, the linked `Organization.Adherence.Status` is remapped:
  `Approved→"Active"`, `Rejected→"Rejected"`, `Revoked→"Revoked"`, `Pending→"Pending"`
  (`:521-529`). Verification `HandledAt/HandledBy/Evidence/Reason` are stamped (`:534-537`).
- **Nothing else is created or notified on approve.** No email send, no AR write, no
  Keycloak call, no API key, no certificate. (Verified: the only email/notify calls in
  `AdminPortal` are `SendEmailVerification`/`SendPasswordSetup` on the *email-verification*
  refresh path, `OrganizationDetail.razor.cs:347-367`; none in the approval path.)

### 2c. Related lifecycle transitions (post-acceptance)

- **Revoke** `RevokeOrganizationAsync` (`:593-599`) → `UpdateOrganizationStatus(... Revoked)`
  (`:609-672`): flips the OnboardingApproval verification + adherence to `Revoked` AND
  **disables every Keycloak client** of the org's applications (`SetClientEnabled(false)`,
  `:646`). This is the one lifecycle verb that touches Keycloak clients.
- **Reactivate** `ReactivateOrganizationAsync` (`:602-607`) → same helper with `Approved`
  → adherence back to `"Active"` and re-enables clients.
- **Note the asymmetry**: initial *approve* (§2b) does NOT enable clients (there are none
  yet — apps are registered later, gated on `"Active"`); revoke/reactivate do toggle them.
- **Delete** `DeleteOrganizationAsync` (`:347-508`): cascades — deletes APIs, apps, OR
  verifications, non-admin KC members, OR org, KC org.

---

## 3. What gets materialised (entity inventory)

### 3a. In Keycloak (identity store)

Created by `KeycloakAdminService.CreateOrganization` (`:285-365`):
- **Organization**: `Name`, `Alias = EUID`, `Enabled = true`, attributes:
  `EUID`, optional `LEI`, optional `VAT`, and one of `KVK`/`KBO`/`HRB` by country
  (`:298-321`). Business identifiers live here, not in OR (per data-model doc §2).
- **User** (first applicant), **membership** (`AddMemberToOrganization :367`),
  **realm role** `org-admin` (`AssignRealmRole :428`), **password-setup email**
  (`SendPasswordSetupEmail :98`).
- Realm roles defined: `dataspace-admin`, `org-admin`, `org-member`, `org-signatory`
  (`KeycloakAdminExtension.cs:12-15`).

### 3b. In OR (business store) — full property inventory

`Organization` (`OrganizationRegistry/Organization.cs:5-35`):
- `Identifier` (PK = the Keycloak org id), `Name`.
- `Adherence` owned type: `Status`, `ValidFrom`, `ValidUntil`
  (`Organization.cs:37-42`). Default ctor is `"Active"`+now..+1yr (`:10`), but
  provisioning explicitly overrides to `"Pending"` (`OrganizationProvisioningService.cs:147`).
- `AdditionalDetails` owned type (`:44-85`): Description, WebsiteUrl, CapabilitiesUrl,
  LogoUrl, `Address`, CompanyEmail, CompanyPhone, Tags, PubliclyPublishable,
  CountriesOfOperation[], Sectors[]. Only CompanyEmail/CompanyPhone/Address are set at
  provisioning.
- Collections: `Agreements`, `AuthorizationRegistries`, `Certificates`, `Roles`
  (`OrganizationRole`), `Properties`, `Services`, `Applications`, `Apis`. **All empty at
  provisioning** — none are populated during intake or approve. `Property.IsIdentifier`
  exists but is never set (data-model doc §2 confirms identifiers live only as KC attrs).
- `OrganizationRole` (`:142-152`): Role, StartDate, EndDate, `LoA`, `LegalAdherence` bool,
  `CompliancyVerified` bool — an iSHARE-style certified-role shape, but unused in the
  onboarding path. **[INFER]**
- `Agreement` (`:99-123`): Type, Title, Status, DateOfSigning, DateOfExpiry, Framework,
  `ContractFile` (bytes), `HashOfSignedContract`, `CompliancyVerified`, `DataspaceId` —
  models a signed T&C/contract, but not created during onboarding.
- `Certificate` (`:134-140`): CertificateFile bytes + EnabledFrom — EORI/PKI-style, unused
  in onboarding.

`Verification` (`OrganizationRegistry/Verification.cs`):
- Fields: `VerificationId`, `Type`, `Category` (derived from type), `Status`
  (Pending/Approved/Rejected/Revoked), `HandledAt`, `HandledBy`, `Evidence`, `Reason`.
- Types + category (`:10-23,45-64`):
  - **Admin**: `OnboardingApproval` (the manual gate).
  - **Automatic**: `KvkCheck`, `KboCheck`, `DnsVerification`, `LeiCheck`, `VatCheck`.
  - **Organization**: `EmailVerification`, `EHerkenning`, `ConditionsOfUseAcceptance`,
    `BusinessRegisterExtract`.
- Linked to org via `OrganizationVerification` junction (`:31-35`).
- `EmailVerification` is *synced from Keycloak* (`emailVerified`) on read
  (`VerificationsService.SyncEmailVerificationAsync :276-310`).

`AuditRecord` — generated automatically from EF change tracking in
`OrganizationContext.SaveChangesAsync()` (data-model doc §1.6, §3.1;
`IOrganizationRegistry.GetAuditRecords :56`). So every create/update in OR (including the
adherence flip) produces an audit row. **[INFER: this is the audit trail of acceptance.]**

`ApiAccessRequest` (`OrganizationRegistry/ApiAccessRequest.cs`): join of ApiId+ApplicationId
with status Pending/Approved/Rejected/Revoked/Withdrawn — the post-onboarding
"request access to an API" workflow, not part of acceptance.

### 3c. In AuthorizationRegistry

**Nothing.** No AR policy/product/feature is created during onboarding or approval. AR is a
separate Casbin-backed store (`AuthorizationRegistry/`); grep of the onboarding/approval
paths shows no AR writes. **[INFER: AR entries are authored later, independently.]**

---

## 4. Identity / access provisioning

- **IdP is Keycloak** (Organizations feature + realm roles), via
  `KeycloakAdminService` using `Keycloak.AuthServices.Sdk`. No AzureAD/IdentityServer in the
  CTN path (IdentityServer/OAuth appears only in the older `docs/noodlebar` deployment
  guides). Integration documented in `docs-internal/ctn/asr-keycloak-integration.md`.
- **First user** is created at intake and made `org-admin` for the org
  (`OrganizationProvisioningService.cs:244`); receives a **password-setup email** rather
  than a preset password (`:250`).
- **Additional users**: `InviteUserToOrganizationAsync` (`:510-577`) creates a KC user,
  adds to org, assigns `org-member`, sends password-setup email. There is **no separate
  invite-acceptance step** — the Keycloak password-setup email is the acceptance.
  `DeleteUserFromOrganizationAsync` (`:579-591`) removes a user.
- **No API keys / client credentials at onboarding.** M2M clients (`Application`/`Api`,
  KC client scopes) are created later via the Systems service, gated on `"Active"`
  adherence, and disabled/enabled on revoke/reactivate (`SetClientEnabled`).
- **Access gate after acceptance**:
  - Portal `ApprovedRoute` (`portal-src/src/components/ApprovedRoute.tsx:17-47`) calls
    `getVerifications()` and only renders children if `registrationStatus === 'Active'`,
    else redirects to `/home`.
  - `VerificationsService.IsOrganizationAdminApproved` = `Adherence.Status == "Active"`
    (`:66-73`); `IsOrganizationAdminRejectedOrRevoked` for the negative
    (`:75-82`). A BFF endpoint consults this (`BffEndpointsExtension.cs:1286`).
  - Portal status mapping: `Pending→"Under Review"`, `Active→"Approved"`,
    `Rejected/Revoked→destructive` (`portal-src/src/lib/statusHelpers.ts:14-25`).

---

## 5. Notifications / audit

- **On approve: no notification.** (See §2b — the approve handler makes exactly one
  registry call.) The applicant learns of approval only by the portal status changing to
  "Approved" on next login/poll. **[INFER re: intent.]**
- **On intake**: one email — the Keycloak **password-setup** email to the first user
  (`:250`); `ResendPasswordEmailAsync` supports resends with a 60s cooldown (`:273-345`).
- **Email verification**: admin can trigger/resend a Keycloak verification email from
  OrganizationDetail (`OrganizationDetail.razor.cs:347-367`), and status is synced back from
  Keycloak's `emailVerified` (`VerificationsService.cs:276-310`).
- **Audit**: `AuditRecord` rows are produced by EF change tracking in
  `OrganizationContext.SaveChangesAsync()` for all OR mutations; queryable via
  `GetAuditRecords` (`IOrganizationRegistry.cs:56`). This is the acceptance audit trail.
- Admin-facing audit UI also exists on the AR side (`CoreManager/ARAuditLogs/`).

---

## 6. Mapping / contrast hints for asr-service

| Concern | Poort8 CTN | asr-service (per participant-acceptance-requirements.md) |
|---|---|---|
| When is the participant materialised? | **At intake** (`ProvisionOrganizationAsync`) | Intended at *approve*; the `Participant` aggregate exists but is **never instantiated in main code** (that note §1) |
| What "approve" does | Flip one verification → adherence `Pending→"Active"` (one registry call, side-effecting) | Flip status + fire CDI event → audit/email/log; no Participant created, no KC org provisioned |
| Keycloak org creation | At intake (before approval) | Target only; `ApplicantAccountProvisioner` provisions a *user* at intake, not an org |
| Adherence/status model | String on owned `Adherence` type: Pending/Active/Rejected/Revoked, +ValidFrom/ValidUntil window | Participant lifecycle status enum (planned) |
| Verifications | First-class `Verification` entity, 3 categories (Admin/Automatic/Organization), auto-run at intake, manual admin gate | "AdmissionRequirement" checks + approve gate + overrides (Onboarding Evaluator, built) |
| Register enrichment | KvK/KBO/GLEIF/VIES called *inline during intake* to seed verifications | Enrichment seam (KVK/CBE-KBO/GLEIF/VIES) — matching set, built as enrichers |
| Identifiers storage | Only as **Keycloak org attributes** (EUID/KVK/KBO/HRB/LEI/VAT); OR `Property.IsIdentifier` unused | LegalEntityIdentifier entity owned by Participant (planned) |
| iSHARE `/parties` adherence endpoint | **None**; only `/connect/token` + `/delegation`; adherence via plain OR REST | VAD token proving participant status (target) |
| Notification on approve | None | Email to applicant (built) |
| AR entries on approve | None | n/a |

**Take-aways worth lifting:**
1. Poort8 proves an alternative shape: **materialise the org+user at intake, use "approve"
   purely as an adherence gate.** asr-service's plan is the inverse (materialise on
   approve). The gate-only approach makes "approve" trivially cheap and idempotent but
   means un-approved orgs/users already exist in the IdP.
2. The **`Adherence` owned type (status + validity window)** and the **3-category
   `Verification` model** are clean, portable shapes directly comparable to
   asr-service's AdmissionRequirement/status work.
3. The **automatic verifications are computed inline at intake from register lookups** and
   simply stored as Approved/Rejected+evidence — a concrete precedent for wiring the
   asr-service enrichers into the evaluation result.
4. Poort8 has **no party/adherence attestation endpoint** — if asr-service wants the BDI
   satellite `/parties`/VAD behaviour, that is net-new relative to this reference.
5. The **revoke path (disable KC clients)** is the only lifecycle verb that reaches into
   the IdP after acceptance — a useful pattern for asr-service's suspend/revoke story.

---

## 7. Source index

Provisioning / acceptance logic:
- `Poort8.Dataspace.Services/OrganizationProvisioning/OrganizationProvisioningService.cs`
  — `ProvisionOrganizationAsync :64-271`, revoke/reactivate `:593-672`, delete `:347-508`,
  invite/delete user `:510-591`, rollback `:674-735`.
- `Poort8.Dataspace.Services/OrganizationProvisioning/{IOrganizationProvisioningService,ProvisioningResults}.cs`
- `Poort8.Dataspace.Services/Verifications/VerificationsService.cs` — adherence-gate reads
  `:66-82`, LEI/VAT re-checks `:84-163`, KC email sync `:276-310`.
- `Poort8.Dataspace.Services/KeycloakAdminService.cs` — `CreateOrganization :285-365`,
  member/role `:367-465`, `SetClientEnabled :1008`, `SendPasswordSetupEmail :98`.
- `Poort8.Dataspace.Services/KeycloakAdminExtension.cs:12-15` — realm role constants.

Registry model + the acceptance side-effect:
- `Poort8.Dataspace.OrganizationRegistry/Organization.cs` — full entity graph.
- `Poort8.Dataspace.OrganizationRegistry/Verification.cs` — types/categories/status.
- `Poort8.Dataspace.OrganizationRegistry/OrganizationRegistry.cs:501-541` —
  `UpdateVerification` → adherence flip.
- `Poort8.Dataspace.OrganizationRegistry/{ApiAccessRequest,IOrganizationRegistry}.cs`.

UI / API surface:
- `Poort8.Dataspace.CoreManager/AdminPortal/Pages/OrganizationDetail.razor(.cs)` —
  approve handler `:267-278`, verification refresh `:280-562`.
- `Poort8.Dataspace.CoreManager/AdminPortal/Pages/Organizations.razor.cs`,
  `AdminPortal/Components/{VerificationChecksCard,PendingTasksList,StatusBadge}.razor`.
- `Poort8.Dataspace.CoreManager/Extensions/BffEndpointsExtension.cs` — BFF onboarding + gate.
- `Poort8.Dataspace.API/Onboarding/Start/Endpoint.cs:14,30,40` — anonymous intake.
- `Poort8.Dataspace.API/Onboarding/ResendEmail/`, `API/OROrganizations/*` (REST CRUD),
  `API/Ishare/{ConnectToken,Delegation}/` (no `/parties`).
- `portal-src/src/components/ApprovedRoute.tsx`, `src/lib/statusHelpers.ts`,
  `src/pages/Signup.tsx`.

Docs:
- `docs-internal/ctn/asr-data-model.md` (ownership matrix, current vs target model).
- `docs-internal/ctn/validations.md` (KvK/KBO/HRB/VAT/email/phone rules).
- `docs-internal/ctn/asr-keycloak-integration.md`, `asr-architecture.md`,
  `admin-portal-h2m-authentication.md`, `user-portal-h2m-authentication.md`.
- `docs/ctn/{validations,eh-verification,requesting-api-access,validating-api-tokens}.md`.
