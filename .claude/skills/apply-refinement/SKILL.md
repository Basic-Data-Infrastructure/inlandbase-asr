---
name: apply-refinement
description: Rewrites one Jira Story to incorporate refinement answers and make its acceptance criteria testable. Use when explicitly asked to apply PO answers or refinement decisions to a Story.
disable-model-invocation: true
---

# Apply refinement to a Story

Make the selected Story self-contained: its description, not its comments, must give the complete picture. Preserve as much of the original Story as possible. The user explicitly authorizes this skill to edit **only the selected Story's description** and add an original-description backup comment. This is a narrow exception to the Story read-only rule in `AGENTS.md`; do not change other fields, existing comments, or other work items.

Use `acli-comp` for every Jira call and follow [`atlassian-cli`](../atlassian-cli/SKILL.md). Ask for a Story key if none is given; check the issue type before proceeding. Never publish without the user's approval of the complete rewrite.

## 1. Gather and resolve answers

Read the Story's description and all comments, plus the invocation context. Read relevant linked Stories and Stories named in the description or comments, including their comments. For each relevant question, identify its proposed answer, explicit answers, decisions, and sources. [`prepare-refinement`](../prepare-refinement/SKILL.md) explains the question and decision comment conventions.

Apply the shared [design-evidence policy](../prepare-refinement/references/design-evidence.md). Record the task keys, exact artifacts, evidence gaps, and any answer or proposal change in the review shown to the user.

- Accept suggested answers in the selected Story's refinement questions as approved unless a later explicit answer or the invocation context contradicts them. Do not treat a question itself as an answer.
- Recorded decisions in relevant linked Stories are authoritative too; an unconfirmed proposal there is not a decision. If it matters, ask the user.
- An explicit answer or ruling can supersede an earlier proposal. If sources conflict without a clear ruling, or a comment is ambiguous, invoke `mattpocock-skills:grilling` to resolve it with the user. Do not guess.
- Use `mattpocock-skills:grilling` for unanswered questions. Ask the user whether each question that remains open blocks refinement or is a detail to solve during development. If any blocks refinement, stop without Jira writes. Otherwise explicitly include the development detail in the Story; do not present it as a settled requirement.

## 2. Rewrite and review

Use [`bdi-core/docs/arc42/12-glossary/GLOSSARY.md`](../../../bdi-core/docs/arc42/12-glossary/GLOSSARY.md) for domain terms and [`bdi-core/docs/agents/test-tiers.md`](../../../bdi-core/docs/agents/test-tiers.md) and [`ADR-00023`](../../../bdi-core/docs/arc42/09-decisions/00023-test-strategy.md) for test guidance. ADR-00023 is proposed; its numbered criteria and test traceability are the target for this skill, not a claim that the ADR is accepted.

- Preserve existing requirements, acceptance criteria, context and useful structure unless an accepted answer changes them. Do not invent requirements or silently remove constraints. Integrate the answers into the relevant sections rather than adding a transcript of comments.
- Write one numbered acceptance-criteria list. Each criterion must describe an observable, verifiable outcome without prescribing test code or a test tier. Retain existing criterion numbers where possible for test traceability; discuss any necessary renumbering with the user. If a criterion cannot be made testable without a business decision, use the open-question process above. Do not weaken a criterion to make it easier to test.
- Write the human-facing Story in ASD-STE100 Simplified Technical English: short sentences, one topic per sentence, active voice and consistent terms. Keep glossary terms even when they conflict with a language rule. Apply rules that can be verified; do not claim formal compliance without checking the controlled dictionary. These writing constraints do not apply to the skill instructions.
- Do not impose the agent-written task template on the Story. Keep any existing useful sections, including seams and technical context; preserve exact strings and details needed to test the requirements.

Show the user the design tasks and exact artifacts that support the rewrite, plus any provisional evidence or gaps. Show the **entire** proposed description, including development details and any changed criteria. Keep a design transcript out of the Story; use the existing `implements` links and useful Story sections. Obtain explicit approval before any Jira write. Stop without a backup comment or update only when the approved ADF is structurally equivalent to the current description; matching text alone does not mean the rewrite is unchanged. Do not confuse approval of this rewrite with a claim of PO approval unless the user actually provides it.

## 3. Publish and verify

