---
title: Requirements for accepting a new participant (BDI dataspace / asr-service onboarding)
date: 2026-07-14
branch: feat/t206
author: research agent (team-lead task)
status: research note — primary-source survey, not a decision record
---

# Accepting a new participant — what is required, what is built, what is planned

Every claim below is tagged as one of:

- **[IMPL]** implemented — real code runs on branch `feat/t206`
- **[PLAN]** required-but-planned — stated in a ticket / ADR / doc, no runtime code yet
- **[WIP]** unsettled — contradiction, TODO/FIXME, drift between code, schema, and docs
- **[INFER]** my inference from the sources (not stated verbatim)

Source shorthand: Jira `COMP-N`; files as `path:line`; ADRs as `ADR-000NN` (in
`docs/arc42/09-decisions/`); TDRs as `TDR-00NN` (in `asr-service/docs/ai/adrs/` unless noted).

---

## 1. TL;DR

- **The domain intends** an accepted applicant to become an **active `Participant`** that owns a **Legal Entity** and
  one or more **Legal Entity Identifiers**, is linked to a **Keycloak Organization** grouping its users, has **accepted
  the terms & conditions**, and — in the target architecture — is served **VAD tokens** proving participant status
  (glossary `bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md:272,385,404`; `bdi-core/docs/arc42/12-glossary/GLOSSARY.md:78-87`; Epic `COMP-1`).
  **[PLAN/INFER]**
- **What the accept action actually does today** is far narrower. On branch `feat/t206`, approving an Onboarding Request
  only: (1) guards the from-state, (2) recomputes the Evaluation and applies the approval gate/overrides, (3) flips
  status to `Approved` + stamps reviewer/time, (4) fires one CDI event whose observers **audit**, **email the
  applicant**, and **log**. **No `Participant` is created, no Keycloak Organization is provisioned, no
  evidence/attributes are copied, no registry entry or VAD token is produced.** **[IMPL]**
  (`OnboardingTransitionsImpl.java:149-174`).
- The `Participant` aggregate exists as JPA + schema but is **never instantiated in main code** — it is materialised
  only in tests. `ParticipantRepository`/`ParticipantRoleRepository`
  are injected nowhere. The whole participant-materialisation step is **[WIP]/[PLAN]**.
- The heavily-built parts of onboarding are **intake**, **applicant Keycloak *user* account provisioning at intake**
  (not organization), **enrichment** (register lookups: KVK, CBE/KBO, GLEIF, VIES), **the Onboarding Evaluator**
  (admission-requirement checks + approve gate + overrides), **evidence**, **terms & conditions signing**, and **email
  notifications**. **[IMPL]**
- The single biggest gap between the task framing and the code: the framing says "a Keycloak Organization is created; a
  Participant entity is created" — those are the **target** (COMP-24 comment; glossary;
  `ApplicantAccountProvisioner.java` port note pointing to Keycloak Organizations / ADR-00003). On this branch they are
  **not yet wired into the accept path**.

---

## 2. What an accepted participant *gets* (created / configured / mailed)

### 2a. Target state (SOLL) — from glossary, CONTEXT, tickets

