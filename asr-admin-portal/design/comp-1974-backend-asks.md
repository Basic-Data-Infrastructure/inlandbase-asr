# COMP-1974 — German and French review: backend alignment

Decision agreed with the designer on 17 November 2026: both German and French request details show three separate review steps, matching the Jira target: organisation, signatory identity, signing authority. This supersedes the earlier two-part French mock decision.

## Identification routes

Step 2 recognises three routes: eHerkenning, an external identity provider such as Digidentity using NFC/selfie verification, and manual assessment of uploaded identification documents. The German and French examples use manual assessment. The external provider and its integration remain future work; these examples do not claim an automated result.

The person being identified is the signatory. In the examples the applicant is also the signatory. Production must read the actual signatory when someone else signs.

For Dutch requests in 2026, the `New - manual ID check` mock uses the same manual identity assessment, alongside the Dutch KvK check and a separate signing authority assessment. The Dutch evaluator also needs to support the manual identity check. The `New - Eherkenning` example remains available for the future route.

## Implemented in the mock

- Organisation keeps the country's own evidence: German EUID and Handelsregister extract; French SIREN and Kbis extract. Neither example claims an automatic register lookup.
- Signatory identity has its own pending/accepted/rejected assessment, reason and linked identification documents. A synthetic identity-verification record supplies the example upload. A mandate, business-register check or email confirmation does not settle this identity assessment.
- Signing authority remains a separate decision, with the terms acceptance and the assessment of authority to represent the company.
- Steps 2 and 3 stay locked until organisation is accepted. Approval stays unavailable until all three steps are accepted. Accepting signing authority does not accept identity.
- New, Ready to approve, Sent back and Declined remain available for both countries. Ready to approve includes an accepted manual identity assessment and its linked example document.
- The existing review, answer, document-picker and control components are reused. Storybook shows the German and French manual-identification examples, new and accepted.

## Backend requirements

The German evaluator currently omits the separate identity decision; the French default evaluator returns organisation alone. Backend development must expose and persist all three decisions for these countries and enforce their approval gate.

For the design mock, the identity decision uses the existing technical attribute id `contact-person-identity`, labelled Signatory identity, and a new `identity.signatory-verified` check. The check is pending until a manual judgement is recorded. The backend must settle the signatory-oriented attribute/check contract rather than treating the old contact-person name as a domain decision.

Record the signatory, verification method, provider/reference where applicable, reviewer, timestamp, outcome and supporting evidence versions. Return those records and document links when reopening the review. Failed or incomplete identity verification must prevent approval. Preserve the distinction between identity and signing authority even when one verification record supports both.

For external verification, return the provider and verified result; the frontend must not infer success from a selected method. Provider selection, accepted manual evidence and the NFC/selfie integration still need defining. No Java evaluator or production approval rule was changed in this design task.

### Name comparison

The review no longer shows the `register.name-match` check (`RegisterNameMatchCheck`): the statutory name comes from the register and cannot be changed, and the trading name is free text that is never compared. The admin screen hides the check; the NL and BE evaluators can drop it.

### Block deregistered companies

When the KvK or KBO says a company is uitgeschreven, the backend refuses the request. It should never reach the admin. Today an old, long-closed company could still sign up, because its KvK number was valid.

Source: meeting 3 Dec, 00:31:28–00:32:14.

## Jira alignment

[COMP-1974](https://topsectorlogistiek.atlassian.net/browse/COMP-1974) requires three steps and also asks the mock to reflect the real backend checks. [COMP-1077](https://topsectorlogistiek.atlassian.net/browse/COMP-1077) requires signatory identity verification, and [COMP-1856](https://topsectorlogistiek.atlassian.net/browse/COMP-1856) requires separate identity and authority outcomes and traceable evidence. This mock implements the agreed three-step design ahead of the missing backend support. Complete backend evidence-linking and removal of the existing mandate route remain separate work.
