---
title: "Browser frontend auth — BFF vs pure SPA with browser-held JWTs (mid-2026)"
date: 2026-07-16
scan_date: 2026-07-16
branch: feat/COMP-217-tls-dns01-wildcard
author: web research agent (team-lead task)
status: research note — external web survey, primary sources; not a decision record
repo: /Users/hartmut/workspaces/BDI/CNCL-BDI
stack: Quarkus (asr-service) + Keycloak (OIDC) + emerging Vue frontend (asr-frontend/)
---

# Browser frontend auth: BFF vs browser-held JWTs

Informs the upcoming auth architecture decision for the emerging Vue frontend
(`asr-frontend/`). Backend is Quarkus `asr-service` with `quarkus-oidc` already on the
classpath; Keycloak is the OIDC provider. As of this scan `asr-frontend/` holds **only a
design prototype** — HTML export, screenshots, a `support.js`, no `package.json`, no `.vue`
sources, no auth code — so this is a **greenfield** auth decision, not a migration. **[IMPL]**

Claim tags:

- **[STATED]** — verbatim / directly asserted in the cited source, fetched this session (2026-07-16).
- **[INFER]** — my synthesis across sources, not verbatim.
- **[IMPL]** — found in this repo's code/config this session.

---

## TL;DR — recommendation and the "extra attack surface" verdict

**Recommendation: BFF.** Use the **Quarkus `quarkus-oidc` `web-app` (Authorization Code +
PKCE) flow as the backend-for-frontend**: Keycloak login happens server-side, tokens live in
an **encrypted, `HttpOnly`, `__Host-`-prefixed session cookie** that JavaScript can never
read, and the Vue SPA calls the API **same-origin** so CORS is not even needed. This is the
top-ranked architecture in the IETF browser-apps BCP and it is **nearly free** on this stack:
Quarkus' `DefaultTokenStateManager` already encrypts the OIDC tokens into the cookie and
refreshes them automatically. **[STATED/INFER]**

**Verdict on "BFF is unnecessary overhead — now you have both a session AND a JWT, extending
the attack surface":** it does not hold up. Two rebuttals:

1. **It is not "session AND JWT both exposed."** With Quarkus' encrypted-cookie
   `TokenStateManager` there is **one credential in the browser — a single opaque, encrypted,
   `HttpOnly` cookie** — and the JWTs live *inside* it, unreadable by JS. The SPA never holds
   a token. There is no second browser-side secret to steal. **[INFER, from Quarkus docs]**
2. **The two surfaces are not equivalent.** A cookie+session is an **old, well-understood
   surface with first-class platform defenses**: `HttpOnly` (JS cannot read it), `Secure`,
   `SameSite=Strict/Lax`, and the `__Host-` prefix, all enforced by the browser. A
   **browser-held JWT has no platform defense against XSS at all** — and the IETF BCP is blunt
   that XSS defeats *every* browser-token scheme, including in-memory storage, short lifetimes,
   refresh-token rotation, and even DPoP, because an XSS attacker can silently mint *fresh*
   tokens via a hidden-iframe code flow, for which "there are no practical security mechanisms."
   The BFF removes the exfiltratable artifact entirely and downgrades XSS from "attacker steals
   long-lived portable tokens" to "attacker can only ride the session live, in the user's
   browser, behind SameSite/CSRF defenses." That is a strictly smaller, better-defended
   surface. **[STATED — browser-apps §5.1.3; §6.1.4.2]**

The honest cost of BFF is real but small on this stack: one extra network hop (mitigated by
same-origin co-location), and CSRF now in scope (mitigated by `SameSite` + `__Host-`, which you
want anyway). See §5 for the steelman and §6 for what each option costs to build.

---

## 1. Document status as of 2026-07-16 (verify-the-spec)

