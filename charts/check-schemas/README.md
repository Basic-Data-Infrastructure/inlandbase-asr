# Schemas for kubeconform

`charts/check-charts.sh` validates the chart renders against these files only; kubeconform downloads nothing.
A kind the charts render that has no schema here fails the check, so a new kind means adding its schema.

| Files | Source | Pinned at |
|---|---|---|
| `k8s/v1.31.0-standalone-strict/*.json` | `yannh/kubernetes-json-schema`, directory `v1.31.0-standalone-strict` | commit `9e1cd3c3b22e6432cbc5615a5a930f8268f14bf1` |
| `externalsecret_v1.json`, `certificate_v1.json` | `datreeio/CRDs-catalog`, `external-secrets.io` and `cert-manager.io`, version v1 | commit `89c736bdde38b5fecd0f8436ec5f3aa3679a3b86` |
| `httproute_v1.json` | the `httproutes.gateway.networking.k8s.io` CRD (v1) shipped in Envoy Gateway's `gateway-helm` chart, converted to JSON Schema with `additionalProperties: false` on every object | chart `v1.9.4` |

The core directory name follows `KUBERNETES_VERSION` in `check-charts.sh`; changing that version means fetching
the same kinds from the matching directory.

`SHA256SUMS` holds the sha256 of every schema here. `check-charts.sh` checks them with `sha256sum -c` before
kubeconform runs, and fails on a schema file the list does not name, so an edited or added schema turns the check
red until its sum is recorded. Refresh after fetching a schema:

```
cd charts/check-schemas && sha256sum *.json k8s/*/*.json > SHA256SUMS
```
