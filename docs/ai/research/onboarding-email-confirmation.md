---
title: Inserting an email-confirmation step into ASR onboarding (ASR-sent token, then Keycloak set-password)
date: 2026-07-14
branch: feat/t206
author: research agent (team-lead task)
status: research note — primary-source survey, not a decision record
kc-version: 26.6.2 (repo-pinned)
---

# Email-confirmation before account credentials — what ASR does today, what Keycloak can do

Desired change: instead of ASR creating the Keycloak user and triggering the set-password
mail at intake, ASR should first send **its own** mail with a token link, have the applicant
click it to *prove* the email, and only then push the user into Keycloak to set a password —
without ASR ever collecting credentials.

Every claim is tagged:

- **[REPO]** verified against this repo's source on `feat/t206` (`path:line`).
- **[KC-VERIFIED]** verified against Keycloak **26.6.2** source / official docs (URL cited).
- **[ASSUMPTION]** my inference, not directly verified.

Keycloak version is pinned by the repo's own image build: `ARG KC_VERSION ... :-26.6.2`
(`keycloak/docker/Dockerfile:9,34`). The dev realm export
records `keycloakVersion: 26.6.1` (`asr-service/src/dev-services/keycloak/quarkus-realm.json:2548`).
Quarkus platform is `3.36.0`, admin access via `quarkus-keycloak-admin-rest-client`
(`asr-service/pom.xml:16,88`). All Keycloak facts below were read at tag `26.6.2`.

---

## 1. TL;DR (executive summary)

1. **Recommendation: Option 1 — an ASR-owned confirmation token, created at intake with NO
   Keycloak user yet; on click, ASR creates the KC user and reuses the *existing*
   `executeActionsEmail(UPDATE_PASSWORD)` path.** It needs no Keycloak extension, reuses
   machinery already in the repo (ASR's own Quarkus Mailer + the admin-client set-password
   call), and directly resolves the concern the load-bearing ADR already flags (TDR-CORE-0110
   RdN Question 1: *"only create the IdP account after the email has been verified"* to avoid
   polluting the IdP with fake/unverified accounts, `00013-...md:22`). Cost: two sequential
   emails (ASR confirm → KC set-password).