| Document | 2026 status | Note |
|---|---|---|
| **OAuth 2.0 for Browser-Based Apps** (`draft-ietf-oauth-browser-based-apps`) | **draft v27** (v26 published 2025-12-04); **IESG-approved as BCP**, not yet an RFC | This is the document that owns the BFF-vs-SPA question. Approved but awaiting RFC number. **[STATED]** |
| **RFC 9700** — Best Current Practice for OAuth 2.0 Security | **RFC, published Jan 2025** | Was `draft-ietf-oauth-security-topics`; now a real RFC. **[STATED]** |
| **OAuth 2.1** (`draft-ietf-oauth-v2-1`) | **draft v15** (2026-03-02), still a draft | WG consensus on all major changes; Okta/Entra/Auth0/Spring already implement. Implicit flow removed; PKCE required. **[STATED]** |
| RFC 6749 / 6750 (OAuth core / Bearer), RFC 7636 (PKCE), RFC 9449 (DPoP) | RFCs, current | PKCE and DPoP are stable RFCs. |
| RFC 6265bis (cookies: `SameSite`, `__Host-`) | still draft, but `SameSite`/`__Host-` shipped in all major browsers | Platform reality outruns the RFC. **[INFER]** |

**Surprising finding #1:** the browser-based-apps document is **further along than "just a
draft"** — it is IESG-approved Best Current Practice (v27). Its architecture ranking should be
treated as settled IETF guidance, not speculative. **[STATED/INFER]**

---

## 2. What the IETF BCP actually says (the crux)

`draft-ietf-oauth-browser-based-apps` defines three architectures in **decreasing order of
security** (§6):

1. **Backend-For-Frontend (BFF)** (§6.1) — a confidential server-side client does the full
   OAuth flow and **proxies all resource requests**; the browser holds only a session cookie.
2. **Token-Mediating Backend** (§6.2) — a confidential backend acquires tokens, then **hands
   them to the SPA**, which calls resource servers directly.
3. **Browser-based OAuth 2.0 client** (§6.3) — the SPA is a **public client** and does the
   whole flow in-browser (this is the keycloak-js model).

It **"strongly recommends" the BFF** "for business applications, sensitive applications, and
applications that handle personal data." **[STATED — §6.1.4.3]** (An association/onboarding
registry handling legal-entity and personal data sits squarely in that category. **[INFER]**)

### 2.1 The XSS argument that reframes "extra attack surface"

The BCP enumerates four XSS attacker capabilities (§5.1). This is the heart of the matter:

- **§5.1.1 Single-execution token theft** — attacker "obtains and exfiltrates the client's
  current tokens" in one pass.
- **§5.1.2 Persistent token theft** — attacker "sets up the necessary handlers to steal the
  application's tokens on a continuous basis," **defeating short lifetimes and rotation**.
- **§5.1.3 Acquisition of new tokens** (the decisive one) — attacker "injects a hidden iframe
  and launch[es] a silent Authorization Code flow," obtaining fresh tokens "indistinguishable
  from a legitimate Authorization Code flow." The BCP states **"there are no practical security
  mechanisms for frontend applications that counter this attack scenario."** **[STATED]**
- **§5.1.4 Proxying requests via the browser** — attacker sends requests to the resource
  server "directly from within the OAuth client application running in the user's browser."

**Why this reframes the counter-argument:** the team's worry is that BFF *adds* surface. But
§5.1.3 says a browser-held token can **never** be protected against XSS — not by in-memory
storage, not by rotation, not by DPoP. So the "SPA-with-JWT is simpler / smaller surface"
position is choosing an architecture whose central secret is **undefendable** against the most
common web vulnerability. The BFF's §5.1.4 residual (proxying live requests through the browser)
is a **strictly weaker** attacker position: it is live-only, ends with the session, cannot be
replayed elsewhere, and runs into `SameSite`/CSRF defenses. **[STATED/INFER — §5.1, §6.1.4.2]**

### 2.2 BFF requirements the BCP mandates (§6.1.3.2 / §6.1.2.3)

