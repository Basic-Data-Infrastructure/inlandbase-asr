package org.bdinetwork.asr.onboarding;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Proves the dev-only demo seed never leaks into test runs. The seed rows carry fixed UUIDs ([DevSeedFixture]), so
/// their absence here shows the seeding mechanism is off in the test profile regardless of which migration tool
/// applies it.
@QuarkusTest
@Tag("requires-database")
class DevSeedAbsenceTest {

    @Inject
    OnboardingRequestRepository onboardingRequestRepository;

    @Inject
    ParticipantRepository participantRepository;

    @Test
    void testProfile_devSeedOnboardingRequestsAbsent() {
        DevSeedFixture.SEED_REQUEST_IDS
                .forEach(seedId -> assertThat(onboardingRequestRepository.findByIdOptional(seedId))
                        .as("dev seed onboarding request %s must not exist in test runs", seedId).isEmpty());
    }

    @Test
    void testProfile_devSeedParticipantAbsent() {
        assertThat(participantRepository.findByIdOptional(DevSeedFixture.SEED_PARTICIPANT_ID))
                .as("dev seed participant must not exist in test runs").isEmpty();
    }
}
