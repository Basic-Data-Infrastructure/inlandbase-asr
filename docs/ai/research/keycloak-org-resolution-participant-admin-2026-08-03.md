# How does a participant admin resolve to their own Participant? — Keycloak 26 organizations in the token

Research for **COMP-381** ([R1] under map **COMP-380**, "Own organisation profile, read-only, for the participant admin").
Date: 2026-08-03. Branch: `research/comp-381-keycloak-org-resolution`.

Every claim below is tagged with its provenance:

- **[KC-DOCS]** — Keycloak's own `server_admin` guide, read as asciidoc source from the `release/26.6` branch of `github.com/keycloak/keycloak` (the repo runs Keycloak **26.6.2**, so 26.6 is the right branch, not `latest`).
- **[KC-SRC]** — Keycloak server source on `release/26.6`. Used where the docs are silent or ambiguous; this is the authority on exact claim shape.
- **[KC-ISSUE]** — Keycloak GitHub issues/PRs, including maintainer (`pedroigor`) statements.
- **[REPO]** — this repository's realm exports, code, ADRs.
- **[UNVERIFIED]** — could not be established without a running instance; flagged explicitly.

---

## TL;DR

1. **Yes, Keycloak 26 can put organization membership in the access token** — via the built-in `organization` client scope and its `oidc-organization-membership-mapper`. **[KC-DOCS]**
2. **It is opt-in twice over.** The scope is *optional*, so the client must request it, and the organization **id** is not in the claim unless the mapper's `addOrganizationId` is switched on. **[KC-DOCS] [KC-SRC]**
3. **This repo's dev realm already has organizations enabled, both realm-level org scopes, the org-aware browser flow, and two seeded organizations — but the mapper is configured to emit *aliases only, no ids*, and `asr-frontend` has the scope as *optional* while the BFF requests no extra scopes at all.** So today the token carries **no `organization` claim whatsoever**. **[REPO]**
4. **Multi-organization is real and it is the sharp edge.** With plain `scope=organization` and a user in several orgs, Keycloak requires an interactive organization-selection step; if that selection is absent the claim is **silently omitted entirely** — not truncated, omitted. Only `scope=organization:*` reliably maps all of them. **[KC-SRC] [KC-ISSUE]**
5. **COMP-379's `participant-admin` is a *realm* role, which cannot say *which* participant.** ADR-00003 had decided the per-participant role would be a Keycloak Organization **group** (`/admin`), which *can*. That divergence is the most consequential thing this research found for **COMP-385**.
6. **A `Participant` with no `keycloakOrganizationId` is structurally unreachable post-379**, because the unconfigured-Keycloak path fails fast rather than degrading. Q5's scenario is an invariant violation, not a user-facing state.

---

## 1. Does Keycloak 26 put organization membership in the access token?

### 1.1 The mechanism **[KC-DOCS]**

`docs/documentation/server_admin/topics/organizations/mapping-organization-claims.adoc` @ `release/26.6`:

> To map organization-specific claims into tokens, a client needs to request the **organization** scope when sending authorization requests to the server. […]
>
> ```json
> "organization": {
>   "testcorp": {
>     "id": "42c3e46f-2477-44d7-a85b-d3b43f6b31fa",
>     "attr1": ["value1"]
>   }
> }
> ```
>
> The `organization` scope is a built-in **optional** client scope at the realm. Therefore, this scope is added to any client created in the realm by default. It also defines the `Organization Membership` mapper that controls how the organization membership information is mapped to the tokens.
>
> NOTE: **By default, the organization id and attributes are not included in the organization claim.** To include them, edit the mapper and enable the *Add organization id* and *Add organization attributes* options, respectively.

And the scope request formats:

| Format | Description |
|---|---|
| `organization` | Maps to a single organization if the user is a member of a single organization. Otherwise, if a member of multiple organizations, **the user will be prompted to select an organization when authenticating to the realm**. |
| `organization:<alias>` | Maps to a single organization with the given alias. |
| `organization:*` | Maps to **all** organizations the user is a member of. |

