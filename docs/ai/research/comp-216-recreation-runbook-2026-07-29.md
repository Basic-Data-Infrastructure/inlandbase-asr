# COMP-216 cluster recreation — sequenced runbook (2026-07-29)

Branch `feat/COMP-216-cluster-recreation`, three commits off `origin/main` (`c2fdbb53`).
Every privileged step is Hartmut's; nothing below has been applied.

**Scope changed during preparation.** The TDR-INLANDBASE-0003 network posture (kube-proxy replacement,
Gateway API) is **blocked on a subscription-scope Azure preview-feature registration we do not
hold** — split out as **COMP-357**, admin request **#10**. COMP-216 now delivers: the
service-CIDR fix, Workload Identity (COMP-226 + COMP-348), WireGuard, the preview restore, the
TDR-CORE-0012 DR proof, and COMP-350. See TDR-INLANDBASE-0003's 2026-07-29 addendum for the evidence.

## Why three commits and not one

Enabling the OIDC issuer + workload-identity add-on is an **in-place** cluster update — verified
by plan (`0 add, 1 change, 0 destroy`). So the identity work does not need the destructive
window at all. Splitting it out means **Workload Identity is proven on the running cluster
before anything is destroyed**, and the UAMI client IDs (which survive a recreation, unlike the
kubelet one) are already correct in Git when the new cluster first syncs.

| Commit | Applies as | Destructive? |
|---|---|---|
| `954ced0a` `feat(COMP-226)` — tofu: UAMIs, federated credentials, role moves | Phase 1 | No |
| `9c0d6bd3` `feat(COMP-348; cilium)` — cluster manifests + WireGuard | Phase 2 | No |
| `0789cadc` `fix(COMP-216)` — service CIDR | Phase 3 | **YES** |

---

## Phase 0 — preflight (Hartmut)

1. Announce downtime.
2. ~~Decide the fate of the parallel ArgoCD-access agent (`1e470565`).~~ **Done** — not running;
   its port-forward script is committed, so it survives the rebuild.
3. ~~Confirm VPN up and `kubectl --context dev-aks get nodes` responds.~~ **Done 2026-07-29.**
4. Baseline recorded today: `tofu plan` = **No changes**; `tofu test` spoke **19/19**, hub
   **12/12**. After this branch: spoke **22/22**.
5. **Check the pinned Kubernetes version is still on a standard-support minor.** Added after it
   bit us — see below. A plan cannot catch this, because AKS enforces the support plan only on
   CREATE; a running cluster on an LTS-only minor is left alone indefinitely.

   ```
   !  az aks get-versions -l westeurope --query "values[?contains(capabilities.supportPlan,'KubernetesOfficial')].version" -o tsv
   ```

   The pin (`kubernetes_version`, defaulted in both `modules/spoke/variables.tf` and
   `environments/dev/variables.tf`) must appear in that list.

   **What happened 2026-07-29:** the pin was `1.33.12`. 1.33 had quietly become LTS-only. The
   destroy completed, then the create failed with `K8sVersionNotSupported`, leaving the estate
   with no cluster — the worst possible moment, and the only moment this failure mode can occur.
   Recovery was a one-line bump to `1.34.9` and a re-apply, which planned as `0 to destroy`
   because the destroy had already happened. Cost: ~20 minutes of extra downtime.

   Note the side effect: a forced minor-version jump the window had not planned for. Verify chart
   compatibility before re-applying — Cilium 1.19 supports k8s 1.31–1.34, which is why 1.34.9 was
   chosen over 1.35/1.36.

## Phase 1 — Workload Identity (NON-destructive)

Merge commit `954ced0a` only. Then:

```
!  cd infrastructure/azure-bootstrap/environments/dev && ARM_USE_AZUREAD=true nix-shell -p opentofu --run "tofu apply"
```

Expected plan — **7 to add, 1 to change, 1 to destroy**. The cluster line must read
`will be updated in-place`. **If it says `must be replaced`, stop** — the CIDR commit leaked in.

- adds: 2 UAMIs, 2 federated credentials, `eso_kv_secrets_user`,
  `kubelet_dns_zone_contributor_legacy`, (+1)
- change: the cluster (OIDC issuer + WI add-on)
- destroy: `certmanager_dns_zone_contributor` replaced onto the new principal
- `kubelet_kv_secrets_user` is a `moved` rename, not a destroy — no gap in ESO's access

Then capture the two client IDs:

```
!  cd infrastructure/azure-bootstrap/environments/dev && nix-shell -p opentofu --run "tofu output certmanager_identity_client_id eso_identity_client_id"
```

## Phase 2 — manifests onto the LIVE cluster (NON-destructive, high information)

Fill the two sentinels in commit `9c0d6bd3` — they must never reach `main` unresolved, because
ArgoCD syncs `main` continuously:

```
!  cd /Users/hartmut/workspaces/BDI/CNCL-BDI && grep -rl CERTMANAGER_CLIENT_ID_PLACEHOLDER infrastructure/azure-cluster | xargs sed -i '' "s/CERTMANAGER_CLIENT_ID_PLACEHOLDER/<certmanager id>/g" && grep -rl ESO_CLIENT_ID_PLACEHOLDER infrastructure/azure-cluster | xargs sed -i '' "s/ESO_CLIENT_ID_PLACEHOLDER/<eso id>/g" && grep -rn "PLACEHOLDER" infrastructure/azure-cluster || echo "no placeholders left"
```

Merge. ArgoCD syncs cert-manager, ESO and Cilium onto the **running** cluster. Verify:

```
!  kubectl -n external-secrets get externalsecret -A -o wide
!  kubectl -n cert-manager get pod -l app=cert-manager -o jsonpath='{.items[0].spec.volumes[?(@.name=="azure-identity-token")]}{"\n"}'
!  kubectl -n asr annotate externalsecret --all force-sync=$(date +%s) --overwrite
!  kubectl -n keycloak annotate externalsecret --all force-sync=$(date +%s) --overwrite
!  kubectl get clustersecretstore azure-kv -o jsonpath='{.status.conditions}{"\n"}'
```

Acceptance: all ExternalSecrets `SecretSynced`, the store `Valid`, and the cert-manager pod
carrying a projected `azure-identity-token` volume. A force-sync that still succeeds proves ESO
is reading Key Vault through the **new** identity, because the store no longer carries a
clientID at all.

cert-manager's DNS01 chain, proven without touching the production cert:

```
!  kubectl -n default create -f - <<< 'apiVersion: cert-manager.io/v1
kind: Certificate
metadata: {name: wi-probe, namespace: default}
spec: {secretName: wi-probe-tls, dnsNames: ["wi-probe.preview.inlandbase.com"], issuerRef: {name: letsencrypt-staging, kind: ClusterIssuer}}'
!  kubectl -n default get certificate wi-probe -w
```

Ready ⇒ the whole identity → zone → TXT chain works. Delete the probe afterwards.

Cilium/WireGuard:

```
!  kubectl -n kube-system exec ds/cilium -- cilium status | grep -i -E "encryption|kube-proxy"
!  kubectl -n kube-system exec ds/cilium -- ip -brief addr show cilium_wg0
```

Acceptance: `Encryption: Wireguard`, the `cilium_wg0` interface exists, and pods stay healthy.
**Peer count will be 0 — that is expected on one node and is not a failure.**

> **Rollback if WireGuard misbehaves:** revert `cilium/values.yaml`, push, let ArgoCD self-heal.
> Doing this *before* the rebuild is the entire reason Phase 2 exists.

## Phase 3 — the destructive apply

Merge commit `0789cadc`. Review the plan resource-by-resource before approving.

The cluster comes back with **two nodes**, so the WireGuard criterion is provable (see Phase 4):

```
!  cd infrastructure/azure-bootstrap/environments/dev && ARM_USE_AZUREAD=true nix-shell -p opentofu --run "tofu plan -var system_node_count=2 -out=comp216.tfplan"
```

