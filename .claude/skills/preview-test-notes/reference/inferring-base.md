# Inferring BASE when no release commit or tag names the running build

Use this when neither a release commit for the environment (`git log origin/main -- ctn-deploy/envs/<env>/`) nor an older `<env>/*` tag matches what the environment actually runs.

1. Look up when the images were built (ACR) or when the pods started, and match that time to the first-parent merge on `main` just before it.
2. Confirm the match: grep the deployed portal JS bundle for text strings that this commit adds.
3. Ignore `1.0.0-SNAPSHOT` and the `app.quarkus.io/commit-id` annotation in `infrastructure/azure-cluster/asr/base.yaml`. The annotation is hard-coded and stale, so neither identifies a deploy.
4. In both messages, say that BASE was inferred. Do not backfill a deploy tag: since 2026-11-15 the release commit is the record, and no new `<env>/*` tags are written.

This was first done on 2026-10-13.
