package org.bdinetwork.marketplace.asr.checks;

import java.util.Map;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.OrganizationAliasSchemes;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the reusable, severity-blind `identifier.alias-scheme` check: the request must carry exactly
/// one identifier of the scheme its intake country requires for its participants' metadata.
///
/// Why the rule exists: while the technical organization handle is now a stable UUID, this check ensures the request
/// carries exactly one primary legal identifier (e.g., KVK) for high-quality, recognizable metadata (TDR-CORE-0054). Two
/// candidates leave the choice to chance and none leaves no primary identifier at all, so both have to be refused before
/// an approval reaches admission.
class AliasSchemeIdentifierCheckTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private final AliasSchemeIdentifierCheck check = new AliasSchemeIdentifierCheck(
            configuredWith(Map.of("NL", KVK, "BE", KBO)));

    @Test
    void checkId_isIdentifierAliasScheme() {
        assertThat(check.checkId()).isEqualTo("identifier.alias-scheme");
    }

    @Test
    void evaluate_exactlyOneIdentifierOfTheConfiguredScheme_satisfied() {
        var request = request("NL", new IdentifierUri(KVK, "68750110"), new IdentifierUri(EUID, "NLNHR.68750110"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_noIdentifierOfTheConfiguredScheme_missing() {
        var request = request("NL", new IdentifierUri(EUID, "NLNHR.68750110"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_twoIdentifiersOfTheConfiguredScheme_failed() {
        var request = request("NL", new IdentifierUri(KVK, "68750110"), new IdentifierUri(KVK, "12345678"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_belgianIntake_readsTheBelgianScheme() {
        var request = request("BE", new IdentifierUri(KBO, "0203201340"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_belgianIntakeCarryingOnlyTheDutchScheme_missing() {
        var request = request("BE", new IdentifierUri(KVK, "68750110"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    /// A country nobody configured an alias scheme for can mint no alias, so its requests report MISSING rather than
    /// reaching admission and failing there.
    @Test
    void evaluate_countryWithoutAConfiguredScheme_missing() {
        var request = request("FR", new IdentifierUri(KVK, "68750110"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    /// A request the intake never stamped with a country names no alias scheme either, so it reports MISSING like an
    /// unconfigured country does.
    @Test
    void evaluate_requestWithoutAnIntakeCountry_missing() {
        var request = request(null, new IdentifierUri(KVK, "68750110"));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    private static OnboardingRequest request(@Nullable String intakeCountry, IdentifierUri... uris) {
        var request = new OnboardingRequest();
        request.intakeCountry = intakeCountry;
        for (var uri : uris) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = uri;
            request.addIdentifier(identifier);
        }
        return request;
    }

    private static OrganizationAliasSchemes configuredWith(Map<String, SchemeUri> byIntakeCountry) {
        return () -> byIntakeCountry;
    }
}
