package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

@QuarkusTest
@Tag("requires-database")
class OnboardingLifecycleListenerIT {

    @Inject
    OnboardingCallback service;

    @Inject
    OnboardingReads reads;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    MockOnboardingRequestListener mockListener;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void setup() {
        mockListener.clear();
    }

    @Test
    void listener_isCalledOnIntake() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();

        var resp = service.save(intake, "email@example.com");

        assertThat(mockListener.getEvents()).hasSize(1);
        var event = mockListener.getEvents().get(0);
        assertThat(event.request().id).isEqualTo(resp.id());
        assertThat(event.from()).isNull();
        assertThat(event.to()).isEqualTo(Status.Created);
    }

    /// COMP-410: the applicant's explicit submit announces Created -> NeedsReview like any other transition, with no
    /// separate admin claim step in between.
    @Test
    void listener_isCalledOnSubmit() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "email4@example.com");
        var owner = ownerOf(resp.id());
        mockListener.clear();

        // Intake carries no terms; the wizard's Step 3 tick does. Stand in for it, terms.signed being
        // submitObs=BLOCKS.
        fixtures.acceptTerms(resp.id());
        transitions.submit(resp.id(), owner);

        assertThat(mockListener.getEvents()).hasSize(1);
        var event = mockListener.getEvents().get(0);
        assertThat(event.from()).isEqualTo(Status.Created);
        assertThat(event.to()).isEqualTo(Status.NeedsReview);
        assertThat(event.actor()).isEqualTo(owner);
    }

    @Test
    void listener_isCalledOnRejectWithNote() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "email3@example.com");
        // Intake carries no terms; the wizard's Step 3 tick does. Stand in for it, terms.signed being
        // submitObs=BLOCKS.
        fixtures.acceptTerms(resp.id());
        transitions.submit(resp.id(), ownerOf(resp.id()));
        mockListener.clear();

        transitions.reject(resp.id(), admin, "Incomplete evidence");

        assertThat(mockListener.getEvents()).hasSize(1);
        var event = mockListener.getEvents().get(0);
        assertThat(event.from()).isEqualTo(Status.NeedsReview);
        assertThat(event.to()).isEqualTo(Status.Declined);
        assertThat(event.note()).isEqualTo("Incomplete evidence");
    }

    /// The acting owner of a request: intake stamped `applicantUserId` from the (fake) account provisioner, and the
    /// owner-guarded submit verb (COMP-252) demands exactly that sub.
    private Actor ownerOf(UUID requestId) {
        return new Actor(Objects.requireNonNull(reads.findById(requestId).applicantUserId));
    }
}
