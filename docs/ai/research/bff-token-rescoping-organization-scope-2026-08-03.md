---
title: How the asr-frontend BFF re-scopes a token to organization:<alias> at runtime — token exchange, and the alternatives
date: 2026-08-03
ticket: COMP-390 ([R2], map COMP-380)
branch: research/comp-390-bff-token-rescoping
author: research agent (wayfinder R2)
status: research note — primary-source survey, not a decision record
---

# Re-scoping the BFF token to `organization:<alias>`

Hartmut's working hypothesis (2026-08-03) was that **the BFF will have to do a token
exchange to switch the token**, with the explicit ask: *"we need to check if Quarkus
allows this."*

**It does. The hypothesis is correct, and it is the best of the five options.** This note
is organised around that answer, with the others kept as comparison.

Every claim is tagged:

- **[SRC]** read in the pinned dependency's own source — `quarkus-oidc`, `quarkus-oidc-common`,
  `quarkus-oidc-client` **3.36.0** sources jars from `~/.m2`, or Keycloak `release/26.4` source
- **[DOC]** stated in official Quarkus / Keycloak / IETF documentation
- **[REPO]** read in this repository
- **[INFER]** my inference, not stated verbatim
- **[UNVERIFIED]** cannot be settled without running it

Versions, established rather than guessed:

- **Quarkus 3.36.0** — `asr-frontend/pom.xml:22` and `asr-service/pom.xml:16` both set
  `<quarkus.platform.version>3.36.0</quarkus.platform.version>` against
  `io.quarkus.platform:quarkus-bom`; `asr-frontend` depends on `io.quarkus:quarkus-oidc`
  with no version override. **[REPO]**
- **Keycloak 26.6.2** — `keycloak/docker/Dockerfile:9,28`
  (`quay.io/keycloak/keycloak:${KC_VERSION:-26.6.2}`) and
  `infrastructure/azure-cluster/keycloak/deployment.yaml:25`
  (`bdi/keycloak:26.6.2`). The image sets `KC_HEALTH_ENABLED`, `KC_METRICS_ENABLED`,
  `KC_EVENT_METRICS_*`, `KC_DB` — and **no `KC_FEATURES`**, so only default-enabled
  features are on. That matters below. **[REPO]**

---

## 0. Answer first

**Yes: Quarkus supports RFC 8693 token exchange, Keycloak 26.6 supports it as a
non-preview feature, and `scope=organization:<alias>` is precisely the knob it is designed
to expose.** The concrete surface is `quarkus-oidc-client` with
`quarkus.oidc-client.<name>.grant.type=exchange`, driven at runtime by
`OidcClient.getTokens(Map<String,String>)` — which puts arbitrary form parameters,
including `subject_token` and `scope`, on the token request. **[SRC]**

**The user experiences nothing.** No redirect, no page reload, no login prompt — a
back-channel call from the BFF to Keycloak. That is the decisive advantage over every
browser-based re-scoping route, all of which cost a full-page navigation and lose SPA
state. §5.

**Nothing is lost from the token.** Keycloak applies **default** client scopes to every
token regardless of the `scope` parameter, and on the `asr-frontend` client `roles`,
`profile`, `email`, `basic` and `acr` are all *default*. So `realm_access.roles` survives,
and with it the **`requestor` role** — the dual-identity case is safe. §6.

**Where the practical cost lives, exactly as the steer predicted:** Quarkus'
`TokenStateManager` has **no update-in-place hook**, so the exchanged token cannot be
written back into the `q_session` cookie. The exchanged token must therefore live
somewhere the BFF owns. The cheapest correct answer is *nowhere*: exchange at the proxy
seam, per request, and cache nothing. §7.

**The one striking consequence:** with the exchange at the proxy seam and the selection in
the URL, the architecture is **identical** to "don't re-scope at all" plus one Keycloak
call per request. The two options are interchangeable behind a single seam
(`ApiProxyResource`), which makes this a **reversible** decision rather than a fork. §8.

**Recommendation: adopt token exchange, at the proxy seam, stateless, and skip the
exchange entirely for single-participant users** — which the 2026-08-03 auto-select
decision makes the common case, because an `organization:*` token for a one-membership
user already names exactly one organization and narrowing it is a no-op. §8.

---

## 1. As-built, re-verified

All four facts handed to this ticket check out.

| Claim | Verdict |
| --- | --- |
| `quarkus.oidc.authentication.scopes` absent entirely from the BFF | **Confirmed.** No occurrence of `authentication.scopes` in any `.properties` or `.java` in the repo. **[REPO]** |
| `link` tenant uses a STATIC `extra-params.kc_action=idp_link:eherkenning-sim`, own `redirect-path=/link/callback`, own `cookie-path=/link` | **Confirmed**, `asr-frontend/src/main/resources/application.properties`. **[REPO]** |
| `reauthenticate(path)` is `window.location.assign(path)` | **Confirmed**, `asr-frontend/src/main/webui/src/auth/index.ts:51`. **[REPO]** |
| `LogoutResource` expires `q_session_link` chunks blind with a configured guess | **Confirmed**, `MAX_LINK_SESSION_CHUNKS = 5` plus the class javadoc. **[REPO]** |

Two further as-built facts that turn out to be load-bearing:

- The BFF forwards the **access** token verbatim: `ApiProxyResource.java:97,108` pulls
  `AccessTokenCredential` off the session and re-attaches it as `Authorization: Bearer …`.
  **There is exactly one place a swapped token would have to be injected**, and it is
  three lines. **[REPO]**
- `quarkus.oidc.roles.source=accesstoken` — the portal's role guard reads
  `realm_access.roles` from the **access** token, so anything that changes access-token
  composition can lock the portal out. Not an issue here (§6), but it is why §6 matters.
  **[REPO]**

### 1.1 Correction: the `/link` hazard is caused by the cookie PATH, not by the tenant

The ticket treats "named tenant" as the hazardous thing. It is not.

Quarkus names the session cookie `q_session` plus the tenant id, unless the tenant id is
the literal `Default`:

```java
public static String getCookieSuffix(OidcTenantConfig oidcConfig) {
    String tenantId = oidcConfig.tenantId().get();
    boolean cookieSuffixConfigured = oidcConfig.authentication().cookieSuffix().isPresent();
    String tenantIdSuffix = (cookieSuffixConfigured || !DEFAULT_TENANT_ID.equals(tenantId)) ? UNDERSCORE + tenantId : "";
```
`io/quarkus/oidc/runtime/OidcUtils.java:215-223` **[SRC]**

`LogoutResource` step 1 already sweeps every incoming cookie whose name
`startsWith("q_session")` at path `/`. The blind expiry exists **solely** because
`quarkus.oidc.link.authentication.cookie-path=/link` stops the browser sending that
cookie to `/logout`. A named or dynamic tenant that leaves `cookie-path` at its default
`/` inherits none of the scar tissue. **[REPO] [SRC]**

Worth stating because it removes a false objection — but it is moot for the recommended
option: **token exchange creates no tenant, no session and no cookie at all.**

