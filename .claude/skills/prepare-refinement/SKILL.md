---
name: prepare-refinement
description: Wayfinder pass on one Jira story. It finds the open business questions for the PO, gives a proposed answer for each, adds a preliminary story point estimate, conducts a grill round with the user using the 'mattpocock-skills:grilling' skill to steer and refine questions, saves them in a local file, fills the 'Story point estimate' field in Jira, and posts questions and estimation comments on the story.
disable-model-invocation: true
---

# PO questions for a story

The goal: **the PO can refine the story**. Find each open product decision in the story. Write it as a **business question** with a proposed answer. Provide a preliminary estimate in story points. Run a grill round with the user using the `mattpocock-skills:grilling` skill to steer and sharpen questions. Do not ask again what the tickets or the code already answer.

This skill does not make a wayfinder map. Make no `wayfinder:map`, no decision tickets and no Subtasks. The only Jira writes are the comments and the 'Story point estimate' field update in step 8.

Use `acli-comp` for each `acli` call. Follow the [`atlassian-cli`](../atlassian-cli/SKILL.md) skill for each Jira read and write.

## Writing rule: simple language

Write the questions, the context lines and the proposed answers in **ASD-STE100 Simplified Technical English**:

- Write one topic in each sentence. Keep sentences short: 20 words or fewer.
- Use the active voice and the simple present tense.
- Use common words. Give each word one meaning only, and use the same word for the same thing each time.
- Use no idioms and no abbreviations that the PO does not use.
- Give a little context before each question: one or two sentences that tell what the story or the design says now.

Use the terms from the glossary, [`bdi-core/docs/arc42/12-glossary/GLOSSARY.md`](../../../bdi-core/docs/arc42/12-glossary/GLOSSARY.md): for example *participant*, *requestor*, *signatory*, *Send back*. If a term is not in the glossary, use the word that the story uses.

## Steps

### 1. Read the story and the related stories

```bash
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-read.py COMP-<n>
```

Check the status of the story (e.g. `To Do`, `Ready for dev`, `Doing`, `In Review`, `Test ready PO`, `Done`).

Then read each linked story in the same way. Also read each story that the description or the comments name. Read all the comments, not only the last one.

**Ignore the `Technical TODO` section** in each story. An agent wrote it. It is not information from the PO. Do not quote its claims about the code. Do not make a question from it.

Done when you can tell who said what, which linked story is responsible for which part, and the status of the story.

#### Inspect attachments on reviewed items

Inspect relevant attachments on the Story and each related item you read. First list attachment metadata for those issue keys:

```bash
python3 .claude/skills/prepare-refinement/scripts/jira_attachments.py list COMP-<n> COMP-<related-n>
```

The helper uses the Jira Cloud REST API. It takes `JIRA_EMAIL` and `JIRA_API_TOKEN` from the environment when both are set, and otherwise the `acli-comp` login, as `jira-set-estimate.py` does; that login works only where acli keeps its token in the OS keychain (macOS), so on Linux set the two variables through a secure method before use. Never put either value in command arguments, output, repository files or chat. The default download limit is 25,000,000 bytes per attachment. Set `JIRA_ATTACHMENT_MAX_BYTES` or pass `--max-bytes` to change it.

Download only attachments that can inform this refinement, such as a relevant screenshot or readable design document. Use the issue key and attachment ID shown by `list`:

```bash
python3 .claude/skills/prepare-refinement/scripts/jira_attachments.py download COMP-<n> <attachment-id>
```

Open the returned temporary path with the available file reader. Record the issue key and exact attachment filename with each finding. Always remove the returned workspace after inspection, including when the file cannot be read:

```bash
python3 .claude/skills/prepare-refinement/scripts/jira_attachments.py cleanup <workspace-path>
```

The helper supports common raster images and readable text, PDF, DOCX, XLSX and PPTX files. Do not claim that an attachment was inspected when credentials, access, size, format or content prevents it. If REST credentials are missing or the helper cannot list attachments, try `acli-comp jira workitem attachment list --key COMP-<n> --json` for metadata. Continue refinement, cite each known attachment and the reason its content is unverified, and state what remains unknown. If metadata is also unavailable, report that gap for the issue. Screencasts and other unsupported files remain uninspected unless another available method can read them.

#### Review linked UI/UX design tasks

Apply the shared [design-evidence policy](references/design-evidence.md). Record each task's key, status, artifacts, evidence gaps, and any answer or proposal change with its exact source in the local file.

