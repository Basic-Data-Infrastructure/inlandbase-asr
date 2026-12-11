# Keycloak realm files

The structure of the ASR realms, for keycloak-config-cli (kcc) to apply at deploy and at Keycloak startup
([TDR-INLANDBASE-0090](../../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0090-keycloak-realms-configured-by-keycloak-config-cli.md)).

- `asr-participant.yaml`, `asr-admin.yaml`: the realms every environment gets.
- `dev-only/`: the `eherkenning-sim` realm and its identity provider in `asr-participant`, applied only where
  `devOnlyRealms` is true.
- `env/<env>.yaml`: the non-secret values of the `$(env:…)` variables in the realm files, per environment. Secrets
  come from the secret store; no file holds one.

The files hold structure only: no organizations, no `system-…` or `org-…-primary` clients, no key providers and no
users but the service accounts of clients they define, whose client-role grants they carry (a `users` entry
`service-account-<clientId>`). ASR and the seeds create the rest at runtime.

To take a role away from a service account, drop it from the entry's list, or empty the list. Never delete the
`users` entry: kcc then leaves every grant it held in place (TDR-INLANDBASE-0090).

## Protocol-mapper token flags

Every protocol mapper states its token flags, even where Keycloak reads an absent flag as `true`: Keycloak writes
`introspection.token.claim` on any mapper the admin API creates or updates, so a file without it changes on kcc's
second run.

## After a Keycloak upgrade

The files pin every value they hold, so a new Keycloak default reaches only keys the files lack. To see which:

1. Start the new Keycloak and let kcc apply the files.
2. Export each realm (`POST /admin/realms/<realm>/partial-export?exportClients=true&exportGroupsAndRoles=true`).
3. Diff the export against the files, and decide per change: pin the old value in the file, or accept the new default.
