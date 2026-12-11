package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Stream;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationView;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.IdentifierView;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.entity.Participant;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins [CheckView#of(OnboardingRequest)], the single builder of the check view: every view component follows the
/// entity field it comes from, so a mapping that reads the wrong field, or none, turns a case red. Built in memory, with
/// no database.
class CheckViewBuilderTest {

    private static final SchemeUri KVK = new SchemeUri("urn:bdi:legal-id:kvk");
    private static final String JUDGED_CHECK = "register.manual-judgement";

    @Test
    @DisplayName("the view carries the request's values")
    void of_carriesTheRequestsValues() {
        var fixture = new Fixture();

        var view = CheckView.of(fixture.request);

        assertThat(view.requestId()).isEqualTo(fixture.request.id);
        assertThat(view.legalName()).isEqualTo("Acme B.V.");
        assertThat(view.identifiers()).singleElement().satisfies(identifier -> {
            assertThat(identifier.identifierUri()).isEqualTo(new IdentifierUri(KVK, "12345678"));
            assertThat(identifier.attestations()).singleElement().satisfies(attestation -> {
                assertThat(attestation.support()).isEqualTo(AttestationSupport.Supported);
                assertThat(attestation.evidence().reason()).isEqualTo("register said so");
            });
        });
        assertThat(view.signedTerms()).hasSize(1);
        assertThat(view.judgementFor(JUDGED_CHECK)).hasSize(1);
    }

    @Test
    @DisplayName("signedTerms come from the terms attribute, not from another decision attribute")
    void of_signedTermsComeFromTheTermsAttribute() {
        var fixture = new Fixture();

        var view = CheckView.of(fixture.request);

        assertThat(view.signedTerms()).singleElement()
                .satisfies(attestation -> assertThat(attestation.evidence().id()).isEqualTo(fixture.termsEvidence.id));
    }

    @Test
    @DisplayName("a request admitted into no participant has no participantId")
    void of_withoutParticipant_hasNoParticipantId() {
        var fixture = new Fixture();
        fixture.request.participant = null;

        var view = CheckView.of(fixture.request);

        assertThat(view.participantId()).isNull();
    }

    static Stream<Arguments> mappings() {
        return Stream.of(
                mapping("requestId", f -> f.request.id = UUID.randomUUID(), CheckView::requestId),
                mapping("participantId", f -> f.participant.id = UUID.randomUUID(), CheckView::participantId),
                mapping("legalName", f -> f.request.legalName = "Other B.V.", CheckView::legalName),
                mapping("street", f -> f.request.street = "Dam", CheckView::street),
                mapping("houseNumber", f -> f.request.houseNumber = "9", CheckView::houseNumber),
                mapping("postalCode", f -> f.request.postalCode = "9999ZZ", CheckView::postalCode),
                mapping("city", f -> f.request.city = "Utrecht", CheckView::city),
                mapping("intakeCountry", f -> f.request.intakeCountry = "BE", CheckView::intakeCountry),
                mapping("identifier id", f -> f.identifier.id = UUID.randomUUID(), view -> identifier(view).id()),
                mapping("identifier uri", f -> f.identifier.identifierUri = new IdentifierUri(KVK, "87654321"),
                        view -> identifier(view).identifierUri()),
                mapping("identifier status", f -> f.identifier.validationStatus = AttributeWithEvidence.Status.Rejected,
                        view -> identifier(view).validationStatus()),
                mapping("attestation id", f -> f.identifier.getAttestations().getFirst().id = UUID.randomUUID(),
                        view -> attestation(view).id()),
                mapping("attestation type",
                        f -> f.identifier.getAttestations().getFirst().attestationType = AttestationType.ACTIVE,
                        view -> attestation(view).attestationType()),
                mapping("attestation support", f -> f.registerEvidence.validationStatus = Evidence.Status.Pending,
                        view -> attestation(view).support()),
                mapping("evidence id", f -> f.registerEvidence.id = UUID.randomUUID(),
                        view -> attestation(view).evidence().id()),
                mapping("evidence type", f -> f.registerEvidence.type = EvidenceTypes.VAT_VALIDATION,
                        view -> attestation(view).evidence().type()),
                mapping("evidence status", f -> f.registerEvidence.validationStatus = Evidence.Status.Expired,
                        view -> attestation(view).evidence().validationStatus()),
                mapping("evidence createdAt", f -> f.registerEvidence.createdAt = Instant.parse("2020-01-01T00:00:00Z"),
                        view -> attestation(view).evidence().createdAt()),
                mapping("evidence reason", f -> f.registerEvidence.reason = "another answer",
                        view -> attestation(view).evidence().reason()),
                mapping("soft-deleted evidence is not live", f -> f.registerEvidence.deleted = true,
                        view -> identifier(view).attestations()),
                mapping("superseded evidence is not live", f -> f.registerEvidence.supersededAt = Instant.now(),
                        view -> identifier(view).attestations()),
                mapping("signedTerms", f -> f.termsEvidence.validationStatus = Evidence.Status.Rejected,
                        CheckView::signedTerms),
                mapping("judgements by verdict", f -> f.judgementEvidence.validationStatus = Evidence.Status.Rejected,
                        view -> view.judgementFor(JUDGED_CHECK)),
                mapping("judgements by check id", f -> f.judgement.type = "terms.signatory-authorized",
                        view -> view.judgements().keySet()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("mappings")
    @DisplayName("changing the entity field a component comes from changes that component")
    void of_componentFollowsItsSourceField(
            String component,
            Consumer<Fixture> change,
            Function<CheckView, @Nullable Object> read) {
        var before = read.apply(CheckView.of(new Fixture().request));
        var fixture = new Fixture();
        change.accept(fixture);

        var after = read.apply(CheckView.of(fixture.request));

        assertThat(after).as(component).isNotEqualTo(before);
    }

    private static Arguments mapping(
            String component,
            Consumer<Fixture> change,
            Function<CheckView, @Nullable Object> read) {
        return Arguments.of(component, change, read);
    }

    private static IdentifierView identifier(CheckView view) {
        return view.identifiers().getFirst();
    }

    private static AttestationView attestation(CheckView view) {
        return identifier(view).attestations().getFirst();
    }

    /// One request with every source field set to a fixed value, so two fixtures build equal views.
    static final class Fixture {

        final OnboardingRequest request = new OnboardingRequest();
        final Participant participant = new Participant();
        final LegalEntityIdentifier identifier = new LegalEntityIdentifier();
        final Evidence registerEvidence = evidence(EvidenceTypes.REGISTER_EXTRACT,
                "c0000000-0000-0000-0000-000000000001");
        final Evidence termsEvidence = evidence(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE,
                "c0000000-0000-0000-0000-000000000002");
        final Evidence judgementEvidence = evidence(EvidenceTypes.ADMIN_JUDGEMENT,
                "c0000000-0000-0000-0000-000000000003");
        final Evidence otherDecisionEvidence = evidence(EvidenceTypes.ONBOARDING_APPROVAL,
                "c0000000-0000-0000-0000-000000000004");
        final OnboardingDecisionAttribute judgement = new OnboardingDecisionAttribute();

        Fixture() {
            request.id = UUID.fromString("a0000000-0000-0000-0000-000000000001");
            participant.id = UUID.fromString("a0000000-0000-0000-0000-000000000002");
            request.participant = participant;
            request.legalName = "Acme B.V.";
            request.street = "Kade";
            request.houseNumber = "5";
            request.postalCode = "1011AB";
            request.city = "Amsterdam";
            request.intakeCountry = "NL";

            identifier.id = UUID.fromString("b0000000-0000-0000-0000-000000000001");
            identifier.identifierUri = new IdentifierUri(KVK, "12345678");
            identifier.validationStatus = AttributeWithEvidence.Status.Verified;
            registerEvidence.reason = "register said so";
            identifier.addEvidence(registerEvidence, Set.of(AttestationType.PRESENT));
            identifier.getAttestations().getFirst().id = UUID.fromString("d0000000-0000-0000-0000-000000000001");
            request.addIdentifier(identifier);

            var terms = new OnboardingDecisionAttribute();
            terms.id = UUID.fromString("b0000000-0000-0000-0000-000000000002");
            terms.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
            terms.addEvidence(termsEvidence, Set.of(AttestationType.ACCEPTED));
            terms.getAttestations().getFirst().id = UUID.fromString("d0000000-0000-0000-0000-000000000002");
            request.addDecisionAttribute(terms);

            // A second, non-judgement decision attribute, so a builder reading signedTerms off any decision is caught.
            var otherDecision = new OnboardingDecisionAttribute();
            otherDecision.id = UUID.fromString("b0000000-0000-0000-0000-000000000004");
            otherDecision.type = "register-extract-confirmed";
            otherDecision.addEvidence(otherDecisionEvidence, Set.of(AttestationType.ACCEPTED));
            otherDecision.getAttestations().getFirst().id = UUID.fromString("d0000000-0000-0000-0000-000000000004");
            request.addDecisionAttribute(otherDecision);

            judgement.id = UUID.fromString("b0000000-0000-0000-0000-000000000003");
            judgement.type = JUDGED_CHECK;
            judgement.judgement = true;
            judgement.addEvidence(judgementEvidence, Set.of(AttestationType.JUDGED));
            judgement.getAttestations().getFirst().id = UUID.fromString("d0000000-0000-0000-0000-000000000003");
            request.addDecisionAttribute(judgement);
        }

        private static Evidence evidence(String type, String id) {
            var evidence = new Evidence();
            evidence.id = UUID.fromString(id);
            evidence.type = type;
            evidence.validationStatus = Evidence.Status.Approved;
            evidence.source = Evidence.Source.Automatic;
            evidence.createdAt = Instant.parse("2026-01-01T00:00:00Z");
            return evidence;
        }
    }
}