- **A `Participant` entity**, the ASR aggregate root, holding lifecycle status, the link to its Keycloak organization,
  and its identifiers (glossary domain-model section
  `ctn-glossary.md:404`: "Participant — Root entity: a registered CTN participant. Holds lifecycle status, membership
  tier, trust level, and the link to its identity representation"). **[PLAN]**
- **A Legal Entity + Legal Entity Identifier (s)**, created only *after* approval — the Onboarding Request itself "is
  **not** a Participant and has **no** Legal Entity yet — those are created only after authentication and verification"
  (`bdi-core/docs/arc42/12-glossary/GLOSSARY.md:81-83`). **[PLAN]**
- **A Keycloak Organization** grouping the participant's users and carrying per-participant IdP linking. Glossary:
  "Keycloak Organizations (26.6) provide per-participant user grouping and per-participant IdP linking"
  (`ctn-glossary.md:241`); "the linkage between a user and the participant (s) they act for is handled by Keycloak
  Organizations" (`ctn-glossary.md:306`, ADR-00003). The `Participant.keycloakOrganizationId` column exists for exactly
  this link (`Participant.java:37-39`). **[PLAN]**
- **Accepted terms & conditions** — "Participant … has accepted its terms and conditions"
  (`ctn-glossary.md:272`). Modelled by `TermsAndConditionsSigned` (`Participant.java:52-53`).
  **[IMPL for the signing during onboarding; PLAN for re-anchoring onto the Participant]**
- **VAD tokens** (Verifiable Association Data) — a JWT the Association Register issues that
  "proves an organization's participant status, compliance verification, and trustworthiness"
  (`ctn-glossary.md:385`; "Participants receive VAD tokens after passing compliance checks",
  `ctn-glossary.md:272`). Roadmap Phase 1 v1.0 (`inlandbase/docs/arc42/13-roadmap/roadmap.md:21,40,44-45`). **[PLAN]** — no
  VAD/token-issuance code exists in `asr-service/src/main/java` (grep: zero hits for VAD / verifiable-association /
  capability / issueToken outside eHerkenning).
- **Access to the management process** — "goedgekeurde organisatie krijgt toegang tot beheerproces" (approved org gets
  access to the management process), `COMP-23` acceptance criteria. **[PLAN]** (participant self-service profile is Epic
  `COMP-2` / stories `COMP-25..30`, all To Do).
- **A decision e-mail** — the applicant receives a decision notification: approved / rejected / still-incomplete, "een
  mailtje met minimale informatie" (`COMP-23`). **[IMPL]** — see 2b.
- **Participant lifecycle `Prospective → Active`** — the COMP-24 (bulk-import) design comment states: "ASR legt
  EmailVerification vast en participant gaat van **Prospective richting Active**". **[PLAN]** — see the `Prospective`
  drift in §4.

### 2b. Actually built today (IST)

On approve, the applicant is emailed the `onboarding-approved.html` template, subject
"ASR Onboarding Update: Approved", recipient = `request.applicantEmail` only, sent async
(`EmailOnboardingRequestListener.java:25-53`; template confirmed at
`src/main/resources/templates/email/onboarding-approved.html`). Transport is `SmtpEmailProvider`
(Quarkus Mailer + Qute, `@DefaultBean`), pointed at **Mailpit** under dev/test (TDR-CORE-0010;
`SmtpEmailProvider.java`). **[IMPL]**

An **audit record** is written (`AuditingOnboardingRequestListener.java:32-46`): entityType
`OnboardingRequest`, action `Modified`, actorSub, and a `StatusChange(from,to,note,overrides)`
payload — this is the *only* place approve overrides + reason are persisted (TDR-CORE-0005; TDR-CORE-0013). **[IMPL]**

Note: an `Evidence.Type.OnboardingApproval` value is defined (`Evidence.java:39`) but the approve path does **not**
create such an Evidence record — defined-but-unused on this branch. **[WIP]**

---

## 3. Admin-accept action checklist (per sources)

### 3a. What the approve action does today — ordered — [IMPL]

REST `POST /v1/onboarding-requests/{requestId}/approve`, `@RolesAllowed(ASSOCIATION_ADMIN)`, optional body
`ApproveOnboardingReq` (`OnboardingRequestResource.java:306-327`) →
`OnboardingTransitions.approve` (`OnboardingTransitions.java:46`) →
`OnboardingTransitionsImpl.approve` (`OnboardingTransitionsImpl.java:149-174`):

1. Require non-null actor; default an empty decision if body is null. (`:150-152`)
2. Load request; 404 if unknown/soft-deleted. (`:153`)
3. **From-state guard**: must be `UnderReview`, else `IllegalTransitionException`. (`:154-156`)
4. **Recompute the live `Evaluation`** via the country evaluator. (`:157`)
5. **Validate overrides** — each override must name a currently not-good check, else
   `InvalidOverrideException` (HTTP 400). (`:158-161`, `rejectInvalidOverrides` `:182-189`)
6. **Approval gate**: if any failing check above `ADVISORY` is not cleared by an override →
   `ApprovalBlockedException` (HTTP 409). (`:162-166`)
7. **Flip status** to `Approved`; stamp `reviewedBy` = actor sub, `reviewedAt` = now. (`:167-170`)
8. **Persist** the request. (`:171`)
9. **Fire `OnboardingStatusChangedEvent`** with reason + overrides. (`:172-173`)

Four `@Observes(AFTER_SUCCESS)` observers react (grep-confirmed exhaustive):
`AuditingOnboardingRequestListener` (audit), `EmailOnboardingRequestListener` (mail),
`LoggingOnboardingRequestListener` (log), `ApplicantSetPasswordListener` (**no-op on approve** — only acts when
`newlyCreatedAccountSub != null`, which is set only on the intake fire,
`OnboardingRequestServiceImpl.java:354`).

**Not done on approve** (grep-confirmed): no `Participant` created, no Keycloak org/user call, no evidence/attribute
copy, no identifier re-anchor, no registry/dataspace/VAD action.

### 3b. Admission-requirement gating (the Onboarding Evaluator) — [IMPL]

Approve is gated by the **Onboarding Evaluator** seam (ADR-00024; building-block
`bdi-core/docs/arc42/05-building-blocks/onboarding-enrichment-seam.md`). Design: one per-country SPI produces a structured
`Evaluation` = list of `Check` results, each with a stable id, a
`CheckOutcome` (`SATISFIED/MISSING/FAILED/PENDING/AWAITING_JUDGEMENT/NOT_APPLICABLE`), and a **country-assigned
`Severity`** (`Severity.java:9-22`):

- `BLOCKS_SUBMIT` — blocks submit **and** approval, no override
- `BLOCKS_APPROVAL_HARD` — blocks approval, no override (e.g. identifier already held by an active Participant)
- `BLOCKS_APPROVAL` — blocks approval, **admin-overridable**
- `ADVISORY` — never blocks

Invariant (`bdi-core/docs/arc42/12-glossary/GLOSSARY.md:159-160`; ADR-00024:92-101): *approve requires no failing check above `ADVISORY`;
overrides apply only to exactly `BLOCKS_APPROVAL`*. Gate logic:
`Evaluation.blocksApproval(Set)` (`Evaluation.java:53-56`), clearance `isCleared` (`:69-71`).

**Selection is total**: a core-owned `DefaultOnboardingEvaluator` (`supports()→true`, lowest priority,
`DefaultOnboardingEvaluator.java:28-48`) provides the floor —
`identifier.present` (`BLOCKS_SUBMIT`), `identifier.available` (`BLOCKS_APPROVAL_HARD`),
`register.manual-judgement` (`BLOCKS_APPROVAL`, outcome `AWAITING_JUDGEMENT`). Consequence:
**by default a request cannot be approved until the admin overrides `register.manual-judgement`**
with a reason. **[IMPL]**

Reusable checks live in `org.bdinetwork.asr.checks` (e.g. `LeiPresentCheck`, `EuidPresentCheck`,
`VatPresentCheck`, `RsinPresentCheck`, `RegisterVatValidCheck`, `RegisterNoBlockedWritesCheck`,
`TermsSignedCheck`, `TermsSignatoryAuthorizedCheck`). Country evaluators live in
`nl.ctn.asr.onboarding.nl/.be/.de`.

### 3c. Override mechanism — [IMPL]

The admin submits per-check overrides *with* the approve verb: body
`ApproveOnboardingReq(reason, overrides[])` (`ApproveOnboardingReq.java:19-25`), each
`CheckOverrideReq(checkId, reason)` (`CheckOverrideReq.java:16`). Overrides are judged atomically against the live
Evaluation and **persist only in the decision's audit record** — no standing override state (ADR-00024:96-101;
`OnboardingTransitionsImpl.java` javadoc `:141-142`).

