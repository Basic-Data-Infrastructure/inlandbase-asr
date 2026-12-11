package org.bdinetwork.marketplace.asr.checks;

import java.util.List;
import java.util.UUID;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.asr.participant.entity.Participant;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the reusable, severity-blind `identifier.available` check (ADR-00024): the request's
/// identifier must not already be held by a participant, Active or Suspended. The holder lookup is stubbed by a
/// hand-rolled [ParticipantService] returning a canned holder list, so the outcome mapping is tested without a database.
class IdentifierAvailableCheckTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final IdentifierUri IDENTIFIER = new IdentifierUri(KVK, "68750110");

    @Test
    void checkId_isIdentifierAvailable() {
        assertThat(checkHolding().checkId()).isEqualTo("identifier.available");
    }

    @Test
    void evaluate_requestWithoutIdentifier_notApplicable() {
        assertThat(checkHolding().evaluate(CheckView.of(request(false))).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_identifierFree_satisfied() {
        assertThat(checkHolding().evaluate(CheckView.of(request(true))).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    /// A register fact read off the participant list, not off evidence, so the check declares no attestations.
    @Test
    void evaluate_identifierHeldByActiveParticipant_declaresNoAttestations() {
        assertThat(checkHolding(heldBy(Participant.Status.Active)).evaluate(CheckView.of(request(true))).attestations())
                .isNull();
    }

    @Test
    void evaluate_identifierHeldByActiveParticipant_failed() {
        assertThat(checkHolding(heldBy(Participant.Status.Active)).evaluate(CheckView.of(request(true))).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_identifierHeldOnlyBySuspendedParticipant_failed() {
        assertThat(checkHolding(heldBy(Participant.Status.Suspended)).evaluate(CheckView.of(request(true))).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    /// The holder the request was itself admitted into does not make its own identifier unavailable, so re-reading an
    /// approved request's checklist shows what was approved instead of a contradiction.
    @Test
    void evaluate_identifierHeldByTheParticipantThisRequestWasApprovedInto_satisfied() {
        var admitted = heldBy(Participant.Status.Active);
        var request = request(true);
        request.participant = admitted;

        assertThat(checkHolding(admitted).evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    /// A rival still fails against a holder that is somebody else's participant, which is the double-admission hole
    /// this check closes.
    @Test
    void evaluate_identifierHeldByAnotherParticipantThanTheRequestsOwn_failed() {
        var request = request(true);
        request.participant = newParticipant(Participant.Status.Active);

        assertThat(checkHolding(heldBy(Participant.Status.Active)).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    private static IdentifierAvailableCheck checkHolding(Participant... holders) {
        return new IdentifierAvailableCheck(new StubParticipantService(List.of(holders)));
    }

    private static Participant heldBy(Participant.Status status) {
        var participant = newParticipant(status);
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = IDENTIFIER;
        participant.addIdentifier(identifier);
        return participant;
    }

    private static Participant newParticipant(Participant.Status status) {
        var participant = new Participant();
        participant.id = UUID.randomUUID();
        participant.status = status;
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
        public Participant requireParticipant(UUID participantId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Participant requireParticipantForUpdate(UUID participantId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean isIdentifierHeld(IdentifierUri identifierUri) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean isIdentifierHeldByOtherThan(IdentifierUri identifierUri, @Nullable UUID excludedParticipantId) {
            return holders.stream()
                    .anyMatch(holder -> !holder.id.equals(excludedParticipantId)
                            && holder.identifiersViaJoin().stream()
                                    .anyMatch(i -> i.identifierUri.equals(identifierUri)));
        }

        @Override
        public void suspend(UUID participantId, Actor actor, String reason) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void reactivate(UUID participantId, Actor actor, String reason, String motivation) {
            throw new UnsupportedOperationException();
        }
    }
}
