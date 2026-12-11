package org.bdinetwork.asr.onboarding.internal;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierVatValidCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterActiveCheck;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher;
import org.bdinetwork.marketplace.asr.vies.ViesEnricher;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.nl.CtnNlReviewEnricher;

/// Pins which composed step a `PENDING` check waits for on a Dutch request, and when no composed step can settle it.
///
/// @implNote The steps are built without collaborators: resolving reads only their names and declared types.
@SuppressWarnings("NullAway")
class AwaitingStepResolverTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private static final RegisterActiveCheck REGISTER_ACTIVE = new RegisterActiveCheck(
            RegisterExtractsStub.noExtract());

    private final NlKvkEnricher kvk = new NlKvkEnricher(null, null, null, null);
    private final ViesEnricher vies = new ViesEnricher(null, Optional.empty(), Optional.empty(), 1, Duration.ZERO, null,
            null);

    @Test
    @DisplayName("KvK step not composed, register.active is not configured")
    void withoutKvk_registerActiveIsNotConfigured() {
        var resolver = resolver(ListInstance.absent());

        assertThat(resolver.awaitingStep(dutchRequestWith(kvkNumber()), REGISTER_ACTIVE, CheckOutcome.PENDING))
                .isEqualTo(CheckResult.NOT_CONFIGURED);
    }

    @Test
    @DisplayName("KvK step composed and no extract yet, register.active waits for it")
    void withKvkAndNoExtract_registerActiveWaitsForKvk() {
        var resolver = resolver(ListInstance.of(kvk));

        assertThat(resolver.awaitingStep(dutchRequestWith(kvkNumber()), REGISTER_ACTIVE, CheckOutcome.PENDING))
                .isEqualTo("NlKvkEnricher");
    }

    @Test
    @DisplayName("extract already recorded, the check waits on no step")
    void withExtractRecorded_waitsOnNoStep() {
        var kvkNumber = kvkNumber();
        attest(kvkNumber, EvidenceTypes.REGISTER_EXTRACT, AttestationType.ACTIVE);

        assertThat(resolver(ListInstance.of(kvk)).awaitingStep(dutchRequestWith(kvkNumber), REGISTER_ACTIVE,
                CheckOutcome.PENDING)).isNull();
    }

    @Test
    @DisplayName("a MISSING check names its step the same way")
    void missingOutcome_namesItsStep() {
        assertThat(resolver(ListInstance.of(kvk)).awaitingStep(dutchRequestWith(kvkNumber()), REGISTER_ACTIVE,
                CheckOutcome.MISSING)).isEqualTo("NlKvkEnricher");
    }

    @Test
    @DisplayName("VAT-valid waits for the always-composed VIES step")
    void vatValid_waitsForVies() {
        var vatNumber = identifier(VAT, "NL123456789B01");
        var check = new IdentifierVatValidCheck();

        assertThat(resolver(ListInstance.absent()).awaitingStep(dutchRequestWith(vatNumber), check,
                CheckOutcome.PENDING)).isEqualTo("ViesEnricher");
    }

    @ParameterizedTest(name = "{0}")
    @EnumSource(value = CheckOutcome.class, names = { "SATISFIED", "FAILED", "NOT_APPLICABLE", "AWAITING_JUDGEMENT" })
    @DisplayName("a settled or judged outcome waits on no step")
    void settledOutcome_waitsOnNoStep(CheckOutcome outcome) {
        assertThat(resolver(ListInstance.absent()).awaitingStep(dutchRequestWith(kvkNumber()), REGISTER_ACTIVE,
                outcome)).isNull();
    }

    @Test
    @DisplayName("a check consuming nothing waits on no step")
    void checkConsumingNothing_waitsOnNoStep() {
        assertThat(resolver(ListInstance.absent()).awaitingStep(dutchRequestWith(kvkNumber()),
                new IdentifierPresentCheck(), CheckOutcome.PENDING)).isNull();
    }

    private AwaitingStepResolver resolver(ListInstance<NlKvkEnricher> kvkInstance) {
        var review = new CtnNlReviewEnricher(kvkInstance, ListInstance.<GleifEnricher>absent(), vies);
        return new AwaitingStepResolver(new OnboardingEnrichments(List.of(review)), new DutchAttestationTypes());
    }

    private static OnboardingRequest dutchRequestWith(LegalEntityIdentifier identifier) {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        request.addIdentifier(identifier);
        return request;
    }

    private static LegalEntityIdentifier kvkNumber() {
        return identifier(KVK, "12345678");
    }

    private static LegalEntityIdentifier identifier(SchemeUri scheme, String value) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        return identifier;
    }

    private static void attest(LegalEntityIdentifier identifier, String evidenceType, String attestationType) {
        var evidence = new Evidence();
        evidence.type = evidenceType;
        evidence.validationStatus = Evidence.Status.Approved;
        evidence.source = Evidence.Source.Automatic;
        identifier.addEvidence(evidence, Set.of(attestationType));
    }
}