### 3d. Status lifecycle — [IMPL]

`OnboardingRequest.Status = {Draft, Submitted, UnderReview, ChangesRequested, Approved, Rejected}`
(`OnboardingRequest.java:36-38`). Intake lands the request in `Draft` (COMP-252); an explicit applicant submit
transitions `Draft --submit--> Submitted`. Transition table (single source of truth, `OnboardingLifecycle.java:22-29`;
ADR-00012):

| From             | Verb        | To               |
|------------------|-------------|------------------|
| Draft            | submit      | Submitted        |
| Submitted        | startReview | UnderReview      |
| UnderReview      | sendBack    | ChangesRequested |
| ChangesRequested | resubmit    | UnderReview      |
| **UnderReview**  | **approve** | **Approved**     |
| UnderReview      | reject      | Rejected         |
| Submitted        | expire      | Rejected         |
| ChangesRequested | expire      | Rejected         |

Terminal: `Approved`, `Rejected`. Status is package-locked, mutated only via
`OnboardingRequest.transitionTo` (`:110-149`). **Note: `Approved` is terminal on the Onboarding Request — there is no
lifecycle verb that carries it forward into a materialised Participant.** The transition seam (ADR-00012) explicitly
assumes participant materialisation happens *elsewhere*, not yet built.

### 3e. Enrichment (runs *before* accept, during review) — [IMPL]