Note the two-word summary of the whole feature from `intro.adoc`: "Propagate organization-specific claims to applications through tokens for authorization purposes." So this *is* the sanctioned use.

### 1.2 The exact claim shape — array or object, alias or id **[KC-SRC]**

The docs show the object form but do not explain when you get it. The mapper source does. `services/src/main/java/org/keycloak/organization/protocol/mappers/oidc/OrganizationMembershipMapper.java` @ `release/26.6`:

```java
public static final String ADD_ORGANIZATION_ATTRIBUTES = "addOrganizationAttributes"; // default false
public static final String ADD_ORGANIZATION_ID = "addOrganizationId";                 // default false
```

`resolveValue(...)`:

```java
if (!OIDCAttributeMapperHelper.isMultivalued(model)) {
    return organizations.get(0).getAlias();          // (A) scalar string
}
Map<String, Map<String, Object>> value = new HashMap<>();
for (OrganizationModel o : organizations) { ... 
    if (isAddOrganizationAttributes(model)) claims.putAll(o.getAttributes());
    if (isAddOrganizationId(model))         claims.put(ORGANIZATION_ID, o.getId());
    value.put(o.getAlias(), claims);
}
if (isJsonType(model)) return value;                 // (B) object keyed by alias
return value.keySet();                               // (C) array of aliases
```

and `getEffectiveModel(...)`:

```java
config.putIfAbsent(JSON_TYPE, "String");
if (!isMultivalued(copy)) { config.put(ADD_ORGANIZATION_ATTRIBUTES,"false"); config.put(ADD_ORGANIZATION_ID,"false"); }
if (isAddOrganizationAttributes(copy) || isAddOrganizationId(copy)) config.put(JSON_TYPE, "JSON");
```

So there are **three** possible shapes, selected by config, not by the number of organizations:

| `multivalued` | `addOrganizationId` / `addOrganizationAttributes` | effective `jsonType.label` | claim |
|---|---|---|---|
| `false` | forced off | — | **scalar string**, the alias of the *first* org — `"organization": "CompanyA"` |
| `true` | both off | `String` | **array of aliases** — `"organization": ["CompanyA"]` |
| `true` | either on | forced to `JSON` | **object keyed by alias** — `"organization": {"CompanyA": {"id": "05afe…"}}` |

Three consequences that matter for COMP-385:

- **The key is always the alias, never the id.** Confirmed independently by ADR-00003 in this repo, which already flags this as review finding **M17** ("Keycloak's built-in `organization` claim emits `{"organization": {"acme-corp": {...}}}` with the alias as key. Consumers cannot rely on a predictable JSON path."). **[REPO]**
- **The organization UUID is only ever present in shape (C→B)**, i.e. only if `addOrganizationId=true` on the mapper.
- The mapper filters defensively: `if (o == null || !o.isEnabled() || user == null || !o.isMember(user)) continue;` — a disabled organization is silently dropped from the claim. **[KC-SRC]**

### 1.3 Default-on or opt-in — opt-in, twice

- The scope is **optional at the realm**, so it is attached to every new client but must be *requested*. **[KC-DOCS]**
- If the scope is not requested at all, `resolveFromRequestedScopes` returns `Stream.empty()`, `resolveValue` returns `null`, and `setClaim` returns early: **no claim at all**. **[KC-SRC]**
- The id is a second opt-in on the mapper. **[KC-DOCS] [KC-SRC]**

---

## 2. What realm/client config is needed, and what does this repo's realm already have?

Realm exports read: `asr-service/src/dev-services/keycloak/quarkus-realm.json` (dev services) and `infrastructure/azure-cluster/keycloak/realms/quarkus-realm.json` (preview). **They agree on every point below.** **[REPO]**

### 2.1 Already present ✅

