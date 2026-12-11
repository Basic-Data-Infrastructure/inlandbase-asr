package org.bdinetwork.marketplace.asr.checks;

import java.util.List;

import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins [org.bdinetwork.asr.onboarding.OnboardingCheck#restatableByAdmin] across the two kinds of check the reviewing
/// screen has to tell apart: one whose outcome an administrator's own decision can move, and one computing a fact she
/// can only read.
///
/// @apiNote The classification is deliberately independent of outcome. `terms.signed` reports `SATISFIED` off a
///          signature an administrator may still reject, so an outcome-derived answer would hide it.
class CheckRestatementTest {

    @Test
    void registerEntryPresent_readsRegisterEvidenceAnAdministratorMayVerdict_isRestatable() {
        assertThat(new RegisterEntryPresentCheck().restatableByAdmin()).isTrue();
    }

    @Test
    void registerActive_readsRegisterEvidenceAnAdministratorMayVerdict_isRestatable() {
        assertThat(new RegisterActiveCheck(RegisterExtractsStub.noExtract()).restatableByAdmin()).isTrue();
    }

    @Test
    void registerNameMatch_readsRegisterEvidenceAnAdministratorMayVerdict_isRestatable() {
        assertThat(new RegisterNameMatchCheck(RegisterExtractsStub.noExtract()).restatableByAdmin()).isTrue();
    }

    @Test
    void identifierVatValid_readsTheViesVerdictAnAdministratorMayVerdict_isRestatable() {
        assertThat(new IdentifierVatValidCheck().restatableByAdmin()).isTrue();
    }

    @Test
    void registerNoBlockedWrites_computesAFactOfTheEnrichmentRun_isNotRestatable() {
        assertThat(new RegisterNoBlockedWritesCheck(requestId -> java.util.Optional.empty()).restatableByAdmin())
                .isFalse();
    }

    @Test
    void termsSigned_readsEvidenceAnAdministratorMayVerdict_isRestatable() {
        assertThat(new TermsSignedCheck().restatableByAdmin()).isTrue();
    }

    @Test
    void termsSignatureAccepted_followsTheAdministratorsVerdictOnTheSignature_isRestatable() {
        assertThat(new TermsSignatureAcceptedCheck().restatableByAdmin()).isTrue();
    }

    @Test
    void identifierSchemeVerified_readsRegisterEvidenceAnAdministratorMayVerdict_isRestatable() {
        assertThat(new IdentifierKvkVerifiedCheck(List.of()).restatableByAdmin()).isTrue();
    }

    @Test
    void registerManualJudgement_isDecidedByTheAdministrator_isRestatable() {
        assertThat(new RegisterManualJudgementCheck().restatableByAdmin()).isTrue();
    }

    @Test
    void termsSignatoryAuthorized_isDecidedByTheAdministrator_isRestatable() {
        assertThat(SignatoryAttestationFixture.compositionWithoutEvidence().restatableByAdmin()).isTrue();
    }
}