Not part of the accept action, but it produces the admission data the accept gate reads. The
`OnboardingEnricher` seam (ADR-00026; `ctn-onboarding-enrichment-seam.md`) brackets
`evaluate → enrich → evaluate` on lifecycle triggers (initial submit, resubmit,
start-review, manual "Enrich now"). FREE deterministic enrichers (NL/BE EUID, BE VAT) and EXTERNAL register-polling
enrichers ship live: `NlKvkEnricher` (KVK Basisprofiel, COMP-190),
`BeKboEnricher` (CBE Public Search SOAP or kbodata.app REST, COMP-194/206),
`GleifEnricher` (LEI, COMP-193), `ViesEnricher` (VAT-validity oracle, COMP-195). Each external call is credential-gated
and lands `Evidence` on the identifiers. **[IMPL]**

### 3f. Applicant Keycloak account — provisioned at INTAKE, not accept — [IMPL]

TDR-CORE-0110: on successful intake, asr-service ensures a Keycloak **user** account (reuse-or-create by email), stores its
`sub` in `OnboardingRequest.applicantUserId`, grants the
`requestor` realm role (both paths, idempotent), and triggers Keycloak's set-password email on create only
(`KeycloakApplicantAccountProvisioner.java:63-176`; TDR-CORE-0110:77,84-90). This is a **user**, not a Keycloak
Organization; the port is named neutrally so it "can **later** absorb … Organizations (ADR-00003)"
(`ApplicantAccountProvisioner.java:5-11`). **[IMPL for user; PLAN for org]**

### 3g. Bulk / on-behalf registration — [PLAN, partly built]

`COMP-24` (To Do) + ADR-00025 + TDR-INLANDBASE-0003: an admin uploads an Excel of organisations (inland-terminal case), each row →
an Onboarding Request, gated by intake-grade validation (all-or-nothing, single-tx persist + account saga + post-commit
mail). Mandatory columns: land, official name, ≥1 register number, contact person (`COMP-24` "Besluit"; COMP-24 comment
"Concept ASR import-formaat"). Bulk import is **deliberately excluded from the evaluator gate**
(ADR-00024:149-150, ADR-00025). The COMP-24 comment spells the intended post-accept lifecycle:
"Mail naar contact om wachtwoord in te stellen … participant gaat van Prospective richting Active". Import machinery is
`[IMPL]` (COMP-175 Done); participant materialisation still `[PLAN]`.

