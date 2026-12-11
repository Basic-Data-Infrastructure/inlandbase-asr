# Fields acli has no flag for, such as priority

Read this when you need to set a Jira field `acli` exposes no flag for. Short version: the
hatch exists on `create` only, so set the value in the call that creates the work item.

Some fields `acli` writes have no flag anywhere: `--priority` does not exist on
`create` or on `edit`. Reach them through `additionalAttributes` in
`create --from-json`, which passes arbitrary Jira fields straight through:

```json
{
  "projectKey": "PROJ",
  "type": "Task",
  "summary": "...",
  "description": { "type": "doc", "version": 1, "content": [] },
  "additionalAttributes": { "priority": { "name": "Low" } }
}
```

**The hatch is on `create` only.** `edit --from-json` rejects
`additionalAttributes` *and* `priority` with `json: unknown field` — its schema is
strict and compiled into the binary, so adding the field to the project in Jira
does not change what the CLI accepts. Set the value in the same call that creates
the work item; a ticket filed at the wrong priority stays wrong until a human
fixes it.

**Fixing already-filed items** — two routes, both outside `acli`:

- Jira UI, bulk change on a JQL selection. Best for more than one item.
- REST: `PUT /rest/api/3/issue/<KEY>` with
  `{"fields":{"priority":{"name":"Low"}}}`, authenticated with an **API token**
  (id.atlassian.com → Security), which is a different credential from the OAuth
  login `acli` holds — so `acli auth status` saying you are authenticated tells
  you nothing about this call.

A REST write with missing or wrong credentials answers **404, not 401**. Jira hides
issues you may not see, so absent auth reads as a deleted ticket and sends you
hunting the key. Confirm auth against `/rest/api/3/myself` before believing a 404.

Filed with `jira-publish.py create --from-json`? Its `OK:` line already read each
`additionalAttributes` field back by name. Filed with bare `acli`? Read the value back
with `--fields "key,priority" --csv` — see "Read the value back" in SKILL.md.

