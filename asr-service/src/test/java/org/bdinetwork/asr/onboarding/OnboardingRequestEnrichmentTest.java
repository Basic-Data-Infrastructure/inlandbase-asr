package org.bdinetwork.asr.onboarding;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// The one [OnboardingRequestServiceTest] assertion that needs a marketplace plugin: intake's Submission Enrichment Run
/// derives the EUID through the marketplace `NlEuidEnricher`, so it can only run where that plugin is installed. The
/// rest of that class runs in `bdi-core-runtime`.
@QuarkusTest
@Tag("requires-database")
class OnboardingRequestEnrichmentTest {

    private static final String ALICE = "alice@acme.example";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingCallback service;

    private static IdentifierUri identifier(String kvkNumber) {
        return new IdentifierUri(SCHEME_0106, kvkNumber);
    }

    private static CreateOnboardingReq request(String kvkNumber) {
        return CreateOnboardingReq.builder("Acme Logistics B.V.", List.of(identifier(kvkNumber)), "Alice Applicant")
                .intakeCountry("NL").build();
    }

    /// Intake lands in Draft: the request sits pre-review until the applicant's explicit submit, which is also what
    /// stamps `submittedAt` — so it is still null here.
    @Test
    void save_validRequest_returnsDraftRequestWithGeneratedId() {
        var saved = service.save(request("86345672"), ALICE);

        assertThat(saved.id()).isNotNull();
        assertThat(saved.status()).isEqualTo(Status.Created);
        assertThat(saved.submittedAt()).isNull();
        // Intake now fires the Submission Enrichment Run (ADR-00026), so an NL request's stored KvK is joined by a
        // deterministically-derived EUID (NLNHR.<kvk>) — two identifiers, national plus derived.
        assertThat(saved.identifiers()).extracting(id -> id.identifierUri()).containsExactlyInAnyOrder(
                identifier("86345672"), new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "NLNHR.86345672"));
        assertThat(saved.participantId()).isNull();
        // Intake now provisions the applicant's Keycloak account (TDR-CORE-0110),
        // so applicantUserId is the stored sub rather than null.
        assertThat(saved.applicantUserId()).isNotNull();
    }
}
