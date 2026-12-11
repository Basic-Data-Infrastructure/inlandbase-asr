package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the two paths to signing authority and of `terms.signatory-authorized`, the one-of-two
/// composition over them.
class TermsSignatoryAuthorizedPathsTest {

    private static final String COMPOSITION = "terms.signatory-authorized";
    private static final String MANDATE = "terms.signatory-authorized.mandate";

    private final SignatoryAttestationFixture fixture = new SignatoryAttestationFixture();
    private final TermsSignatoryAuthorizedMandateCheck mandatePath = new TermsSignatoryAuthorizedMandateCheck();

    // eHerkenning path

    @Test
    void eherkenningPath_checkId_isTheDottedPathId() {
        assertThat(fixture.eherkenningPath().checkId()).isEqualTo("terms.signatory-authorized.eherkenning");
    }

    @Test
    void eherkenningPath_withNoAttestation_isNotApplicable() {
        var finding = fixture.eherkenningPath().evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(finding.attestations()).isEmpty();
    }

    @Test
    void eherkenningPath_whenTheSignerRepresents_isSatisfiedAndDeclaresTheAttestation() {
        var evidence = fixture.eherkenning(Evidence.Status.Approved, true);

        var finding = fixture.eherkenningPath().evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).singleElement()
                .satisfies(read -> assertThat(read.evidenceId()).isEqualTo(evidence.id));
    }

    @Test
    void eherkenningPath_whenTheSignerDoesNotRepresent_isFailed() {
        fixture.eherkenning(Evidence.Status.Approved, false);

        assertThat(fixture.eherkenningPath().evaluate(CheckView.of(fixture.request)).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    /// A broker round that matched no identifier is recorded Rejected, whatever the acting person represents elsewhere.
    @Test
    void eherkenningPath_whenTheRoundWasRejected_isFailedEvenIfItRepresents() {
        fixture.eherkenning(Evidence.Status.Rejected, true);

        assertThat(fixture.eherkenningPath().evaluate(CheckView.of(fixture.request)).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void eherkenningPath_isNotRestatableByTheAdmin() {
        assertThat(fixture.eherkenningPath().restatableByAdmin()).isFalse();
    }

    // Mandate path

    @Test
    void mandatePath_withNoMandate_isNotApplicable() {
        assertThat(mandatePath.evaluate(CheckView.of(fixture.request)).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void mandatePath_withARegisterExtractDocumentAlone_isNotApplicable() {
        fixture.registerExtractDocument(Evidence.Status.Pending);

        assertThat(mandatePath.evaluate(CheckView.of(fixture.request)).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void mandatePath_withAMandateAndNoJudgement_awaitsJudgementAndDeclaresTheMandate() {
        var mandate = fixture.mandate(Evidence.Status.Pending);

        var finding = mandatePath.evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(finding.attestations()).singleElement()
                .satisfies(read -> assertThat(read.evidenceId()).isEqualTo(mandate.id));
    }

    @Test
    void mandatePath_withAnApprovedJudgement_isSatisfiedAndDeclaresMandateAndJudgement() {
        fixture.mandate(Evidence.Status.Pending);
        fixture.judgement(MANDATE, Evidence.Status.Approved);

        var finding = mandatePath.evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).hasSize(2);
    }

    @Test
    void mandatePath_withARejectedJudgement_isFailed() {
        fixture.mandate(Evidence.Status.Pending);
        fixture.judgement(MANDATE, Evidence.Status.Rejected);

        assertThat(mandatePath.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void mandatePath_isRestatableByTheAdmin() {
        assertThat(mandatePath.restatableByAdmin()).isTrue();
    }

    // Composition

    @Test
    void composition_greenEherkenningAndUnjudgedMandate_isSatisfied() {
        fixture.eherkenning(Evidence.Status.Approved, true);
        fixture.mandate(Evidence.Status.Pending);

        assertThat(outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void composition_redEherkenningAndApprovedMandate_isSatisfied() {
        fixture.eherkenning(Evidence.Status.Approved, false);
        fixture.mandate(Evidence.Status.Pending);
        fixture.judgement(MANDATE, Evidence.Status.Approved);

        assertThat(outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void composition_redEherkenningAndUnjudgedMandate_awaitsJudgement() {
        fixture.eherkenning(Evidence.Status.Approved, false);
        fixture.mandate(Evidence.Status.Pending);

        assertThat(outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    @Test
    void composition_redEherkenningAlone_isFailed() {
        fixture.eherkenning(Evidence.Status.Approved, false);

        assertThat(outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void composition_neitherPath_isMissing() {
        assertThat(outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void composition_anApprovedJudgementOnItself_isSatisfiedRegardlessOfThePaths() {
        fixture.eherkenning(Evidence.Status.Approved, false);
        fixture.judgement(COMPOSITION, Evidence.Status.Approved);

        assertThat(outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void composition_aRejectedJudgementOnItself_isFailedEvenWithAGreenPath() {
        fixture.eherkenning(Evidence.Status.Approved, true);
        fixture.judgement(COMPOSITION, Evidence.Status.Rejected);

        assertThat(outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void composition_declaresTheUnionOfTheEvidenceBothPathsRead() {
        var eherkenning = fixture.eherkenning(Evidence.Status.Approved, true);
        var mandate = fixture.mandate(Evidence.Status.Pending);

        var finding = fixture.composition().evaluate(CheckView.of(fixture.request));

        assertThat(finding.attestations()).extracting(read -> read.evidenceId())
                .containsExactlyInAnyOrder(eherkenning.id, mandate.id);
    }

    @Test
    void composition_isRestatableByTheAdmin() {
        assertThat(fixture.composition().restatableByAdmin()).isTrue();
    }

    private CheckOutcome outcome() {
        return fixture.composition().evaluate(CheckView.of(fixture.request)).outcome();
    }
}
