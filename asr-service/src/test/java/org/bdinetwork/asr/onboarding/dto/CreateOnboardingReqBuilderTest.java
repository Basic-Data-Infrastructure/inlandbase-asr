package org.bdinetwork.asr.onboarding.dto;

import java.util.List;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CreateOnboardingReqBuilderTest {

    private static final List<IdentifierUri> IDENTIFIERS = List
            .of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678"));

    @Test
    void builder_onlyRequiredComponents_leavesEveryOptionalComponentNull() {
        var request = CreateOnboardingReq.builder("Acme B.V.", IDENTIFIERS, "Alice Applicant").build();

        assertThat(request.legalName()).isEqualTo("Acme B.V.");
        assertThat(request.identifiers()).isEqualTo(IDENTIFIERS);
        assertThat(request.applicantName()).isEqualTo("Alice Applicant");
        assertThat(request.street()).isNull();
        assertThat(request.houseNumber()).isNull();
        assertThat(request.addition()).isNull();
        assertThat(request.postalCode()).isNull();
        assertThat(request.city()).isNull();
        assertThat(request.countryCode()).isNull();
        assertThat(request.intakeCountry()).isNull();
        assertThat(request.locale()).isNull();
        assertThat(request.representativeRole()).isNull();
        assertThat(request.representativePhone()).isNull();
        assertThat(request.website()).isNull();
        assertThat(request.applicantFirstName()).isNull();
        assertThat(request.applicantLastName()).isNull();
    }

    /// Distinct values per component, so a setter wired to the wrong record component fails by name.
    @Test
    void builder_everySetter_landsInItsOwnComponent() {
        var request = CreateOnboardingReq.builder("Acme B.V.", IDENTIFIERS, "Alice Applicant")
                .street("street-value").houseNumber("houseNumber-value").addition("addition-value")
                .postalCode("postalCode-value").city("city-value").countryCode("countryCode-value")
                .intakeCountry("intakeCountry-value").locale("locale-value")
                .representativeRole("representativeRole-value").representativePhone("representativePhone-value")
                .website("website-value").applicantFirstName("applicantFirstName-value")
                .applicantLastName("applicantLastName-value").build();

        assertThat(request.street()).isEqualTo("street-value");
        assertThat(request.houseNumber()).isEqualTo("houseNumber-value");
        assertThat(request.addition()).isEqualTo("addition-value");
        assertThat(request.postalCode()).isEqualTo("postalCode-value");
        assertThat(request.city()).isEqualTo("city-value");
        assertThat(request.countryCode()).isEqualTo("countryCode-value");
        assertThat(request.intakeCountry()).isEqualTo("intakeCountry-value");
        assertThat(request.locale()).isEqualTo("locale-value");
        assertThat(request.representativeRole()).isEqualTo("representativeRole-value");
        assertThat(request.representativePhone()).isEqualTo("representativePhone-value");
        assertThat(request.website()).isEqualTo("website-value");
        assertThat(request.applicantFirstName()).isEqualTo("applicantFirstName-value");
        assertThat(request.applicantLastName()).isEqualTo("applicantLastName-value");
    }

    @Test
    void builder_blankRequiredComponents_buildWithoutRejecting() {
        var request = CreateOnboardingReq.builder(" ", List.of(), "").build();

        assertThat(request.legalName()).isEqualTo(" ");
        assertThat(request.identifiers()).isEmpty();
        assertThat(request.applicantName()).isEmpty();
    }

    @Test
    @SuppressWarnings("NullAway")
    void builder_nullRequiredComponents_buildWithoutRejecting() {
        var request = CreateOnboardingReq.builder(null, IDENTIFIERS, null).build();

        assertThat(request.legalName()).isNull();
        assertThat(request.applicantName()).isNull();
    }
}
