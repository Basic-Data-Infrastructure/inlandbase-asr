#!/usr/bin/env bash
# Blocks the creation of a NEW *BrowserE2EIT class, the tier-4 in-repo browser suite.
#   ADR-00023 / coding standards §7.0+§7.4 / bdi-core/docs/agents/test-tiers.md (COMP-474).
# Frontend behaviour belongs in tier 2 (vitest on a stubbed backend). A tier-4 suite
# costs ~30s of Quarkus + Keycloak + BFF jar + Chromium and is admitted only for what
# the real stack alone can prove.
# Fires on PreToolUse(Edit|Write|MultiEdit). Only a path that does NOT yet exist is
# denied — editing the 18 pre-existing classes (migrating under COMP-477) stays free.
# Denies rather than warns: the rule needs a human to say the justification out loud,
# which is exactly what the previous, purely-documented rule failed to force.
set -euo pipefail

input="$(cat)"
file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"

[[ "$file" == *BrowserE2EIT.java ]] || exit 0

# Already on disk -> an edit or rewrite of an existing suite. Allowed.
[[ -e "$file" ]] && exit 0

reason="Creating a new *BrowserE2EIT (tier 4, in-repo browser) is blocked by default.

Frontend behaviour — what a screen renders, which endpoint a click calls, how a list
partitions — is proven in TIER 2: vitest against the mock seam at
bdi-core/portal-shared/src/data/mock/, with no backend running. It costs
milliseconds; this suite costs ~30s of Quarkus + Keycloak + BFF jar + Chromium.

The test: if the assertion still holds with the backend stubbed, it is tier 2.

A tier-4 suite is admitted only when it names something ONLY the real stack can show —
a real token, a real IdP redirect, a real row persisted and read back through the real
endpoint. 'The screen shows the right thing' and 'clicking calls the right endpoint'
do not qualify.

The 18 classes that already exist predate this rule, are NOT precedent, and are being
migrated under COMP-477.

If this suite genuinely meets the admission rule, say so to the user — name the
real-stack-only fact it proves — and ask them to approve it explicitly.

See bdi-core/docs/agents/test-tiers.md and ADR-00023."

jq -n --arg r "$reason" \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
exit 0