### 2. Find what is already decided and what was already asked

A point is **already decided** only when the Story description or acceptance criteria, a PO or team ruling, an explicit answer, verified code, or clear evidence in a `Done` linked UI/UX design task settles it. Evidence from an unfinished design is provisional. A question in another Story is not a decision just because someone asked it.

Apply this rule to every candidate question, including old comments. Record each settled answer with its source; do not keep a question open when its answer is already established.

Keep the PO questionnaire short. Put only unresolved business decisions that are explicitly relevant to this story in its open questions. Do not copy an unanswered question from another story into this questionnaire unless this is the one story that it affects most; otherwise list it as **Asked elsewhere**. Do not repeat an unanswered question already asked on this story.

Keep decisions in two groups:

- **Already decided for this story:** the current Story's description or acceptance criteria, a PO or team ruling on this Story, an answer given during the grill round, or a clear answer in a `Done` linked UI/UX design task. Cite the design task and exact artifact for a design-based answer.
- **Relevant / already decided:** a description, acceptance criterion, PO or team ruling, or explicit answer in a different story that affects this story. Record the decision, explain why it matters here, and link the source story. Do not ask it again.

If sources conflict and no clear ruling resolves the conflict, treat the point as unresolved. If it needs a product decision, keep it as a business question and cite both sources in its context. Otherwise, put it in the team section.

Look for existing **"Questions"** and **"Relevant / already decided"** comments:
- Check existing questions and **"Relevant / already decided"** comments on this Story. Apply the settled-point rule above. Keep a question open when only an unfinished design suggests an answer. Do not repeat decisions already posted here.
- Check if the PO answered those questions. If the PO has not answered and the point remains unresolved, keep it as an unanswered question. Do not ask it again.
- Look for a "Questions", "Questions and decisions for PO", or "Relevant / already decided" comment on linked stories. Treat an unanswered question there as **Asked elsewhere**, not as a decision. If an answer or ruling settles it, record it under **Relevant / already decided**. Link the source story in either case.

### 3. Check the code

Check each statement about the system on `main`. This includes your own statements and the statements in comments. For example: how a function works now, which checks exist, what the system stores, who gets which email. Use the [`code-navigation`](../code-navigation/SKILL.md) skill or grep.

- If the code answers a question, it becomes a codebase finding. It is not a question.
- If you cannot check a statement, do not use it.

ASR is not in production. There is no existing data. Do not ask about backfill, migration or "existing participants".

### 4. Keep only business questions

A **business question** is a question that the PO answers from product knowledge. For example: what users see, what users can do, who gets a message, which rule applies, what a word means.

Move these items to the team section:

- How to divide a story into technical tasks (Subtasks).
- Which story does which work, the build order, and the dependencies between stories.
- The data model, ADRs, schedulers, retries, and other items about how to build it.
- Where a document or a diagram is kept.

Write the questions in product words. Use no class names, no statuses from the code, no file paths and no configuration keys.

Done when a person who has never seen the code can answer each question.

### 5. Estimate in story points

Provide a **preliminary estimate** in story points using the **Fibonacci scale**: `1`, `2`, `3`, `5`, `8`, `13`.

#### Assumption: proposals are accepted

Assume that the PO accepts each proposed answer. Estimate the story points based on the scope defined by these accepted proposals.

#### Status rule: do not touch in-flight Stories

Check the current workflow status of the story:
- If the Story is in **`Doing` or beyond** (`Doing`, `In Review`, `Test ready PO`, `Done`), do not calculate or change the estimate, post or update its estimate comment, or edit its estimate field. Keep the existing field value.

#### Benchmark against the full Definition of Done

Combine effort, complexity, and uncertainty across the whole lifecycle: development, code review, testing, and regression coverage.

Use these benchmarks:
- **1 SP (Very small, anchor: ~½ day):** Expose an existing field in an API response and update tests. Data is already available. No database migration. Established pattern.
- **2 SP (Small, ~1 day):** Add a validation rule with edge-case tests.
- **3 SP (Moderate, ~1 day+):** Add a new REST endpoint using established patterns and tests.
- **5 SP (Larger):** Adjust a workflow across multiple components with more test paths.
- **8 or 13 SP (Large / High uncertainty / Wide scope):** Multiple unknowns, major integrations, or wide scope.

#### Split stories of 8 points or higher

If the estimate is **8 or higher (8, 13)**, provide concrete options to **split the story** into smaller, independent stories (for example: read before write, happy path before edge cases, API contract before UI workflow).