- Cookies **MUST** set `Secure` and `HttpOnly`; **SHOULD** set `SameSite=Strict`; **SHOULD**
  set `Path=/`; **SHOULD NOT** set `Domain`; **SHOULD** use a `__Host-` prefix. **[STATED]**
- Session may be **server-side** (gives active revocation) *or* **client-side** if tokens exist
  only server-side (revocation then via token expiry). **[STATED]** — this legitimizes the
  Quarkus encrypted-cookie model (no server session store) as a valid BFF.
- CSRF defenses (§6.1.3.3): `SameSite` cookies, and/or CORS-with-required-custom-header, and/or
  anti-forgery tokens. **[STATED]**

### 2.3 DPoP / sender-constrained tokens do not rescue browser storage

RFC 9449 DPoP binds a token to a key. But the BCP (§5.2.2) notes that under XSS "when the
attacker obtains a fresh access token … they can set up DPoP … using an attacker-controlled key
pair," and for the token-mediating backend (§6.2.4.3.2) sender-constraining "is not trivial …
out of scope." **DPoP mitigates token *replay/theft* but not the silent-acquisition XSS path,
so it does not close the gap for browser-held tokens.** **[STATED]**

---

## 3. Corroborating primary sources

- **RFC 9700 (OAuth Security BCP, Jan 2025):** public clients **MUST use PKCE** (confidential
  clients: RECOMMENDED); refresh tokens for public clients **MUST be sender-constrained or
  rotated** (§2.2.2). It deliberately **does not dictate browser token-storage** — it defers the
  SPA specifics to the browser-based-apps document. **[STATED]** So "the security BCP is fine
  with SPAs holding tokens" is not a claim RFC 9700 makes.
- **OWASP HTML5 Security Cheat Sheet:** "**Do not store session identifiers in local storage as
  the data is always accessible by JavaScript.**" and "**A single Cross Site Scripting can be
  used to steal all the data in these objects** … not [to] store sensitive information in local
  storage." Recommends `HttpOnly` cookies instead. **[STATED]**
- **OWASP Session Management Cheat Sheet:** session cookies should set `HttpOnly` (JS "cannot
  access the cookies via `document.cookie`"), `Secure`, and `SameSite=Strict` (preferred) or
  `Lax`; use the **`__Host-` prefix** (requires `Secure`, no `Domain`, `Path=/`). Do **not**
  store session IDs in `localStorage`/`sessionStorage`. **[STATED]**
- **Keycloak JavaScript adapter (keycloak-js) docs:** "Both access and refresh token are stored
  **in memory and are not persisted** in any kind of storage … these tokens **should never be
  persisted to prevent hijacking attacks**." The client "**has to be a public client** as there
  is no secure way to store client credentials in a client-side application." PKCE `pkceMethod`
  **defaults to `S256`**. Silent `check-sso` (hidden-iframe SSO) "**is not supported and falls
  back**" under third-party-cookie blocking (Safari 13.1+, and increasingly the default
  elsewhere). **The adapter does not mention or support BFF.** **[STATED]**

**Surprising finding #2:** keycloak-js itself already concedes the SPA model's two weakest
points — it keeps tokens in memory *because persistence enables hijacking* (i.e. it agrees
storage is the problem), and its silent-SSO refresh mechanism **is being broken by browsers'
third-party-cookie clampdown**, which erodes seamless token refresh in the pure-SPA model going
forward. **[INFER]**

---

## 4. This stack: what Quarkus + Keycloak give you for free

`asr-service` already depends on `quarkus-oidc` (and `quarkus-oidc-client`,
`quarkus-keycloak-admin-rest-client`). Current OIDC config is minimal (`%dev` devui grant
`code`; `%test` tenant disabled) — **application-type is not yet pinned**, so either direction
is open. **[IMPL — asr-service/pom.xml, application.properties]**

**Quarkus `quarkus-oidc` `web-app` mode IS a BFF, and most of the BFF work is built in:**

- `quarkus.oidc.application-type=web-app` runs the **server-side Authorization Code flow**;
  Quarkus handles the redirect to Keycloak and the code exchange. Same-origin means **CORS is
  not needed**. **[STATED — Quarkus OIDC code-flow guide]**
