Continue the Azure infrastructure work for CNCL-BDI. The user (Hartmut) works interactively and personally runs every privileged action. State below is verified live as of **2026-07-28 end of day** (COMP-224 executed and verified; supersedes the 2026-07-16 snapshot this file used to hold).

## Context

Repo: /Users/hartmut/workspaces/BDI/CNCL-BDI, infra subtree `infrastructure/`. Read `infrastructure/CLAUDE.md`, then `inlandbase/docs/arc42/07-deployment/ota-aks-architecture.md`, `inlandbase/docs/arc42/07-deployment/asr-preview-environment.md` (live-state runbook), and the TDRs (0014 TLS, 0015 bootstrap runner, 0007+addendum secrets are the recent ones). Work off `origin/main` — the checkout may sit on an unrelated branch; always create `feat/COMP-<n>-<slug>` off origin/main. **GitHub PR numbers and COMP ticket numbers collide** (PR #217 = ticket COMP-224, PR #271 = COMP-224's second PR, PR #227 = COMP-218's PR) — never infer one from the other.

Jira: `acli` (project COMP, label `infrastructure`). Agents create only Taak/Subtask; plain prose or ADF-file descriptions (never wiki/markdown markup). Close-out convention (COMP-104): agent-completed tickets get the `needs-human-review` label and stay Doing — In Review/Done transitions are human-only; check `docs/agents/` for current rules. **`Blocks` links: `--in` is the BLOCKER, `--out` the BLOCKED ticket** — acli's success message prints this backwards, which silently inverted 11 edges on this board. Always verify with `acli jira workitem view <blocker> --json --fields issuelinks` and check `outwardIssue`.

## Ticket landscape (verified live 2026-07-28)

**Open (`statusCategory != Done`, label infrastructure):**

| Key | Status | What |
|---|---|---|
| COMP-212 | To Do | vCPU quota bump — waiting on Microsoft |
| COMP-213 | To Do | Read-only Entra group per env. **Takeable now**: record group object id `34d6afcd-aee6-44d4-ae67-fcaf7b0b8ea6` in committed config; frees COMP-221 |
| COMP-216 | To Do | Cluster recreation. **Now schedulable** — see below |
| COMP-219 | To Do | Dual Cilium Gateways (needs 216) |
| COMP-220 | To Do | external-dns + TDR-CORE-0005 re-decision (needs 219) |
| COMP-221 | To Do | ArgoCD RBAC (needs 213) |
| COMP-222 | To Do | tst spoke (needs 212) |
| COMP-223 | To Do | acc spoke + GitOps controller migration (needs 212) |
| COMP-224 | Doing | Custom P2S VPN audience — **work complete**, `needs-human-review`, awaiting human transition + merge of PR #271 |
| COMP-226 | To Do | cert-manager DNS01 → Workload Identity at recreation (needs 216) |
| COMP-348 | To Do | ESO ClusterSecretStore → Workload Identity at recreation (needs 216) |
| COMP-350 | To Do | **New 2026-07-28**: flip the P2S gateway to the custom audience + prove the unattended runner join (needs 216) |

**COMP-216 is no longer blocked.** Its only remaining blocker is COMP-215, which is Done. The old COMP-224 → COMP-216 edge was deleted when COMP-350 was split out — the flip happens *inside* 216's window, so 224 blocking 216 was a cycle in all but name. 216 now blocks 219, 226, 348 and 350. Scheduling it is a coordination conversation with Ramon: it kills the live preview.

**Recently finished:** COMP-215, 217, 218, 224, 228, 229, 230, 231, 232 (and COMP-210 closed as a duplicate of 212, COMP-227 closed as obsolete — COMP-218 deleted the `postgres_admin_password` variable entirely). A tracker reconciliation on 2026-07-28 corrected 11 inverted `Blocks` edges; trust current Jira over any older prose.

## COMP-224 — what actually landed (2026-07-28)

The rollout is finished. Ownership of both app registrations was granted (admin request 9 in `inlandbase/docs/arc42/07-deployment/azure-admin-requests.md`), clearing the 403 that had stalled every follow-on write, and the five dependent objects were applied live:

- `hub-vpngw-p2s-audience` — app object id `d77e4083-d8e1-4604-9aed-dbdb162af021`, **appId `108beade-bbad-4551-943a-cc3fb544d698`**, SP oid `ce454f95-4434-4223-a7e9-00b7751488cc`
- `cncl-bdi-bootstrap-runner` — app object id `2ece8af1-f608-4ffc-8883-141e3e3dc93f`, **appId `9810dc1b-17d3-49a0-a910-53a5df428db9`**, SP oid `96a468a2-0905-497a-a890-4afafb1b5208`
- `vpn-join` client secret on the runner app (value lives in tofu state + the `bootstrap_runner_client_secret` hub output — never print it)
- Identifier URI `api://108beade-…`, and the Azure VPN Client `c632b3df-fb67-4d84-bdcf-b95ad541b5c8` pre-authorized on the `connect` scope (this is what keeps interactive users consent-free after the flip)

**Verified:** a client-credentials request for the custom audience succeeds, returning `aud` = the custom audience appId, `iss` = `https://sts.windows.net/5024789e-bb64-49c4-bb41-5983c2b0ceef/`, `ver` = `1.0`. Cross-checked against the live gateway, whose `aadIssuer` is byte-identical and which expects v1 tokens. The `AADSTS650057` dead end is gone. Inspect claims only; never echo the token.

**Still true:** the gateway's `aadAudience` is still the Microsoft-managed `41b23e61-6c1e-4545-b367-cd054e0ed4b4`, so an unattended join still fails audience validation. That flip is COMP-350.

**Two `azuread` provider traps fixed** (PR #271, branch `feat/COMP-224-vpn-audience-owners`, commits df2386cb / a134dff0 / 5f35d034) — both instances of *an attribute you never declare on `azuread_application` is not unmanaged, it is managed and driven to empty*:

1. `owners` — Application Developer lets you create an app but does not make you its owner, and an undeclared `owners` makes the next apply strip the admin's manual grant, re-entering the 403 state. Now `owners = [var.deployer_object_id]`.
2. `identifier_uris` — the URI must be `api://<the app's own client_id>`, which cannot be set inline, so a sibling `azuread_application_identifier_uri` resource owns it; the parent then planned to strip what the sibling had just created, forever. Now `lifecycle { ignore_changes = [identifier_uris] }`.

Trap 2 surfaced only in the **post-apply** plan. Always re-plan after applying and require `No changes` — a green apply is not the end state.

Caveat for a tenant/identity move: `owners` is pinned to `var.deployer_object_id`. If the tofu-running identity ever changes (CI service principal, tenant move), that variable must move with it or the next apply hands ownership away and an admin is needed again.

## Live-estate facts & risks

- Private AKS `dev-aks` (RG CNCL-DEV), reachable only over the hub P2S VPN — ask the user to bring the VPN up for kubectl/data-plane work. Ingress pinned to static IP 20.160.4.65.
- GitOps: ArgoCD App-of-Apps, `azure-cluster/layers/{infra,platform,apps}`; cert-manager/ingress-nginx/cilium/argocd/external-secrets are ArgoCD-owned. Keep the `/webhooks` ignoreDifferences on cert-manager.
- Secrets (COMP-218): passwords are tofu-generated (`modules/spoke/secrets.tf`) into hub KV `cnclbdidashhubkv`, materialized by ESO 2.7.0 via `ClusterSecretStore azure-kv` authenticating as the **kubelet MI over IMDS** (WI upgrade deferred to COMP-226/348). `creationPolicy: Owner` — never hand-create those Secrets. Rotation: `tofu apply -replace=module.spoke.random_password.postgres_admin` in `environments/dev`, force-sync the ExternalSecrets, `rollout restart` consumers (runbook §4a).
- `dev-kc-initial-admin-password` is INITIAL-only; the running KC admin console password is a separate hand-set value.
- **az context defaults to the wrong tenant.** `az account show` returns MCS-STAGING (an unrelated NS tenant). The CNCL subscription is `66ff09d0-4495-4a1d-8f5a-5b577c96b76c` in Entra tenant `5024789e-bb64-49c4-bb41-5983c2b0ceef`, as hartmut.benz@datainlogistics.nl, listed confusingly as "Azure subscription 1". Run `az account set --subscription 66ff09d0-…` before any `az ad`/Graph read — against the wrong tenant they fail with a misleading "Resource does not exist". **As of 2026-07-28 EOD the context is left on the CNCL subscription.**
- Hub tofu state: `environments/hub`, azurerm backend on `cnclbdidashtfstate`, needs `ARM_USE_AZUREAD=true` (without it plans still succeed via shared-key fallback — a trap, see COMP-232 and §3 of `inlandbase/docs/arc42/07-deployment/azure-admin-requests.md`). Lock-file discipline: never `-upgrade`; record hashes via `tofu providers lock -platform=…` across 5 platforms when adding a provider.
- **Hub plan is currently clean** (`No changes`) — any future hub plan showing changes is real drift, not known backlog.
- Module tests: `nix-shell -p opentofu --run "tofu test"` **from inside `modules/hub` or `modules/spoke`** (hub 12, spoke 19 green). Run from the `azure-bootstrap` root it reports `0 passed, 0 failed` and looks like success. `mock_provider` defaults need well-formed ARM ids; `random_password.result` is unknown at plan.
- GitHub Actions is billing-blocked: CI jobs never start, red checks mean nothing. Validate locally.
- **herdr `!` shell gotcha:** cwd persists only across SUCCESSFUL commands — a failed `cd`/plan rolls back to the previous directory. Before `tofu apply "tfplan"`, always confirm WHICH stack the plan refreshed.

## Working agreements (hard rules)

- Auto-mode denies privileged actions (tofu apply, DNS/KV writes, git push, gh pr create/merge). Do NOT work around a denial: stop, hand the user the exact command prefixed `!`. Non-interactive `!` shells need `-auto-approve` on applies (the yes-prompt EOFs) and `--yes` on acli edits/link deletes — only after the identical plan was reviewed.
- Commits explain WHY; no Co-Authored-By, no "Generated with" footer (AGENTS.md). Subject scope carries the ticket: `<type>(COMP-nnn): …`, enforced by a commit-msg hook. A local hook blocks dangerous git command *patterns* — including in heredoc prose, so write long docs with the Write tool, and never use heredocs for commit messages (use repeated `-m`).
- Never print secrets or tokens.

## Suggested skills

- `atlassian-cli` — before any acli/Jira interaction.
- `herdr` — sessions run inside herdr; sibling panes for long watches.
- `AfkBuild` — for repo-side ticket work only; live applies and live-state operations stay with the user.

## Start

1. Re-verify ticket statuses (`acli jira workitem search --jql "project = COMP AND labels = infrastructure AND statusCategory != Done"`) — this snapshot ages.
2. If COMP-224 is still Doing: it needs only the human transition and the merge of PR #271; no further work.
3. Otherwise the takeable items are **COMP-213** (record the read-only group object id; frees COMP-221) and **COMP-216 planning** (now unblocked — the recreation drill bundles the CIDR fix, Cilium posture, OIDC/WI enablement for both cert-manager and ESO, the runner fresh-path proof, the COMP-350 audience flip, and a DR drill; needs a coordinated window with Ramon because it kills the live preview). COMP-212 remains parked at Microsoft.
4. Unticketed follow-ups (runbook §7): least-privilege DB roles per TDR-CORE-0013 (split `ctn-asr-db-migration` DDL / `ctn-asr-db-runtime` DML off the shared `pgadmin` — the Secrets are already separate, only the roles are missing), realm-as-code, origin lock, SMTP relay. Also unticketed: 126 dependabot vulnerabilities on the default branch (2 critical), noticed 2026-07-28.
