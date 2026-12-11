# ADF by hand: node reference and @-mentions

Read this to interpret ADF you have read back, to emit a node `md-to-adf.py` does not
cover, or to `@`-mention someone. For ordinary writing, convert Markdown with the bundled
scripts instead — see the Formatting section of SKILL.md.

## ADF node reference

For reading ADF back, or for the rare node the converter doesn't emit. To *write* ADF,
use `md-to-adf.py` / `jira-publish.py` (see SKILL.md) rather than assembling this by hand.

ADF is a JSON tree: `{"type":"doc","version":1,"content":[ ...blocks... ]}`. Common nodes:

| Want | Wiki markup (DEAD) | ADF node |
|------|--------------------|----------|
| Heading | `h2. Title` | `{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Title"}]}` |
| Paragraph | blank-line-separated | `{"type":"paragraph","content":[{"type":"text","text":"..."}]}` |
| Bold | `*bold*` | text node with `"marks":[{"type":"strong"}]` |
| Inline code | `{{code}}` | text node with `"marks":[{"type":"code"}]` |
| Link | `[text|url]` | text node with `"marks":[{"type":"link","attrs":{"href":"url"}}]` |
| Bullet list | `* item` | `{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[...]}]}]}` |
| Ordered list | `# item` | `{"type":"orderedList","content":[ ...listItem... ]}` |
| Code block | `{code}...{code}` | `{"type":"codeBlock","attrs":{"language":"java"},"content":[{"type":"text","text":"..."}]}` |

A `listItem` wraps its content in a `paragraph`. Marks attach to individual `text` nodes,
so split a sentence into multiple text nodes when only part is bold/code/linked.

If you do build ADF yourself, generate it programmatically (helper functions for `text`,
`strong`, `code`, `link`, `para`, `heading`, `bulletList`) rather than hand-writing deep
JSON, validate with `json.load` before sending, and afterwards verify with
`acli jira workitem view KEY --json` that the description `content` is multiple typed
blocks and not one giant text node.

## @-mentioning someone — ADF only, and the accountId comes from another issue

Typing `@Name` as plain text does **not** notify anyone; it is just characters. A real
mention is an ADF node, so the comment has to be ADF:

```json
{"type":"mention","attrs":{"id":"<accountId>","text":"@Firstname Lastname"}}
```

Put it inline in a `paragraph`'s `content`, alongside the surrounding text nodes.

**Getting the accountId without a user-search command.** `acli` has no user search and
nothing that lists people. Read it off an issue that person is already on:

```bash
acli jira workitem view <KEY-THEY-ARE-ON> --fields assignee --json
# fields.assignee.accountId → "712020:1d03bc1f-…"  (displayName confirms who it is)
```

Ask the user which issue is assigned to them if you don't know one. `reporter` works the
same way.

**A mention is the one thing you cannot verify from the CLI.** Both `comment list` and
`comment list --json` render a mention node as *nothing*, so a paragraph reading
`: please confirm …` with the name missing is the expected output whether the mention
landed or dropped. Say so plainly and ask the user to check in a browser.