---

## 4. Participant entity attribute inventory (with WIP flags)

`Participant` — `org.bdinetwork.asr.model.Participant`, table `participant`
(`asr-service/src/main/java/org/bdinetwork/asr/model/Participant.java`; Liquibase
`db/changelog/001-baseline-onboarding.yaml:41-91`). Extends `MetaEntity`
(created/updated at/by, `is_deleted`).

| Field                         | Type / column                              | Nullable | Status        | Note                                                                                                                               |
|-------------------------------|--------------------------------------------|----------|---------------|------------------------------------------------------------------------------------------------------------------------------------|
| `participantId`               | UUID `participant_id` `@Id`                | PK       | settled       |                                                                                                                                    |
| `keycloakOrganizationId`      | UUID `keycloak_organization_id` unique     | yes      | **[WIP]**     | "Link to Keycloak organization (no FK)" (`:37-39`); **never written in main code**                                                 |
| `ownerUserId`                 | UUID `owner_user_id`                       | yes      | **[WIP]**     | "Keycloak user id of owner / initial admin" (`:41-43`); **never assigned anywhere**                                                |
| `status`                      | enum `status` text NOT NULL                | no       | **[WIP]**     | enum is `{Active, Suspended}` (`:28-30`); **never written in main**; Liquibase CHECK also allows `'Prospective'` — see drift below |
| `identifiers`                 | `List<LegalEntityIdentifier>` `@OneToMany` | —        | settled shape | dual-anchor with OnboardingRequest — see below                                                                                     |
| `onboardingDecisionAttribute` | `TermsAndConditionsSigned` `@OneToOne`     | yes      | settled shape |                                                                                                                                    |

**Whole-entity WIP flag:** `new Participant(...)` appears **only in test sources**
(`src/test/.../OnboardingRequestServiceTest.java:443`), never in `src/main/java`.
`ParticipantRepository` / `ParticipantRoleRepository` are injected/used nowhere in main. So the Participant persistence
side is unimplemented — the aggregate is modelled ahead of its wiring. **[WIP]**

Specific unsettled points:

- **`Participant.status` drift** — code enum `{Active, Suspended}` (`Participant.java:28-30`) vs Liquibase CHECK
  `status in ('Prospective','Active','Suspended')`
  (`001-baseline-onboarding.yaml:91`). `'Prospective'` exists **only** in the CHECK — zero code hits. The COMP-24
  comment shows `Prospective` is the *intended* initial state ("participant gaat van Prospective richting Active"), so
  the enum has not caught up to the intended lifecycle. **[WIP]**
- **`ParticipantRole`** (`org.bdinetwork.asr.model.ParticipantRole`, table `participant_role`) — carries
  `// TODO remove` (`ParticipantRole.java:19`), is **never instantiated**, and has **no Liquibase table** (tolerated
  only because `schema-management.strategy=none`). Fields
  `role{DataOwner,DataConsumer,DataProvider,ServiceProvider}`, `startDate`, `endDate`, `loa`
  (level of assurance), `compliancyVerified` are all dead. **[WIP/dead]**
- **Dual/triple nullable anchors** (invariant enforced only in code, no DB CHECK):
  `LegalEntityIdentifier` and `TermsAndConditionsSigned` each anchor to *either* a `Participant`
  *or* an `OnboardingRequest` (`LegalEntityIdentifier.java:45-51`, `TermsAndConditionsSigned.java:38-44`);
  `Evidence` has three nullable anchor FKs (`Evidence.java:63-73`). This is the mechanism by which, at accept time,
  identifiers/evidence would be **re-anchored from the request to the participant** — but no code does the re-anchor.
  **[WIP/PLAN]**
- **`OnboardingRequest.participant` + `identifiers`** — both carry explicit "TRANSITIONAL DEBT (ADR-00022 Amendment 1,
  rule 2)" comments (`OnboardingRequest.java:45-52,80-85`); the
  `participant` field is documented "Nullable, set on approval" yet is **never assigned**. **[WIP]**
