package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.GuardView;
import org.bdinetwork.asr.onboarding.ReportedSubject;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the enrichment name guard: an identifier found by an external lookup is written only when a name the source
/// reports matches the request's legal name; otherwise it is blocked and reported under `register.no-blocked-writes`.
class NameMatchGuardStepTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private final NameMatchGuardStep guard = new NameMatchGuardStep();

    @Test
    @DisplayName("matching legal name: written")
    void vet_matchingLegalName_kept() {
        var ours = lei("724500AAAAAAAAAAAA01", "Acme Logistics B.V.");

        var verdict = guard.vet(GuardView.of(request("Acme Logistics BV")), List.of(ours));

        assertThat(verdict.survivors()).containsExactly(ours);
        assertThat(verdict.blocked()).isEmpty();
    }

    @Test
    @DisplayName("matching other name: written")
    void vet_matchingOtherName_kept() {
        var ours = lei("724500AAAAAAAAAAAA01", "Acme Logistique SA", "Acme Logistiek NV");

        var verdict = guard.vet(GuardView.of(request("Acme Logistiek NV")), List.of(ours));

        assertThat(verdict.survivors()).containsExactly(ours);
    }

    @Test
    @DisplayName("a single wrong-named hit is blocked and reported")
    void vet_singleMismatch_blocked() {
        var other = lei("724500AAAAAAAAAAAA01", "Other Holding GmbH");

        var verdict = guard.vet(GuardView.of(request("Acme Logistics BV")), List.of(other));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).containsExactly(new BlockedIdentifierWrite(LEI.value(), "724500AAAAAAAAAAAA01",
                "Acme Logistics BV", BlockedIdentifierWrite.Reason.NAME_MISMATCH));
    }

    @Test
    @DisplayName("several hits: the matching one written, the others blocked")
    void vet_severalCandidates_matchWrittenOthersBlocked() {
        var other = lei("724500AAAAAAAAAAAA01", "Other Holding GmbH");
        var ours = lei("724500AAAAAAAAAAAA02", "Acme Logistics B.V.");

        var verdict = guard.vet(GuardView.of(request("Acme Logistics BV")), List.of(other, ours));

        assertThat(verdict.survivors()).containsExactly(ours);
        assertThat(verdict.blocked()).extracting(BlockedIdentifierWrite::attemptedValue)
                .containsExactly("724500AAAAAAAAAAAA01");
    }

    @Test
    @DisplayName("a looked-up hit with no reported name cannot be confirmed, so it is blocked")
    void vet_lookedUpWithoutNames_blocked() {
        var unnamed = new DerivedIdentifier(new IdentifierUri(LEI, "724500AAAAAAAAAAAA03"), kvk(), "LeiCheck", null,
                new ReportedSubject("NL", List.of()));

        var verdict = guard.vet(GuardView.of(request("Acme Logistics BV")), List.of(unnamed));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).singleElement()
                .satisfies(write -> assertThat(write.reason()).isEqualTo(BlockedIdentifierWrite.Reason.NAME_MISMATCH));
    }

    @Test
    @DisplayName("a deterministic derivation reports no company and is not name-checked")
    void vet_deterministicDerivation_kept() {
        var euid = new DerivedIdentifier(new IdentifierUri(EUID, "NLNHR.68750110"), kvk(), "EuidDerivation");

        var verdict = guard.vet(GuardView.of(request("Acme Logistics BV")), List.of(euid));

        assertThat(verdict.survivors()).containsExactly(euid);
        assertThat(verdict.blocked()).isEmpty();
    }

    @Test
    @DisplayName("request without legal name: nothing to compare, kept")
    void vet_requestWithoutLegalName_kept() {
        var other = lei("724500AAAAAAAAAAAA01", "Other Holding GmbH");

        var verdict = guard.vet(GuardView.of(request(null)), List.of(other));

        assertThat(verdict.survivors()).containsExactly(other);
    }

    private static OnboardingRequest request(@Nullable String legalName) {
        var request = new OnboardingRequest();
        request.legalName = legalName;
        return request;
    }

    private static DerivedIdentifier lei(String value, String... names) {
        return new DerivedIdentifier(new IdentifierUri(LEI, value), kvk(), "LeiCheck", null,
                new ReportedSubject("NL", List.of(names)));
    }

    private static IdentifierUri kvk() {
        return new IdentifierUri(KVK, "68750110");
    }
}