- **`DefaultTokenStateManager` encrypts the ID/access/refresh tokens into an encrypted session
  cookie** (`quarkus.oidc.token-state-manager.*`). Tokens are **never exposed to JS**. Strategy
  options: `id-token`, `id-refresh-tokens`, or all (default); `split-tokens=true` for the 4 KB
  cookie limit; encryption via `token-state-manager.encryption-secret` (≥32 chars, else derived
  from the client secret). **[STATED]**
- Want **zero token material in the browser at all** (pure server-side session): drop in
  **`quarkus-oidc-db-token-state-manager`** or **`quarkus-oidc-redis-token-state-manager`** and
  the cookie becomes just a session handle. **[STATED]** — this is the "server-side session"
  BFF variant, also blessed by the BCP §6.1.2.3.
- **Automatic refresh**: `quarkus.oidc.token.refresh-expired=true` (+ `refresh-token-time-skew`)
  refreshes the access/ID token from the stored refresh token **server-side**, so the browser
  never touches a refresh token and the broken silent-iframe path is irrelevant. **[STATED]**
- Downstream calls: inject `AccessTokenCredential` / `JsonWebToken` and propagate as
  `Authorization: Bearer …` to bearer-protected services — i.e. the BFF can proxy to an internal
  API tier. **[STATED]**

**Surprising finding #3:** the "extra moving part" the counter-argument fears is **already on
the classpath and largely configured by three properties**. On this exact stack the BFF is not
a new service to build and operate — it is `application-type=web-app` plus cookie hardening.
The encrypted-cookie `TokenStateManager` even gives you a **stateless** BFF (no server session
store), which neutralizes the "BFF makes you stateful" objection. **[INFER]**

**What you'd still hand-build either way:**

- BFF path: pin cookie attributes to `__Host-`/`SameSite=Strict` if not defaulted; a CSRF
  strategy for state-changing calls (SameSite covers most; add a token if you allow `Lax`);
  logout wiring (RP-initiated logout to Keycloak); serving the Vue static assets same-origin.
- Pure-SPA path: keycloak-js init with `pkceMethod:'S256'`, in-memory token handling,
  `updateToken()` before calls, a story for refresh as silent-SSO iframes die (rotation +
  short-lived refresh, or move to BFF anyway), strict **CSP + Trusted Types** as your *only*
  real XSS mitigation, and CORS config on every API. More surface, weaker guarantees.

---

## 5. Steelmanning the counter-argument, then weighing it

| Objection (steelmanned) | Assessment against sources |
|---|---|
| **"Extra moving part / operational cost."** | On this stack it's `application-type=web-app` + cookie config; `quarkus-oidc` is already a dependency. Encrypted-cookie TokenStateManager = **no extra datastore**. Near-zero. **[INFER]** |
| **"Now there's a session AND a JWT — two things to attack."** | False dichotomy. The JWT lives *inside* the one `HttpOnly` encrypted cookie; the SPA holds no token. It's **one** browser-side credential, not two, and it's opaque to JS. **[INFER — Quarkus docs]** |
| **"Statefulness / scaling."** | Encrypted-cookie strategy is **stateless**; only opt into DB/Redis state if you need active server-side revocation. Your choice, not a forced cost. **[STATED]** |
| **"CSRF/session-fixation now in scope."** | Real, but these are **old, solved** problems with platform defenses (`SameSite=Strict`, `__Host-`, session regeneration on login). Contrast: browser-held JWT XSS has **no** platform defense (BCP §5.1.3). Trading an undefendable risk for a well-defended one. **[STATED]** |
| **"Latency hop."** | One same-origin proxy hop, co-located with the API. Negligible next to the security delta. **[INFER]** |
| **"SPA+JWT is the industry-standard simple path."** | It's common, but the IETF BCP ranks it **lowest** (§6.3) and "strongly recommends" BFF for sensitive/personal-data apps (§6.1.4.3); keycloak-js only keeps tokens in memory *because* storage enables hijacking. Simplicity here buys a weaker security posture. **[STATED]** |

