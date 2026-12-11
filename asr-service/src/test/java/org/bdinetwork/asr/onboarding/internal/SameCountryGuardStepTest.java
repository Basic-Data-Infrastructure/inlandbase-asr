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

/// Pins the same-country enrichment guard: an identifier a source says belongs to a company in another country is never
/// attached; it is blocked and reported, so the admin sees it under `register.no-blocked-writes`.
class SameCountryGuardStepTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");

    private final SameCountryGuardStep guard = new SameCountryGuardStep();

    @Test
    @DisplayName("foreign sister company's LEI blocked and reported")
    void vet_foreignSubject_blocked() {
        var foreign = lei("724500AAAAAAAAAAAA01", "DE");

        var verdict = guard.vet(GuardView.of(request("NL")), List.of(foreign));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).containsExactly(new BlockedIdentifierWrite(LEI.value(), "724500AAAAAAAAAAAA01",
                "NL", BlockedIdentifierWrite.Reason.FOREIGN_COUNTRY));
    }

    @Test
    @DisplayName("same country kept, case ignored")
    void vet_sameCountry_kept() {
        var domestic = lei("724500AAAAAAAAAAAA02", "nl");

        var verdict = guard.vet(GuardView.of(request("NL")), List.of(domestic));

        assertThat(verdict.survivors()).containsExactly(domestic);
    }

    @Test
    @DisplayName("no reported country, or derivation without subject, kept")
    void vet_unknownCountry_kept() {
        var noCountry = lei("724500AAAAAAAAAAAA03", null);
        var deterministic = new DerivedIdentifier(new IdentifierUri(LEI, "724500AAAAAAAAAAAA04"), kvk(), "LeiCheck");

        var verdict = guard.vet(GuardView.of(request("NL")), List.of(noCountry, deterministic));

        assertThat(verdict.survivors()).containsExactly(noCountry, deterministic);
    }

    /// The address country is applicant-typed presentation data, so it never decides a write.
    @Test
    @DisplayName("no intake country: kept, whatever the address country says")
    void vet_noIntakeCountry_keptEvenWithAddressCountry() {
        var foreign = lei("724500AAAAAAAAAAAA05", "DE");
        var request = request(null);
        request.countryCode = "NL";

        var verdict = guard.vet(GuardView.of(request), List.of(foreign));

        assertThat(verdict.survivors()).containsExactly(foreign);
    }

    private static OnboardingRequest request(@Nullable String intakeCountry) {
        var request = new OnboardingRequest();
        request.intakeCountry = intakeCountry;
        return request;
    }

    private static DerivedIdentifier lei(String value, @Nullable String country) {
        return new DerivedIdentifier(new IdentifierUri(LEI, value), kvk(), "LeiCheck", null,
                new ReportedSubject(country, List.of("Acme BV")));
    }

    private static IdentifierUri kvk() {
        return new IdentifierUri(KVK, "68750110");
    }
}
