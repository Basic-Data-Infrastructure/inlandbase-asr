package org.bdinetwork.marketplace.asr.checks;

import java.util.stream.Stream;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingCheck;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;

/// TDR-CORE-0070: a check with no evidence behind it reads no attestations, so the result the requirement builds from
/// its finding declares `null` — whatever the request carries.
class AttestationFreeChecksTest {

    private static Stream<OnboardingCheck> attestationFreeChecks() {
        return Stream.of(new IdentifierPresentCheck(), new AddressLine1PresentCheck(),
                new IdentifierVerifiedCheck(),
                new AliasSchemeIdentifierCheck(OrganizationAliasSchemesStub.asShipped()));
    }

    @ParameterizedTest
    @MethodSource("attestationFreeChecks")
    void evaluate_throughItsRequirement_declaresNoAttestations(OnboardingCheck check) {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110");
        request.addIdentifier(identifier);

        var result = new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY)
                .evaluate(CheckView.of(request));

        assertThat(result.evidence()).isNull();
    }
}
