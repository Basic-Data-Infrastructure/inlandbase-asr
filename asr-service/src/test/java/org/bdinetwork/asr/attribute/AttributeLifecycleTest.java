package org.bdinetwork.asr.attribute;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.exceptions.IllegalAttributeTransitionException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of [AttributeLifecycle], the state-machine transitions of an
/// [org.bdinetwork.asr.attribute.AttributeWithEvidence]'s validation status: the legal manual edges and the revisable
/// acceptance-decision answer.
class AttributeLifecycleTest {

    // --- manual edges: Pending is the only state an action moves ---

    @Test
    void verifyFromPending_landsAtVerified() {
        var transition = AttributeLifecycle.transition(Status.Pending, AttributeLifecycleAction.verify);

        assertThat(transition).isEqualTo(new AttributeLifecycle.Transition(Status.Pending, Status.Verified));
    }

    @Test
    void rejectFromPending_landsAtRejected() {
        var transition = AttributeLifecycle.transition(Status.Pending, AttributeLifecycleAction.reject);

        assertThat(transition).isEqualTo(new AttributeLifecycle.Transition(Status.Pending, Status.Rejected));
    }

    /// A verdict is final: no action moves an attribute out of Verified or Rejected.
    @Test
    void actionFromSettledStatus_throws() {
        assertThatThrownBy(() -> AttributeLifecycle.transition(Status.Verified, AttributeLifecycleAction.verify))
                .isInstanceOf(IllegalAttributeTransitionException.class);
        assertThatThrownBy(() -> AttributeLifecycle.transition(Status.Rejected, AttributeLifecycleAction.reject))
                .isInstanceOf(IllegalAttributeTransitionException.class);
    }

    /// Pins the whole legal-edge map, not just the two edges above: exactly the two out of Pending exist, and every
    /// other status/action pair throws. This is what makes an identifier's and a signed T&C's verification one-way. A
    /// later relaxation here, adding an un-verify or un-reject edge to make some feature revisable, has to fail this
    /// test before it reaches a review — which is why the revisable acceptance answer got its own
    /// [AttributeLifecycle#decisionAnswer] rather than extra edges here.
    @Test
    void legalEdges_areExactlyTheTwoOutOfPending() {
        for (Status from : Status.values()) {
            for (AttributeLifecycleAction action : AttributeLifecycleAction.values()) {
                if (from == Status.Pending) {
                    assertThat(AttributeLifecycle.transition(from, action).from()).isEqualTo(Status.Pending);
                } else {
                    assertThatThrownBy(() -> AttributeLifecycle.transition(from, action))
                            .as("%s under %s must not be a legal edge", from, action)
                            .isInstanceOf(IllegalAttributeTransitionException.class);
                }
            }
        }
    }

    // --- the acceptance-decision answer: the one revisable attribute ---

    @Test
    void decisionAnswer_fromPending_landsOnTheAnswerGiven() {
        assertThat(AttributeLifecycle.decisionAnswer(Status.Pending, AttributeLifecycleAction.verify))
                .isEqualTo(new AttributeLifecycle.Transition(Status.Pending, Status.Verified));
        assertThat(AttributeLifecycle.decisionAnswer(Status.Pending, AttributeLifecycleAction.reject))
                .isEqualTo(new AttributeLifecycle.Transition(Status.Pending, Status.Rejected));
    }

    /// The change of mind the admin is allowed: an answer already given moves to the opposite one instead of throwing.
    @Test
    void decisionAnswer_fromASettledAnswer_movesToTheOpposite() {
        assertThat(AttributeLifecycle.decisionAnswer(Status.Verified, AttributeLifecycleAction.reject))
                .isEqualTo(new AttributeLifecycle.Transition(Status.Verified, Status.Rejected));
        assertThat(AttributeLifecycle.decisionAnswer(Status.Rejected, AttributeLifecycleAction.verify))
                .isEqualTo(new AttributeLifecycle.Transition(Status.Rejected, Status.Verified));
    }

    /// Re-affirming the answer standing lands where it started, which is how the caller tells "nothing changed" from a
    /// real revision without a second lookup.
    @Test
    void decisionAnswer_reAffirmed_landsWhereItStarted() {
        var reAffirmed = AttributeLifecycle.decisionAnswer(Status.Verified, AttributeLifecycleAction.verify);

        assertThat(reAffirmed.from()).isEqualTo(reAffirmed.to());
    }

    /// The revisable policy never leaks back into the one-way one: no answer, from any status, is refused, and none of
    /// it changes what [AttributeLifecycle#transition] allows.
    @Test
    void decisionAnswer_isTotal_andNeverLandsOnPending() {
        for (Status from : Status.values()) {
            for (AttributeLifecycleAction action : AttributeLifecycleAction.values()) {
                var transition = AttributeLifecycle.decisionAnswer(from, action);
                assertThat(transition.from()).isEqualTo(from);
                assertThat(transition.to()).as("%s under %s", from, action).isNotEqualTo(Status.Pending);
            }
        }
    }
}
