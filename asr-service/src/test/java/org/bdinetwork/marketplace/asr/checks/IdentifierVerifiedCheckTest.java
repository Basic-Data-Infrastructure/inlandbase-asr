package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the reusable, severity-blind `identifier.verified` check (ADR-00024): the aggregate of the
/// request's identifiers' `validationStatus`. No identifiers is `NOT_APPLICABLE`; any `Rejected` is `FAILED`; any
/// `Pending` is `PENDING`; only all-`Verified` is `SATISFIED`. `Rejected` dominates `Pending` — a rejection is a decided
/// negative, not an in-flight one.
class IdentifierVerifiedCheckTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");

    private final IdentifierVerifiedCheck check = new IdentifierVerifiedCheck();

    @Test
    void checkId_isIdentifierVerified() {
        assertThat(check.checkId()).isEqualTo("identifier.verified");
    }

    @Test
    void evaluate_noIdentifiers_notApplicable() {
        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_allVerified_satisfied() {
        assertThat(check.evaluate(CheckView.of(request(Status.Verified, Status.Verified))).outcome())
                .isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_anyPending_pending() {
        assertThat(check.evaluate(CheckView.of(request(Status.Verified, Status.Pending))).outcome())
                .isEqualTo(CheckOutcome.PENDING);
    }

    /// A freshly constructed identifier carries the declared default status, so it reads as unresolved (COMP-371).
    @Test
    void evaluate_freshlyMintedIdentifier_pending() {
        var request = request(Status.Verified);
        var minted = new LegalEntityIdentifier();
        minted.identifierUri = new IdentifierUri(KVK, "68750119");
        request.addIdentifier(minted);

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_anyRejected_failed() {
        assertThat(check.evaluate(CheckView.of(request(Status.Verified, Status.Rejected))).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_rejectedDominatesPending_failed() {
        assertThat(check.evaluate(CheckView.of(request(Status.Pending, Status.Rejected))).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    private static OnboardingRequest request(Status... statuses) {
        var request = new OnboardingRequest();
        for (int i = 0; i < statuses.length; i++) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(KVK, "6875011" + i);
            identifier.validationStatus = statuses[i];
            request.addIdentifier(identifier);
        }
        return request;
    }
}