#### Update estimate when older than answers

Check if the story already has an estimate in comments or in the 'Story point estimate' field:
- If new answers, decisions, or rulings exist that are newer than the previous estimate, **update the estimate**.
- Recalibrate the points to reflect the reduced uncertainty and clarified scope.

### 6. Grill round with the user

Perform an interactive grill round with the user using the `mattpocock-skills:grilling` skill before writing the local file and posting comments to Jira.

Present the draft questions, their proposed solutions, **Already decided for this story**, **Relevant / already decided**, and the preliminary estimate to the user. Keep the two decision groups separate.

Present the open questions first. Present decisions after them, and do not turn a decision into a question or a proposed answer.

Use the `mattpocock-skills:grilling` skill to interview the user relentlessly until you reach a shared understanding:

1. **Answer open questions:** If the user answers a question or confirms a business rule, record it under **Already decided for this story** and remove the question.
2. **Steer proposed solutions:** Challenge and adjust the proposed answers based on user guidance.
3. **Rephrase and extend questions:** Clarify ambiguous questions, sharpen the context, and add missing edge cases.
4. **Add or drop questions:** Add new business questions identified during discussion. Drop questions that are irrelevant or duplicate existing knowledge.
5. **Re-evaluate estimate:** If the scope, questions, or proposals changed during the grill round, recalculate the preliminary estimate and update story-splitting options.

Continue the grill round following the `grilling` format (asking questions in rounds with recommended answers formatted with `❓` and `➡️`, worded so "yes" accepts the recommended answer) until the user agrees that the questions and proposed solutions are accurate and complete.

### 7. Write the local file

Write `../COMP-<n>-po-questions.md`. Put it in the folder **above** the repository, not in the repository. Keep the explicitly relevant, unresolved questions at the top. Put both decision sections at the end, after the estimate and team notes. Use these sections in this order:

- **Destination:** one line that tells what "ready to refine" means for this story.
- **Questions:** only unresolved business questions explicitly relevant to this story. Include the new questions and their proposed answers; do not repeat unanswered questions already posted on this story.
- **Unresolved questions from previous comment:** list only questions from the last comment that still wait for a PO answer; do not repeat them as new questions. Move settled questions to the applicable decision section instead.
- **Asked elsewhere:** the questions from comments on other stories that are also important for this story.
- **Codebase findings:** the facts from step 3, with the file names or class names.
- **Design findings:** each linked UI/UX design task's key, status, available artifacts and any evidence gaps. Record each design-based answer or proposal change with the exact artifact, screen or state.
- **Preliminary estimate:** the story point estimate (Fibonacci, assuming all proposals are accepted), the rationale (effort, complexity, uncertainty), and splitting options if 8 points or higher. Include any uncertainty from incomplete design evidence. Note if estimation was skipped because the story is in `Doing` or beyond.
- **For the team, not the PO:** all the items that step 4 removes.
- **Already decided for this story:** settled decisions from the current story and any questions answered during the grill round (step 6), with their sources. This section must not contain questions.
- **Relevant / already decided:** only settled decisions from other stories that affect this story. For each, say why it matters here and link the source story. This section must not contain questions or proposed answers.

For each question that remains open, include a heading, one or two lines of context, and a **Proposed:** answer. Write the answer so that the PO can accept it with "yes". If two sources do not agree, cite both in the context and keep the question open only when the conflict needs a product decision for this Story. Adjust a proposal that conflicts with clear design evidence and cite the design task and artifact. Use `mattpocock-skills:grilling` for a conflict with an explicit ruling or between designs.

### 8. Post to the story

Post the comments after step 7, in the same run, on the Story that the user gave. Re-read its comments and apply the shared design-evidence policy before posting. If a relevant source changed since the review or grill, update the findings and local file, repeat the relevant grill discussion, and do not publish until the questions and proposals are accurate. If the user marked questions with `+++`, post only those questions and skip design-review comments.

Write each comment in a temporary file, not in the repository.

#### Questions comment

Check if new business questions or relevant decisions not yet posted on this Story exist:

- If **new questions or unposted relevant decisions exist**:
  - Write a comment file for the questions.
  - If the comment includes questions, the first line is a level-2 heading: **Questions**. Use a different title only if the user gives one. The line below states: *The preliminary estimate is based on the proposed solutions.*
  - If the comment contains only relevant decisions, use **Relevant / already decided** as its level-2 heading. Do not include an estimate-basis line when there are no questions.
  - Put only unresolved business questions explicitly relevant to this Story at the start of the comment. Recheck them against the Story description, acceptance criteria, explicit answers, rulings and completed design evidence; remove any settled question. Keep a question open when only an unfinished design suggests an answer.
  - Give new questions with their numbers. If older comments asked questions, continue the question numbers after the last question number (for example: start at Q14 if earlier comments ended at Q13). Do not repeat unanswered questions already posted on this story.
  - Each new question has its context line and its **Proposed:** answer.
  - Add the list "Also relevant for this story (asked in COMP-x)" for any new cross-story questions, without asking those questions again here.
  - Put a separate **Relevant / already decided** section at the end for relevant decisions from other stories that have not already been posted on this story. Link each source story and say briefly why the decision matters here. Do not phrase decisions as questions or proposed answers.
  - Write ticket keys as Markdown links.
  - Do not include the codebase findings, the team section, or references inside the story (AC numbers, names of the people who decided).
  - Post the comment with `jira-publish.py`.
- If **no new questions or unposted relevant decisions exist**:
  - **DO NOT add a comment.** Do not post a comment that only states that questions wait for answers or repeats decisions already posted on this story.

#### Design review comment

When design evidence newly answers a question that was already posted, or changes a proposal that was already posted, publish a new source-linked `Design review` comment. Do not edit or delete the older comment. Name the original question number, say whether the design answers it or changes its proposal, give the answer or corrected proposal, and link the design task and exact artifact. State clearly if the design task or evidence is provisional. Do not use this comment to resolve a conflict with an explicit ruling or between designs; use `mattpocock-skills:grilling` first.

#### Estimation comment (separate comment)

Keep the estimation rationale in a **separate comment** from the questions. This records when the estimate was created or updated.

Apply the status rule in step 5. For an eligible Story, post an estimation
comment when you make or update an estimate:
- Write the estimation comment file:
  - The first line is a level-2 heading: **Preliminary estimate** (or **Preliminary estimate (update)** when re-estimating).
  - State that the estimate assumes all proposals are accepted.
  - Give the story point value (Fibonacci scale).
  - Give the rationale based on effort, complexity, and uncertainty across the full Definition of Done.
  - If 8 or higher, give the proposed options to split the story.
  - Write ticket keys as Markdown links.
- Post the comment with `jira-publish.py`.

#### 'Story point estimate' field

Ensure the 'Story point estimate' field in Jira holds the preliminary estimate.

Apply the status rule in step 5. For an eligible Story, fill the **Story point
estimate** field in Jira with the estimated value (Fibonacci scale: `1`, `2`, `3`,
`5`, `8`, `13`) using `jira-set-estimate.py`, then verify the field contains it.

```bash
# Post questions / relevant decisions comment (only if new questions or relevant decisions exist)
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py comment COMP-<n> <questions-comment.md> --apply

# Post estimation comment in a separate comment (if estimating or re-estimating)
ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-publish.py comment COMP-<n> <estimate-comment.md> --apply

# Set 'Story point estimate' field in Jira (if estimating or re-estimating)
ACLI=acli-comp python3 .claude/skills/prepare-refinement/scripts/jira-set-estimate.py COMP-<n> <points> --apply
```

Done when all applicable questions, decision and design-review comments are posted (or no such comments are needed and the estimate is unchanged), the 'Story point estimate' field in Jira is filled with the estimate (or estimation is skipped / unchanged), and the local file is written. Then tell the user four things:
1. The path of the local file.
2. The number of new questions posted and the number of relevant decisions from other stories included (or state that no questions or relevant-decisions comment was posted because there was nothing new to share).
3. The preliminary estimate, with split options if applicable, whether an estimation comment was posted or updated, and confirmation that the 'Story point estimate' field in Jira is filled.
4. The items that you moved to the team section.

**A question that is important for more than one story:** ask it one time only, in the story that it affects most. In the other stories, put it in the "Also relevant" list.

**Change a comment that is already posted:**

1. Convert the Markdown with `md-to-adf.py`.
2. Save the old body in `../comment-backups/COMP-<n>-<id>.adf.json`.
3. Run `acli-comp jira workitem comment update --key COMP-<n> --id <id> --body-adf <file>`.
4. Read the comment back with `view --fields comment --json`. The update command does not read back.

**Remove duplicate questions from older comments:** do this only when the user asks. Change only comments from the user. Remove only questions that a newer comment asks again. Make a backup of each comment first. Do not delete a full comment without asking the user.
