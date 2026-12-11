package org.bdinetwork.asr.onboarding;

import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.IdentifierView;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins [GuardView#of(OnboardingRequest)], the single builder of the guard view: every component follows the entity
/// field it comes from, and the view is a snapshot a later entity change does not reach. Built in memory, with
/// no database.
class GuardViewBuilderTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");

    @Test
    @DisplayName("the view carries the request's id, legal name, Intake Country and identifiers")
    void of_carriesTheRequestsValues() {
        var request = request();

        var view = GuardView.of(request);

        assertThat(view.requestId()).isEqualTo(request.id);
        assertThat(view.legalName()).isEqualTo("Acme Logistics B.V.");
        assertThat(view.intakeCountry()).isEqualTo("NL");
        assertThat(view.identifiers()).extracting(IdentifierView::identifierUri)
                .containsExactly(new IdentifierUri(KVK, "68750110"), new IdentifierUri(RSIN, "857724694"));
        assertThat(view.identifiers()).extracting(IdentifierView::validationStatus)
                .containsExactly(AttributeWithEvidence.Status.Verified, AttributeWithEvidence.Status.Pending);
        assertThat(view.identifiers().get(1).attestations()).singleElement()
                .satisfies(attestation -> assertThat(attestation.attestationType()).isEqualTo(AttestationType.DERIVED));
    }

    @Test
    @DisplayName("an unstamped request without a legal name views both as null")
    void of_unstampedRequest_viewsNulls() {
        var view = GuardView.of(new OnboardingRequest());

        assertThat(view.legalName()).isNull();
        assertThat(view.intakeCountry()).isNull();
        assertThat(view.identifiers()).isEmpty();
    }

    @Test
    @DisplayName("the view is a snapshot: an identifier written after it was built does not appear in it")
    void of_isASnapshot() {
        var request = request();
        var view = GuardView.of(request);

        request.addIdentifier(identifier(new SchemeUri("urn:bdi:legal-id:euid"), "NLNHR.68750110",
                AttributeWithEvidence.Status.Pending));

        assertThat(view.identifiers()).hasSize(2);
    }

    @Test
    @DisplayName("the identifiers cannot be changed through the view")
    void identifiers_areUnmodifiable() {
        var view = GuardView.of(request());

        assertThatThrownBy(() -> view.identifiers().clear()).isInstanceOf(UnsupportedOperationException.class);
    }

    private static OnboardingRequest request() {
        var request = new OnboardingRequest();
        request.id = UUID.randomUUID();
        request.legalName = "Acme Logistics B.V.";
        request.intakeCountry = "NL";
        request.addIdentifier(identifier(KVK, "68750110", AttributeWithEvidence.Status.Verified));
        var rsin = identifier(RSIN, "857724694", AttributeWithEvidence.Status.Pending);
        var evidence = new Evidence();
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = Evidence.Status.Approved;
        rsin.addEvidence(evidence, Set.of(AttestationType.DERIVED));
        request.addIdentifier(rsin);
        return request;
    }

    private static LegalEntityIdentifier identifier(
            SchemeUri scheme,
            String value,
            AttributeWithEvidence.Status status) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = status;
        return identifier;
    }
}
