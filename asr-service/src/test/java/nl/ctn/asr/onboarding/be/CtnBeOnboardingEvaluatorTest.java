package nl.ctn.asr.onboarding.be;

import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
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
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.check;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.decision;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.evidenceFor;

/// Plain POJO unit test of the BE evaluator (ADR-00024, two-axis Severity split COMP-923). It composes the same
/// reusable floor checks as NL/DE, but assigns scheme verification checks (`identifier.euid.verified`,
/// `identifier.lei.verified`) at `acceptObs = [Severity#ADVISORY]` — Belgium's own value, the one severity that differs
/// per country (AC-3). Belgium adds the register checks but no bespoke check, and raises `approvalOverrideCeiling()` to
/// [Severity#BLOCKS], ADR-00024's own precedent already applied to NL, so a `BLOCKS`-tier `acceptObs` block is
/// overridable here too, via an explicit admin override; `BLOCKS_TECHNICAL` stays an absolute floor no ceiling clears.
class CtnBeOnboardingEvaluatorTest {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");

    private final CtnBeOnboardingEvaluator evaluator = evaluator();

    @Test
    void supports_belgianIntakeCountry_isTrue() {
        assertThat(evaluator.supports("BE")).isTrue();
    }

    @Test
    void supports_otherIntakeCountry_isFalse() {
        assertThat(evaluator.supports("NL")).isFalse();
    }

