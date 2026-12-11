# Infrastructure build status — 2026-07-29

Brief for the "track infrastructure build" agent. Companion to the fuller handoff in
`azure-infra-2026-07-28.md` (which is accurate except where this file supersedes it).

## Landed since the last brief

**COMP-224 — custom P2S VPN audience: work complete, awaiting human transition.**
All five tenant objects applied live 2026-07-28: service principals for
`hub-vpngw-p2s-audience` (appId `108beade-bbad-4551-943a-cc3fb544d698`) and
`cncl-bdi-bootstrap-runner` (appId `9810dc1b-17d3-49a0-a910-53a5df428db9`), the runner's
`vpn-join` client secret, the identifier URI, and the Azure VPN Client pre-authorization.
Entra now mints a client-credentials token for the custom audience whose `aud`, `iss`
(`sts.windows.net`) and `ver` (1.0) match what the gateway validates — the `AADSTS650057`
dead end is gone. The gateway itself still advertises the Microsoft-managed audience.

Two `azuread` provider traps were found and fixed en route, both the same root cause —
an attribute never declared on `azuread_application` is managed and driven to empty:
`owners` (would have stripped the admin's ownership grant and restored the 403 lockout)
and `identifier_uris` (parent fighting its own sibling resource, forever). Hub plan now
ends at `No changes`. **PR #271 open, unmerged.** Ticket in Doing, `needs-human-review`.

## Board changes

- **COMP-350** created — the gateway audience flip plus the live unattended runner join,
  i.e. the two COMP-224 acceptance criteria that need a disruptive change. Blocked by
  COMP-216, not blocking it.
- **COMP-216 unblocked and re-scoped.** The old `COMP-224 blocks COMP-216` edge was
  deleted. Its description no longer says "coordinate with Ramon": there is no approval
  dependency and no admin gate (COMP-226/348 use user-assigned MIs + federated
  credentials, self-service under the granted admin request 2; the open vCPU quota only
  matters for a blue/green rebuild). No data migration either — Postgres and Keycloak are
  scraped and restarted empty by design. Coordination is a downtime announcement.
  Remaining blocker: COMP-352.
- **COMP-352** — retitled *"Move Keycloak confidential-client secrets out of Git (preview
  realm)"*. Its original premise (realm drift) evaporated: PR #269 landed the
  `asr-frontend` client and i18n into the preview realm mid-session, so the realms agree.
- **COMP-355** created — remove the external-claims-mapper plugin, scope and config
  completely.

## COMP-352 — built, not deployed

Branch `feat/COMP-352-keycloak-client-secrets`, commits `99e9b5e6` and `8e90a2b6`,
**unpushed**.

What it fixes: three confidential clients on the public preview Keycloak shared the
literal six-character secret `secret`, committed in the realm JSON and inlined again in
`asr/oidc-env-patch.yaml`. `asr-service-admin`'s service account holds
`realm-management` `manage-users`, so that value was account provisioning in the preview
realm for anyone who read the repo. `asr-frontend` shipped its own committed secret, and
the BFF's OIDC token-state encryption key — which protects the session cookie's token
state — was committed beside it.

All values are now tofu-generated into the hub Key Vault and materialized by ESO (the
COMP-218 pattern), with `${...}` placeholders in the realm JSON that Keycloak substitutes
from env vars on a fresh `--import-realm`, so the rebuild cannot resurrect them.
`external-claims-mapper` was deleted outright rather than rotated. Validation: spoke tests
19/19 with new assertions on the vault-naming contract and the `app_secrets_enabled`
toggle, `tofu fmt`/`validate` clean, realm JSON and all touched YAML parse.

## Next steps, in order

1. Merge **PR #271** and transition **COMP-224**.
2. **COMP-352 deployment**, three privileged steps:
   a. `tofu apply` in `environments/dev` — creates the five Key Vault secrets.
   b. Rotate the live Keycloak clients to those values. The committed placeholders are
      inert for a running instance (`--import-realm` only imports realms that do not
      exist; live secrets are in Keycloak's database). Script ready at
      `~/.claude/jobs/efb3fabf/tmp/rotate-kc-client-secrets.sh`, shellcheck-clean. The ESO
      `keycloak-admin` credential is first-boot-only and will not authenticate — mint a
      temporary admin with `kc.sh bootstrap-admin` first (port overrides mandatory).
   c. Push, merge, let ArgoCD sync, restart `ctn-asr-api` and `asr-frontend`.
   Steps b and c leave a short window where pods hold a secret Keycloak rejects. Run them
   back to back; acceptable on a throwaway preview.
3. **COMP-216** becomes schedulable once 352 lands: pick a date, announce downtime, and
   fold in COMP-226, COMP-348 and COMP-350.

## Findings worth carrying

- **The Keycloak image is not reproducible from the repo.** The running image has the
  keycloakify theme JAR in `/opt/keycloak/providers`, but `keycloak/docker/assets/providers`
  contains only `.gitkeep` and no build step fetches it. Rebuilding `bdi/keycloak` from
  what is committed would ship an image with no login theme. Unticketed.
- **The external-claims SPI provider was never installed.** Verified against the running
  pod. So the `external-claims` scope — a realm default attached to `quarkus-app` and both
  org clients — has been emitting nothing for its whole life; `failOnError: false` hid it.
  This removes a step from COMP-355.
- GitHub Actions remains billing-blocked: red checks mean nothing, validate locally.
- `tofu test` must run inside `modules/hub` or `modules/spoke`. From the `azure-bootstrap`
  root it reports `0 passed, 0 failed` and looks like success.