---

## 2. PRIMARY: token exchange

### 2.1 Does Quarkus allow it? Yes — `quarkus-oidc-client`, `grant.type=exchange`

`quarkus-oidc` itself has no exchange support (its only hit for "token exchange" is a log
message about the code-to-token exchange). The support is in **`quarkus-oidc-client`**,
which is not currently a dependency of `asr-frontend`. **[SRC] [REPO]**

The grant type is a first-class enum value:

```java
/**
 * 'urn:ietf:params:oauth:grant-type:token-exchange' grant requiring an OIDC client authentication as well as
 * at least 'subject_token' parameter which must be passed to OidcClient at the token request time.
 */
EXCHANGE("urn:ietf:params:oauth:grant-type:token-exchange"),
```
`io/quarkus/oidc/client/runtime/OidcClientConfig.java:87-91` **[SRC]**

Quarkus defaults `subject_token_type` for us:

```java
if (oidcConfig.grant().type() == Grant.Type.EXCHANGE
        && !tokenGrantParams.contains(OidcConstants.EXCHANGE_GRANT_SUBJECT_TOKEN_TYPE)) {
    tokenGrantParams.add(OidcConstants.EXCHANGE_GRANT_SUBJECT_TOKEN_TYPE,
            OidcConstants.EXCHANGE_GRANT_SUBJECT_ACCESS_TOKEN_TYPE);
}
```
`io/quarkus/oidc/client/runtime/OidcClientRecorder.java:196-200` **[SRC]**

And — the crucial part for a **runtime-chosen** scope — arbitrary form parameters can be
passed per call:

```java
/**
 * Get the grant access and refresh tokens with additional grant parameters.
 */
Uni<Tokens> getTokens(Map<String, String> additionalGrantParameters);
```
`io/quarkus/oidc/client/OidcClient.java` **[SRC]**

```java
if (!additionalGrantParameters.isEmpty()) {
    body = copyMultiMap(body);
    for (Map.Entry<String, String> entry : additionalGrantParameters.entrySet()) {
        body.add(entry.getKey(), entry.getValue());
    }
}
```
`io/quarkus/oidc/client/runtime/OidcClientImpl.java:265-270` **[SRC]**

So the call is literally:

```java
Tokens tokens = oidcClient.getTokens(Map.of(
        OidcConstants.EXCHANGE_GRANT_SUBJECT_TOKEN, currentAccessToken,
        OidcConstants.TOKEN_SCOPE, "openid organization:" + alias))
    .await().indefinitely();       // or stay reactive
String narrowed = tokens.getAccessToken();
```

`Tokens` exposes `getAccessToken()`, `getRefreshToken()`, `getAccessTokenExpiresAt()`,
`isAccessTokenExpired()` (`io/quarkus/oidc/client/Tokens.java`). **[SRC]**

**This is the one place in the whole investigation where a runtime-chosen scope value is a
first-class, documented, supported parameter rather than a workaround.** Contrast §4.

Static parameters can also be declared with
`quarkus.oidc-client.<name>.grant-options.exchange.<key>=<value>`
(`OidcClientConfig.grantOptions()`, keyed by grant name lowercased;
`OidcClientRecorder.java:167-195`) — but note `body.add` semantics: a static
`grant-options.exchange.scope` **plus** a runtime `scope` would send the parameter twice.
Pass `scope` at runtime only. **[SRC]**

There is also a **declarative** path — `@AccessToken(exchangeTokenClient = "…")` on a
MicroProfile REST client, or
`quarkus.rest-client-oidc-token-propagation.exchange-token=true`, which wires the current
access token in as `subject_token` automatically
(`quarkus-oidc-token-propagation-common:.../AccessToken.java`). **[SRC] [DOC]** It does
**not** help here: it is static (no runtime `scope`), and `ApiProxyResource` uses a raw
`java.net.http.HttpClient`, not a REST client. **[REPO]** Use the programmatic
`OidcClient`.

Configuration would mirror the pattern the `link` tenant already established — reuse the
confidential `asr-frontend` client and inherit the secret via config expressions:

```properties
quarkus.oidc-client.participant.auth-server-url=${quarkus.oidc.auth-server-url}
quarkus.oidc-client.participant.client-id=${quarkus.oidc.client-id}
quarkus.oidc-client.participant.credentials.secret=${quarkus.oidc.credentials.secret}
quarkus.oidc-client.participant.grant.type=exchange
# An exchange grant has no subject_token at startup; do not pre-acquire.
quarkus.oidc-client.participant.early-tokens-acquisition=false
```

(`early-tokens-acquisition` defaults to `true` and is documented as applying to *filters*
that use `OidcClient`; setting it off for a direct-injection exchange client is
defence against a startup token acquisition that cannot possibly succeed. **[SRC] [INFER]**)

### 2.2 Does Keycloak 26.6 permit it? Yes — Standard Token Exchange V2, supported, on by default

Keycloak's own guide, verbatim:

> Token exchange is the process that allows a client application to exchange one token for
> another token. In {project_name}, two features implement token exchange:
>
> * **Standard token exchange: version 2 (V2)** — This feature is the fully supported token
>   exchange implementation that is **enabled by default** once the {project_name} server
>   is started.
> * **Legacy token exchange: version 1 (V1)** — This preview feature is **not** enabled by
>   default …

> Standard token exchange in {project_name} implements the
> [Token exchange specification (RFC 8693)]. It allows client application to exchange an
> existing {project_name} token created for a specific client for a new token issued to the
> client that triggered the token exchange request. Both clients must be in the same realm.

> === How to enable token exchange
> For standard token exchange, `token-exchange-standard:v2` is enabled by default. However,
> you also need to enable the *Standard token exchange* switch for the client that is
> supposed to send token exchange requests … Note that `requester-client` must be a
> **confidential** client.

`docs/guides/securing-apps/token-exchange.adoc`, `release/26.4` **[DOC]**

This settles the version worry in the steer: **the preview/feature-flag caveat applies to
V1, not V2.** The image sets no `KC_FEATURES` (§ versions above), and V2 needs none.
V1 would additionally require FGAP:v1 — we do not want V1.

**The repo's own realm export corroborates this independently.** Several clients in
`asr-service/src/dev-services/keycloak/quarkus-realm.json` already carry the
per-client switch as an attribute:

```
external-claims-mapper   attributes: { "standard.token.exchange.enabled": "false", … }
asr-service-admin        attributes: { "standard.token.exchange.enabled": "false", … }
org-…-primary            attributes: { "standard.token.exchange.enabled": "false", … }
asr-frontend             attributes: { }          ← absent, i.e. default (disabled)
```
**[REPO]** So the realm change is a single known attribute on one client:
`asr-frontend.attributes."standard.token.exchange.enabled" = "true"`.

And `asr-frontend` satisfies the confidential-client requirement — `publicClient: false`
in the same export. **[REPO]**

**Privilege:** none beyond what the client has. The guide is explicit:

> **Fine-grained admin permissions (FGAP) are not needed for the standard token
> exchange.** We plan to eventually integrate with FGAP for the future … It will not be
> specific only to token exchange as it was in token exchange V1.

**[DOC]** This is a material difference from V1, whose token-exchange *permissions* were
an admin-policy affair. Nothing here goes near `realm-management`, so this does **not**
touch the privilege question COMP-388 settled.

### 2.3 Self-exchange: explicitly supported, explicitly for this purpose

The BFF is exchanging **its own** token. Keycloak names that case and blesses it:

> The `subject_token` sent to the token exchange endpoint must have the requester client
> set as an audience in the `aud` claim. Otherwise, the request would be rejected. **The
> only exception is, if client exchanges his own token, which was issued to it. Exchanging
> to itself might be useful to downscope/upscope the token or filter unneeded token
> audiences and so on.**

**[DOC]** — and the source implements exactly that, keyed on `azp` (`issuedFor`), not `aud`:

```java
protected void validateAudience(AccessToken token, boolean disallowOnHolderOfTokenMismatch, List<ClientModel> targetAudienceClients) {
    ClientModel tokenHolder = token == null ? null : realm.getClientByClientId(token.getIssuedFor());

    if (client.isPublicClient()) { … throw INVALID_CLIENT … }
    …
    //reject if the requester-client is not in the audience of the subject token
    if (!client.equals(tokenHolder)) {
        forbiddenIfClientIsNotWithinTokenAudience(token);
    }
}
```
`services/.../tokenexchange/StandardTokenExchangeProvider.java:147-171`, `release/26.4` **[SRC]**

The BFF's session access token has `azp=asr-frontend`, so `tokenHolder == client` and the
audience check is skipped entirely. The token's current `aud=asr-service` is irrelevant to
admission. **[SRC] [INFER]**

### 2.4 Can the exchanged token carry a scope the original grant did not have? Yes — and this is the favourable direction

This was the steer's critical question. The answer is better than "narrowing is allowed":
in Keycloak's standard exchange the `scope` parameter is **not** constrained by the
original grant at all. It requests the requester client's **optional** client scopes,
freshly:

> **scope**:: _OPTIONAL._ This parameter represents the space-delimited set of OAuth and
> OpenID Connect scopes that the client is requesting. You can use **Optional client
> scopes** of the `requester-client` … Omitting this parameter means that only the
> **Default client scopes** are effectively used.

> The `scope` parameter in the token exchange request **has the same meaning as other
> grants**. … When this parameter is used, the effective client scopes are the default
> scopes together with the Optional client scopes [requested].

> … the `audience` parameter is effectively used for "downscoping" the token … However,
> the **`scope` parameter is used to add optional client scopes and hence it can be used
> for "upscoping" and adding more scopes.**

**[DOC]** `token-exchange.adoc`

On the `asr-frontend` client, `organization` **is** an optional client scope
(`optionalClientScopes: [address, phone, offline_access, organization, microprofile-jwt]`)
**[REPO]** — so `scope=openid organization:CompanyA` on a token-exchange request is
squarely the supported case.

**And the exchange path resolves the `organization` *dynamic* scope.** Verified end to end
in source, not inferred:

1. `StandardTokenExchangeProvider.getRequestedScope` validates the raw `scope` via
   `TokenManager.isValidScope(session, scope, client, null)` (`:182-202`). **[SRC]**
2. The auth session created for the exchange carries the scope as a client note:
   `authSession.setClientNote(OIDCLoginProtocol.SCOPE_PARAM, scope)`
   (`AbstractTokenExchangeProvider.createSessionModel:257-264`). **[SRC]**
3. `TokenManager.attachAuthenticationSession(...)` (`StandardTokenExchangeProvider:231`)
   resolves the effective client scopes from that note through
   `TokenManager.getRequestedClientScopes(session, scopeParam, client, user)` — **which
   contains the organization dynamic-scope branch**:

   ```java
   OrganizationScope orgScope = tryResolveOrganizationScope(session, scopeParam, user);
   …
   return tryResolveOrganizationClientScope(session, user, orgScope, name);
   ```
   `services/.../protocol/oidc/TokenManager.java:672-745`, and
   `tryResolveOrganizationClientScope` → `orgScope.toClientScope(name, user, session)`. **[SRC]**
4. `OrganizationScope.SINGLE` resolves the alias and enforces membership against the real
   user (`getByAlias(alias)` then `organization.isMember(user)`), yielding a
   `ClientScopeDecorator` around the `organization` scope whose
   `oidc-organization-membership-mapper` then writes the claim. **[SRC]**

Two important knock-on findings:

- **Token exchange sidesteps the refresh-path scope reconciliation entirely.**
  `OrganizationScope`'s `nameResolver`/`resolveName` — the mechanism that returns `null`
  and *drops* the scope when the requested scope differs from the previously granted one —
  is reached only through `TokenManager.transformScopes`, which is called **only from
  `refreshAccessToken`** (`TokenManager.java:322-330, 409-421`). The exchange provider never
  calls it. **[SRC]** This is why exchange is cleaner than "refresh with a narrowed scope"
  (§4.4): the same-vs-previous-scope trap simply does not exist on this path.
- **`OrganizationScope.ANY` (the bare `organization` scope) would NOT work here**, because
  its resolver needs the client session's `ORGANIZATION_ATTRIBUTE` note that only the
  interactive organization-selection step sets. `SINGLE` and `ALL` need no such note.
  **[SRC]** Consistent with COMP-381's standing rule: never request bare `organization`.

**[UNVERIFIED]** The chain above is complete in source but has not been executed against a
running 26.6.2 with this realm. It needs one integration test. See §10.

### 2.5 Sharp edges the docs name, and whether they bite us

| Keycloak statement **[DOC]** | Bites us? |
| --- | --- |
| "It is not supported for public clients to send the token exchange requests." | No — `asr-frontend` is confidential. **[REPO]** |
| "Token exchange **never creates a new user session**." (a client session may be created only for a refresh-token request) | Good news. No new session, no new cookie, no logout hazard. |
| Refresh tokens from exchange require the *Allow refresh token in Standard Token Exchange* switch (default `No`); offline tokens never allowed | Only if we ask for `requested_token_type=refresh_token`. §7 recommends not to. |
| Consents: with *Consent required* on, exchange needs prior consent to all requested scopes | `asr-frontend` does not require consent. **[REPO]** |
| Revocation of the subject token does **not** revoke an exchanged *access* token ("the administrator must ensure that access tokens are short-lived") | Realm `accessTokenLifespan: 600` (10 min) **[REPO]**. Acceptable, and per-request exchange (§7) makes the window irrelevant in practice. |
| No support yet for the `resource` parameter, nor for RFC 8693 *delegation* (impersonation only) | Not needed. |
| `audience` filters audiences but cannot add them | Omit it. The exchanged token's `aud` comes from the same `oidc-audience-resolve-mapper` in the `roles` default scope that produces today's `aud=asr-service` **[REPO] [INFER]** — but confirm in the same test (§10). |

---

