package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the reusable, severity-blind `identifier.present` check (ADR-00024): it reports only whether
/// the request carries a business register identifier, never a severity.
class IdentifierPresentCheckTest {

    private final IdentifierPresentCheck check = new IdentifierPresentCheck();

    @Test
    void checkId_isIdentifierPresent() {
        assertThat(check.checkId()).isEqualTo("identifier.present");
    }

    @Test
    void evaluate_requestWithIdentifier_satisfied() {
        assertThat(check.evaluate(CheckView.of(request(true))).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_requestWithoutIdentifier_missing() {
        assertThat(check.evaluate(CheckView.of(request(false))).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    private static OnboardingRequest request(boolean withIdentifier) {
        var request = new OnboardingRequest();
        if (withIdentifier) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110");
            request.addIdentifier(identifier);
        }
        return request;
    }
}