2. **[KC-VERIFIED] There is no supported way to obtain the Keycloak action-token *link*
   without Keycloak sending the email.** `executeActionsEmail` builds the link server-side and
   hands it straight to the email provider, returning `204 No Content` with no body
   (`UserResource.java:1042-1053`). Two community requests for a "give me the link" API are
   unanswered / self-solved with a custom extension (discussions #30517, #37964).
3. **[KC-VERIFIED] Clicking an execute-actions link needs no pre-existing credentials and
   proves the email.** The token self-authenticates (carries the user id), shows a "Confirm
   execution of actions" page, runs the actions (e.g. `UPDATE_PASSWORD`), and unconditionally
   sets `emailVerified=true` (`ExecuteActionsActionTokenHandler.java:116-117`). This is exactly
   what ASR's current set-password flow already relies on.
4. **[KC-VERIFIED] `kc_action=UPDATE_PASSWORD` (AIA) and a plain OIDC authorization redirect
   do NOT help** — both require the user to authenticate first, and a freshly created user has
   no password. Only the action-token link is a credential-free entry point.
5. **[REPO] ASR already has its own outbound-mail capability** (`EmailProvider` SPI →
   `SmtpEmailProvider` = Quarkus Mailer + Qute, dev SMTP = Mailpit), so ASR sending the
   confirmation mail itself needs no new transport (`SmtpEmailProvider.java:19-44`).
6. **[REPO] Today the KC user is created at INTAKE (not approve), `emailVerified=false`, and
   TWO mails already go out at intake**: ASR's own `onboarding-submitted.html` and Keycloak's
   `executeActionsEmail(UPDATE_PASSWORD)` set-password mail (`OnboardingRequestServiceImpl.java:339-343`,
   `KeycloakApplicantAccountProvisioner.java:104-111`, `EmailOnboardingRequestListener.java:35-51`).
7. **[REPO] There is no token / email-confirmation entity in ASR today** — this is net-new
   (grep: no confirmation-token concept outside eHerkenning JWT verification).
8. **Alternative (Option 3): a tiny custom Keycloak REST SPI** that returns the action-token
   link instead of emailing it, so ASR sends **one** branded mail that lands the user straight
   in set-password. Feasible because the repo already builds a custom KC image that copies
   `providers/*` into the image (`keycloak/docker/Dockerfile:12,37`). Cost: a version-sensitive
   extension coupling to KC internals.
9. **Open questions**: (a) is a double email acceptable (Option 1) vs. maintaining a KC
   extension (Option 3)? (b) how does ASR learn the user *finished* setting the password —
   redirect-back, polling, or an event listener (see §5)? (c) approve is still a dead end
   (no Participant/KC-org materialised), so this work only reshapes the *intake→set-password*
   leg, not acceptance (see `participant-acceptance-requirements.md`).

---

## 2. Part A — current implementation (this repo)

> **Correction (COMP-252/263):** this section (and the Option sketches in Part B) describes the
> pre-COMP-252 single-shot world where intake landed the request directly in `Submitted`.
> Since COMP-252 **intake lands the request in `Draft`** (`submitted_at` stays null) and still
> provisions the KC account; an explicit applicant **submit** performs the `Draft --submit-->
> Submitted` transition. The `EmailOnboardingRequestListener` "onboarding-submitted"
> confirmation mail therefore fires **only on that submit transition, not at intake** — the
> listener stays silent on `Draft`. The KC set-password invite is still triggered at intake
> (account provisioning is unchanged). Read the `Submitted`-at-intake claims below as
> `Draft`-at-intake with the confirmation mail deferred to submit.

### 2a. Where the KC user is created and the invite is sent — [REPO]

The account is provisioned at **intake**, i.e. when the request is first submitted (status
`Submitted`), long before any admin approval. TDR-CORE-0110 decided this ("Applicant Keycloak
account provisioned at intake", `docs/arc42/09-decisions/00013-...md`).

Call chain (self-service `POST` intake and bulk import share it):

1. `OnboardingRequestServiceImpl.save(req, createdBy)` `@Transactional`
   (`OnboardingRequestServiceImpl.java:188-198`) → `buildAndPersist` persists the
   `OnboardingRequest` in `Submitted` with `emailVerified` not modelled at all on the ASR side
   (`:291-332`).
2. `provision(request)` (`:339-343`) calls
   `accountProvisioner.ensureAccount(request.applicantEmail)` and stamps
   `onboardingRequest.applicantUserId = account.sub()`.
3. `announceSubmitted` (`:350-356`) fires `OnboardingStatusChangedEvent` for the `Submitted`
   transition, carrying `newlyCreatedAccountSub` (the sub, only when the account was freshly
   created / is an unclaimed password-less reuse).

`KeycloakApplicantAccountProvisioner` (the **sole** place Keycloak types appear,
`@IfBuildProperty("quarkus.keycloak.admin-client.enabled"=="true")`):

- `ensureAccount(email)` (`KeycloakApplicantAccountProvisioner.java:63-75`): `searchByEmail`
  exact; reuse if found (report `created=false` only if it already has a password), else
  `create(...)`. Grants the `requestor` realm role on both paths.
- `create(...)` (`:159-176`): `UserRepresentation` with a system username `applicant-<UUID>`,
  `email` set, `setEnabled(true)`, **`setEmailVerified(false)`** — with the comment "The
  applicant proves the address by following the set-password email, so the email is not
  pre-verified here" (`:166-168`). So today the *set-password click* is already the implicit
  email proof (see §3c — the KC handler literally sets `emailVerified=true` on click).
- `triggerSetPassword(sub)` (`:103-111`): `users().get(sub).executeActionsEmail(List.of("UPDATE_PASSWORD"))`.
  This is the single-arg overload → **no `redirect_uri`, no `client_id`, no `lifespan`** → the
  default system/account client, no link-back page, default admin action-token lifespan
  (12 h, see §3a).

### 2b. When it fires relative to status, and which mails go out — [REPO]

The set-password trigger is an **`AFTER_SUCCESS`** observer, so it runs strictly after the
intake transaction commits:

- `ApplicantSetPasswordListener.onStatusChanged` (`ApplicantSetPasswordListener.java:27-32`):
  if `event.newlyCreatedAccountSub() != null`, calls `triggerSetPassword(sub)` — synchronous,
  runs on the intake thread after commit.
- `EmailOnboardingRequestListener.onStatusChanged` (`EmailOnboardingRequestListener.java:25-53`):
  async (`CompletableFuture.runAsync`), sends ASR's **own** mail. For `Submitted` →
  `onboarding-submitted.html`, subject `ASR Onboarding Update: Submitted`.

Net effect at intake today: the applicant receives **two** emails — ASR's "submitted"
confirmation **and** Keycloak's set-password action mail. The desired flow essentially wants to
(a) hold back KC account creation until an ASR email is proven, and (b) not double-mail.

### 2c. Required actions, token lifetime, email-verified — [REPO]

- No `RequiredAction` is persisted on the user record; `UPDATE_PASSWORD` is passed as an
  *execute-actions action*, not stored on the user (`KeycloakApplicantAccountProvisioner.java:106`).
- Email-verified starts `false` (`:168`); it flips to `true` only when the applicant clicks the
  KC link (§3c).
- Token lifetime for the set-password link = the realm's admin-generated action-token lifespan
  (default 12 h) because no `lifespan` is passed (see §3a).

### 2d. ASR's own mail capability and token/confirmation entities — [REPO]

- **Outbound mail exists.** `EmailProvider` SPI (`spi/EmailProvider.java`) with
  `EmailRequest(to, subject, templateId, data)` (`spi/EmailRequest.java:11`). Production default
  `SmtpEmailProvider` uses **Quarkus Mailer** (`io.quarkus.mailer.Mailer`) + **Qute**
  (`SmtpEmailProvider.java:10-44`); an `AzureCommunicationEmailProvider` exists for prod. Dev
  SMTP is Mailpit (realm `smtpServer host.docker.internal:1025`,
  `quarkus-realm.json:1660-1668`; TDR-CORE-0010). Templates live in
  `asr-service/src/main/resources/templates/email/` (`onboarding-submitted/under-review/
  changes-requested/approved/rejected.html`, `test-template.html`).
- **No confirmation-token entity.** There is no UUID-token / email-confirmation model in ASR
  today (grep: `token`/`confirm`/`verif` hits are eHerkenning JWT, evidence, and checks — none
  is an onboarding email token). Adding one is net-new.
- The dev frontend client `asr-demo-frontend` allows `redirectUris: http://localhost:*`,
  `http://127.0.0.1:*` (`quarkus-realm.json:763-769`) — usable as a `redirect_uri`/`client_id`
  target for a KC link-back (§3a).
- KC admin client is enabled only under `%dev`/tests (`application.properties:83-90`,
  `client-id=asr-service-admin`, `CLIENT_CREDENTIALS`); a default prod build has no provisioner
  bean and the fail-fast `UnconfiguredApplicantAccountProvisioner` applies
  (`KeycloakApplicantAccountProvisioner.java:32-34`).

---

## 3. Part B — Keycloak capabilities (verified against 26.6.2)

### 3a. `execute-actions-email` — endpoint, params, and the "no link without email" fact — [KC-VERIFIED]

Admin-client interface (four overloads,
`integration/admin-client/.../resource/UserResource.java:210-263`):

```java
void executeActionsEmail(List<String> actions);
void executeActionsEmail(List<String> actions, @QueryParam("lifespan") Integer lifespan);
void executeActionsEmail(@QueryParam("client_id") String clientId,
                         @QueryParam("redirect_uri") String redirectUri,
                         @QueryParam("lifespan") Integer lifespan, List<String> actions);
void executeActionsEmail(@QueryParam("client_id") String clientId,
                         @QueryParam("redirect_uri") String redirectUri, List<String> actions);
```

REST: `PUT /admin/realms/{realm}/users/{id}/execute-actions-email`. Server implementation
(`services/.../resources/admin/UserResource.java:1025-1060`):

- Requires `manage-users`; user must be **enabled** and have an **email**
  (`verifySendEmailParams`, `:1281-1310`).
- Builds an `ExecuteActionsActionToken(userId, email, expiration, actions, redirectUri, clientId)`,
  serialises it into a `login-actions/action-token?key=...` link, and calls
  `EmailTemplateProvider.sendExecuteActions(link, ...)`, then **`return Response.noContent()`**
  (`:1038-1057`). **The link is never returned to the API caller** — this is the definitive
  "no supported way to get the link without sending the mail" evidence.
- `redirect_uri` is optional but **requires** `client_id`, and is validated against that
  client's registered redirect URIs via `RedirectUtils.verifyRedirectUri` (`:1290-1310`). If
  both are null there is no link-back page after the actions.
- `lifespan` defaults to `realm.getActionTokenGeneratedByAdminLifespan()` (12 h)
  (`:1311-1313`; admin-client javadoc "default value is 12 hours",
  `UserResource.java:216-217`).

Community confirmation this is by design: discussion **#30517** ("execute-actions-email without
sending email") has no maintainer answer and the asker self-solved with a custom
`ResourceProvider`; discussion **#37964** (GET to retrieve the link) is unanswered.

### 3b. `kc_action` AIA and plain first-login — why they don't help — [KC-VERIFIED / ASSUMPTION]

Application-Initiated Actions (`kc_action=UPDATE_PASSWORD` on the authorization endpoint) and
any plain OIDC authorization redirect both begin with **browser authentication**. A user ASR
just created has **no password**, so they cannot authenticate to reach either flow. [KC-VERIFIED
for the AIA mechanics via the official docs on Application Initiated Actions; the "no
credential → cannot start" consequence is [ASSUMPTION] but follows directly.] Conclusion: the
**action-token link is the only credential-free entry point** for a brand-new user — which is
precisely what `execute-actions-email` mints.

### 3c. What happens when the action-token link is clicked — [KC-VERIFIED]

`ExecuteActionsActionTokenHandler.handleToken` (`services/.../execactions/ExecuteActionsActionTokenHandler.java:85-121`):

- The token self-authenticates the user (fresh auth session), showing a "Confirm execution of
  actions" info page first (`:88-105`; issue **#25719** requests skipping this intermediate
  page).
- If a `redirect_uri` was set, it is stored so the user is sent there **after** completing the
  actions (`:107-113`).
- Adds each required action (e.g. `UPDATE_PASSWORD`) to the session (`:115`).
- **`user.setEmailVerified(true)`** unconditionally, with the comment *"verify user email as we
  know it is valid as this entry point would never have gotten here"* (`:116-117`).

So: no prior login needed, and clicking **proves the email** even when `VERIFY_EMAIL` is not
among the actions. ASR's current set-password mail already both proves the email and sets the
password.

### 3d. `emailVerified` via admin API vs `VERIFY_EMAIL` — [KC-VERIFIED]

`emailVerified` is a plain field on `UserRepresentation`; the admin API can set it to `true`
directly on create/update. `VERIFY_EMAIL` (via `sendVerifyEmail`,
`UserResource.java:267-291`, or as an execute-actions action) sends a mail and sets it on click.
Because ASR would prove the email itself (Options 1/3), **ASR can set `emailVerified=true`
directly** at KC-user-creation time and skip `VERIFY_EMAIL` entirely.

### 3e. Keycloak Organizations invite (KC 26) — exists, enabled, but not a fit — [KC-VERIFIED / REPO]

Endpoints (`services/.../organization/admin/resource/OrganizationMemberResource.java:125-154`):
`POST .../organizations/{org-id}/members/invite-user` (form `email,firstName,lastName`) and
`.../invite-existing-user` (form `id`). Both call `sendInvitation`
(`OrganizationInvitationResource.java:166-190`), which builds an `InviteOrgActionToken` link and
mails it via `EmailTemplateProvider.sendOrgInviteEmail(...)`, returning `204`. The link is
stored on a persistent `OrganizationInvitationModel` (`:180`) but I found **no documented admin
GET that returns it**, and the REST call returns no body.

Why it is not the mechanism here: the invite targets **organization membership + registration**,
sends its own KC email (same "can't extract the link" limitation), and the target is not
freely controllable. **[REPO]** The dev realm *does* enable Organizations
(`organizationsEnabled: true`, two example orgs, `quarkus-realm.json:2550-2610`), but ASR code
never creates or invites into organizations today (see `participant-acceptance-requirements.md`
§2/§3f — org provisioning is [PLAN], `ApplicantAccountProvisioner.java:9-10`).

### 3f. Custom Keycloak extension that returns the link — [KC-VERIFIED shape / ASSUMPTION for fit]

The known pattern (used by the community precisely because of 3a): a `RealmResourceProvider`
exposing a custom REST endpoint that builds the same `ExecuteActionsActionToken` +
`LoginActionsService.actionTokenProcessor` link and **returns it** instead of emailing.
`ApitechFR/keycloak-execute-actions-api` does exactly this — `PUT /realms/{realm}/execute-actions`
taking `userId, clientId, redirectUri, actions` and returning the link, "works exactly the same
as `execute-actions-email` from Keycloak source code" minus the send (README). It couples to KC
internal token classes, so it is version-sensitive.

**Maintained off-the-shelf alternative: `p2-inc/keycloak-magic-link`** — [KC-VERIFIED against its
repo, 2026-07-15]. Phase Two's magic-link extension exposes
`POST /realms/{realm}/magic-link` (requires `manage-users`), body params
`email, client_id, redirect_uri, expiration_seconds, force_create, update_profile,
update_password, send_email`. With `send_email=false` (the default) it **returns the link in the
JSON response** (`{user_id, link, sent}`) instead of mailing it; the link is an **action token**
that logs the user in and, with `update_password=true`, forces `UPDATE_PASSWORD` as a required
action. `force_create=true` even creates the user on the fly. `main` builds against
`keycloak.version=26.6.3` — matches this repo's 26.6.2 image. **License caveat: Elastic License
2.0**, not Apache — internal use is permitted, but ELv2 forbids offering the software's
functionality to third parties as a hosted/managed service; whether ASR-as-dataspace-infra
crosses that line needs a legal read before adoption.
**[REPO]** Shipping it is feasible: the repo already builds a custom KC image that copies
`providers/*` into `/opt/keycloak/providers/` and runs `kc.sh build`
(`keycloak/docker/Dockerfile:12,20-24,37`), the same slot the keycloakify theme uses.

### 3g-bis. Passkey-first invites — [KC-VERIFIED feature status / ASSUMPTION on action wiring]

Product direction (2026-07-15): user self-service MUST allow password reset, and the target
credential story is **passkey-first + 2FA** (cf. Entra's passkey-first default). The dev realm's
current login settings (`resetPasswordAllowed:false` etc.) are **not indicative** — there is no
prod-state realm yet.

- **[KC-VERIFIED]** Passkeys are a fully supported feature in current KC 26.x (server admin
  guide: "Passkeys" section — conditional UI/autofill, modal UI, "LoginLess WebAuthn",
  "Registering WebAuthn credentials using AIA").
- The registration required actions are `webauthn-register` (2FA) and
  `webauthn-register-passwordless` (passkey usable as first factor) [ASSUMPTION on exact alias
  strings — from KC required-action provider ids, not re-verified in 26.6 source].
- `execute-actions-email` takes an arbitrary list of enabled required-action aliases (§3a), so
  the SAME credential-free invite link can force `webauthn-register-passwordless` (+
  `webauthn-register` or `CONFIGURE_TOTP` for 2FA) **instead of** `UPDATE_PASSWORD` — the whole
  Option-1 flow is credential-type-agnostic. [ASSUMPTION: that the realm must have those
  required actions enabled and the passwordless browser flow configured; needs a realm-config
  spike.]
- **Impact on Option 3b**: `p2-inc/keycloak-magic-link` exposes only `update_profile` /
  `update_password` booleans — **no arbitrary action list** — so passkey-first would require
  forking/extending it. This weakens 3b relative to Option 1, whose `executeActionsEmail`
  already accepts any action list.
- **Recovery under passkey-first**: the built-in reset-credentials flow is password-centric;
  losing the passkey device needs either a customized reset flow or an ASR-side re-invite
  (§5b path 2 — `ensureAccount` reuse + re-trigger works for passkeys exactly as for
  passwords, since the probe would check for the relevant credential type).

### 3g. Realm/token parameter details worth pinning — [KC-VERIFIED / REPO]

- After completing actions, KC shows an "Your account has been updated" page and, if a valid
  `redirect_uri`/`client_id` were supplied, a link/redirect back to that client
  (`UserResource.java` javadoc `:230-233`; handler `:107-113`).
- `redirect_uri` MUST be a registered redirect URI of the given `client_id`
  (`verifySendEmailParams` → `RedirectUtils.verifyRedirectUri`, `:1305-1309`). `asr-demo-frontend`
  already allows `http://localhost:*` (`quarkus-realm.json:769`), so a link-back into the ASR
  frontend is available in dev without realm changes.
- Set-password link lifespan is configurable per call (`lifespan` seconds) or defaults to the
  realm admin action-token lifespan (12 h).

---

## 4. Part C — implementation options

All three keep the invariant "ASR never collects credentials" — password entry always happens
inside Keycloak.

### Option 1 — ASR confirmation token, KC user created on click, reuse existing set-password mail *(recommended)*

Sequence:

1. **Intake**: persist the `OnboardingRequest` (`Submitted`) **and** a new
   `EmailConfirmation(token=UUID, requestId, email, expiresAt, consumedAt)` entity. **Do NOT
   create the KC user.** Send ASR's own mail (existing Quarkus Mailer + a new Qute template)
   with a link `…/onboarding/confirm?token=<uuid>` back into ASR.
2. **Click**: ASR resolves the request by token, checks expiry/consumed, marks the email proven,
   and **now** calls the provisioner to create the KC user with `emailVerified=true` (§3d), then
   the existing `executeActionsEmail(UPDATE_PASSWORD)` path fires (optionally with
   `client_id=asr-demo-frontend` + `redirect_uri` back to ASR so completion is observable, §5).
3. Keycloak sends its set-password mail; the applicant clicks, sets a password inside KC.

State ASR persists: the new `EmailConfirmation` (token + expiry + consumed). Tokens involved:
ASR's UUID (email proof) then Keycloak's action token (set-password).

- Pros: **no Keycloak extension**; reuses the mailer and the admin-client call already in the
  repo; moves KC user creation from intake to post-confirmation, which is the whole point and
  which resolves TDR-CORE-0110 RdN Q1 (no unverified IdP accounts); the KC handler still hard-sets
  `emailVerified=true` on click, so the address is double-assured.
- Cons: **two sequential emails** (ASR confirm, then KC set-password). Refactor: the current
  code creates the account in `provision()` during intake (`OnboardingRequestServiceImpl.java:339-343`)
  and mails via the `Submitted` event observers — that ordering has to move behind the
  confirmation click. `ensureAccount`'s reuse-or-create and the bulk-import saga (ADR-00025)
  assume provisioning happens at intake; bulk import (admin-created rows) probably should keep
  provisioning at import time and skip the confirm step (it is already gate-exempt).

### Option 2 — no ASR email; one KC email doubles as proof + set-password

Keep KC user creation at intake (`emailVerified=false`) but drop ASR's `onboarding-submitted`
mail and call `executeActionsEmail(client_id=asr-demo-frontend, redirect_uri=<asr>, [UPDATE_PASSWORD])`.
The single KC mail proves the email on click (§3c) and sets the password; ASR learns of
completion from the redirect back (§5).

- Pros: smallest change; one email; no new entity.
- Cons: **does not satisfy the stated requirement** ("ASR sends the email itself with a token")
  and does **not** fix the unverified-account concern — the KC account still exists before any
  proof. Listed for completeness / as a fallback.

### Option 3 — custom KC SPI returns the link; ASR sends one branded mail

Ship a `RealmResourceProvider` (§3f) that returns an execute-actions link. Flow: intake persists
request only (no KC user); ASR sends its own single mail — but the link it embeds is the KC
action-token link obtained from the custom endpoint (ASR first creates the user with
`emailVerified=true`, then asks the SPI for the `UPDATE_PASSWORD` link). One click lands the user
straight in KC set-password.

- Pros: **one** ASR-branded email; ASR controls copy/branding/routing end to end; no double
  mail; still no credentials in ASR.
- Cons: a Keycloak extension to build, test, and version-track against KC internals
  (`ExecuteActionsActionToken`, `LoginActionsService`); more moving parts than Option 1 for a
  marginal UX gain (one email vs two).

**Option 3b — same shape, no link in the email at all** *(cleanest single-email variant)*:
use `p2-inc/keycloak-magic-link` (§3f) instead of writing an SPI, and generate the KC link at
**click time**, not send time. Flow: intake persists request + `EmailConfirmation` token, ASR
sends its one mail with the ASR token link (as in Option 1); on click ASR verifies the token,
calls `POST /realms/{realm}/magic-link` with `force_create=true, update_password=true,
send_email=false, redirect_uri=<asr>`, and **302-redirects the browser to the returned link** —
the user lands directly in KC, logged in, forced into set-password. One email, no second mail,
the KC action token is minted fresh at click (no expiry race between the two tokens), and ASR
still never sees credentials.
- Pros of 3b over 3: maintained extension (tracks KC 26.6.x) instead of home-grown SPI; KC link
  never sits in an inbox; single email.
- Cons: ELv2 license needs a legal check (§3f); third-party dependency inside the KC image;
  magic-link *authenticates* the user (a session exists even if they abandon set-password —
  though `UPDATE_PASSWORD` as required action still blocks normal logins until done
  [ASSUMPTION — verify required-action gating on that path]).

### Recommendation

**Option 1 now**, because it needs no new Keycloak code, reuses the repo's existing mailer and
admin-client call, and is the minimal change that both meets the requirement and closes the
TDR-CORE-0110 fake-account concern. **Option 3 later** only if the two-email UX is judged
unacceptable. Avoid Option 2 as the primary design (fails the requirement), though its
`redirect_uri`/`client_id` trick is worth adopting inside Option 1 for completion detection.

---

## 5. How ASR learns the KC steps completed — [KC-VERIFIED / REPO]

Three realistic mechanisms, cheapest first:

1. **Redirect back to ASR** *(simplest)*: pass `client_id=asr-demo-frontend` + a `redirect_uri`
   into ASR on the `executeActionsEmail` call; after the user finishes the required actions KC
   redirects there (§3c handler `:107-113`; must be a registered redirect URI, §3g). ASR's
   landing page records "password set". Caveat: a redirect proves the browser reached ASR, not
   strictly that the credential persisted — pair with (3) for certainty.
2. **Poll the admin API for a password credential**: ASR already has exactly this logic —
   `hasPasswordCredential(sub)` reads `users().get(sub).credentials()` for a `PASSWORD` entry
   (`KeycloakApplicantAccountProvisioner.java:80-83`). A cheap poll or an on-login check can flip
   ASR state.
3. **Custom Event Listener SPI**: a provider reacting to `UPDATE_PASSWORD` / `EXECUTE_ACTIONS`
   events and calling back to ASR. **[REPO]** Not wired today — the realm has
   `eventsEnabled: false` and only `jboss-logging` as a listener
   (`quarkus-realm.json:1669-1675`) — so this is the heaviest option (new SPI + realm config).

Recommendation: (1) for UX + (2) for the authoritative check; defer (3) unless a
push notification becomes necessary.

---

## 5b. Abandoned accounts and re-entry paths — [REPO / KC-VERIFIED / ASSUMPTION]

Whichever option is chosen, some applicants will stall mid-flow. Two distinct abandonment
states, with different remedies:

**(a) Never clicks the ASR confirmation mail** (Options 1/3b only): **no KC account exists yet**
— nothing to clean up in the IdP (this is the very benefit of deferring creation). ASR-side:
the `EmailConfirmation` expires; remedy is an ASR-owned "resend confirmation" action (self-serve
or admin) minting a fresh token. Pure ASR machinery.

**(b) KC account created, password never set** (all options; also today's live behaviour once
the 12 h set-password link expires): a password-less, enabled account sits in KC. Re-entry
paths:

1. **Built-in "Forgot password" (reset-credentials flow)** — works for password-less users: the
   flow is identify-user → send reset mail → action token → `UPDATE_PASSWORD`; no existing
   credential is required [ASSUMPTION for the no-credential detail — flow definition has no
   password check, not separately tested]. The dev realm currently has
   `resetPasswordAllowed: false` (`quarkus-realm.json:39`), but that is not indicative — there
   is no prod-state realm yet, and product direction is that self-service password reset WILL be
   enabled (§3g-bis). `loginWithEmailAllowed: true` (`:37`) already lets the user identify by
   email — essential, since the system username `applicant-<UUID>` is never shown to them. With
   reset enabled, the invite mail can simply say "link expired? go to <login>, click Forgot
   password" — zero ASR code. Caveat: this flow is password-centric; under passkey-first
   (§3g-bis) recovery needs a customized reset flow or the ASR re-invite (path 2).
2. **ASR-side resend** — machinery already exists: `ensureAccount` deliberately reuses
   password-less accounts and reports them as newly-created so `triggerSetPassword` re-fires
   (`KeycloakApplicantAccountProvisioner.java:63-83`); an explicit "resend invite" endpoint/admin
   button is a thin wrapper over it.
3. **Reaping** — optional hygiene job: list users without a `PASSWORD` credential older than X
   (probe already exists, `hasPasswordCredential`), delete + re-arm the ASR confirmation. Only
   worth it if stale password-less accounts become a real problem; (1)+(2) make them harmless.

Note the trade-off: option (1) is self-service and zero-code but is realm-wide — ANY user gets
a forgot-password path (that is normal and probably desired anyway). Option (2) keeps control in
ASR but needs a UI affordance. Recommended: enable `resetPasswordAllowed` regardless (standard
practice) + mention it in the invite mail; add the ASR resend button only if support tickets
demand it.

Historical note: the same "generate the action-token link yourself" question was asked on Stack
Overflow in 2021 (KC ~12, https://stackoverflow.com/questions/67006007/) — the answers there
(use `execute-actions-email`, or write a custom endpoint) match §3a/§3f exactly; nothing has
changed in 26.6.

---

## 6. Verified vs assumed — quick ledger

- **[KC-VERIFIED]** execute-actions-email returns 204 with no link (source `UserResource.java:1042-1057`);
  click self-authenticates + sets `emailVerified=true` (`ExecuteActionsActionTokenHandler.java:116-117`);
  redirect_uri must match client redirect URIs (`:1305-1309`); 12 h default lifespan; Organizations
  invite endpoints exist and email a link (`OrganizationInvitationResource.java:166-190`); custom
  SPI can return the link (community extension, source-consistent with §3a).
- **[REPO]** account created at intake `emailVerified=false`; two intake mails today; ASR has its
  own mailer; no confirmation-token entity; KC 26.6.2 pinned; Organizations enabled in realm but
  unused by ASR code.
- **[ASSUMPTION]** "no credentials → AIA/plain-login unusable for a fresh user" (follows from AIA
  requiring authentication, not separately tested); the exact refactor cost of moving
  provisioning behind the confirm click (depends on the bulk-import saga, ADR-00025).
- **Version caveat**: all KC facts read at **26.6.2**; the action-token internals and the
  Organizations invite/`OrganizationInvitationModel` shape are relatively new and can shift
  between minors — re-verify a custom SPI (Option 3) against the exact image tag.

---

## 7. Source index

### Repo — Part A
- `keycloak/docker/Dockerfile:9,12,20-24,34,37` — KC 26.6.2 image + `providers/*` slot.
- `asr-service/pom.xml:16,88` — Quarkus 3.36.0, `quarkus-keycloak-admin-rest-client`.
- `asr-service/src/main/java/org/bdinetwork/asr/onboarding/internal/OnboardingRequestServiceImpl.java:188-198,291-343,350-356` — intake persist/provision/announce.
- `.../onboarding/internal/keycloak/KeycloakApplicantAccountProvisioner.java:32-34,63-75,80-83,103-111,159-176` — KC user create, set-password trigger, credential probe.
- `.../onboarding/ApplicantAccountProvisioner.java:9-11,22-29` — neutral port (org deferred).
- `.../onboarding/internal/ApplicantSetPasswordListener.java:27-32` — AFTER_SUCCESS set-password.
- `.../onboarding/internal/EmailOnboardingRequestListener.java:25-53` — ASR's own status mails.
- `.../onboarding/internal/OnboardingStatusChangedEvent.java:26-28` — carries `newlyCreatedAccountSub`.
- `.../email/internal/SmtpEmailProvider.java:10-44`, `spi/EmailProvider.java`, `spi/EmailRequest.java:11` — ASR mailer.
- `asr-service/src/main/resources/application.properties:83-90` — dev-only admin client.
- `asr-service/src/dev-services/keycloak/quarkus-realm.json:763-769,1660-1668,1669-1675,2548-2610` — frontend redirect URIs, SMTP, events, Organizations.
- `bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0110-applicant-keycloak-account-provisioned-at-intake.md:1-22` — intake-provisioning decision + RdN fake-account concern.
- `docs/ai/research/participant-acceptance-requirements.md` — approve is a dead end; org provisioning is [PLAN].

### Keycloak 26.6.2 source (github.com/keycloak/keycloak, tag `26.6.2`) — Part B
- `integration/admin-client/src/main/java/org/keycloak/admin/client/resource/UserResource.java:210-291` — `executeActionsEmail`/`sendVerifyEmail` overloads.
- `services/src/main/java/org/keycloak/services/resources/admin/UserResource.java:1025-1060,1281-1313` — server impl (204, link built + emailed, redirect validation, lifespan default).
- `services/src/main/java/org/keycloak/authentication/actiontoken/execactions/ExecuteActionsActionTokenHandler.java:85-121` — click behaviour, `setEmailVerified(true)`.
- `services/src/main/java/org/keycloak/organization/admin/resource/OrganizationMemberResource.java:125-154` — invite-user / invite-existing-user.
- `services/src/main/java/org/keycloak/organization/admin/resource/OrganizationInvitationResource.java:96-190` — invite link build + email.

### Keycloak docs / community
- Admin REST API reference: https://www.keycloak.org/docs-api/latest/rest-api/index.html (Users → execute-actions-email).
- Admin-client javadoc: https://www.keycloak.org/docs-api/latest/javadocs/org/keycloak/admin/client/resource/UserResource.html
- Discussion #30517 (execute-actions-email without sending): https://github.com/keycloak/keycloak/discussions/30517
- Discussion #37964 (GET the action-token link): https://github.com/keycloak/keycloak/discussions/37964
- Issue #25719 (skip the intermediate confirm page): https://github.com/keycloak/keycloak/issues/25719
- Community extension returning the link: https://github.com/ApitechFR/keycloak-execute-actions-api
- Phase Two magic-link extension (returns action-token link, `send_email=false` default, ELv2,
  builds against KC 26.6.3): https://github.com/p2-inc/keycloak-magic-link — README (endpoint,
  params, `manage-users`), `COPYING` (Elastic License 2.0), `pom.xml` (`keycloak.version` 26.6.3).