| Thing | State in the realm |
|---|---|
| `organizationsEnabled` | `true` |
| Built-in `organization` OIDC client scope | present, with `oidc-organization-membership-mapper` named `organization` |
| Built-in `saml_organization` scope | present (irrelevant here) |
| `organization` in `defaultOptionalClientScopes` | yes — so any newly created client gets it as optional |
| `organization` on the `asr-frontend` client | **optional**, not default |
| Org-aware browser flow | yes — `browser` → sub-flow `Organization` → `Browser - Conditional Organization` → `conditional-user-configured` + `organization` authenticator |
| Org-aware first-broker-login flow | yes — `First Broker Login - Conditional Organization` → `idp-add-organization-member` |
| Seeded organizations | `CompanyA` (`05afe388-6a52-4d3b-a7f2-5a836dfe7ba1`, members `anneke`/`arda`) and `CompanyB` (`76bc0629-…`, members `bart`/`bob`), each with organization **groups `/admin` and `/signatory`** |

The seeded `/admin` and `/signatory` organization groups are the *as-built trace of ADR-00003's design* (see §5). They exist; nothing reads them.

### 2.2 Missing ❌

**(a) The mapper does not emit the organization id.** The mapper config, verbatim from both realm exports:

```json
{ "name": "organization", "protocolMapper": "oidc-organization-membership-mapper",
  "config": { "introspection.token.claim": "true", "multivalued": "true",
              "userinfo.token.claim": "true", "id.token.claim": "true",
              "access.token.claim": "true", "claim.name": "organization",
              "jsonType.label": "String" } }
```

No `addOrganizationId`, no `addOrganizationAttributes` → both default `false`, `jsonType.label` stays `String` → **shape (C): a bare array of aliases.** Against `Participant.keycloakOrganizationId` (a UUID), an array of aliases is unusable without a second lookup. **[REPO] + [KC-SRC]**