## 3. Establish (1): can a `web-app` tenant vary `scope` per authorization request instead?

Yes — but every route costs a browser round-trip, which is why exchange wins. Recorded
because the ticket asked, and because it is the fallback if exchange is refused.

### 3.1 `TenantConfigResolver` — the only real hook, and it works

The authorization redirect's `scope` is built at challenge time from the **resolved**
tenant config, not the build-time config:

```java
// scope
codeFlowParams.append(AMP).append(OidcConstants.TOKEN_SCOPE).append(EQ)
        .append(OidcUtils.encodeScopes(configContext.oidcConfig()));
```
`io/quarkus/oidc/runtime/CodeAuthenticationMechanism.java:734-736`, and
`OidcUtils.encodeScopes`/`getAllScopes` at `:705-729`. **[SRC]**

`DefaultTenantConfigResolver` consults the application's `TenantConfigResolver` first and
only falls back to static tenants (`:148-160, 262-286`) **[SRC]** — so a resolver returning
`OidcTenantConfig.builder(base).authentication().scopes("organization:" + alias).end().build()`
varies the scope per request. `authentication().scopes(...)` and `tenantId(...)` are public
builder methods (`AuthenticationConfigBuilder:244,255`; `OidcTenantConfigBuilder:295`),
and `tenantId` defaults to `Default` when unset (`OidcTenantConfigBuilder:697-698`). **[SRC]**

