package org.bdinetwork.asr.onboarding;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the interning trap that widening [Evidence#type] from a closed enum to a String opens up: a Java string literal
/// such as `EvidenceTypes.REGISTER_EXTRACT` is interned by the compiler, but the same value read back off a JDBC
/// `ResultSet` is a fresh `String` instance. A type-dependent decision compared by reference (`==`) reads the two as
/// different even though they hold the same text; [EnrichmentView#hasOutputFrom] must compare by value.
///
/// @apiNote [org.bdinetwork.asr.onboarding.EnrichmentViewTest] pins the same invariant in memory, with a `new
///          String(...)` standing in for the non-interned instance; this test reaches the non-interned state for real,
///          by persisting and re-reading through [OnboardingFixtures#withRequest], so the trap is proven against the
///          actual JDBC path rather than merely asserted to exist.
@QuarkusTest
@Tag("requires-database")
class EvidenceTypeIdentityIT {

    private static final SchemeUri KVK_SCHEME = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingFixtures fixtures;

    @Test
    @DisplayName("hasOutputFrom recognises a type read back from the database, not merely one built in memory")
    void hasOutputFrom_typeReadBackFromDatabase_isRecognised() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().identifier(KVK_SCHEME, kvkNumber, AttributeWithEvidence.Status.Pending)
                .withEvidence(EvidenceTypes.REGISTER_EXTRACT, Evidence.Source.Automatic, Evidence.Status.Approved)
                .in(Status.InProgress);

        // A fresh transaction forces a fresh Hibernate session, so `evidence.type` comes off the JDBC driver as its
        // own String instance rather than the interned literal this test compares it against.
        boolean recognised = fixtures.withRequest(request.id, reloaded -> {
            var input = reloaded.legalEntityIdentifiersViaJoin().iterator().next().identifierUri;
            return EnrichmentView.of(reloaded).hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, input);
        });

        assertThat(recognised).as(
                "a RegisterExtract evidence row read back from the database must be recognised as this input's "
                        + "output, even though its `type` string is not the same instance as the EvidenceTypes "
                        + "constant compared against")
                .isTrue();
    }
}
