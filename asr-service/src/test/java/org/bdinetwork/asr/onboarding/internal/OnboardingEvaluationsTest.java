package org.bdinetwork.asr.onboarding.internal;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.AttributeRequirement;
import org.bdinetwork.asr.onboarding.BooleanAttributeId;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.EnrichmentRuns;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.RunStatus;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepReport;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepStatus;
import org.bdinetwork.asr.onboarding.EnrichmentRunsStub;
import org.bdinetwork.asr.onboarding.OnboardingEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.checks.RegisterActiveCheck;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher;
import org.bdinetwork.marketplace.asr.vies.ViesEnricher;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import nl.ctn.asr.onboarding.nl.CtnNlReviewEnricher;

/// Plain unit test of the core evaluator resolution (COMP-303). Core ships no floor evaluator, so a request whose
/// Intake Country no discovered evaluator supports must **fail open** to an empty [Evaluation] — no requirements,
/// nothing blocks — rather than throwing, since the floor is now an optional marketplace plugin.
class OnboardingEvaluationsTest {

    private static final AwaitingStepResolver NO_STEPS = new AwaitingStepResolver(
            new OnboardingEnrichments(List.of()), new DutchAttestationTypes());

    @Test
    void evaluateForReview_pendingRegisterCheck_namesTheStepItWaitsFor() {
        var result = pendingRegisterCheckAgainst(EnrichmentRunsStub.noRun());

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.awaitingStep()).isEqualTo("NlKvkEnricher");
        assertThat(result.awaitingStepOutcome()).as("no run yet, so nothing failed").isNull();
    }

    /// The latest run's outcome for the awaited step says why a PENDING check is still pending; the outcome itself
    /// stays PENDING.
    @Test
    void evaluateForReview_awaitedStepFailedOnLatestRun_carriesTheFailureAndStaysPending() {
        var runs = EnrichmentRunsStub.runWithSteps(RunStatus.FAILED,
                new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.FAILED, "register unavailable"));

        var result = pendingRegisterCheckAgainst(runs);

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.awaitingStep()).isEqualTo("NlKvkEnricher");
        assertThat(result.awaitingStepOutcome()).isEqualTo(StepStatus.FAILED);
        assertThat(result.awaitingStepFailureReason()).isEqualTo("register unavailable");
    }

    @Test
    void evaluateForReview_awaitedStepTimedOutOnLatestRun_carriesTheTimeout() {
        var runs = EnrichmentRunsStub.runWithSteps(RunStatus.SUCCEEDED,
                new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.TIMED_OUT, null));

        var result = pendingRegisterCheckAgainst(runs);

        assertThat(result.awaitingStepOutcome()).isEqualTo(StepStatus.TIMED_OUT);
        assertThat(result.awaitingStepFailureReason()).isNull();
    }

    /// A step that ran and derived nothing did not fail, so there is no failure to report.
    @Test
    void evaluateForReview_awaitedStepFoundNothingOnLatestRun_carriesNoFailure() {
        var runs = EnrichmentRunsStub.runWithSteps(RunStatus.SUCCEEDED,
                new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.NOTHING_TO_RUN, null));

        assertThat(pendingRegisterCheckAgainst(runs).awaitingStepOutcome()).isNull();
    }

    /// The plain evaluation, which the guards, the list rollup and the requestor read, names the awaited step but reads
    /// no Enrichment Run: only the admin's review shows a step failure.
    @Test
    void evaluate_awaitedStepFailedOnLatestRun_namesTheStepWithoutReadingTheRun() {
        var reads = new AtomicInteger();
        var failed = EnrichmentRunsStub.runWithSteps(RunStatus.FAILED,
                new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.FAILED, "register unavailable"));
        EnrichmentRuns counting = requestId -> {
            reads.incrementAndGet();
            return failed.latestFor(requestId);
        };

        var result = dutchEvaluationsOver(counting).evaluate(dutchRequestWithKvkNumber()).checks().getFirst();

        assertThat(result.awaitingStep()).isEqualTo("NlKvkEnricher");
        assertThat(result.awaitingStepOutcome()).isNull();
        assertThat(reads).hasValue(0);
    }

    /// Reviews a Dutch request whose KvK number awaits the composed KvK step, with `register.active` its one check.
    private static CheckResult pendingRegisterCheckAgainst(EnrichmentRuns runs) {
        return dutchEvaluationsOver(runs).evaluateForReview(dutchRequestWithKvkNumber()).checks().getFirst();
    }

    /// The evaluations of a Dutch evaluator whose one check, `register.active`, awaits the composed KvK step.
    @SuppressWarnings("NullAway") // the steps are built without collaborators: resolving reads only their names
    private static OnboardingEvaluations dutchEvaluationsOver(EnrichmentRuns runs) {
        var kvk = new NlKvkEnricher(null, null, null, null);
        var vies = new ViesEnricher(null, Optional.empty(), Optional.empty(), 1, Duration.ZERO, null, null);
        var review = new CtnNlReviewEnricher(ListInstance.of(kvk), ListInstance.<GleifEnricher>absent(), vies);
        var awaitingSteps = new AwaitingStepResolver(new OnboardingEnrichments(List.of(review)),
                new DutchAttestationTypes());
        var registerActive = new OnboardingRequirement(new RegisterActiveCheck(RegisterExtractsStub.noExtract()),
                Severity.ADVISORY, Severity.BLOCKS);
        var evaluator = evaluatorOf("NL",
                List.of(new AttributeRequirement(new BooleanAttributeId("registered", "Registered"),
                        List.of(registerActive))));
        return new OnboardingEvaluations(List.of(evaluator), awaitingSteps, runs);
    }

    /// A Dutch request carrying one KvK number.
    private static OnboardingRequest dutchRequestWithKvkNumber() {
        var request = request("NL");
        request.id = UUID.randomUUID();
        var kvkNumber = new LegalEntityIdentifier();
        kvkNumber.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678");
        request.addIdentifier(kvkNumber);
        return request;
    }

    @Test
    void evaluate_noEvaluatorSupportsCountry_failsOpenToEmptyEvaluation() {
        var evaluations = new OnboardingEvaluations(List.of(), NO_STEPS, EnrichmentRunsStub.noRun());

        var evaluation = evaluations.evaluate(request("ZZ"));

        assertThat(evaluation.checks()).isEmpty();
        assertThat(evaluation.blocksSubmit()).isFalse();
        assertThat(evaluation.blocksApproval()).isFalse();
    }

    @Test
    void evaluate_onlyNonSupportingEvaluators_failsOpenWithoutThrowing() {
        var evaluations = new OnboardingEvaluations(List.of(supporting("NL")), NO_STEPS, EnrichmentRunsStub.noRun());

        assertThatCode(() -> evaluations.evaluate(request("DE"))).doesNotThrowAnyException();
        assertThat(evaluations.evaluate(request("DE")).checks()).isEmpty();
    }

    @Test
    void evaluate_unstampedCountry_failsOpenToEmptyEvaluation() {
        var evaluations = new OnboardingEvaluations(List.of(supporting("NL")), NO_STEPS, EnrichmentRunsStub.noRun());

        var evaluation = evaluations.evaluate(request(null));

        assertThat(evaluation.checks()).isEmpty();
    }

    private static OnboardingEvaluator supporting(String country) {
        return new OnboardingEvaluator() {

            @Override
            public boolean supports(String intakeCountry) {
                return country.equals(intakeCountry);
            }

            @Override
            public List<AttributeRequirement> getAttributeRequirements(CheckView request) {
                throw new AssertionError("getAttributeRequirements must not be called when the country is unsupported");
            }
        };
    }

    private static OnboardingEvaluator evaluatorOf(String country, List<AttributeRequirement> requirements) {
        return new OnboardingEvaluator() {

            @Override
            public boolean supports(String intakeCountry) {
                return country.equals(intakeCountry);
            }

            @Override
            public List<AttributeRequirement> getAttributeRequirements(CheckView request) {
                return requirements;
            }
        };
    }

    private static OnboardingRequest request(@Nullable String intakeCountry) {
        var request = new OnboardingRequest();
        request.intakeCountry = intakeCountry;
        return request;
    }
}