Gotchas: **`scopes(...)` appends, it does not replace** (`AuthenticationConfigBuilder:244-249`,
plus `:92-94` copying the seed config's scopes) — so a static `scopes=` line and a resolver
would both fire. And a dynamic tenant **must** have a tenant id
(`DefaultTenantConfigResolver.java:294-295`). **[SRC]**

When the config for a known tenant id changes, Quarkus either updates the context in place
(no reconnect) or, with `routingContext.put("replace-tenant-configuration-context", "true")`,
replaces it and reconnects; and `routingContext.put("remove-session-cookie", "true")` makes
it clear the session cookie and force re-authentication. Both keys are documented. **[DOC] [SRC]**
`dynamicTenantsConfig` is a `ConcurrentHashMap` with **no eviction**
(`TenantConfigBean.java:34,54,70,82`). **[SRC]**

Incidentally this settles COMP-381's open point 3 analytically: `OidcCommonUtils.urlEncode`
is plain `URLEncoder.encode(value, UTF_8)` (`quarkus-oidc-common:.../OidcCommonUtils.java:220-226`),
which leaves `*` alone and encodes `:` as `%3A` and the separator as `+` — all decoded back
by Keycloak, so **`organization:*` reaches Keycloak intact.** **[SRC]**

### 3.2 `OidcRedirectFilter` — the wrong hook for `scope`

It exists, it can be pinned to `@Redirect(Redirect.Location.OIDC_AUTHORIZATION)`, and its
context is `OidcRedirectContext(RoutingContext, OidcTenantConfig, String redirectUri, MultiMap additionalQueryParams)`.
But `redirectUri` is an immutable String component and the filter can only **add**:

```java
MultiMap queries = redirectContext.additionalQueryParams();
if (!queries.isEmpty()) {
    String encoded = OidcCommonUtils.encodeForm(new io.vertx.mutiny.core.MultiMap(queries)).toString();
    String sep = redirectUri.lastIndexOf("?") > 0 ? AMP : QUESTION_MARK;
    redirectUri += (sep + encoded);
}
```
`CodeAuthenticationMechanism.filterRedirect:280-296` **[SRC]**

Since `scope` is appended unconditionally at `:734`, adding `scope` yields
`…&scope=openid&…&scope=organization:CompanyA` — which OIDC Core §3.1.2.1 forbids
("Request and response parameters defined by this specification … MUST NOT be included
more than once"). **[DOC] [INFER]**

`OidcRedirectFilter` *is* the right hook for other dynamic authorization parameters — a
runtime `kc_action`, `prompt`, `login_hint`. Noting that for the record: it is how the
`link` tenant's static `extra-params` could have been made dynamic.

### 3.3 `forward-params` and `extra-params`

`authentication.forwardParams()` copies named query params off the incoming request into
the authorization request (`CodeAuthenticationMechanism.java:738-749`) — it appends, so
forwarding `scope` hits the same duplication problem. **[SRC]**

`extra-params.scope` is special: `getAllScopes` folds it into the scope *list* rather than
appending a second parameter (`OidcUtils.java:721-726`). And `extraParams` is part of
`OidcTenantConfig`, so it **can** be computed — but only through `TenantConfigResolver`,
the same door as §3.1. There is no independent hook. **[SRC]** So the honest answer to the
ticket's "can `extra-params` be computed rather than declared" is: yes, via
`TenantConfigResolver`, and `authentication.scopes` is the cleaner of the two.

### 3.4 Triggering the re-authentication — and why it costs

Varying the scope only matters if the code flow runs again, and Quarkus resumes from a
valid session cookie instead of challenging. Two first-party levers:

- **`OidcSession.logout()`** — "Perform a local logout without a redirect to the OpenId
  Connect provider" (`io/quarkus/oidc/OidcSession.java:33-38`) **[SRC]**, documented as
  clearing only the local session cookie **[DOC]**. A `GET /participants/select/{alias}`
  resource sets a selection cookie, calls it, and 303s onward; the next request is
  challenged and the resolver computes the scope.
- **`routingContext.put("remove-session-cookie", "true")`** inside the resolver (§3.1) —
  fewer surface parts, but it buries session lifecycle in a config resolver and needs to
  know the current session's scope, which is not on the routing context. **[INFER]**

Either way it is **a full-page browser navigation to Keycloak and back**. Not a login
prompt — the Keycloak SSO cookie is intact and `organization:<alias>` triggers no
organization-selection page (only the bare `organization` scope does) **[SRC]** — but it is
a redirect chain and therefore **a full SPA reload that loses all in-memory client state**
on every switch.

### 3.5 Code-flow step-up (`acr_values`) is not in 3.36

Quarkus 3.36 ships `@AuthenticationContext` and `StepUpAuthenticationPolicy` (RFC 9470) —
the one place the framework re-authenticates with different parameters — but it is
**bearer-only** in this version. `grep -rn "ACR_VALUES\|acr_values"` over the whole
`quarkus-oidc` 3.36.0 source hits only `StepUpAuthenticationPolicy`, `OidcRecorder` and
`OidcProvider`; `CodeAuthenticationMechanism` never emits `acr_values` into an
authorization redirect. **[SRC]** The `main` docs do have a "Code Flow Step Up
Authentication" section, so it is coming — later than 3.36. **[DOC]** There is therefore no
in-framework precedent for "same tenant, forced re-auth with different parameters".

---

## 4. Establish (2): the other alternatives, and what each costs

### 4.1 Hand-rolled authorization redirect the BFF callback still accepts: **RULED OUT**

Not expensive — effectively impossible without reimplementing the callback.

The callback requires a matching **state cookie** (`q_auth…`); without it
`stateCookieIsMissing` fails authentication ("The state cookie is missing after the
redirect from OpenId Connect Provider, authentication has failed",
`CodeAuthenticationMechanism.java:118-182, 691`). Its value is **AES-encrypted with a
per-tenant key** and carries the PKCE `code_verifier` and the `nonce`:

```java
json = OidcUtils.decryptJson(parsedStateCookieValue[1], configContext.getStateCookieEncryptionKey());
```
`:1086` (encrypt side `:1367`). **[SRC]**

`getStateCookieEncryptionKey()` lives on
`public sealed interface TenantConfigContext permits TenantConfigContextImpl, LazyTenantConfigContext`
(`TenantConfigContext.java:16,36`) — not implementable, not obtainable from application
code. **[SRC]** A hand-rolled authorize redirect therefore forces a hand-rolled callback,
PKCE, nonce validation and token-state encryption: abandoning `quarkus-oidc` for this
flow, against ADR-00027's whole point.

### 4.2 `TenantConfigResolver` synthesising a tenant per organization: mechanically fine, wrong shape

Per §1.1 the `/link` logout hazard does **not** apply if `cookie-path` stays `/`. But:

- **`dynamicTenantsConfig` is an unbounded, never-evicted `ConcurrentHashMap`**
  (`TenantConfigBean.java:34`; entries removed only by `replaceDynamicTenantContext`). One
  entry per organization any user ever selects, for the process lifetime. **[SRC]**
- **Each new dynamic tenant gets its own provider client** via
  `tenantContextFactory.createDynamic(...)` — its own HTTP client and JWKS state, per
  organization, all against the same realm. **[SRC]**
- **The user accumulates N concurrent sessions**, one cookie per organization, with nothing
  naming which is current — so a selection cookie or path convention is needed *anyway*.

If we ever re-scope through the browser, do it with **one** tenant id and a varying scope
(§3.1), never N tenant ids.

### 4.3 Token exchange — see §2. This is the recommendation.

### 4.4 Refresh with a narrowed scope: worse than exchange in every respect

The spec permits it. RFC 6749 §6, verbatim:

> **scope**
>       OPTIONAL.  The scope of the access request as described by Section 3.3.  The
>       requested scope MUST NOT include any scope not originally granted by the resource
>       owner, and if omitted is treated as equal to the scope originally granted by the
>       resource owner.

**[DOC]** <https://www.rfc-editor.org/rfc/rfc6749.txt>

But:

1. **No trigger.** Quarkus' web-app refresh is
   `OidcProviderClientImpl.refreshAuthorizationCodeTokens(String refreshToken)` —
   package-private, sending only `grant_type=refresh_token` + `refresh_token`, with **no
   `scope`** (`:286-307`), fired on expiry only. The public
   `io.quarkus.oidc.OidcProviderClient` exposes only UserInfo, introspection and
   revocation. **[SRC]** (`OidcClient.refreshTokens(refreshToken, additionalGrantParameters)`
   in `quarkus-oidc-client` *can* pass `scope` — but that is a separate client, not the
   web-app session's refresh.)
2. **Keycloak actively narrows it back.** `TokenManager.refreshAccessToken` filters the
   previously granted scope through `transformScopes` (`:322-330, 409-421`), whose
   organization branch is `OrganizationScope.resolveName`, and `SINGLE`'s resolver returns
   `null` — dropping the scope — when the requested scope differs from the previous one and
   is not `ALL`. **[SRC]** So granted-`organization:*` → requested-`organization:CompanyA`
   on refresh lands in exactly the reconciliation logic that token exchange avoids. The
   outcome is **[UNVERIFIED]** and, given the history COMP-381 documented
   (keycloak#39402; #43635 closed as *expired*, not fixed), not something to build on.
3. **It would still need the same storage answer as §7.**

Token exchange is strictly better: a supported runtime `scope`, no previous-scope
reconciliation, and the same invisibility to the user.

### 4.5 Do not re-scope at all — the comparison baseline

Keep one static `quarkus.oidc.authentication.scopes=organization:*`, carry the selected
participant in the **URL** (a path segment of the read endpoint and of the SPA route), and
have asr-service's guard check that the asserted participant is one of the memberships the
token already lists.

**Honest assessment: it is cheaper, and it is not less secure at the guard.**

Cheaper: no new dependency, no realm switch, no Keycloak call per request, no exchanged
token to hold, no extra failure mode.

Equally secure *at the guard*: in **both** designs the guard performs the same predicate —
*is the organization this request is about one the token says this user belongs to?* With a
narrowed token the claim has one entry ("equals"); with `organization:*` it has N
("is among"). Same predicate, different arity; the token bounds the reachable set
identically. **[INFER]**

The genuine delta is **replay containment**: a narrowed token cannot be used against a
sibling participant, an `organization:*` token can — if something between the browser and
the guard is confused or compromised. Plus **audit clarity**: a token that names one
participant makes asr-service's logs and any future policy engine unambiguous.

For a **read-only** MVP-1 profile page the blast radius of the delta is "an admin of two
participants sees their own other profile". Small. For later **write** surfaces it grows.

Two further points in its favour, both real:

- **The choice list is the claim.** With `organization:*` and `addOrganizationId`, the
  token already carries every membership with its id, so the "cache the choices" step of
  the decided model evaporates and needs no invalidation. §9.
- **No stale-alias failure at the IdP.** See §6.3 — a stale `organization:<alias>` may
  produce a *claimless* token rather than an error.

---

## 5. Establish (3): what the user experiences per selection

Factoring in the 2026-08-03 decision that **a single-participant user is auto-selected and
never sees the selector**, so any cost is paid only by multi-participant users and only on
a switch.

| Option | Per switch | Login prompt? | SPA state | Round trips |
| --- | --- | --- | --- | --- |
| **Token exchange (§2)** | **nothing visible** | no | **kept** | 1 back-channel BFF→Keycloak |
| Don't re-scope (§4.5) | nothing visible | no | kept | 0 (a route change) |
| Refresh with narrowed scope (§4.4) | nothing visible — if it worked | no | kept | 1 back-channel |
| Single dynamic tenant (§3.1+§3.4) | **full-page OIDC round-trip** | no (KC SSO) | **lost** | BFF→KC→BFF callback→route |
| Tenant per organization (§4.2) | full-page OIDC round-trip | no (KC SSO) | lost | same, plus N sessions |
| Hand-rolled authorize (§4.1) | n/a — ruled out | — | — | — |

This table is the strongest single argument in the note. **Token exchange collapses the
UX cost of re-scoping to zero**, which removes the objection that made the browser-based
routes unattractive. Hartmut's instinct was right, and for the right reason.

The distinction the ticket's question 3 was pointing at — "a selector that costs a visible
redirect on every switch is a different product than one that does not" — is resolved in
favour of "not".

---

## 6. Establish (4): does narrowing to `organization:<alias>` LOSE anything?

### 6.1 Roles and the `requestor` dual identity: safe, verified

Keycloak, verbatim:

> **Default Client Scopes**:: … Default client scopes are applied when issuing OpenID
> Connect tokens or SAML assertions for a client. The client will inherit Protocol Mappers
> and Role Scope Mappings that are defined on the client scope. For the OpenID Connect
> Protocol, the Mappers and Role Scope Mappings **are always applied, regardless of the
> value used for the scope parameter** in the OpenID Connect authorization request.
>
> **Optional Client Scopes**:: … Optional client scopes are applied when issuing tokens
> for this client but **only when requested by the `scope` parameter**.

`docs/documentation/server_admin/topics/clients/con-client-scopes.adoc:78-82`, `release/26.4` **[DOC]**

And Keycloak repeats the rule for token exchange specifically: "Omitting this parameter
means that only the **Default client scopes** are effectively used"; "the effective client
scopes are the default scopes **together with** the Optional client scopes". **[DOC]**

This repo's realm, client `asr-frontend`: **[REPO]**

```
defaultClientScopes  = [web-origins, acr, roles, profile, basic, email]
optionalClientScopes = [address, phone, offline_access, organization, microprofile-jwt]
```

`roles` is a **default** client scope and carries the realm-roles mapper
(`oidc-usermodel-realm-role-mapper`, `claim.name=realm_access.roles`,
`access.token.claim=true`) plus `audience resolve` (`oidc-audience-resolve-mapper`). **[REPO]**

Therefore a token minted with `scope=openid organization:CompanyA` — whether by exchange or
by a fresh code flow — still carries:

- `realm_access.roles`, so `quarkus.oidc.roles.source=accesstoken` keeps working and the
  portal guard does not lock out;
- **`requestor`** specifically, because it is a *realm* role riding the `roles` default
  scope. **The dual-identity case — an applicant who became a participant — does NOT lose
  its `requestor` role under a narrowed organization scope.** That answers the ticket's
  sharpest sub-question and it holds identically for `organization:*`;
- `profile` (`given_name`, `family_name`), `email`, `acr`, `basic`;
- the audience derived from `oidc-audience-resolve-mapper`, i.e. the same `aud=asr-service`
  as today. **[INFER]** — confirm in the §10 test.

Aside, unrelated to scope: the `locale` client scope is on **neither** of `asr-frontend`'s
lists, yet `MeResource.locale()` reads a `locale` claim. That read is already opportunistic
today; nothing here changes it. Separate loose end. **[REPO]**

### 6.2 What narrowing DOES lose: the other memberships

`OrganizationScope.SINGLE` resolves exactly one organization from the alias, where `ALL`
resolves `getProvider(session).getByMember(user)` — every membership. **[SRC]**

So after a narrowing, **the token no longer contains the list of the user's
participants**. Under any re-scoping option the "cache the choices" step is not an
optimisation but a requirement created by the narrowing. §9.

With token exchange this is much less painful than with a browser round-trip, because the
BFF **still holds the un-narrowed session token**: the exchange produces an *additional*
token, it does not replace the session. So `/api/me/participants` can keep serving the full
list from `AccessTokenCredential` while proxied calls use the narrowed one. **That is a
genuine structural advantage of exchange over re-authentication**, and it dissolves the
cache question. §9.

### 6.3 Hazard: `organization:<alias>` for a non-member alias may fail open to NOTHING

`OrganizationScope.SINGLE`'s resolver has a user-null escape hatch:

```java
if (user == null || organization.isMember(user)) {
    return Stream.of(organization);
}
return Stream.empty();
```
**[SRC]**

`StandardTokenExchangeProvider.getRequestedScope` validates with
`TokenManager.isValidScope(session, scope, client, null)` — **user `null`** (`:184-202`) **[SRC]**
— and `TokenManager.tryResolveOrganizationScope` likewise skips its membership filter when
`user == null` (`:721-735`) **[SRC]**. So validation passes for an existing-but-not-mine
alias, and membership is only enforced later when the mapper runs — at which point the
claim is simply **absent**.

If that holds, requesting a stale alias yields a **successful exchange with no
`organization` claim at all** — the fail-open-to-nothing trap COMP-381 documented for the
bare `organization` scope, reintroduced through a side door. `organization:*` cannot suffer
it, because `ALL` derives from live membership. **[INFER] [UNVERIFIED]**

**Mitigation is cheap and must be built in either way:** asr-service's guard must **fail
closed on an absent or non-matching `organization` claim**. Then a stale alias is a clean
403, not an escalation. But it must be *tested*, because the same hazard silently converts
"you no longer administer this participant" into "the register holds nothing about you".
This is the single most important unverified item in the note.

---

## 7. Establish (4b, from the steer): where the exchanged token lives — the real cost

**Quarkus' token-state manager cannot accommodate a swapped access token.** The interface
is create / read / delete, called at code-exchange, per-request read, and logout:

```java
Uni<String> createTokenState(RoutingContext, OidcTenantConfig, AuthorizationCodeTokens, OidcRequestContext<String>);
Uni<AuthorizationCodeTokens> getTokens(RoutingContext, OidcTenantConfig, String tokenState, OidcRequestContext<AuthorizationCodeTokens>);
Uni<Void> deleteTokens(RoutingContext, OidcTenantConfig, String tokenState, OidcRequestContext<Void>);
```
`io/quarkus/oidc/TokenStateManager.java` **[SRC]**

There is **no update-in-place hook**, and the `q_session` cookie is written only by
`CodeAuthenticationMechanism` at code exchange and at refresh. A `TokenStateManager` is
replaceable (that is how `quarkus-oidc-db-token-state-manager` works) but replacing it does
not give the application a "swap the access token now" call. **[SRC]**

So the exchanged token must live somewhere the BFF owns. Four shapes, honestly costed:

**(E1) Nowhere — exchange at the proxy seam, per request. RECOMMENDED.**
The selection is in the URL (`GET /api/v1/participants/{id}` → `ApiProxyResource`), so the
BFF knows the target participant from the request itself, exchanges, and forwards. Stateless,
matching ADR-00027's deliberate statelessness; no new cookie; no new session; nothing to
invalidate; nothing to leak at logout. Cost: **one extra Keycloak token call per proxied
API request** (in-cluster, single-digit ms) and Keycloak load proportional to API traffic.
And it can be skipped entirely for single-participant users (§8), which under auto-select is
the common case.

**(E2) A short-TTL server-side cache keyed by (session, participant).**
Cuts the Keycloak calls. But it reintroduces server-side session state, so it needs sticky
sessions or breaks across replicas — and ADR-00027 chose cookie-borne state precisely to
avoid that. A per-instance cache is *correct* but its hit rate collapses with replica count.
Defer; measure E1 first.

**(E3) A BFF-owned cookie holding the exchanged token.**
The BFF would have to encrypt and chunk it itself — reinventing `TokenStateManager` at
~1–2 KB per token — and it recreates exactly the cookie-lifecycle problem that produced the
`LogoutResource` blind-expiry scar. **Do not.**

**(E4) `requested_token_type=refresh_token`** so the exchange yields a refresh token that
can renew the narrowed token. Requires the *Allow refresh token in Standard Token Exchange*
client switch (default `No`) **[DOC]**, and it creates a client session for the requester
(the only case where exchange creates anything) **[DOC]**. It still needs E1/E2/E3 for
storage. No benefit over E1.

**Verdict: E1.** The whole cost of token exchange reduces to one back-channel call per
proxied request, plus a dependency and a realm switch.

---

## 8. Recommendation

**Adopt token exchange, at the proxy seam, stateless — and skip it when it is a no-op.**

1. **Realm** (two changes, both already-known one-liners):
   - `asr-frontend`: `attributes."standard.token.exchange.enabled" = "true"` — the attribute
     already appears on sibling clients in both exports, so this is an edit, not an invention. **[REPO]**
   - `organization` scope's `oidc-organization-membership-mapper`: `addOrganizationId=true`
     (COMP-381/T1's exact change; note it flips the claim from array to object).
   - Live-realm hazard applies: realm changes merge **before** any secret rotation, and the
     sync rolls pods.
2. **BFF login scope**: `quarkus.oidc.authentication.scopes=organization:*` — one static
   line. The session token therefore always carries every membership, which is what makes
   the selector and the "skip when trivial" optimisation possible.
3. **New dependency** `io.quarkus:quarkus-oidc-client`, configured as an `exchange` grant
   reusing the `asr-frontend` confidential client via config expressions (§2.1) — the same
   inheritance pattern the `link` tenant already uses.
4. **Endpoint shape**: the read endpoint names the participant —
   `GET /v1/participants/{participantId}` (or `/v1/me/participants/{participantId}`), **not**
   `/v1/me/participant`. The SPA route mirrors it, so the selection is bookmarkable and
   reload-safe, and D3's point 4 ("details render only in single-organization context") holds
   structurally: a merged view is not expressible.
5. **Proxy seam**: `ApiProxyResource` — when the path names a participant **and** the session
   token lists more than one membership, exchange
   (`subject_token` = current access token, `scope=openid organization:<alias>`) and forward
   the narrowed token; otherwise forward `AccessTokenCredential` unchanged. **Single-participant
   users never trigger an exchange**, because their `organization:*` token already names
   exactly one organization — a direct dividend of the auto-select decision.
6. **Guard** (asr-service): resolve `{participantId}` → `Participant.keycloakOrganizationId`,
   require it to appear in the token's `organization` claim, **fail closed** on an absent or
   non-matching claim; 403 on mismatch, 404 on unknown id. Note this predicate is written
   once and is correct for **both** a narrowed and an `organization:*` token — which is what
   makes step 5 reversible.
7. **Selector list**: `GET /api/me/participants` on the BFF, read from the *session* token's
   `organization` claim (never narrowed — see §6.2). No cache, no invalidation. §9.

**Why not simply option 4.5 (don't re-scope)?** It *is* cheaper, and the note says so
plainly. But token exchange now costs almost nothing the user can feel, it gives
asr-service a token that names exactly one participant (better containment, unambiguous
audit, and a cleaner story for the write surfaces of COMP-26..33), and — decisively — steps
1–4, 6 and 7 are **identical** under both options. The only difference is three lines in
`ApiProxyResource`. So this is a low-regret choice: build the shared shape, add the
exchange, and if the per-request Keycloak call proves unwelcome, deleting it lands you
exactly on option 4.5 with no rework.

**Do not** pursue §3 (dynamic-tenant re-authentication), §4.1 (hand-rolled redirect),
§4.2 (tenant per organization) or §4.4 (narrowed refresh). The first three cost the user a
page reload; the last is a documented reconciliation trap that exchange avoids outright.

---

## 9. Establish (5): where the cached choice list lives, and what invalidates it

**Under the recommendation: nowhere new, and nothing invalidates it explicitly.**

The list *is* the `organization` claim of the **session** access token — which, because the
exchange produces an additional token rather than replacing the session (§6.2), stays
un-narrowed for the whole session. With `addOrganizationId` on it reads
`{"CompanyA": {"id": "…"}, "CompanyB": {"id": "…"}}`.

The natural home is `MeResource` (`/api/me`) — already the SPA's identity seam and, per
ADR-00027, already the only place identity crosses to the browser — either as a new field
or a sibling `GET /api/me/participants`. The SPA holds it in a store for the page's
lifetime; a reload re-reads it. **[REPO] [INFER]**

**Invalidation is free.** `quarkus.oidc.token.refresh-expired=true` is already set, so the
session access token is refreshed on expiry (realm `accessTokenLifespan: 600`); Keycloak
re-resolves `ALL` from live membership, so a revoked membership disappears and a new one
appears within one access-token lifetime with no invalidation code. And because
asr-service re-checks the claim on **every** request, a stale SPA list can only produce a
clean 403 — never access. There is no membership webhook and none is needed. **[INFER]**

One caveat carried over from COMP-381: whether the `organization` claim survives Quarkus'
refresh path is **[UNVERIFIED]**. `ALL`'s resolver is
`(session, current, previous) -> valueOfScope(session, current) == null ? previous : current`,
which with a constant `organization:*` should return `current` **[SRC] [INFER]** — but prove
it; it is the same test COMP-381 already asked for.

**Under a browser re-authentication option**, by contrast, the list is destroyed by the
narrowing and must survive a full-page redirect, so it needs a BFF cookie (size-bounded,
and authorization-relevant data in a browser-writable place unless signed) or server-side
state the BFF does not have. It then needs explicit invalidation for which there is no
event — and, with §6.3, a stale entry may be *silently* wrong. That asymmetry is another
reason exchange beats re-authentication.

---

## 10. What must be tested before COMP-385 commits

One integration test, against a real 26.6.2 with this realm, covering:

1. **Exchange happy path** — with `standard.token.exchange.enabled=true` on `asr-frontend`,
   a self-exchange of a session access token with
   `scope=openid organization:CompanyA` returns 200 and a token whose `organization` claim
   contains **only** CompanyA, **with** its id.
2. **Nothing lost** — the same exchanged token still carries `realm_access.roles` including
   `requestor` for a user who holds it, `given_name`/`family_name`/`email`, and
   `aud` still including `asr-service`. (§6.1; the `aud` half is the [INFER] to close.)
3. **§6.3, the fail-open hazard** — exchange with `organization:<alias-I-am-not-a-member-of>`:
   does it return `invalid_scope`, or 200 with **no** `organization` claim? Then assert the
   guard fails closed either way.
4. **`organization:*` end-to-end** — the claim is present, multi-valued and carries ids on
   26.6.2 with this realm (COMP-381's open point 2; keycloak#39402 history means do not
   assume), and it **survives the Quarkus refresh path** (open point 3, §9).
5. **Public/confidential and self-exchange guards** — that an exchange without the client
   switch is rejected, so the realm change is proven load-bearing rather than assumed.

Items 1–3 are new to this ticket; 4 is COMP-381's, folded in because it is the same test
fixture.

---

## 11. Consequences for other tickets

**COMP-385 (D4) — shape changes, not just policy:**

- The decided selector model **survives with its mechanism now known**: request
  `organization:*`, present the selector, and re-scope on selection — via **token exchange**,
  back-channel, invisible. The "cache the choices" step is no longer needed, because the
  session token keeps the full list (§6.2, §9).
- **The endpoint takes a participant id.** `GET /v1/participants/{participantId}` rather than
  `/v1/me/participant`. That is an API-shape decision D4 owns and it moves off what the map's
  AS-BUILT was leaning toward.
- **The guard predicate is "the row's org id is among the token's claim entries", fail-closed
  on absence.** Written that way it is correct for a narrowed *and* an `organization:*` token,
  which is what makes the exchange itself a reversible three-line choice at the proxy seam.
- The claim-vs-`ownerUserId` question is unaffected in kind, but the ordering trap the map
  records still bites: until **COMP-388** lands, `Participant.keycloakOrganizationId` is null
  for every admitted participant, so the claim route resolves nothing and `ownerUserId` gives
  each user exactly one participant — under which the selector and the exchange are both
  no-ops. Sequence accordingly.
- **The realm work grows by exactly one attribute**: `standard.token.exchange.enabled=true`
  on `asr-frontend`, alongside `addOrganizationId`. Both are edits to values already present
  in the exports. No new privilege, no FGAP, nothing touching COMP-388's decided
  `realm-management` grant (§2.2).
- **New dependency to sanction**: `io.quarkus:quarkus-oidc-client` on `asr-frontend`.

**Selector build fog — smaller than charted, and re-shaped:**

- Delete "the selection action re-scopes the token **and what that costs the user**". The
  selection is a route parameter; the re-scope is a back-channel exchange the user never
  sees.
- Delete "the cached choice list and what invalidates it". The list is the session token's
  claim; the token's own refresh invalidates it.
- **D3's open question 2 loses its technical tail.** COMP-384 and the map both warn that
  "an auto-select may still cost a token round-trip, which the user would experience". Under
  token exchange it costs nothing visible — and under the 2026-08-03 auto-select decision the
  single-participant case does not even trigger an exchange. Auto-select-versus-always-select
  is now a pure UX call.
- **D3's open question 1 (dual identity) gains a hard fact**: `requestor` is a realm role on a
  **default** client scope, so it is present no matter what organization scope is requested,
  narrowed or not. Both spaces stay reachable from one identity; nothing at the token layer
  forces a choice between them. §6.1.
- **New build fog, small and sharp**: the exchange component itself (an `OidcClient` with the
  exchange grant + the `ApiProxyResource` seam + the skip-when-single-membership rule), and
  the §10 integration test. Both are ticket-sized.

**COMP-388:** unchanged, except that its sketched "primary organization plus additional
grants" default remains superseded by the selector — and the selector is now materially
cheaper than when that flag was raised.

---

## 12. Open / unverifiable without running it

1. **§6.3** — whether `organization:<alias>` for a non-member alias errors with
   `invalid_scope` or succeeds with **no** `organization` claim. Applies to the exchange path
   too (the validation there runs with `user == null`). Most important open item.
2. **§2.4** — the source chain from `scope` → auth-session note → `getRequestedClientScopes`
   → `OrganizationScope.SINGLE` → membership mapper is complete in source but not executed.
3. Whether the exchanged token's `aud` still includes `asr-service` without an explicit
   `audience` parameter (§2.5, §6.1).
4. Whether `organization:*` yields a correct multi-organization claim with ids on **26.6.2**
   against this realm, and whether it survives the Quarkus refresh path (COMP-381's open
   points 2 and 4).
5. Whether granted-`organization:*` → requested-`organization:<alias>` on a `refresh_token`
   grant is honoured, dropped, or errors (§4.4 point 2) — only matters if exchange is
   rejected.
6. Whether a `TenantConfigResolver` returning a config whose `tenantId` is the literal
   `Default` behaves cleanly (§1.1, §3.1) — only matters if a browser route is ever revived.

## 13. Sources

**Pinned dependency source** (`~/.m2/repository/io/quarkus/…/3.36.0/*-sources.jar`):
`quarkus-oidc`: `runtime/{CodeAuthenticationMechanism,OidcUtils,DefaultTenantConfigResolver,TenantConfigBean,TenantConfigContext,StepUpAuthenticationPolicy,OidcProviderClientImpl}.java`,
`runtime/builders/AuthenticationConfigBuilder.java`,
`{OidcRedirectFilter,Redirect,TenantConfigResolver,OidcSession,OidcProviderClient,OidcTenantConfigBuilder,AuthenticationContext,TokenStateManager,RefreshToken}.java`;
`quarkus-oidc-client`: `OidcClient.java`, `Tokens.java`, `runtime/{OidcClientConfig,OidcClientImpl,OidcClientRecorder}.java`;
`quarkus-oidc-common`: `common/{OidcRequestFilter,OidcEndpoint}.java`, `common/runtime/{OidcConstants,OidcCommonUtils}.java`;
`quarkus-oidc-token-propagation-common`: `common/AccessToken.java`.

**Quarkus docs:**
<https://quarkus.io/version/main/guides/security-openid-connect-multitenancy> (dynamic tenant
configuration; the two routing-context flags),
<https://quarkus.io/version/main/guides/security-oidc-code-flow-authentication>
(`OidcRedirectFilter` adds query params; local logout; code-flow step-up — post-3.36).

**Keycloak (`release/26.4`):**
`docs/guides/securing-apps/token-exchange.adoc`,
`docs/documentation/server_admin/topics/clients/con-client-scopes.adoc`,
`services/src/main/java/org/keycloak/protocol/oidc/tokenexchange/{StandardTokenExchangeProvider,AbstractTokenExchangeProvider}.java`,
`services/src/main/java/org/keycloak/protocol/oidc/TokenManager.java`,
`services/src/main/java/org/keycloak/organization/protocol/mappers/oidc/OrganizationScope.java`.

**Specs:** RFC 8693 (Token Exchange); RFC 6749 §6 <https://www.rfc-editor.org/rfc/rfc6749.txt>;
OpenID Connect Core §3.1.2.1.

**This repo:** `asr-frontend/pom.xml`, `asr-service/pom.xml`,
`asr-frontend/src/main/resources/application.properties`,
`asr-frontend/src/main/java/org/bdinetwork/asrfrontend/{LogoutResource,LinkStepUpResource,ApiProxyResource,MeResource}.java`,
`asr-frontend/src/main/webui/src/auth/index.ts`,
`asr-service/src/dev-services/keycloak/quarkus-realm.json`,
`keycloak/docker/Dockerfile`, `infrastructure/azure-cluster/keycloak/deployment.yaml`.

**Prior research:**
`docs/ai/research/keycloak-org-resolution-participant-admin-2026-08-03.md` (COMP-381, on
branch `research/comp-381-keycloak-org-resolution`, unmerged) — the organization-scope
grammar, the realm gap analysis and the Keycloak issue history this note builds on.