**Why `-var` and not a changed default.** 2 × `Standard_D4pds_v6` = 8 vCPU against a
`StandardDpdsv6Family` limit of **10** — it fits, but an upgrade surge needs **12** and would be
refused. Committing 2 as the module default would bake in a posture the quota cannot sustain.
Pass it per-apply until the quota bump (admin request #6) lands; **24** is the number to ask for
(dev + tst at 2 nodes each, both still upgradable).

> **Reversed after the window, 2026-07-29.** The reasoning above is sound about the quota and
> wrong about the risk. With the default left at 1, `tofu plan` immediately showed
> `node_count = 2 -> 1`: any later apply that forgot the `-var` would silently scale the cluster
> down and take the WireGuard peer with it, quietly falsifying the criterion this window existed
> to prove. A silent scale-down beats a loud upgrade failure as a hazard, so the **dev default is
> now 2** (`environments/dev/variables.tf`) and the `-var` is no longer needed. The module default
> stays 1. The quota consequence is unchanged and still open — node-image upgrades will fail until
> admin request #6 lands.

Two consequences of sitting at 2 nodes under a 10 vCPU cap, neither dangerous:

- `nodeOsUpgradeChannel` is **`NodeImage`** on this cluster (`upgradeChannel` is `none`, so no
  Kubernetes auto-upgrade). Node-image upgrades surge too, so AKS-initiated ones will **fail**
  while at 2 nodes. The node keeps running on its current image; it just stops receiving OS
  patches, and the failure looks like a cluster fault to anyone who does not know why.
- The replace is destroy-then-create (no `create_before_destroy`), so the old node is released
  before the new two are requested — you never need 12 vCPU simultaneously.

**Expected destroy/replace set — verified against live state today. Anything beyond this, stop:**

| Replaced | Reason |
|---|---|
| `azurerm_kubernetes_cluster.spoke` | `service_cidr` + `dns_service_ip`, both replacement-forcing |
| `azurerm_role_assignment.acr_pull` | new kubelet principal |
| `azurerm_role_assignment.certmanager_dns_zone_contributor[0]` | new kubelet principal (legacy twin) |
| `azurerm_role_assignment.kubelet_kv_secrets_user_legacy[0]` | new kubelet principal |

**Explicitly NOT touched** (each checked in the plan output):
`azurerm_public_ip.public_gateway` (**20.160.4.65** — public DNS stays valid),
`azurerm_postgresql_flexible_server.platform` (server survives; only its *contents* go),
the VNet, all four subnets, both peerings, both private DNS zones + links, all seven Key Vault
secrets, `dev-aks-identity`, and **both new UAMIs** — which is why the client IDs in Git stay
correct. The two federated credentials update in place onto the new OIDC issuer URL.

Apply the reviewed plan file (not a fresh plan).

## Phase 4 — bootstrap + restore

Runner, interactive/host-VPN path — the unattended SP path needs COMP-350, which comes **after**:

```
!  docker run --rm --cap-add NET_ADMIN --device /dev/net/tun -v "$(git rev-parse --show-toplevel)":/workspace -e VPN_SKIP=true -e AKS_RESOURCE_GROUP=CNCL-DEV -e AKS_CLUSTER_NAME=dev-aks bootstrap-runner
```

Expect: Cilium install → nodes Ready → ArgoCD install → root app applied → ArgoCD resyncs.
Running this *is* the TDR-CORE-0012 DR acceptance criterion.

Then verify, in this order:

1. `kubectl get nodes` — **two** nodes Ready; `kubectl -n kube-system exec ds/cilium -- cilium status`.
1a. **Cross-node WireGuard — now actually provable.** This is the COMP-216 criterion that a
   one-node cluster could never satisfy. Peer count should be non-zero, unlike before:
   ```
   !  kubectl -n kube-system exec ds/cilium -- cilium status --verbose | grep -A5 -i encryption
   !  kubectl -n kube-system get pod -l k8s-app=cilium -o wide
   ```
   Then force traffic between the two nodes and confirm it rides the tunnel — schedule a pair of
   pods with anti-affinity (or just pin them to the two node names), curl one from the other, and
   watch the counters move:
   ```
   !  kubectl -n kube-system exec ds/cilium -- ip -s link show cilium_wg0
   ```
   Acceptance: `Encryption: Wireguard`, peer count ≥ 1, and `cilium_wg0` RX/TX incrementing across
   the pod-to-pod call. Record the result on the ticket — it closes the one AC that was previously
   unmeetable.
2. Service CIDR actually moved:
   `az aks show -g CNCL-DEV -n dev-aks --query "networkProfile.{svc:serviceCidr,dns:dnsServiceIp}"`
   → `10.96.0.0/16` / `10.96.0.10`. And `kubectl -n default get svc kubernetes` → `10.96.0.1`.
3. **Hub reachability — the actual point of the whole exercise.** From a pod, reach a hub
   address that the old service CIDR shadowed (e.g. the DNS resolver inbound endpoint
   `10.0.1.4`). This never worked before; it is the regression test for the defect.
4. All ExternalSecrets `SecretSynced` again, on the rebuilt cluster.
5. **The COMP-352 placeholder substitution — first-ever real exercise.** A fresh
   `--import-realm` is the only thing that resolves `${...}` from env vars. Assert by outcome,
   never by echoing the value:
   ```
   !  kubectl -n keycloak logs deploy/keycloak | grep -i "import\|realm" | head
   ```
   Then confirm a confidential client authenticates — a client whose secret is the literal
   string `${QUARKUS_APP_CLIENT_SECRET}` fails in a way that looks like a rebuild defect.
   Compare truncated hashes if you need to compare the vault value to the live one.
6. `curl -sSo /dev/null -w '%{http_code}\n' https://asr.preview.inlandbase.com/` and
   `https://id.preview.inlandbase.com/`; then a browser login end to end.
7. `kubectl -n ingress-nginx get svc ingress-nginx-controller` → external IP still
   **20.160.4.65**. If it is not, public DNS needs hand-editing (TDR-CORE-0005).

> The `keycloak` app will report **OutOfSync while Healthy** — pre-existing and cosmetic
> (ESO field defaulting vs `ServerSideApply`). Do not read it as a rebuild failure.

> **Do not rebuild the `bdi/keycloak` image in this window.** It is not reproducible from the
> repo — the keycloakify theme JAR is in the running image but no build step fetches it, so a
> rebuild ships a themeless login. Pull the existing ACR image.

## Phase 5 — COMP-350, the VPN audience flip (LAST)

> **Executed 2026-07-29, after phase 6** (phase 6 was pulled forward; nothing in either depends
> on the other). Apply was `0 add, 1 change, 0 destroy` — the `aad_audience` attribute in place,
> no gateway replacement. Step 2's warning held and then some: the flip **dropped the live
> tunnel**, it did not merely invalidate future connects. Recovery needed no VPN —
> `az aks command invoke` was verified working with the tunnel down. Two corrections to the plan
> below: the runner's hand-built `.ovpn` does **not** embed the audience and needed no rebuild
> (its default env audience changed instead), and the regenerated interactive profile ships
> **DNS-less**, which is a pre-existing gateway gap the flip merely surfaced. Commit `0762af96`.

Only after the preview is restored and verified. Flipping the audience invalidates **every**
downloaded client profile instantly, and the AKS API is private — behind that VPN.

1. `vpn_gateway_use_custom_audience = true` in `environments/hub`, apply the **hub** stack
   (confirm the plan says hub, not dev).
2. Re-issue and **prove** a rebuilt profile before relying on it. Entra-authenticated gateways
   ship no `OpenVPN/vpnconfig.ovpn` — hand-build from `Generic/VpnSettings.xml`.
3. Runner with the SP triplet + `AZURE_VPN_AUDIENCE`; expect `vpn-up: VPN tunnel is up`, no prompt.
4. Update the runner README + TDR-CORE-0015 live-status notes.

## Phase 6 — close the node-wide path, then docs

> **Executed 2026-07-29.** Plan was exactly the predicted two destroys and nothing else; the
> kubelet principal `e5ea571f` now holds `AcrPull` alone. Proven *after* the removal, not before:
> all six ExternalSecrets force-resynced to `SecretSynced`, and a throwaway `letsencrypt-staging`
> certificate issued over DNS01 in ~80s. Commit `8581ef28`.

Delete `kubelet_legacy_grants_enabled = true` from `environments/dev/main.tf` and apply.
Expect exactly two destroys (`kubelet_dns_zone_contributor_legacy`,
`kubelet_kv_secrets_user_legacy`) and nothing else. **This removal is the COMP-226/COMP-348
acceptance criterion** — leaving it silently keeps the node-wide IMDS path open.

Verify the kubelet holds no data-plane role:

```
!  az role assignment list --all --assignee <kubelet principal> --query "[].{r:roleDefinitionName,s:scope}" -o table
```

Only `AcrPull` should remain. Then: update `asr-preview-environment.md` §5 (the Secrets and TLS
rows now say Workload Identity, the Ingress row gains the kube-proxy blocker), §7 item 10
(service CIDR — done), and add a §4d for the WI client IDs.

## Open judgement calls for Hartmut

- ~~COMP-216's "cross-node traffic on the wg interface" is unmeetable at one node.~~ **Resolved
  2026-07-29:** two nodes fit inside the existing 10 vCPU cap (8/10), so Phase 3 rebuilds at
  `system_node_count=2` and Phase 4 step 1a proves the criterion directly. The AC stands as
  written and needs no edit.
- ~~The quota ask (admin request #6, target 24) rides along with the preview-feature request.~~
  **Dropped 2026-07-29** — 2 nodes fit at 8/10 without it. The live consequence stays: a 2-node
  cluster **cannot surge**, so `nodeOsUpgradeChannel: NodeImage` upgrades will fail against the
  10 vCPU cap. Re-raise before the first node-image upgrade, not before this window.
- ~~`cilium/values.yaml`'s `operator.replicas: 1` comment assumes a single node.~~ **Fixed
  2026-07-29** — the comment now states the real reason to stay at 1 (a second hostNetwork
  operator costs a vCPU out of a committed 8/10 quota and only buys HA against node loss). The
  WireGuard comment was rewritten too: the criterion is provable now, and the check is the *peer
  count*, not merely that `cilium_wg0` exists.
- **Gateway API's AC** ("enabled in the Cilium config in Git") is literally satisfiable by
  committing a line, but it would crash the operator. Moved to COMP-357 instead.
- ~~Whether to raise a Jira ticket for admin request #10.~~ **Done 2026-07-29** — **COMP-362**
  (Taak under Epic COMP-108, mirroring COMP-212), `Blocks` COMP-357, verified by direction.
  Request sent to Ramon the same day.
- ~~Fate of the parallel ArgoCD-access agent.~~ **Resolved 2026-07-29** — `1e470565` was a
  background agent, not a commit; it is no longer running, and its port-forward script is
  committed in `e32f68b1`, so it survives the rebuild.