**(b) The BFF requests no extra scopes.** `asr-frontend/src/main/resources/application.properties` sets `quarkus.oidc.client-id`, `application-type=web-app`, `pkce-required`, `roles.source=accesstoken`, etc. — but **`quarkus.oidc.authentication.scopes` does not appear anywhere in the file** (nor in asr-service's). With the scope *optional* and never requested, **no `organization` claim reaches asr-service today.** **[REPO]**

**(c) No `participant-admin` role.** Realm roles are `offline_access, uma_authorization, default-roles-quarkus, default-roles-bdi, user, admin, association-admin, requestor`. `Roles.java` has only `ASSOCIATION_ADMIN` and `REQUESTOR`. The only occurrence of the string `participant-admin` in the whole repo is prose in `bdi-core/docs/arc42/05-building-blocks/keycloak-m2m-authentication.md:74`. COMP-379 adds it; it is not there yet. **[REPO]**

**(d) The token relay is a bearer pass-through, so there is exactly one token to fix.** `asr-frontend/src/main/java/org/bdinetwork/asrfrontend/ApiProxyResource.java:97-107` pulls `AccessTokenCredential` off the session and re-attaches it as `Authorization: Bearer …`. asr-service validates that same token. So a scope added on the `asr-frontend` client is the only change needed — there is no second token, no exchange, no separate audience to configure. **[REPO]**

### 2.3 The minimal config change, if D4 chooses the token

Three edits, no new code in Keycloak:

1. `asr-frontend/src/main/resources/application.properties` — `quarkus.oidc.authentication.scopes=organization:*`
2. Both `quarkus-realm.json` exports — add `"addOrganizationId": "true"` to the `organization` scope's mapper config (which also flips the effective `jsonType` to `JSON`, changing the claim from array to object — a breaking shape change for any future consumer).
3. Nothing on the client: `optional` is sufficient; the client requests the scope explicitly.

**[UNVERIFIED]** Whether Quarkus OIDC passes `organization:*` through `authentication.scopes` unmangled (the `:` and `*` survive URL-encoding, and Quarkus space-joins scopes) has not been exercised against a live Keycloak. Likewise whether the claim survives the BFF's refresh-token path (`quarkus.oidc.token.refresh-expired=true`) — see §4.3.

---

## 3. If the token is unavailable or unreliable: the alternatives and their costs

### 3.1 Option A — resolve from the `organization` claim

Cost: the three config edits in §2.3, plus claim parsing in asr-service. Two sub-variants:

- **A1, by id** (`addOrganizationId=true`): claim → set of UUIDs → `ParticipantRepository.findByKeycloakOrganizationId(uuid)` — which **already exists** and is the repository's *only* finder. This is the shortest path to a working lookup. **[REPO]**
- **A2, by alias**: needs the alias persisted on `Participant`, which it is not. ADR-00003 §102 suggests the inverse — "the Keycloak Organization's `alias` (or a dedicated attribute) carries the ASR participant ID" — which, if COMP-379 set the org alias to the participant UUID, would make the array-of-aliases claim *directly* resolvable with **zero** mapper change. This option is not in COMP-381's candidate list and is worth putting in front of D4. **[REPO]**

Risks: the multi-org silent-omission trap (§4), and the claim shape being alias-keyed (M17), which ADR-00003 already flags as an anti-pattern the project has not yet decided how to handle (ADR-00006 is a **TBD skeleton** on exactly this question).

### 3.2 Option B — Keycloak admin API lookup per request

Endpoint: `GET /admin/realms/{realm}/organizations/members/{member-id}/organizations` → `List<OrganizationRepresentation>` (carries `id`). Available since Keycloak 25; `briefRepresentation` query param since 26.3. **[KC-SRC]** (`integration/admin-client/.../OrganizationsMembersResource.java`)

Plumbing cost: **near zero.** `MeResource` already injects `org.keycloak.admin.client.Keycloak` and calls `keycloak.realm(realm).users().get(sub).update(user)`. Adding `.organizations().members().getOrganizations(sub)` is one line in an existing collaborator. **[REPO]**

Two real costs, one of them a blocker:

- **⚠️ It needs `manage-realm`.** Every method on the admin `OrganizationsResource` — including the member-organizations lookup — begins `auth.realm().requireManageRealm();`. **[KC-SRC]** The dev realm's `service-account-asr-service-admin` holds `realm-management: [view-events, manage-users, view-realm]`. So this call **403s today**, and granting `manage-realm` is effectively realm-admin — a materially wider blast radius than the current grant. **[REPO]**
  - Note this hits **COMP-379 too**: creating an organization is `requireManageRealm()` as well. COMP-379 cannot work against the current service-account grant regardless of what COMP-385 decides. That is a finding COMP-379 should hear.
- A synchronous external call on a read endpoint (latency, a Keycloak outage turning a profile read into a 503). ADR-00027 does **not** actually forbid this — see §6 for the correction on what that ADR says.

### 3.3 Option C — pure-DB resolution via `Participant.ownerUserId = sub`

Cost: **the lowest of any option, for MVP-1.** No Keycloak call, no realm change, no claim parsing, no scope negotiation, and it echoes the existing ownership guard exactly:

```java
// asr-service/.../onboarding/internal/OnboardingTransitionsImpl.java:488-498
private OnboardingRequest loadOwned(UUID requestId, Actor actor, String action) {
    var request = load(requestId);
    if (!actor.sub().equals(request.applicantUserId)) {
        throw new SecurityException("Actor may only " + action + " an onboarding request they own");
    }
    return request;
}
```

with `SecurityException` already mapped to **403** in `GlobalExceptionMapper:163-167`, and the admin-or-owner fork already factored into one place (`OnboardingRequestServiceImpl.findReadable:454-459`). **[REPO]**

Needs: `ownerUserId` actually written at promotion (COMP-379 says "owned by the applicant" — confirm it writes the applicant's `sub`), and a new `findByOwnerUserId` finder (does not exist).

**Its ceiling is explicit and near.** `ownerUserId` is documented as "the Keycloak user id of the **owner, who is the initial admin**". The moment a participant admin invites a colleague — which COMP-379 lists as user story 16 ("so that I can invite my colleagues without going back to the association") and simultaneously puts out of scope — the second admin has no `ownerUserId` row and cannot be resolved this way. For COMP-380's read-only MVP-1 surface, where self-service user administration is out of scope in *both* tickets, the owner **is** the only admin, so this is sound *today* and a known dead end *later*.

### 3.4 Option D — record the participant id on the user at promotion time

A Keycloak user attribute, or a claim mapped from it. Costs: it duplicates a relation Keycloak already owns as organization membership, which ADR-00003 explicitly forbids — "ASR does not maintain a parallel join table", plus the reinforced anti-pattern against mirroring ASR data into Keycloak storage. It also needs KC26 declarative user-profile registration for unmanaged attributes to survive import. Weakest option; recommend rejecting on ADR-00003 grounds. **[REPO]**

### 3.5 Option E (not in the ticket) — the Account REST API

`GET /realms/{realm}/account/organizations` returns the **current** user's organizations, `id` included, gated on `view-profile`/`manage-account` rather than `manage-realm`. **[KC-SRC]** (`services/.../resources/account/OrganizationsResource.java`, mounted at `AccountRestService:239-247`)

Attractive on paper — no privileged service account. But it needs a token accepted by the `account` client, which the propagated `asr-frontend` token is not, so asr-service would have to obtain one (exchange or impersonation). Mentioned for completeness; **not recommended**.

### 3.6 Cost summary

| Option | New code | Realm change | Per-request external call | Privilege change | Works for non-owner admins | Blocked today |
|---|---|---|---|---|---|---|
| A1 claim → org id | claim parse | mapper `addOrganizationId` + BFF scope | no | no | yes | no |
| A2 claim → alias-as-participant-id | claim parse | BFF scope only | no | no | yes | needs COMP-379 to set the alias |
| B admin API | ~1 line | none | **yes** | **`manage-realm`** | yes | **yes (403)** |
| C `ownerUserId` | finder + guard | none | no | no | **no** | needs COMP-379 to write it |
| D user attribute | writer + mapper | user-profile + mapper | no | no | yes | violates ADR-00003 |

---

## 4. Can one Keycloak user be admin of several organizations?

### 4.1 Multiple membership: yes, unambiguously **[KC-DOCS]**

`managing-members.adoc`: "An organization member is basically a realm user but with a link to **one or more** organizations." The admin console surfaces per-user organization lists, and the scope grammar (`organization:*`, "if a member of multiple organizations, the user will be prompted to select") exists precisely because multi-membership is normal.

### 4.2 Multiple *admin*-ship: yes, and worse than ambiguous under COMP-379's design

Keycloak 26 offers no organization-scoped **roles**: `managing-groups.adoc` states flatly that for organization groups, "Role assignment | **Not supported** (coming in future releases)" and "Organization groups **cannot** be used in Keycloak authorization policies." **[KC-DOCS]**

So "participant admin" must be expressed as either

- a **realm role** on the user — which is *global*: holding `participant-admin` says the user is an admin, and says **nothing** about which organization. If the user is a member of two organizations, the realm role makes them admin of both, with no way to distinguish. This is what COMP-379 does ("The role name is added as a single authoritative constant alongside the existing `association-admin` and `requestor` names"). **[REPO]**
- or **organization group membership** — `/admin` inside a specific organization, which *is* per-organization and *can* reach the token via the **Organization Group Membership** mapper added to the `organization` scope, yielding `"organization": {"CompanyA": {"id": "…", "groups": ["/admin"]}}`. **[KC-DOCS]** This is what **ADR-00003 decided** ("Per-participant role (admin / member / signatory) … Modeled as Keycloak Organization Groups (e.g. `/admin`, `/signatory`). Surfaced in tokens via the Organization Group Membership mapper"), what **TDR-CORE-0107** repeats ("Promote a member to admin | Keycloak Organization Group (`/admin`) | ASR proxy → Organizations Admin API"), and what the dev realm's seeded `/admin` and `/signatory` groups already provide. **[REPO]**

**COMP-379's realm role therefore diverges from a decided ADR, and the divergence is exactly what makes Q4 unanswerable in the role.** Either COMP-385 accepts a global role and resolves the organization by some other means, or the role moves to the org group and the token carries verb-plus-row in one claim.

### 4.3 The multi-org trap: the claim is *omitted*, not truncated

`OrganizationScope.ANY` (the plain `organization` scope) in **[KC-SRC]**:

```java
List<OrganizationModel> organizations = getProvider(session).getByMember(user).filter(OrganizationModel::isEnabled).toList();
if (organizations.size() == 1) return organizations.stream();
ClientSessionContext context = (ClientSessionContext) session.getAttribute(...);
if (context == null) return Stream.empty();
String orgId = clientSession.getNote(OrganizationModel.ORGANIZATION_ATTRIBUTE);
if (orgId == null) return Stream.empty();                  // ← no selection made → NO CLAIM
return organizations.stream().filter(o -> o.getId().equals(orgId));
```

Maintainer confirmation, `keycloak/keycloak#43635`, `pedroigor`: "By default, this scope is an optional scope and clients should explicitly request it in order to map organizations into tokens. If the client requests the scope as `organization` and the user belongs to multiple orgs, the user will be prompted to select one. If you request `organization:*` all orgs will be mapped. If you request `organization:X`, he will authenticate in the context of org `X` and only this org will be mapped into the token. **This is the expected behavior.**" **[KC-ISSUE]**

This is a **fail-open-to-nothing** shape: a second organization membership makes the claim vanish rather than grow, and the endpoint would read that as "no organization" rather than "ambiguous". Any guard built on the claim must treat *absent* and *multiple* as distinct refusals, not as the same empty case.

Field reports worth knowing about **[KC-ISSUE]**:

- `#39402` — "claim disappears as soon as user is member of more than one Organisation" (26.2.2). Root-caused by `pedroigor` to duplicated scopes when the scope is a *default* scope: the plain `organization` entry is added alongside the dynamic `organization:*` and wins. Fixed by **PR #39752** ("Avoid resolving a client scope if it was requested using the dynamic scope format"), merged **2025-05-26** → present in 26.3+, hence in 26.6.2.
- Same thread, later: `consideRatio` reports the symptom persisting on **26.3.5 and 26.4.1** with a *custom* scope, and gave up on organizations. `#43635` was auto-closed as expired, not fixed, and its residual bug is real: after a **global** (non-org-linked) IdP login, the organization selection step never runs, so a multi-org user gets no claim at all — `pedroigor` moved that to backlog: "It should involve updating the broker login flow to support the organization selection page."
- **[UNVERIFIED]** Whether `organization:*` yields a correct multi-org claim on **26.6.2** in this repo's realm has not been tested. Given #39402's history, do not assume it; prove it with an integration test before D4 commits to the token.
- **Relevant to this repo specifically:** eHerkenning is brokered here, and the eHerkenning IdP is a **realm-level** (global) broker, not organization-linked. That is precisely the configuration `#43635`'s open bug describes. **[UNVERIFIED]** — needs a live check.
- Refresh path: `OrganizationScope.ALL`'s name resolver throws `BadRequestException("ANY organization scope is not allowed in this context")` for an `ANY` scope during refresh. With a constant `organization:*` the current and previous scope strings match and it returns `current`, so it *should* be fine, but the BFF has `quarkus.oidc.token.refresh-expired=true` and this path is **[UNVERIFIED]**.

---

## 5. The caller holds participant-admin but their Participant has no organization id

Short answer: **post-COMP-379 that state is unreachable, and COMP-385 should treat it as an internal inconsistency (500 / alert), not as a user-facing empty state.**

Reasoning, from COMP-379's own text plus the existing code it says it mirrors:

1. **The unconfigured-Keycloak environment cannot produce a Participant at all.** The existing analogue, `UnconfiguredApplicantAccountProvisioner`, is a `@DefaultBean` whose every method throws:

   > *"Every call fails fast instead of fabricating an account. A real applicant identity has to come from Keycloak, and returning a made-up `sub` would leave requests nobody can log in to, so intake errors loudly until the live adapter is wired in."* **[REPO]**

   COMP-379 says its unconfigured organization implementation is "consistent with how the existing unconfigured provisioner behaves". Consistent means *fail fast*. With no Keycloak, **intake itself** fails at `ensureAccount`, so there is no onboarding request, no approve, no Participant. There is no participant-admin in that environment either — there is no realm to hold the role.

2. **Promotion cannot commit without an organization id.** COMP-379: "creates the Keycloak organization and records its id on the Participant", inside the approve transaction, and "**never a Participant without an organization**" is one of the design's three stated guarantees.

3. **The orphan case runs the other way.** COMP-379's documented residual is "an inert, logged orphan **organization**" that no Participant references — an org with no Participant, *not* a Participant with no org. That orphan is invisible to this endpoint: nobody is a member of it, so no caller resolves to it.

4. **`keycloakOrganizationId` is `@Nullable` for schema reasons, not for a real state.** It is `@Column(name = "keycloak_organization_id", unique = true)` and `@Nullable`; it is written by exactly nothing in main code today, and after COMP-379 by exactly one writer that cannot commit without it. **[REPO]**

**Recommendation for COMP-385:** a resolved `Participant` with `keycloakOrganizationId == null` (or, under Option C, a `participant-admin` caller whose `sub` matches no `ownerUserId`) is a broken invariant. Log at ERROR/WARN with the sub and answer **500**, not 404 and not an empty profile. Rendering an empty profile would make an internal inconsistency look like a legitimate "we hold nothing on you" — precisely the wrong signal on a page whose entire purpose is "this is what the register holds on you".

Two states *are* legitimately user-facing and must not be confused with the above:

- a caller who holds `participant-admin` but is a member of **no** organization (e.g. removed from the organization while the role lingers, since the realm role is global) → **403**;
- a caller resolving to **more than one** Participant → an explicit refusal or an explicit choice, per §4.

---

## 6. Correction: what ADR-00027 actually says

COMP-380 and COMP-381 both cite ADR-00027 as establishing that "asr-service is the only component allowed to call Keycloak directly". **That sentence is not in ADR-00027.** It is a code comment in `asr-service/src/main/java/org/bdinetwork/asr/me/rest/MeResource.java:20-21`. **[REPO]**

`bdi-core/docs/arc42/09-decisions/00027-frontend-auth-bff-via-quarkus-oidc.md` (status **Proposed**) decides "Option 1 — BFF via the `quarkus-oidc` web-app flow", and its Amendment 1 (2026-08-03, COMP-249) point 3 says:

> "**The BFF's HTTP layer stays coarse `authenticated`; role and ownership authz stay in `asr-service`.** On authenticated paths the edge policy is a single `authenticated` — any logged-in user — and `asr-service` enforces the role map plus the subject-owner check (`actor.sub() == request.applicantUserId`)."

Which is *stronger support* for COMP-385 than the mis-citation: the ADR does not merely permit asr-service to resolve ownership, it **assigns** ownership enforcement to asr-service, and names the `actor.sub() == …` comparison as the shape. The "only component allowed to call Keycloak" framing comes from **ADR-00003** ("Membership and per-participant role assignments are mutated via the Keycloak Organizations Admin REST API, **fronted by ASR endpoints**") and **TDR-CORE-0107** (identity mutation proxy). Neither forbids a *read* against Keycloak; both put ASR in front of it.

Also worth flagging: **ADR-00006 "Token Claim Composition for Participant Context" is a TBD skeleton** whose Decision Outcome is literally "TBD", and whose Open Question #4 is *"how do we handle the case where a user is a member of multiple participants — one token per participant, or one token with an array?"* — i.e. COMP-381 Q4, already open as an undecided ADR. If D4 chooses the token, it partially answers ADR-00006 and that ADR should be updated rather than shadowed. **[REPO]**

---

## 7. What could not be confirmed without a running instance

1. Whether `scope=organization:*` produces a correct multi-org claim on **Keycloak 26.6.2** (history of `#39402`; `#43635` closed as expired, not fixed).
2. Whether the claim survives login through the **realm-level (global) eHerkenning broker** — `#43635`'s still-open residual says it does not for multi-org users.
3. Whether Quarkus OIDC passes `organization:*` through `quarkus.oidc.authentication.scopes` unmangled.
4. Whether the claim survives the BFF's **refresh** path (`quarkus.oidc.token.refresh-expired=true`) given `OrganizationScope`'s refresh-time scope-narrowing rules.
5. The exact HTTP status Keycloak returns for the member-organizations lookup under the current `manage-users, view-realm, view-events` grant (source says `requireManageRealm()`; 403 assumed).
6. Whether an **organization-selection page** appears for a multi-org user in this repo's browser flow, and whether the keycloakify theme even renders it.

Each of 1–4 is cheap to settle with one integration test against dev services, and any of them failing kills Option A.

---

## 8. Sources

**Keycloak 26.6 documentation** (asciidoc source, `github.com/keycloak/keycloak` @ `release/26.6`, `docs/documentation/server_admin/topics/organizations/`): `mapping-organization-claims.adoc`, `managing-groups.adoc`, `managing-members.adoc`, `authenticating-members.adoc`, `intro.adoc`. Rendered: <https://www.keycloak.org/docs/latest/server_admin/#_mapping_organization_claims_>

**Keycloak 26.6 source** (`release/26.6`):
- `services/src/main/java/org/keycloak/organization/protocol/mappers/oidc/OrganizationMembershipMapper.java`
- `services/src/main/java/org/keycloak/organization/protocol/mappers/oidc/OrganizationScope.java`
- `services/src/main/java/org/keycloak/organization/admin/resource/OrganizationsResource.java`, `OrganizationMemberResource.java`
- `services/src/main/java/org/keycloak/services/resources/account/OrganizationsResource.java`, `AccountRestService.java`
- `integration/admin-client/src/main/java/org/keycloak/admin/client/resource/OrganizationsResource.java`, `OrganizationsMembersResource.java`

**Keycloak issues/PRs**: <https://github.com/keycloak/keycloak/issues/39402>, <https://github.com/keycloak/keycloak/issues/43635>, <https://github.com/keycloak/keycloak/issues/39403>, <https://github.com/keycloak/keycloak/issues/36514>, <https://github.com/keycloak/keycloak/pull/39752>

**This repository**: `asr-service/src/dev-services/keycloak/quarkus-realm.json`; `infrastructure/azure-cluster/keycloak/realms/quarkus-realm.json`; `keycloak/docker/Dockerfile` (KC 26.6.2); `asr-service/src/main/java/org/bdinetwork/asr/model/Participant.java`; `.../asr/repository/ParticipantRepository.java`; `.../asr/config/Roles.java`; `.../asr/common/RequestorActor.java`, `Actor.java`; `.../asr/me/rest/MeResource.java`; `.../asr/onboarding/ApplicantAccountProvisioner.java`; `.../asr/onboarding/internal/UnconfiguredApplicantAccountProvisioner.java`; `.../asr/onboarding/internal/OnboardingTransitionsImpl.java`; `.../asr/onboarding/internal/OnboardingRequestServiceImpl.java`; `.../asr/error/GlobalExceptionMapper.java`; `asr-frontend/src/main/resources/application.properties`; `asr-frontend/src/main/java/org/bdinetwork/asrfrontend/ApiProxyResource.java`; ADRs `00003`, `00006`, `00007`, `00013`, `00027`; `docs/ai/research/participant-acceptance-requirements.md`. Jira COMP-379, COMP-380, COMP-381.
