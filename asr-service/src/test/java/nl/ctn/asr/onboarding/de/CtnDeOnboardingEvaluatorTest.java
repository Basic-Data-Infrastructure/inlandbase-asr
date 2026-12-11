package nl.ctn.asr.onboarding.de;

import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.marketplace.asr.checks.AliasSchemeIdentifierCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierAvailableCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierEuidVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.check;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.decision;
import static org.bdinetwork.asr.onboarding.EvaluationFixtures.evidenceFor;

/// Plain POJO unit test of the DE evaluator (ADR-00024, two-axis Severity split COMP-923). It composes the same
/// reusable floor checks as NL/BE, assigning `identifier.euid.verified`'s `acceptObs` at [Severity#BLOCKS] — the value
/// that differs per country (AC-3; COMP-936 kept it strict rather than relaxing to match NL). Because Germany's
/// `approvalOverrideCeiling()` stays at the default `ADVISORY`, this `BLOCKS` check is not overridable in practice here,
/// even though the severity itself is not the absolute, no-country-can-ever-clear-it floor that `BLOCKS_TECHNICAL` is.
/// Germany adds no country-local check, so its onboarding requirements are the pure floor.
class CtnDeOnboardingEvaluatorTest {

    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private final CtnDeOnboardingEvaluator evaluator = evaluator();

    @Test
    void supports_germanIntakeCountry_isTrue() {
        assertThat(evaluator.supports("DE")).isTrue();
    }

    @Test
    void supports_otherIntakeCountry_isFalse() {
        assertThat(evaluator.supports("BE")).isFalse();
    }

    @Test
    void evaluate_composesFloor_inRequirementsOrder() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("identifier.present",
                "identifier.available", "identifier.alias-scheme", "identifier.euid.verified", "terms.signed",
                "terms.signature-accepted", "terms.signatory-authorized");
    }

    /// The register checks (TDR-CORE-0008) are composed into the NL onboarding requirements only — country specificity
    /// lives in the composing evaluator, not the register-generic checks; DE gets them when a Handelsregister
    /// enricher lands.
    @Test
    void evaluate_deRequirements_doNotCarryRegisterChecks() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).doesNotContain("register.name-match",
                "register.active");
    }

    /// Germany mints its organization alias from the EUID, its configured scheme, so a German request with one EUID
    /// satisfies the rule instead of being blocked for want of an alias.
    @Test
    void evaluate_aliasScheme_satisfiedAtBlocksTechnical() {
        var aliasScheme = check(evaluator.evaluationOf(CheckView.of(request())), "identifier.alias-scheme");

        assertThat(aliasScheme.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
        assertThat(aliasScheme.submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(aliasScheme.outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_identifierVerified_atBlocksOnAcceptObs() {
        var verified = check(evaluator.evaluationOf(CheckView.of(request())), "identifier.euid.verified");

        assertThat(verified.acceptObs()).isEqualTo(Severity.BLOCKS);
    }

    /// Germany keeps the default ceiling, so it never raises what an admin may override.
    @Test
    void approvalOverrideCeiling_isAdvisory() {
        assertThat(evaluator.approvalOverrideCeiling()).isEqualTo(Severity.ADVISORY);
    }

    private static CtnDeOnboardingEvaluator evaluator() {
        return new CtnDeOnboardingEvaluator(new IdentifierPresentCheck(), new IdentifierAvailableCheck(freeRegistry()),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()),
                new IdentifierEuidVerifiedCheck(List.of()),
                new TermsSignedCheck(), new TermsSignatureAcceptedCheck(), new TermsSignatoryAuthorizedCheck());
    }

    private static OnboardingRequest request() {
        var request = new OnboardingRequest();
        request.intakeCountry = "DE";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(EUID, "DED2601V.HRB12345");
        request.addIdentifier(identifier);
        return request;
    }

    /// Germany declares a smaller set than NL or BE — no right-fit decision, since it composes no register check that
    /// could be evidence for one. The set is per country, so this is a difference rather than a gap.
    @Test
    void evaluate_declaresItsTwoDecisions_inOrder() {
        var evaluation = evaluator.evaluationOf(CheckView.of(request()));

        assertThat(evaluation.attributeRequirements())
                .extracting(attributeRequirement -> attributeRequirement.decision().id())
                .containsExactly("valid-registered-company", "terms-and-conditions-accepted");
        assertThat(evidenceFor(evaluation, "valid-registered-company")).contains("identifier.present",
                "identifier.available", "identifier.euid.verified");
        assertThat(evidenceFor(evaluation, "terms-and-conditions-accepted")).containsExactly("terms.signed",
                "terms.signature-accepted", "terms.signatory-authorized");
    }

    /// ADR-00024 (COMP-923): terms.signed states both severities on the one requirement — `submitObs = BLOCKS` (so
    /// submit stays refused unconditionally) and `acceptObs = BLOCKS` — never a second dual-registered list entry.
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
    /// `BLOCKS` on accept. Germany keeps the default `ADVISORY` ceiling, so a pending signature refuses approval even
    /// with an override: only the admin accepting the signature clears it.
    @Test
    void evaluate_pendingSignature_signatureAcceptedBlocksApprovalEvenWhenOverridden() {
        var evaluation = evaluator
                .evaluationOf(CheckView.of(OnboardingFixtures.signTerms(request(), Evidence.Status.Pending)));
        var accepted = check(evaluation, "terms.signature-accepted");
        var ceiling = evaluator.approvalOverrideCeiling();

        assertThat(accepted.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(accepted.submitObs()).isEqualTo(Severity.ADVISORY);
        assertThat(accepted.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.overridableAtApproval(accepted, ceiling)).isFalse();
        assertThat(evaluation.approvalBlockers(Set.of("terms.signature-accepted"), ceiling))
                .extracting(CheckResult::checkId).contains("terms.signature-accepted");
    }

    @Test
    void evaluate_acceptedSignature_signatureAcceptedIsSatisfied() {
        var evaluation = evaluator
                .evaluationOf(CheckView.of(OnboardingFixtures.signTerms(request(), Evidence.Status.Approved)));

        assertThat(check(evaluation, "terms.signature-accepted").outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }
}