- **`OnboardingRequest.legalName`** — `// TODO -> List<LegalEntityIdentifier>`
  (`OnboardingRequest.java:64`); overlaps conceptually with the `identifiers` collection. **[WIP]**
- **`Evidence.Type`** — `// TODO this should move to a typeless String so we can add new types
  without a migration` (`Evidence.java:37`). **[WIP]**

Full entity map (18 `@Entity` in main): `Participant`, `ParticipantRole`(no table),
`LegalEntity`, `LegalEntityIdentifier`, `Contact`(no table), `Endpoint`(no table),
`M2mClientRef`(no table), `TermsAndConditions`, `TermsAndConditionsSignature`,
`TermsAndConditionsSigned`, `OnboardingRequest`, `EnrichmentRunRecord`, `Evidence`,
`DocumentEvidence`, `RegisterExtract`, `Document`, `DocumentBlob`, `AuditRecord`,
`EHerkenningEvidence`. Four (`ParticipantRole`, `Contact`, `Endpoint`, `M2mClientRef`) are mapped but have **no
Liquibase table** — modelled ahead of migration. **[WIP]**

---

## 5. Gaps, open questions, contradictions

1. **Accept does not materialise a Participant.** Task framing says a Participant entity and a Keycloak Organization are
   created on accept; the code does neither on this branch (`OnboardingTransitionsImpl.approve` §3a). This is the
   central gap: `Approved` is a terminal Onboarding-Request state with **no downstream materialisation verb wired**.
   **[WIP]**
2. **Keycloak Organization provisioning is unbuilt.** Only applicant *user* provisioning exists (intake, TDR-CORE-0110). Org
   provisioning is explicitly deferred (`ApplicantAccountProvisioner.java:9-10`)
   and its design ADR is **not yet written** — `COMP-114` "Write ADR for design (realms, organizations, …)" is **To
   Do**, `COMP-112` "Keycloak scaffolding" is **Doing**. **[PLAN]**
3. **VAD token issuance is unbuilt in this repo.** Glossary/roadmap make VAD central to participant status, but no
   issuance code exists in `asr-service` (roadmap Phase 1,
   `ctn-roadmap.md:21,40`). **[PLAN]**
4. **No dataspace registration / authorization registry / association-register serving on accept.** Repo-wide grep finds
   no such references on the accept path. The "Association Register" as a served register of participants
   (`ctn-glossary.md:154,402`) is SOLL. **[PLAN]**
5. **`Prospective` status drift** — schema allows it, code enum doesn't, tickets want it (§4). The intended
   intake→active participant lifecycle is not reflected in the `Participant.Status`
   enum. **[WIP]**
6. **`Evidence.Type.OnboardingApproval` defined but unused** — suggests an intent to record the approval decision as
   Evidence on the (future) Participant, not yet wired (`Evidence.java:39`). **[WIP/INFER]**
7. **Evidence/identifier re-anchoring** from request to participant is designed for (dual-anchor nullable FKs) but not
   implemented — the accept path never re-links them (§4). **[WIP]**
8. **ADR status** — the load-bearing ADRs (00024 evaluator, 00013 KC account) are still
   `Proposed`, not `Accepted` (`00024-...:2`, `00013-...:14`). Note: ADR numbering on this branch differs from earlier
   memory (evaluator = **00024** not 00023; enricher = **00026**).
9. **Two Jira sites** — `acli` reported both `first8.atlassian.net` and
   `topsectorlogistiek.atlassian.net` for the same COMP project during this session; ticket reads succeeded, but worth
   flagging for anyone reproducing. **[INFER — harmless]**

---

## 6. Source index

### Jira (project COMP)

