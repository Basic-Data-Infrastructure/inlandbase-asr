package nl.ctn.asr.onboarding.nl;

import java.time.Instant;
import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.Rollup;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.EnrichmentRunsStub;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.marketplace.asr.checks.AddressLine1PresentCheck;
import org.bdinetwork.marketplace.asr.checks.AliasSchemeIdentifierCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierAvailableCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierEuidVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierLeiVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierVatValidCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterActiveCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture;
import org.bdinetwork.marketplace.asr.checks.RegisterEntryPresentCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterNameMatchCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterNoBlockedWritesCheck;
import org.bdinetwork.marketplace.asr.checks.SignatoryAttestationFixture;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedMandateCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;
import org.bdinetwork.marketplace.asr.checks.VerificationOnFileCheck;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.check;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.decision;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.evidenceFor;

/// Plain POJO unit test of the NL evaluator (ADR-00024, two-axis Severity split COMP-923). It composes the reusable
/// floor checks plus the NL-local [AddressLine1PresentCheck] as explicit ordered onboarding requirements, with the
/// carried-over address rule's `submitObs` at `BLOCKS` (behaviour-preserving) and its `acceptObs` at `BLOCKS` —
/// overridable at Accept since NL raises the ceiling to match, the value that differs per country (AC-3). Checks are
/// hand-constructed; the `identifier.available` registry lookup is stubbed.
class CtnNlOnboardingEvaluatorTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private final CtnNlOnboardingEvaluator evaluator = evaluator(new SignatoryAttestationFixture());

    @Test
    void supports_dutchIntakeCountry_isTrue() {
        assertThat(evaluator.supports("NL")).isTrue();
    }

    @Test
    void supports_otherIntakeCountry_isFalse() {
        assertThat(evaluator.supports("DE")).isFalse();
    }

    @Test
    void evaluate_composesFloorPlusNlAddress_inRequirementsOrder() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        // Order is decision order, then requirement order within each decision: identifier.vat-valid is the company
        // group's last requirement, so it lands after the register checks rather than among them.
        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("identifier.present",
                "address.line1-present", "identifier.available", "identifier.alias-scheme",
                "identifier.euid.verified", "identifier.lei.verified", "register.name-match",
                "register.entry-present", "register.active", "register.no-blocked-writes", "identifier.vat-valid",
                "verification.on-file", "terms.signed", "terms.signature-accepted",
                "terms.signatory-authorized.eherkenning",
                "terms.signatory-authorized.mandate", "terms.signatory-authorized");
    }

    /// The register checks (TDR-CORE-0008) sit at ADVISORY: a register discrepancy is surfaced to the admin, never an
    /// auto-reject — and while no register Evidence exists they are PENDING, so composing them changes no gate.
    /// register.entry-present sits at BLOCKS on acceptObs so an absent company cannot be approved unaddressed.
    @Test
    void evaluate_registerChecks_advisoryAndPendingWithoutRegisterEvidence() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        for (var checkId : List.of("register.name-match", "register.active")) {
            var result = check(evaluation, checkId);
            assertThat(result.acceptObs()).as("%s acceptObs", checkId).isEqualTo(Severity.ADVISORY);
            assertThat(result.outcome()).as("%s outcome before any register Evidence", checkId)
                    .isEqualTo(CheckOutcome.PENDING);
        }
        var entryPresent = check(evaluation, "register.entry-present");
        assertThat(entryPresent.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(entryPresent.submitObs()).isEqualTo(Severity.ADVISORY);
        assertThat(entryPresent.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(evaluation.blocksSubmit()).isFalse();
    }

    /// When no VAT identifier is captured on intake (e.g. typical Dutch onboarding), identifier.vat-valid evaluates to
    /// NOT_APPLICABLE (never PENDING), preventing the application from stalling indefinitely.
    @Test
    void evaluate_vatValid_notApplicableWhenNoVatIdentifier() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));
        var vatValid = check(evaluation, "identifier.vat-valid");

        assertThat(vatValid.acceptObs()).isEqualTo(Severity.ADVISORY);
        assertThat(vatValid.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    /// A sole proprietorship (eenmanszaak) is a known valid outcome, not an error: it has a KvK number but no RSIN, no
    /// derivable VAT number and usually no LEI, so none of those absences may fail or block a check.
    @Test
    @DisplayName("eenmanszaak with KvK only: no VAT, LEI or RSIN check fails or blocks")
    void evaluate_soleProprietorshipWithKvkOnly_noAbsentIdentifierFailsOrBlocks() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).doesNotContain("identifier.rsin-present");
        assertThat(evaluation.checks())
                .filteredOn(result -> List.of("identifier.vat-valid", "identifier.lei.verified")
                        .contains(result.checkId()))
                .hasSize(2).allSatisfy(result -> {
                    assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
                    assertThat(result.isBlocking()).isFalse();
                });
    }

    /// The VAT check is evidence for `valid-registered-company`, so a VAT-less Dutch intake must contribute nothing
    /// blocking to it — NOT_APPLICABLE is what keeps such an applicant from stalling the register-standing decision.
    @Test
    void evaluate_dutchIntakeWithoutVat_contributesNoBlockingVatEvidence() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evaluation.checksOf(decision(evaluation, "valid-registered-company")))
                .filteredOn(result -> "identifier.vat-valid".equals(result.checkId())).singleElement()
                .satisfies(result -> assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE))
                .satisfies(result -> assertThat(result.isBlocking()).isFalse());
    }

    /// A VAT number no VIES verdict has settled is PENDING, and the VAT check is evidence for
    /// `valid-registered-company`, so it now counts among that decision's blocking checks — a coupling that did not
    /// exist while the VAT check backed a decision of its own.
    @Test
    void evaluate_vatAwaitingVerdict_blocksWithinValidRegisteredCompany() {
        var evaluation = evaluator.evaluationOf(CheckView.of(requestWithVat()));

        assertThat(evaluation.checksOf(decision(evaluation, "valid-registered-company")))
                .filteredOn(result -> "identifier.vat-valid".equals(result.checkId())).singleElement()
                .satisfies(result -> assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING))
                .satisfies(result -> assertThat(result.isBlocking()).isTrue());
    }

    /// the presence checks and the VAT-verified duplicate are not part of the CTN review, and the RSIN is no longer
    /// derived at all.
    @Test
    void evaluate_removedChecks_areNotComposed() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).doesNotContain("identifier.euid-present",
                "identifier.lei-present", "identifier.vat.verified", "identifier.rsin-present");
    }

    @Test
    void evaluate_addressLinePresent_blocksSubmitAndOverridableAtAccept() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request(null)));

        var address = check(evaluation, "address.line1-present");
        assertThat(address.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(address.submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(address.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.blocksSubmit()).isTrue();
    }

    @Test
    void evaluate_schemeVerifiedChecks_severities() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        for (var checkId : List.of("identifier.euid.verified", "identifier.lei.verified")) {
            var result = check(evaluation, checkId);
            assertThat(result.submitObs()).as("%s submitObs", checkId).isEqualTo(Severity.ADVISORY);
            assertThat(result.acceptObs()).as("%s acceptObs", checkId).isEqualTo(Severity.ADVISORY);
        }
    }

    /// The organization alias is minted from this one identifier at admission, so the rule sits at the severity no
    /// override can clear — an approved participant with no organization is not a state to allow by hand.
    @Test
    void evaluate_aliasScheme_atBlocksTechnicalOnAcceptObs() {
        var aliasScheme = check(evaluator.evaluationOf(CheckView.of(request("Kade 5"))), "identifier.alias-scheme");

        assertThat(aliasScheme.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
    }

    /// the rule also blocks submit, so an intake with zero or several KvK identifiers is refused there, and the approve
    /// gate stays shut whatever override the admin supplies.
    @Test
    void evaluate_aliasScheme_blocksSubmitWhenSchemeIdentifierMissingOrAmbiguous() {
        var satisfied = evaluator.evaluationOf(CheckView.of(request("Kade 5")));
        assertThat(check(satisfied, "identifier.alias-scheme").submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(satisfied.submitBlockers()).extracting(CheckResult::checkId)
                .doesNotContain("identifier.alias-scheme");

        var none = request("Kade 5");
        none.removeIdentifier(none.legalEntityIdentifiersViaJoin().iterator().next());
        var twoKvk = request("Kade 5");
        var second = new LegalEntityIdentifier();
        second.identifierUri = new IdentifierUri(KVK, "12345678");
        twoKvk.addIdentifier(second);

        for (var req : List.of(none, twoKvk)) {
            var evaluation = evaluator.evaluationOf(CheckView.of(req));
            assertThat(evaluation.submitBlockers()).extracting(CheckResult::checkId)
                    .contains("identifier.alias-scheme");
            assertThat(evaluation.blocksApproval(Set.of("identifier.alias-scheme"), Severity.BLOCKS)).isTrue();
        }
    }

    /// Accepting the terms is the applicant's own act — nothing downstream can supply it — so an unsigned request
    /// cannot be submitted at all.
    @Test
    void evaluate_termsSigned_atBlocksSubmit() {
        var evaluation = evaluator.evaluationOf(CheckView.of(requestWithoutSignedTerms("Kade 5")));

        var termsSigned = check(evaluation, "terms.signed");
        assertThat(termsSigned.submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(termsSigned.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(evaluation.blocksSubmit()).isTrue();
    }

    /// Control of the company must be on file before submit: a matched eHerkenning evidence or an unflagged mandate
    /// document, and a request with neither is refused.
    @Test
    void evaluate_verificationOnFile_blocksSubmitUntilOnFile() {
        var unverified = evaluator.evaluationOf(CheckView.of(OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"),
                Evidence.Status.Pending)));
        var verified = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        var onFile = check(unverified, "verification.on-file");
        assertThat(onFile.submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(onFile.acceptObs()).isEqualTo(Severity.ADVISORY);
        assertThat(onFile.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(unverified.submitBlockers()).extracting(CheckResult::checkId)
                .containsExactly("verification.on-file");
        assertThat(verified.submitBlockers()).extracting(CheckResult::checkId).doesNotContain("verification.on-file");
    }

    /// The latest eHerkenning evidence decides: a matched round followed by a mismatch leaves no verification on file.
    @Test
    void evaluate_matchedThenMismatchedEherkenningWithoutMandate_reportsVerificationOnFileMissing() {
        var request = OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"), Evidence.Status.Pending);
        var signatory = new SignatoryAttestationFixture(request);
        var earlier = Instant.parse("2026-01-01T10:00:00Z");
        signatory.eherkenning(Evidence.Status.Approved, true, earlier);
        signatory.eherkenning(Evidence.Status.Rejected, false, earlier.plusSeconds(60));

        var evaluation = evaluator(signatory).evaluationOf(CheckView.of(request));

        assertThat(check(evaluation, "verification.on-file").outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(evaluation.submitBlockers()).extracting(CheckResult::checkId)
                .contains("verification.on-file");
    }

    /// The mandate is judged during review, so signing authority must not join `terms.signed` in gating submit; one
    /// green path is required to accept.
    @Test
    void evaluate_termsSignatoryAuthorized_isAdvisoryAtSubmitAndBlocksAtAccept() {
        var signatory = check(evaluator.evaluationOf(CheckView.of(request("Kade 5"))), "terms.signatory-authorized");

        assertThat(signatory.submitObs()).isEqualTo(Severity.ADVISORY);
        assertThat(signatory.acceptObs()).isEqualTo(Severity.BLOCKS);
    }

    /// The two paths are display rows: the composition carries the rule.
    @Test
    void evaluate_signatoryPaths_areAdvisoryOnBothAxes() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(List.of(check(evaluation, "terms.signatory-authorized.eherkenning"),
                check(evaluation, "terms.signatory-authorized.mandate"))).allSatisfy(path -> {
                    assertThat(path.submitObs()).isEqualTo(Severity.ADVISORY);
                    assertThat(path.acceptObs()).isEqualTo(Severity.ADVISORY);
                });
    }

    /// A request with neither path has no signing authority on record, so the decision is not green and approval is
    /// refused until an administrator overrides it, which NL's `BLOCKS` ceiling admits.
    @Test
    void evaluate_neitherSigningPath_doesNotRollUpGreenAndBlocksApprovalUntilOverridden() {
        var evaluation = evaluator
                .evaluationOf(CheckView
                        .of(OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"), Evidence.Status.Pending)));
        var composition = check(evaluation, "terms.signatory-authorized");
        var ceiling = evaluator.approvalOverrideCeiling();

        assertThat(composition.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(evaluation.rollupOf(decision(evaluation, "terms-and-conditions-accepted"))).isPresent()
                .get().isNotEqualTo(Rollup.GREEN);
        assertThat(evaluation.approvalBlockers(Set.of(), ceiling)).extracting(CheckResult::checkId)
                .contains("terms.signatory-authorized");
        assertThat(evaluation.approvalBlockers(Set.of("terms.signatory-authorized"), ceiling))
                .extracting(CheckResult::checkId).doesNotContain("terms.signatory-authorized");
    }

    @Test
    void evaluate_greenEherkenningPath_rollsUpGreenWhenNothingElseBlocks() {
        var request = OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"), Evidence.Status.Approved);
        var signatory = new SignatoryAttestationFixture(request);
        signatory.eherkenning(Evidence.Status.Approved, true);

        var evaluation = evaluator(signatory).evaluationOf(CheckView.of(request));

        assertThat(check(evaluation, "terms.signatory-authorized").outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(check(evaluation, "terms.signatory-authorized.mandate").outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(evaluation.rollupOf(decision(evaluation, "terms-and-conditions-accepted")))
                .contains(Rollup.GREEN);
    }

    /// A red eHerkenning path with no mandate fails the composition; at `BLOCKS` the admin can approve over it.
    @Test
    void evaluate_failedComposition_isOverridableAtApproval() {
        var request = OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"), Evidence.Status.Approved);
        var signatory = new SignatoryAttestationFixture(request);
        signatory.eherkenning(Evidence.Status.Approved, false);
        var failingEvaluator = evaluator(signatory);

        var evaluation = failingEvaluator.evaluationOf(CheckView.of(request));
        var composition = check(evaluation, "terms.signatory-authorized");
        var ceiling = failingEvaluator.approvalOverrideCeiling();

        assertThat(composition.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(evaluation.overridableAtApproval(composition, ceiling)).isTrue();
        assertThat(evaluation.approvalBlockers(Set.of("terms.signatory-authorized"), ceiling))
                .extracting(CheckResult::checkId).doesNotContain("terms.signatory-authorized");
    }

    /// Every check this evaluator produces is evidence for some declared decision — the grouping a client reads has no
    /// orphan on either side.
    @Test
    void evaluate_everyCheck_isEvidenceForSomeDecision() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        var evidenced = evaluation.attributeRequirements().stream()
                .flatMap(attributeRequirement -> attributeRequirement.requirements().stream())
                .map(requirement -> requirement.check().checkId()).toList();
        assertThat(evaluation.checks()).extracting(CheckResult::checkId).allSatisfy(
                checkId -> assertThat(evidenced).as("%s is evidence somewhere", checkId).contains(checkId));
    }

    @Test
    void evaluate_declaresItsDecisions_includingTheOneWithNoEvidence() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evaluation.attributeRequirements())
                .extracting(attributeRequirement -> attributeRequirement.decision().id())
                .containsExactly("valid-registered-company", "contact-person-identity",
                        "terms-and-conditions-accepted");
        assertThat(evidenceFor(evaluation, "contact-person-identity")).isEmpty();
    }

    @Test
    void evaluate_validRegisteredCompanyEvidence_coversTheIdentifierAndRegisterChecks() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evidenceFor(evaluation, "valid-registered-company")).contains("identifier.present",
                "address.line1-present", "identifier.available", "identifier.euid.verified",
                "identifier.lei.verified", "register.active", "register.name-match",
                "register.no-blocked-writes", "identifier.vat-valid");
    }

    @Test
    void evaluate_termsAcceptedEvidence_coversTheTermsChecks() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evidenceFor(evaluation, "terms-and-conditions-accepted")).containsExactly("terms.signed",
                "terms.signature-accepted", "terms.signatory-authorized.eherkenning",
                "terms.signatory-authorized.mandate", "terms.signatory-authorized");
    }

    /// ADR-00024 (COMP-923): terms.signed states both severities on the one requirement — `submitObs = BLOCKS` (so
    /// submit stays refused unconditionally) and `acceptObs = BLOCKS` (so an admin whose ceiling admits it may override
    /// it at Accept) — never a second dual-registered list entry.
    @Test
    void evaluate_termsSigned_statesBothSeveritiesOnOneRequirement() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));
        var termsAccepted = decision(evaluation, "terms-and-conditions-accepted");

        var termsSignedRequirement = termsAccepted.requirements().stream()
                .filter(requirement -> requirement.check().checkId().equals("terms.signed")).toList();
        assertThat(termsSignedRequirement).hasSize(1);
        assertThat(termsSignedRequirement.getFirst().submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(termsSignedRequirement.getFirst().acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.checksOf(termsAccepted)).extracting(CheckResult::checkId)
                .containsExactly("terms.signed", "terms.signature-accepted", "terms.signatory-authorized.eherkenning",
                        "terms.signatory-authorized.mandate", "terms.signatory-authorized");
        assertThat(evaluation.checks()).extracting(CheckResult::checkId).filteredOn("terms.signed"::equals)
                .hasSize(1);
    }

    /// The suggested rollup is per decision and reads only that decision's evidence: `terms-and-conditions-accepted`
    /// carries ADVISORY checks and a pending signature, so it is not green, while a decision with no evidence
    /// suggests nothing.
    @Test
    void evaluate_suggestsARollupPerDecision() {
        var evaluation = evaluator
                .evaluationOf(CheckView
                        .of(OnboardingFixtures.signTerms(unverifiedRequest("Kade 5"), Evidence.Status.Pending)));

        assertThat(evaluation.rollupOf(decision(evaluation, "terms-and-conditions-accepted")))
                .contains(Rollup.WAITING);
        assertThat(evaluation.rollupOf(decision(evaluation, "contact-person-identity"))).isEmpty();
    }

    /// NL is the one country an admin may override a `BLOCKS`-tier `acceptObs` block at, e.g. `identifier.verified`.
    @Test
    void approvalOverrideCeiling_isBlocks() {
        assertThat(evaluator.approvalOverrideCeiling()).isEqualTo(Severity.BLOCKS);
    }

    @Test
    void evaluate_companyNotFoundInRegister_failsEntryPresentAndSiblingChecksNotApplicable() {
        var req = request("Kade 5");
        req.legalName = "Test BV";
        var register = new RegisterAttestationFixture(req);
        register.registerExtract(req.legalEntityIdentifiersViaJoin().iterator().next(), Evidence.Status.Rejected,
                RegisterAttestationFixture.NOT_FOUND);
        var notFoundExtract = register.extracts();
        var signatory = new SignatoryAttestationFixture(req);
        var notFoundEvaluator = new CtnNlOnboardingEvaluator(new IdentifierPresentCheck(),
                new AddressLine1PresentCheck(),
                new IdentifierAvailableCheck(freeRegistry()),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()),
                new IdentifierEuidVerifiedCheck(List.of()),
                new IdentifierLeiVerifiedCheck(List.of()),
                new RegisterNameMatchCheck(notFoundExtract),
                new RegisterEntryPresentCheck(),
                new RegisterActiveCheck(notFoundExtract), new IdentifierVatValidCheck(),
                new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun()), new TermsSignedCheck(),
                new TermsSignatureAcceptedCheck(), signatory.composition(), signatory.eherkenningPath(),
                new TermsSignatoryAuthorizedMandateCheck(), new VerificationOnFileCheck());

        var evaluation = notFoundEvaluator.evaluationOf(CheckView.of(req));

        assertThat(check(evaluation, "register.entry-present").outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(check(evaluation, "register.entry-present").acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(check(evaluation, "register.name-match").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(check(evaluation, "register.active").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(evaluation.blocksApproval()).isTrue();
    }

    /// Auxiliary/derived identifiers (VAT, EUID, LEI) are ADVISORY: a still-Pending VAT number does NOT block approval.
    @Test
    void evaluate_pendingVat_doesNotBlockApproval() {
        var req = request("Kade 5");
        req.legalName = "Test BV";

        var vat = new LegalEntityIdentifier();
        vat.identifierUri = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:vat"), "NL861785721B01");
        vat.validationStatus = org.bdinetwork.asr.attribute.AttributeWithEvidence.Status.Pending;
        req.addIdentifier(vat);

        var evaluation = evaluator.evaluationOf(CheckView.of(req));
        assertThat(check(evaluation, "identifier.vat-valid").outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(check(evaluation, "identifier.vat-valid").acceptObs()).isEqualTo(Severity.ADVISORY);
    }

    /// The primary KvK identifier verification check is superseded by the admin's valid-registered-company judgement
    /// (TDR-INLANDBASE-0064) and is not composed into the NL evaluator.
    @Test
    void evaluate_doesNotComposeIdentifierKvkVerified() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request("Kade 5")));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId)
                .doesNotContain("identifier.kvk.verified");
    }

    private static CtnNlOnboardingEvaluator evaluator(SignatoryAttestationFixture signatory) {
        var noExtract = RegisterExtractsStub.noExtract();
        return new CtnNlOnboardingEvaluator(new IdentifierPresentCheck(), new AddressLine1PresentCheck(),
                new IdentifierAvailableCheck(freeRegistry()),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()),
                new IdentifierEuidVerifiedCheck(List.of()),
                new IdentifierLeiVerifiedCheck(List.of()),
                new RegisterNameMatchCheck(noExtract),
                new RegisterEntryPresentCheck(),
                new RegisterActiveCheck(noExtract), new IdentifierVatValidCheck(),
                new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun()), new TermsSignedCheck(),
                new TermsSignatureAcceptedCheck(), signatory.composition(), signatory.eherkenningPath(),
                new TermsSignatoryAuthorizedMandateCheck(), new VerificationOnFileCheck());
    }

    /// A request with the consortium terms signed and the signature still awaiting its verdict, so `terms.signed` is
    /// satisfied and the only submit gate left in play is the one the caller is testing.
    ///
    /// @param addressLine1 non-null to seed a complete address (street, house number, postal code and city all set,
    ///                     satisfying `address.line1-present`); null to seed none of them (MISSING)
    private static OnboardingRequest request(@Nullable String addressLine1) {
        return OnboardingFixtures.signTerms(requestWithoutSignedTerms(addressLine1), Evidence.Status.Pending);
    }

    /// A complete request that also carries a VAT identifier, so `identifier.vat-valid` reaches the stubbed verdict
    /// store instead of short-circuiting to NOT_APPLICABLE.
    private static OnboardingRequest requestWithVat() {
        var request = request("Kade 5");
        var vat = new LegalEntityIdentifier();
        vat.identifierUri = new IdentifierUri(VAT, "NL863407093B01");
        request.addIdentifier(vat);
        return request;
    }

    private static OnboardingRequest requestWithoutSignedTerms(@Nullable String addressLine1) {
        var request = unverifiedRequest(addressLine1);
        new SignatoryAttestationFixture(request).mandate(Evidence.Status.Pending);
        return request;
    }

    /// A request with no verification on file: neither a matched eHerkenning evidence nor a mandate document.
    private static OnboardingRequest unverifiedRequest(@Nullable String addressLine1) {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KVK, "68750110");
        request.addIdentifier(identifier);
        if (addressLine1 != null) {
            request.street = "Kade";
            request.houseNumber = "5";
            request.postalCode = "1011AB";
            request.city = "Amsterdam";
        }
        return request;
    }

    /// A registry that never reports a holder, so `identifier.available` sees the identifier as free.
    private static ParticipantService freeRegistry() {
        return new ParticipantService() {

            @Override
            public org.bdinetwork.asr.participant.entity.Participant requireParticipant(java.util.UUID participantId) {
                throw new UnsupportedOperationException();
            }

            @Override
            public org.bdinetwork.asr.participant.entity.Participant requireParticipantForUpdate(
                    java.util.UUID participantId) {
                throw new UnsupportedOperationException();
            }

            @Override
            public boolean isIdentifierHeld(IdentifierUri identifierUri) {
                throw new UnsupportedOperationException();
            }

            @Override
            public boolean isIdentifierHeldByOtherThan(
                    IdentifierUri identifierUri,
                    java.util.@Nullable UUID excludedParticipantId) {
                return false;
            }

            @Override
            public void suspend(java.util.UUID participantId, org.bdinetwork.asr.common.Actor actor, String reason) {
                throw new UnsupportedOperationException();
            }

            @Override
            public void reactivate(
                    java.util.UUID participantId,
                    org.bdinetwork.asr.common.Actor actor,
                    String reason,
                    String motivation) {
                throw new UnsupportedOperationException();
            }
        };
    }

    /// TDR-CORE-0070: `terms.signature-accepted` sits under `terms-and-conditions-accepted` at `ADVISORY` on submit and
    /// `BLOCKS` on accept, so a signature still pending lets the request submit but refuses approval until the admin
    /// accepts it — or overrides it with a reason, which this country's `BLOCKS` ceiling admits.
    @Test
    void evaluate_pendingSignature_signatureAcceptedBlocksApprovalUntilOverridden() {
        var evaluation = evaluator.evaluationOf(CheckView
                .of(OnboardingFixtures.signTerms(requestWithoutSignedTerms("Kade 5"), Evidence.Status.Pending)));
        var accepted = check(evaluation, "terms.signature-accepted");
        var ceiling = evaluator.approvalOverrideCeiling();

        assertThat(accepted.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(accepted.submitObs()).isEqualTo(Severity.ADVISORY);
        assertThat(accepted.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.submitBlockers()).extracting(CheckResult::checkId)
                .doesNotContain("terms.signed", "terms.signature-accepted");
        assertThat(evaluation.approvalBlockers(Set.of(), ceiling)).extracting(CheckResult::checkId)
                .contains("terms.signature-accepted");
        assertThat(evaluation.overridableAtApproval(accepted, ceiling)).isTrue();
        assertThat(evaluation.approvalBlockers(Set.of("terms.signature-accepted"), ceiling))
                .extracting(CheckResult::checkId).doesNotContain("terms.signature-accepted");
    }

    @Test
    void evaluate_acceptedSignature_signatureAcceptedIsSatisfied() {
        var evaluation = evaluator.evaluationOf(CheckView
                .of(OnboardingFixtures.signTerms(requestWithoutSignedTerms("Kade 5"), Evidence.Status.Approved)));

        assertThat(check(evaluation, "terms.signature-accepted").outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }
}