Immediately before publication, re-read the Story, its comments and relevant linked decisions; apply the shared design-evidence policy's recheck. If any relevant source changed, reconsider the answers and obtain fresh approval. Do not overwrite concurrent changes knowingly. The user can run this skill again for later answers.

Save the approved description and the complete current description as temporary Markdown files inside the project. Refresh the original-description file from the final pre-publication read. Preview the approved file and check both the rendered-text and serialized-ADF size limits before publication:

```bash
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py description COMP-<n> <rewrite.md> --force
```

Proceed only if the preview says it fits. Do not truncate the Story or move required content to comments if it is too large; stop and report the problem. Keep the generated ADF file path from the preview as the expected structure for read-back. If the preview returns `NOTHING` because the flattened text matches, do not treat that as a no-op:

```bash
python3 .claude/skills/atlassian-cli/scripts/md-to-adf.py <rewrite.md> > <rewrite.adf.json>
```

Compare the current ADF with the converted ADF. Treat the absence of the publisher's automatic Jira-key link marks as equivalent only for this no-op check; do not ignore other nodes, formatting or content. If the structures are equivalent, stop without writes. If they differ, check the converted ADF size and use the direct ADF route below. After a direct write, use `jira-publish.py linkify` to add any missing clickable ticket keys, then include those link marks in the final comparison.

```bash
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py description COMP-<n> <rewrite.md> --force --apply
```

This publisher first posts the full original description as an `Original description` comment and verifies it, then writes and reads back the new description. Keep the backup comment, even though the general tracker guidance normally removes it. After an `OK:` verdict, read the description with `acli-comp jira workitem view COMP-<n> --json --fields description` and compare the stored ADF structure with the expected ADF. Require the same node types, order, text, marks, links and meaningful attributes; allow only Jira-generated metadata. The publisher's text overlap result, including a 90% match, is not enough. Do not claim success if exact structural equivalence cannot be established.

If the publisher stops **specifically because the backup comment could not be posted or verified**, the user has authorized proceeding without it: Jira history is the fallback. Do not ask again, but state in the final report that no backup comment exists and that only Jira history holds the original description. Re-read the Story and comments, linked decisions, and design evidence; if any relevant source changed, reconsider and obtain fresh approval as above. Regenerate the dry-run ADF and verify its size, then use `acli-comp jira workitem edit --key COMP-<n> --description-file <generated-adf-path> --yes`. Inspect the command output, not just its exit code. Read the description back and compare its structure with the approved ADF as described above; do not claim success if it differs or cannot be verified. Ignore only the backup comment created by this attempt when checking for new relevant comments.

For the text-matches/structure-differs case where the publisher returned `NOTHING`, the dry-run has no ADF file and does not create a backup. Convert the approved Markdown with `md-to-adf.py` and check the generated ADF size. First save the exact stored description outside the repository; it is the only full-fidelity copy, because the Markdown comment below loses tables, marks, panels, mentions and media:

```bash
mkdir -p ../description-backups
acli-comp jira workitem view COMP-<n> --fields description --json > ../description-backups/COMP-<n>.adf.json
```

Check that the file holds the description's ADF. Then make a best-effort, text-only backup comment from the complete original description:

```bash
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py comment COMP-<n> <original-description.md> --label "Original description" --apply
```

Then re-read the Story and relevant comments, linked decisions and design evidence. If any relevant source changed, stop and obtain fresh approval. Otherwise write the ADF with `acli-comp jira workitem edit --key COMP-<n> --description-file <generated-adf-path> --yes`. Check the command output and read the description back with `acli-comp jira workitem view COMP-<n> --json --fields description`. Use `ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py linkify COMP-<n> --apply` if needed to add clickable ticket keys, then read the field back again. Compare the final stored ADF structure with the approved structure, including link marks; do not use a text-only match or overlap as proof. If the backup comment fails, continue under the user's authorization, and state the missing backup in the final report. If the write may have happened but verification fails, read the Story before retrying.

Do not use the fallback for a size error, authentication failure, description-write failure, or any other error. If the write may have happened but verification failed, read the Story before retrying; report any unresolved write or verification failure. On success, report the Story key, that its description was updated and verified, and the state of the backup: the publisher's `Original description` comment, or a text-only comment plus the saved ADF file path, or no backup comment. Never leave out a missing or text-only backup.