package org.bdinetwork.asr.onboarding;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// TDR-CORE-0070: a check declares exactly the attestations its evaluation read, through the one [CheckFinding] its
/// [OnboardingCheck#evaluate] returns. [OnboardingRequirement#evaluate] runs the check once and carries that finding
/// onto the [CheckResult] unchanged.
class OnboardingRequirementEvidenceTest {

    @Test
    @DisplayName("evidence = exactly the attestations the check read")
    void evaluate_checkReadingAttestations_resultCarriesExactlyWhatItRead() {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(evidence(Evidence.Status.Pending), Set.of(AttestationType.JUDGED));
        attribute.addEvidence(evidence(Evidence.Status.Approved), Set.of(AttestationType.JUDGED));
        attribute.getAttestations().forEach(attestation -> attestation.id = UUID.randomUUID());
        var check = new AttestationReadingCheck();

        var result = new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY)
                .evaluate(CheckView.of(request));

        assertThat(result.evidence()).isEqualTo(check.handedOut).hasSize(2);
        assertThat(check.evaluations).hasValue(1);
    }

    @Test
    @DisplayName("check reading no attestations: evidence null")
    void evaluate_checkReadingNoAttestations_resultCarriesNullEvidence() {
        var result = new OnboardingRequirement(outcomeOnly(CheckOutcome.SATISFIED), Severity.ADVISORY,
                Severity.ADVISORY).evaluate(CheckView.of(new OnboardingRequest()));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).isNull();
    }

    @Test
    @DisplayName("check that looked and found nothing: evidence empty")
    void evaluate_checkThatLookedAndFoundNone_resultCarriesEmptyList() {
        var check = new AttestationReadingCheck();

        var result = new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY)
                .evaluate(CheckView.of(new OnboardingRequest()));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(result.evidence()).isNotNull().isEmpty();
    }

    /// The single mechanism is structural: a second evidence-declaring method would let the declaration drift from what
    /// `evaluate` read, so the SPI carries none.
    @Test
    @DisplayName("OnboardingCheck has no second evidence method")
    void onboardingCheck_declaresEvidenceOnlyThroughEvaluate() {
        // Either sign of an evidence method counts: it returns a finding, or it reads the request in any form (the view
        // or the entity), so a second one is caught whatever it takes.
        var requestForms = Set.<Class<?>>of(CheckView.class, OnboardingRequest.class);
        var evidenceMethods = Arrays.stream(OnboardingCheck.class.getMethods())
                .filter(method -> method.getReturnType() == CheckFinding.class
                        || Arrays.stream(method.getParameterTypes()).anyMatch(requestForms::contains))
                .map(Method::getName).toList();

        assertThat(evidenceMethods).containsExactly("evaluate");
    }

    private static Evidence evidence(Evidence.Status status) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = "SomeType";
        evidence.validationStatus = status;
        evidence.source = Evidence.Source.ByAdmin;
        return evidence;
    }

    private static OnboardingCheck outcomeOnly(CheckOutcome outcome) {
        return new OnboardingCheck() {
            @Override
            public String checkId() {
                return "outcome.only";
            }

            @Override
            public CheckFinding evaluate(CheckView request) {
                return CheckFinding.of(outcome);
            }

            @Override
            public String defaultMessage() {
                return "message";
            }
        };
    }

    /// Reads every attestation of the request's signed terms, and records what it handed out, so a test can compare the
    /// declaration with the read.
    private static final class AttestationReadingCheck implements OnboardingCheck {

        private final AtomicInteger evaluations = new AtomicInteger();
        private List<AttestationRead> handedOut = List.of();

        @Override
        public String checkId() {
            return "reads.attestations";
        }

        @Override
        public CheckFinding evaluate(CheckView request) {
            evaluations.incrementAndGet();
            handedOut = request.signedTerms().stream().map(AttestationRead::of).toList();
            return CheckFinding.of(handedOut.isEmpty() ? CheckOutcome.MISSING : CheckOutcome.SATISFIED, handedOut);
        }

        @Override
        public String defaultMessage() {
            return "message";
        }
    }
}