**Net:** every concrete cost of BFF is either already paid by the stack or is a
long-solved, platform-defended problem. The pure-SPA "smaller surface" claim rests on a secret
(browser-held tokens) that the governing IETF BCP says cannot be defended against XSS. **[INFER]**

---

## 6. Concrete shape of each option on Quarkus + Keycloak + Vue

**Recommended — BFF via `quarkus-oidc` web-app (same-origin):**

- Keycloak client: **confidential**, standard flow, redirect URIs on the app origin.
- Quarkus: `quarkus.oidc.application-type=web-app`; `token-state-manager` encrypted cookie
  (or DB/Redis for revocation); `token.refresh-expired=true`; `__Host-` + `SameSite=Strict`
  session cookie; RP-initiated logout.
- Vue: served **same-origin** by (or behind) Quarkus; calls `/api/**` with `credentials:
  'same-origin'`; **holds no tokens**; no CORS; no Keycloak JS. CSRF token only if any endpoint
  relaxes to `SameSite=Lax`.
- Free from the stack: login/redirect, code+PKCE exchange, token encryption+storage, refresh,
  bearer propagation to internal services.

**Alternative — pure SPA public client (keycloak-js):**

- Keycloak client: **public**, standard flow, `pkceMethod:'S256'`.
- Vue: keycloak-js, **tokens in memory only** (never `localStorage`), `updateToken()` before
  calls, refresh-token rotation + short refresh lifetime (RFC 9700 §2.2.2), a plan for
  silent-SSO breakage, **strict CSP + Trusted Types** as the sole XSS mitigation.
- asr-service: `application-type=service` (bearer), full **CORS** config.
- Accept: browser-held tokens, undefendable against XSS per BCP §5.1.3; lowest-ranked
  architecture; more to hand-build and operate.

---

## 7. Sources (all fetched/verified 2026-07-16)

- OAuth 2.0 for Browser-Based Apps (draft-ietf-oauth-browser-based-apps, v26/27; IESG-approved BCP): https://datatracker.ietf.org/doc/html/draft-ietf-oauth-browser-based-apps — §5.1 (XSS capabilities), §5.2.2 (DPoP), §6.1–6.3 (architecture ranking), §6.1.3.2 (cookies)
- Working group repo / issue history: https://github.com/oauth-wg/oauth-browser-based-apps
- RFC 9700 — Best Current Practice for OAuth 2.0 Security (Jan 2025): https://datatracker.ietf.org/doc/html/rfc9700 — §2.1.1 (PKCE), §2.2.2 (refresh tokens), §2.6 (CORS)
- OAuth 2.1 (draft-ietf-oauth-v2-1-15, 2026-03-02): https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
- RFC 7636 (PKCE): https://datatracker.ietf.org/doc/html/rfc7636
- RFC 9449 (DPoP): https://datatracker.ietf.org/doc/html/rfc9449
- RFC 6749 / RFC 6750 (OAuth core / Bearer): https://datatracker.ietf.org/doc/html/rfc6749 , https://datatracker.ietf.org/doc/html/rfc6750
- OWASP HTML5 Security Cheat Sheet (Web Storage): https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html
- OWASP Session Management Cheat Sheet (cookie attributes, `__Host-`): https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP Cross-Site Scripting / CSRF Prevention Cheat Sheets: https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html , https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- Keycloak JavaScript adapter (keycloak-js): https://www.keycloak.org/securing-apps/javascript-adapter
- Quarkus OIDC code-flow (web-app) guide + TokenStateManager: https://quarkus.io/guides/security-oidc-code-flow-authentication
- Repo: `asr-service/pom.xml` (quarkus-oidc dependencies), `asr-service/src/main/resources/application.properties` (OIDC config), `asr-frontend/` (design prototype only)