- Epics: `COMP-1` AANMELDING & ONBOARDING DEELNEMER; `COMP-2` Organisatieprofiel en deelnemer-lifecycle.
- Stories: `COMP-21` Aanvragen beoordelen (Done); `COMP-23` Besluit en activatie ontvangen (Done);
  `COMP-24` Organisatie (s) namens aanvrager registreren (To Do, + "Concept ASR import-formaat" comment);
  `COMP-14/15/16/17/18/19/20/22` onboarding steps.
- Subtasks/tasks: `COMP-112` Keycloak scaffolding (Doing); `COMP-114` Write ADR (realms, organizations) (To Do);
  `COMP-140` Evaluator; `COMP-155` lifecycle hook; `COMP-156` email SPI; `COMP-171/176` approve guard + overrides;
  `COMP-175` bulk import (Done); `COMP-183/187/190/191/192/193/194/195/202/206` enrichment slice.

### ADRs (`docs/arc42/09-decisions/`)

- `00012-onboarding-request-lifecycle-transition-seam.md` — lifecycle verbs.
- `00013-applicant-keycloak-account-provisioned-at-intake.md` — applicant KC *user* at intake (Proposed).
- `00022-module-seam-pattern.md` + Amendment 1 — package zones / published-entity zone (transitional-debt anchors).
- `00024-onboarding-evaluator-seam.md` — admission-requirement checks, severities, approve gate, overrides (Proposed).
- `00025-bulk-import-all-or-nothing-intake-grade-gate.md` — bulk import gate.
- `00026-onboarding-enricher-seam.md` — enrichment seam.

### TDRs (`asr-service/docs/ai/adrs/`)

- `TDR-CORE-0010-email-spi.md`; `TDR-CORE-0013-onboarding-lifecycle-listeners.md`; `TDR-CORE-0011/0012/0014` (T&C, event listeners);
  `TDR-CORE-0113 / TDR-MARKETPLACE-0009` (KVK / CBE channels).

### Docs

- `bdi-core/docs/arc42/12-glossary/GLOSSARY.md:76-125,159-160` — Onboarding / Evaluator / Evaluation / Check / Severity glossary.
- `bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md:153-154,241,272,306,385,402-404` — Association, Participant, Keycloak Orgs,
  VAD.
- `bdi-core/docs/arc42/05-building-blocks/onboarding-enrichment-seam.md` — as-built enrichment/evaluator.
- `inlandbase/docs/arc42/13-roadmap/roadmap.md:21,40,44-45` — VAD roadmap phasing.

### Code (`asr-service/src/main/java/`)

- `org/bdinetwork/asr/onboarding/internal/OnboardingTransitionsImpl.java:149-189` — approve method + override
  validation.
- `org/bdinetwork/asr/onboarding/rest/OnboardingRequestResource.java:306-327` — approve endpoint.
- `org/bdinetwork/asr/onboarding/internal/OnboardingLifecycle.java:22-63` — transition table.
- `org/bdinetwork/asr/onboarding/entity/OnboardingRequest.java` — request entity + status enum.
- `org/bdinetwork/asr/spi/{Severity,Evaluation,OnboardingEvaluator,AdmissionRequirement,CheckOutcome}.java` — evaluator
  SPI.
- `org/bdinetwork/asr/onboarding/internal/DefaultOnboardingEvaluator.java:28-48` — default floor checks.
- `org/bdinetwork/asr/onboarding/internal/keycloak/KeycloakApplicantAccountProvisioner.java` — KC *user* at intake.
- `org/bdinetwork/asr/onboarding/internal/{Email,Auditing,Logging,ApplicantSetPassword}OnboardingRequestListener.java` —
  accept observers.
- `org/bdinetwork/asr/model/Participant.java` + `ParticipantRole.java` + repositories — participant aggregate (unwired).
- `org/bdinetwork/asr/email/internal/{SmtpEmailProvider,AzureCommunicationEmailProvider}.java` — email transport.
- `src/main/resources/db/changelog/001-baseline-onboarding.yaml` — participant/onboarding_request schema + CHECKs.
