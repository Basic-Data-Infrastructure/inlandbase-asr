package org.bdinetwork.marketplace.asr.checks;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the NL-local, severity-blind `address.line1-present` check (ADR-00024): a non-blank
/// registered street, house number, postal code and city (COMP-425: the single free-text address line split into
/// discrete fields). Carries over the sole systematic requirement the retired `CtnNlOnboardingEnrichmentPolicy` enforced
/// (behaviour-preserving); the composing NL evaluator assigns its severity. `addition` is optional and plays no part in
/// this check.
class AddressLine1PresentCheckTest {

    private final AddressLine1PresentCheck check = new AddressLine1PresentCheck();

    @Test
    void evaluate_viewBuiltWithoutAnEntity_judgesTheViewsAddress() {
        var complete = new CheckView(UUID.randomUUID(), null, null, "Kade", "5", "1011AB", "Amsterdam", "NL", List.of(),
                List.of(), Map.of());
        var withoutCity = new CheckView(UUID.randomUUID(), null, null, "Kade", "5", "1011AB", " ", "NL", List.of(),
                List.of(), Map.of());

        assertThat(check.evaluate(complete).outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(check.evaluate(withoutCity).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void checkId_isAddressLine1Present() {
        assertThat(check.checkId()).isEqualTo("address.line1-present");
    }

    @Test
    void evaluate_withFullAddress_satisfied() {
        assertThat(check.evaluate(CheckView.of(request("Kade", "5", "1011AB", "Amsterdam"))).outcome())
                .isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_withAdditionButOtherwiseComplete_satisfied() {
        var request = request("Kade", "5", "1011AB", "Amsterdam");
        request.addition = "unit 3";
        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_withoutAnyAddressField_missing() {
        assertThat(check.evaluate(CheckView.of(request(null, null, null, null))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_missingStreet_missing() {
        assertThat(check.evaluate(CheckView.of(request(null, "5", "1011AB", "Amsterdam"))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_missingHouseNumber_missing() {
        assertThat(check.evaluate(CheckView.of(request("Kade", null, "1011AB", "Amsterdam"))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_missingPostalCode_missing() {
        assertThat(check.evaluate(CheckView.of(request("Kade", "5", null, "Amsterdam"))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_missingCity_missing() {
        assertThat(check.evaluate(CheckView.of(request("Kade", "5", "1011AB", null))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_blankStreet_missing() {
        assertThat(check.evaluate(CheckView.of(request("  ", "5", "1011AB", "Amsterdam"))).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    private static OnboardingRequest request(
            @Nullable String street,
            @Nullable String houseNumber,
            @Nullable String postalCode,
            @Nullable String city) {
        var request = new OnboardingRequest();
        request.street = street;
        request.houseNumber = houseNumber;
        request.postalCode = postalCode;
        request.city = city;
        return request;
    }
}
