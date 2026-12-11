package org.bdinetwork.marketplace.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.Evaluation;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.marketplace.asr.checks.AliasSchemeIdentifierCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierAvailableCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain unit test of the core-owned universal floor (ADR-00024). The registry lookup behind `identifier.available` is
/// stubbed by a hand-rolled [ParticipantService] returning a canned holder list, so the outcome/severity mapping is
/// tested without a database; the real CDI + DB path is covered through the transition shell.
class DefaultOnboardingEvaluatorTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final IdentifierUri IDENTIFIER = new IdentifierUri(KVK, "68750110");

    @Test
    void supports_anyCountry_isTrue() {
        assertThat(evaluatorHolding().supports("ZZ")).isTrue();
    }

    @Test
    void evaluate_requestWithoutIdentifier_identifierPresentMissingBlocksSubmit() {
        var evaluation = evaluatorHolding().evaluationOf(CheckView.of(request(false)));

        assertThat(check(evaluation, "identifier.present").outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(check(evaluation, "identifier.present").submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(evaluation.blocksSubmit()).isTrue();
    }

    @Test
    void evaluate_requestWithoutIdentifier_identifierAvailableNotApplicable() {
        var evaluation = evaluatorHolding().evaluationOf(CheckView.of(request(false)));

        assertThat(check(evaluation, "identifier.available").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_identifierPresentAndFree_floorSatisfiedDoesNotBlockSubmit() {
        var evaluation = evaluatorHolding().evaluationOf(CheckView.of(request(true)));

        assertThat(check(evaluation, "identifier.present").outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(check(evaluation, "identifier.available").outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(evaluation.blocksSubmit()).isFalse();
    }

    @Test
    void evaluate_identifierHeldByActiveParticipant_availableFailedAtBlocksApprovalHard() {
        var evaluation = evaluatorHolding(heldBy(Participant.Status.Active)).evaluationOf(CheckView.of(request(true)));

        var available = check(evaluation, "identifier.available");
        assertThat(available.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(available.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
        assertThat(evaluation.blocksSubmit()).as("a hard-approval block must not block submit").isFalse();
    }

    @Test
    void evaluate_identifierHeldOnlyBySuspendedParticipant_availableFailed() {
        var evaluation = evaluatorHolding(heldBy(Participant.Status.Suspended))
                .evaluationOf(CheckView.of(request(true)));

        assertThat(check(evaluation, "identifier.available").outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_countryWithoutOwnEvaluator_registerMattersAwaitJudgementAtBlocksApproval() {
        var register = check(evaluatorHolding().evaluationOf(CheckView.of(request(true))), "register.manual-judgement");

        assertThat(register.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(register.acceptObs()).isEqualTo(Severity.BLOCKS);
    }

    /// A country with no evaluator of its own also has no configured organization alias scheme, so the rule reports
    /// MISSING and refuses the approval on the checklist — admission is never reached without an alias to mint.
    @Test
    void evaluate_countryWithoutAConfiguredAliasScheme_aliasSchemeMissingAtBlocksTechnical() {
        var aliasScheme = check(evaluatorHolding().evaluationOf(CheckView.of(request(true))),
                "identifier.alias-scheme");

        assertThat(aliasScheme.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(aliasScheme.acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
    }

    /// The floor's "mostly manual" route needs `register.manual-judgement` overridable, so it raises the ceiling like
    /// NL rather than keeping the strict default.
    @Test
    void approvalOverrideCeiling_isBlocks() {
        assertThat(evaluatorHolding().approvalOverrideCeiling()).isEqualTo(Severity.BLOCKS);
    }

    private static CheckResult check(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(c -> c.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check with id " + checkId + " in " + evaluation.checks()));
    }

    private static DefaultOnboardingEvaluator evaluatorHolding(Participant... holders) {
        var repository = new StubParticipantService(List.of(holders));
        return new DefaultOnboardingEvaluator(new IdentifierPresentCheck(), new IdentifierAvailableCheck(repository),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()));
    }

    private static Participant heldBy(Participant.Status status) {
        var participant = new Participant();
        participant.id = java.util.UUID.randomUUID();
        participant.status = status;
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = IDENTIFIER;
        participant.addIdentifier(identifier);
        return participant;
    }

    private static OnboardingRequest request(boolean withIdentifier) {
        var request = new OnboardingRequest();
        if (withIdentifier) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = IDENTIFIER;
            request.addIdentifier(identifier);
        }
        return request;
    }

    /// Returns whether its canned holder list contains a participant, other than the excluded one, holding the queried
    /// URI, whatever its status — enough to exercise the check without a database.
    private static final class StubParticipantService implements ParticipantService {

        private final List<Participant> holders;

        private StubParticipantService(List<Participant> holders) {
            this.holders = holders;
        }

        @Override
        public Participant requireParticipant(java.util.UUID participantId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Participant requireParticipantForUpdate(java.util.UUID participantId) {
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
            return holders.stream()
                    .anyMatch(holder -> !holder.id.equals(excludedParticipantId)
                            && holder.identifiersViaJoin().stream()
                                    .anyMatch(i -> i.identifierUri.equals(identifierUri)));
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
    }
}