    @Test
    void evaluate_composesFloor_inRequirementsOrder() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        // Order is decision order, then requirement order within each decision: identifier.vat-valid is the company
        // group's last requirement, so it lands after the register checks rather than among them.
        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("identifier.present",
                "identifier.available", "identifier.alias-scheme", "identifier.euid.verified",
                "identifier.lei.verified",
                "register.name-match", "register.entry-present", "register.active",
                "register.no-blocked-writes", "identifier.vat-valid", "terms.signed", "terms.signature-accepted",
                "terms.signatory-authorized");
    }

    /// The register checks (TDR-CORE-0008) are composed into the BE onboarding requirements now the KBO enricher lands
    /// them — register-generic checks, country specificity in the composing evaluator. No CTN country derives an RSIN
    /// any more, so BE carries none of the removed presence checks either.
    @Test
    void evaluate_beRequirements_carryRegisterChecks_notRsin() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId)
                .contains("register.name-match", "register.entry-present", "register.active")
                .doesNotContain("identifier.rsin-present", "identifier.euid-present", "identifier.lei-present",
                        "identifier.vat.verified");
    }

    /// Belgium composes no KBO verification check: the valid-registered-company judgement already covers the KBO number
    /// (TDR-INLANDBASE-0064), the same as NL composes no KvK verification check.
    @Test
    void evaluate_doesNotComposeIdentifierKboVerified() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId)
                .doesNotContain("identifier.kbo.verified");
    }

    /// Before any Review Enrichment Run has recorded register Evidence the register checks are PENDING, never FAILED —
    /// a discrepancy can only be judged against a register extract that does not exist yet (TDR-CORE-0008 A2).
    @Test
    void evaluate_beRequirements_registerChecksPendingBeforeEnrichment() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(check(evaluation, "register.name-match").outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(check(evaluation, "register.entry-present").outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(check(evaluation, "register.entry-present").acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(check(evaluation, "register.active").outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    /// identifier.vat-valid is composed into the BE profile at ADVISORY. When a VAT identifier is present on the
    /// request, before any Review VIES run has recorded a verdict, it is PENDING — never FAILED.
    @Test
    void evaluate_beProfile_vatValidCheckAdvisoryAndPendingBeforeEnrichment() {
        var vatRequest = request();
        var vatIdentifier = new LegalEntityIdentifier();
        vatIdentifier.identifierUri = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:vat"), "BE0314595873");
        vatRequest.addIdentifier(vatIdentifier);

        var vatValid = check(evaluator.evaluationOf(CheckView.of(vatRequest)), "identifier.vat-valid");

        assertThat(vatValid.acceptObs()).isEqualTo(Severity.ADVISORY);
        assertThat(vatValid.outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_beProfile_vatValidCheckNotApplicableWhenNoVatIdentifier() {
        var vatValid = check(evaluator.evaluationOf(CheckView.of(request())), "identifier.vat-valid");

        assertThat(vatValid.acceptObs()).isEqualTo(Severity.ADVISORY);
        assertThat(vatValid.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_schemeVerifiedChecks_allAdvisory() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        for (var checkId : List.of("identifier.euid.verified", "identifier.lei.verified")) {
            var check = check(evaluation, checkId);
            assertThat(check.submitObs()).as("%s submitObs", checkId).isEqualTo(Severity.ADVISORY);
            assertThat(check.acceptObs()).as("%s acceptObs", checkId).isEqualTo(Severity.ADVISORY);
        }
    }

    /// Belgium states a verification check for every scheme it composes a presence check for, so a rejected LEI reaches
    /// the admin as its own FAILED line. A presence check alone would report that the LEI exists and stay silent on the
    /// register having rejected it.
    @Test
    void evaluate_rejectedLei_isReportedAtAdvisory() {
        var request = request();
        var lei = new LegalEntityIdentifier();
        lei.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0199"), "5493001KJTIIGC8Y1R12");
        lei.validationStatus = Status.Rejected;
        request.addIdentifier(lei);

        var leiVerified = check(evaluator.evaluationOf(CheckView.of(request)), "identifier.lei.verified");

        assertThat(leiVerified.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(leiVerified.acceptObs()).isEqualTo(Severity.ADVISORY);
    }

    /// Belgium mints its organization alias from the KBO/BCE number, so the seeded request satisfies the rule and it
    /// sits at the severity no override clears.
    @Test
    void evaluate_aliasScheme_satisfiedAtBlocksTechnical() {
        var aliasScheme = check(evaluator.evaluationOf(CheckView.of(request())), "identifier.alias-scheme");

        assertThat(aliasScheme.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
        assertThat(aliasScheme.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(aliasScheme.submitObs()).isEqualTo(Severity.BLOCKS);
    }

    /// Belgium raises the ceiling to BLOCKS, same as NL, so a BLOCKS-tier acceptObs block is overridable.
    @Test
    void approvalOverrideCeiling_isBlocks() {
        assertThat(evaluator.approvalOverrideCeiling()).isEqualTo(Severity.BLOCKS);
    }

    @Test
    void evaluate_companyNotFoundInRegister_failsEntryPresentAndSiblingChecksNotApplicable() {
        var req = request();
        req.legalName = "Test BV";
        var register = new RegisterAttestationFixture(req);
        register.registerExtract(req.legalEntityIdentifiersViaJoin().iterator().next(), Evidence.Status.Rejected,
                RegisterAttestationFixture.NOT_FOUND);
        var notFoundExtract = register.extracts();
        var notFoundEvaluator = new CtnBeOnboardingEvaluator(new IdentifierPresentCheck(),
                new IdentifierAvailableCheck(freeRegistry()),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()),
                new IdentifierEuidVerifiedCheck(List.of()),
                new IdentifierLeiVerifiedCheck(List.of()),
                new RegisterNameMatchCheck(notFoundExtract), new RegisterEntryPresentCheck(),
                new RegisterActiveCheck(notFoundExtract), new IdentifierVatValidCheck(),
                new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun()), new TermsSignedCheck(),
                new TermsSignatureAcceptedCheck(),
                new TermsSignatoryAuthorizedCheck());

        var evaluation = notFoundEvaluator.evaluationOf(CheckView.of(req));

        assertThat(check(evaluation, "register.entry-present").outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(check(evaluation, "register.entry-present").acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(check(evaluation, "register.name-match").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(check(evaluation, "register.active").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(evaluation.blocksApproval()).isTrue();
    }

    private static CtnBeOnboardingEvaluator evaluator() {
        var noExtract = RegisterExtractsStub.noExtract();
        return new CtnBeOnboardingEvaluator(new IdentifierPresentCheck(), new IdentifierAvailableCheck(freeRegistry()),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()),
                new IdentifierEuidVerifiedCheck(List.of()),
                new IdentifierLeiVerifiedCheck(List.of()),
                new RegisterNameMatchCheck(noExtract), new RegisterEntryPresentCheck(),
                new RegisterActiveCheck(noExtract),
                new IdentifierVatValidCheck(), new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun()),
                new TermsSignedCheck(), new TermsSignatureAcceptedCheck(), new TermsSignatoryAuthorizedCheck());
    }

    private static OnboardingRequest request() {
        var request = new OnboardingRequest();
        request.intakeCountry = "BE";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KBO, "0314595873");
        request.addIdentifier(identifier);
        return request;
    }

    @Test
    void evaluate_declaresItsDecisions_inOrder() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.attributeRequirements())
                .extracting(attributeRequirement -> attributeRequirement.decision().id())
                .containsExactly("valid-registered-company", "terms-and-conditions-accepted");
    }

    @Test
    void evaluate_validRegisteredCompanyEvidence_coversRegistrationAndVat() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evidenceFor(evaluation, "valid-registered-company")).contains("register.active",
                "identifier.vat-valid");
    }

    @Test
    void evaluate_termsAcceptedEvidence_coversTheTermsChecks() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evidenceFor(evaluation, "terms-and-conditions-accepted")).containsExactly("terms.signed",
                "terms.signature-accepted", "terms.signatory-authorized");
    }

    /// ADR-00024: terms.signed states both severities on the one requirement — `submitObs = BLOCKS` (so submit stays
    /// refused unconditionally) and `acceptObs = BLOCKS` — never a second dual-registered list entry.
    @Test
    void evaluate_termsSigned_statesBothSeveritiesOnOneRequirement() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));
        var termsAccepted = decision(evaluation, "terms-and-conditions-accepted");

        var termsSignedRequirement = termsAccepted.requirements().stream()
                .filter(requirement -> requirement.check().checkId().equals("terms.signed")).toList();
        assertThat(termsSignedRequirement).hasSize(1);
        assertThat(termsSignedRequirement.getFirst().submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(termsSignedRequirement.getFirst().acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.checksOf(termsAccepted)).extracting(CheckResult::checkId)
                .containsExactly("terms.signed", "terms.signature-accepted", "terms.signatory-authorized");
        assertThat(evaluation.checks()).extracting(CheckResult::checkId).filteredOn("terms.signed"::equals)
                .hasSize(1);
    }

    /// Belgium's raised BLOCKS ceiling now admits a BLOCKS-tier acceptObs, same as NL's, even though its `terms.signed`
    /// submitObs stays BLOCKS unconditionally (submit is never waivable). Pinned here, on the real BE composition,
    /// because this is the request shape the admin actually meets: a Belgian applicant with no signature on file, which
    /// BE's admin may now waive at approval via an explicit override.
    @Test
    void evaluate_termsSigned_isOverridable_belgiumRaisesTheCeiling() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));
        var termsSigned = evaluation.checks().stream()
                .filter(result -> result.checkId().equals("terms.signed")).findFirst().orElseThrow();

        assertThat(termsSigned.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.overridableAtApproval(termsSigned, evaluator.approvalOverrideCeiling())).isTrue();
    }

    /// The register-entry-present check is BLOCKS-tier acceptObs and, like terms.signed, becomes overridable once the
    /// ceiling is raised — this is the a04 dev-seed's own shape (a company not yet found in the register).
    @Test
    void evaluate_registerEntryPresent_isOverridable_belgiumRaisesTheCeiling() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));
        var entryPresent = evaluation.checks().stream()
                .filter(result -> result.checkId().equals("register.entry-present")).findFirst().orElseThrow();

        assertThat(entryPresent.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.overridableAtApproval(entryPresent, evaluator.approvalOverrideCeiling())).isTrue();
    }

    /// The counter-case on the same composition: `identifier.alias-scheme` is a hard block, so no waiver is ever
    /// offered for it and the admin screen keeps Accept disabled while it stands, regardless of ceiling.
    @Test
    void evaluate_technicalBlocks_reportNotOverridableAtApproval() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));
        var aliasScheme = evaluation.checks().stream()
                .filter(result -> result.checkId().equals("identifier.alias-scheme")).findFirst().orElseThrow();

        assertThat(aliasScheme.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
        assertThat(evaluation.overridableAtApproval(aliasScheme, evaluator.approvalOverrideCeiling())).isFalse();
    }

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
                    java.util.@org.jspecify.annotations.Nullable UUID excludedParticipantId) {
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
        var evaluation = evaluator
                .evaluationOf(CheckView.of(OnboardingFixtures.signTerms(request(), Evidence.Status.Pending)));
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
        var evaluation = evaluator
                .evaluationOf(CheckView.of(OnboardingFixtures.signTerms(request(), Evidence.Status.Approved)));

        assertThat(check(evaluation, "terms.signature-accepted").outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }
}
