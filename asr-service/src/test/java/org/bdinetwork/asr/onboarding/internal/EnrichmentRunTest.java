package org.bdinetwork.asr.onboarding.internal;

import java.lang.reflect.Proxy;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.LegalEntityIdentifiers;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.EnrichmentFact;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.EnrichmentResult;
import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.GuardView;
import org.bdinetwork.asr.onboarding.OnboardingEnricher;
import org.bdinetwork.asr.onboarding.OnboardingRequestWriter;
import org.bdinetwork.asr.onboarding.ReportedSubject;
import org.bdinetwork.asr.onboarding.ReviewEnricher;
import org.bdinetwork.asr.onboarding.SubmissionEnricher;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.EnrichmentRunRecordRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.ClientProxy;
import io.quarkus.arc.InjectableBean;

/// Plain POJO unit test of the Enrichment Run orchestrator (ADR-00026, reshaped by ADR-00030 ruling 4, step-owned by
/// COMP-308): a **synchronous fixpoint loop** that repeats full passes over the resolved enrichers' composed steps until
/// a whole pass produces no new facts. It pins: the loop never consults the Evaluator (the run has no evaluations
/// dependency at all — termination is bounded by *facts*, and the enrichNow REST delta moved to the service call-site);
/// the fixpoint re-runs until stable and stops on a no-new-facts pass; a per-step timeout yields a no-change/retried
/// result; input-level idempotence (via [EnrichmentView]) suppresses a redundant external call once the output is
/// persisted; and it keeps the enrichment run observability (a persisted [EnrichmentRunRecord] per run, per-enricher
/// outcomes aggregated from steps, blocked writes) and the trigger-family policy (submit → Submission, review-start →
/// Review, MANUAL → both). Since COMP-308 the per-step triple's write-back step is the step's own
/// [EnrichmentStep#write(List, OnboardingRequest)], handed the guard's survivors — so the fake steps below persist
/// through their own `write`, proving openness without any core registry and that the guard still runs (per step) before
/// any write. Two dedicated tests pin the COMP-308 novelties: per-step failure isolation (ruling 8) and per-step vetting
/// (a later step vets against an earlier step's just-persisted write).
class EnrichmentRunTest {

    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");
    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri STAGE_A = new SchemeUri("urn:bdi:legal-id:stage-a");
    private static final SchemeUri STAGE_B = new SchemeUri("urn:bdi:legal-id:stage-b");
    private static final Duration GENEROUS_TIMEOUT = Duration.ofSeconds(30);
    private static final Duration TIGHT_TIMEOUT = Duration.ofMillis(1);

    private final RecordingRunRecordRepository runRecords = new RecordingRunRecordRepository();

    @Test
    void run_enricherDerivesIdentifier_recordsItAndTerminatesSucceeded() {
        var request = nlRequest();
        var run = enrichmentRun();

        run.run(request, List.of(new EuidAddingEnricher("NL")), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED));
    }

    @Test
    void runSubmission_resolvesSubmissionFamilyOnly_neverTheReviewFamily() {
        var submission = new SpySubmissionEnricher("NL");
        var review = new SpyReviewEnricher("NL");
        var run = enrichmentRunResolving(List.of(submission, review));

        run.runSubmission(nlRequest());

        assertThat(submission.invoked).isTrue();
        assertThat(review.invoked).isFalse();
    }

    @Test
    void runManual_runsBothTheSubmissionAndReviewFamilies() {
        var submission = new SpySubmissionEnricher("NL");
        var review = new SpyReviewEnricher("NL");
        var run = enrichmentRunResolving(List.of(submission, review));
        var request = nlRequest();

        run.runManual(request);

        assertThat(submission.invoked).as("MANUAL runs the Submission family").isTrue();
        assertThat(review.invoked).as("MANUAL runs the Review family").isTrue();
        assertThat(request.legalEntityIdentifiersViaJoin()).as("the submission family minted the EUID")
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
    }

    /// COMP-190 run observability: a successful run persists a SUCCEEDED [EnrichmentRunRecord] with its trigger.
    @Test
    void run_success_persistsSucceededRunRecord() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new EuidAddingEnricher("NL")), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED);
            assertThat(record.trigger).isEqualTo(EnrichmentRunRecord.TriggerKind.SUBMISSION);
            assertThat(record.failureReason).isNull();
        });
    }

    /// COMP-190 failure capture: a step throwing (e.g. the paid register poll failing) does not poison the run — it
    /// lands as a persisted FAILED record carrying the reason, so the review screen can show why register data is absent
    /// and the manual "Enrich now" trigger can recover. A throw derives nothing, so the run also terminates in a
    /// single pass.
    @Test
    void run_enricherThrows_persistsFailedRunRecordWithReason() {
        var request = nlRequest();
        var run = enrichmentRun();

        run.run(request, List.of(new ThrowingEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .noneMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            assertThat(record.trigger).isEqualTo(EnrichmentRunRecord.TriggerKind.MANUAL);
            assertThat(record.failureReason).contains("register unavailable");
        });
    }

    /// COMP-192 per-enricher isolation: with two resolved enrichers in one run, one throwing, the non-thrower's
    /// derivation still lands (the run is never lost — TDR-CORE-0008 B2 rejected), and the persisted report
    /// distinguishes the FAILED thrower from the OK sibling.
    @Test
    void run_twoEnrichersOneThrows_nonThrowerLandsAndReportRecordsBothOutcomes() {
        var thrower = new ThrowingEnricher();
        var deriving = new EuidAddingEnricher("NL");
        var run = enrichmentRun();
        var request = nlRequest();

        run.run(request, List.of(thrower, deriving), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(deriving.invoked).as("the throw must not abort the rest of the run").isTrue();
        assertThat(request.legalEntityIdentifiersViaJoin()).as("the non-thrower's derived EUID still lands")
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            var outcomes = outcomesOf(record);
            assertThat(outcomeFor(outcomes, "ThrowingEnricher").outcome()).isEqualTo(EnricherOutcome.Outcome.FAILED);
            assertThat(outcomeFor(outcomes, "EuidAddingEnricher").outcome()).isEqualTo(EnricherOutcome.Outcome.OK);
        });
    }

    /// COMP-308 ruling 8 — per-**step** failure isolation: a throwing step folds FAILED into its owning enricher's
    /// outcome but does NOT abort a sibling step in the same enricher; that sibling still derives and **writes** its own
    /// fact, and a sibling enricher still runs too.
    @Test
    void run_stepThrows_siblingStepStillWritesAndSiblingEnricherStillRuns() {
        var request = nlRequest();
        var throwThenDerive = new ThrowThenDeriveEnricher();
        var sibling = new EuidAddingEnricher("NL");
        var run = enrichmentRun();

        run.run(request, List.of(throwThenDerive, sibling), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(throwThenDerive.siblingStepWrote)
                .as("the throwing first step must not abort the second step's write").isTrue();
        assertThat(request.legalEntityIdentifiersViaJoin())
                .as("the second step's derived fact landed despite the first step throwing")
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(STAGE_A));
        assertThat(sibling.invoked).as("a sibling enricher still runs after another enricher's step threw").isTrue();
        assertThat(request.legalEntityIdentifiersViaJoin())
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            assertThat(outcomeFor(outcomesOf(record), "ThrowThenDeriveEnricher").outcome())
                    .isEqualTo(EnricherOutcome.Outcome.FAILED);
            assertThat(outcomeFor(outcomesOf(record), "EuidAddingEnricher").outcome())
                    .isEqualTo(EnricherOutcome.Outcome.OK);
        });
    }

    /// COMP-1242: the persisted FAILED outcome names the step that actually threw, not its sibling and not the
    /// assembled enricher, so the review screen can show which step broke rather than a generic enricher name.
    @Test
    void run_stepThrows_recordsTheThrowingStepsOwnName() {
        var request = nlRequest();
        var throwThenDerive = new ThrowThenDeriveEnricher();
        var run = enrichmentRun();

        run.run(request, List.of(throwThenDerive), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            var outcome = outcomeFor(outcomesOf(record), "ThrowThenDeriveEnricher");
            assertThat(outcome.failedStep()).as("names the throwing step, not the surviving sibling step")
                    .isEqualTo("ThrowingStep");
            assertThat(outcome.failedStep()).as("names the step, not the assembled enricher")
                    .isNotEqualTo("ThrowThenDeriveEnricher");
        });
    }

    /// COMP-1242: an outcome other than FAILED never carries a step name — there is no failing step to name.
    @Test
    void run_success_leavesFailedStepNull() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new EuidAddingEnricher("NL")), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> assertThat(
                outcomeFor(outcomesOf(record), "EuidAddingEnricher").failedStep()).isNull());
    }

    /// COMP-1242: `enricher_outcomes` JSON persisted before `failedStep` existed has no such key at all. It must still
    /// deserialise — the field lands null, exactly like every other pre-COMP-1242 row read back today — rather than
    /// failing the read.
    @Test
    void legacyEnricherOutcomesJson_withoutFailedStep_deserialisesWithFailedStepNull() throws JsonProcessingException {
        var legacyJson = """
                [{"enricher":"ThrowingEnricher","outcome":"FAILED","failureReason":"register unavailable"}]""";

        List<EnricherOutcome> outcomes = new ObjectMapper().readValue(legacyJson, new TypeReference<>() {
        });

        assertThat(outcomes).singleElement().satisfies(outcome -> {
            assertThat(outcome.failureReason()).isEqualTo("register unavailable");
            assertThat(outcome.failedStep()).isNull();
            assertThat(outcome.steps()).as("a row recorded without steps reads as empty").isEmpty();
        });
    }

    /// COMP-308 — per-**step** vetting: the guard is invoked once per step, and because a step writes its survivors
    /// before the next step runs, a later step vets against the earlier step's just-persisted write. A recording guard
    /// captures, at each vet, whether the first step's identifier was already present: absent at the first step's vet,
    /// present at the second's.
    @Test
    void run_laterStepVetsAgainstEarlierStepsJustPersistedWrite() {
        var recordingGuard = new RecordingGuard(STAGE_A);
        var run = new EnrichmentRun(new OnboardingEnrichments(List.of()), new OnboardingGuards(List.of(recordingGuard)),
                new NoopRequestRepository(), runRecords, new ObjectMapper(), GENEROUS_TIMEOUT);

        run.run(nlRequest(), List.of(new TwoStepEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        // In the first pass the guard vets step 1 before its write (STAGE_A absent), then vets step 2 after step 1's
        // write landed (STAGE_A present) — the per-step vetting proof. Later convergence-pass vets (both steps
        // idempotent, so no-ops) all see STAGE_A present and are not part of the claim.
        assertThat(recordingGuard.watchedPresentAtVet).as("guard vets per step: step 2 vets against step 1's write")
                .startsWith(false, true);
    }

    /// The guard view is built before each step's vet, not once per pass: when two steps of one enricher propose the
    /// same identifier, the guard vetting the second step sees the first step's write from the same pass and drops the
    /// duplicate, so the request carries the identifier once.
    @Test
    void run_secondStepProposingWhatTheFirstJustWrote_isVettedAgainstThatWrite_andWritesNoDuplicate() {
        var request = nlRequest();
        var run = enrichmentRun();

        run.run(request, List.of(new SameProposalTwiceEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .filteredOn(identifier -> identifier.identifierUri.scheme().equals(RSIN))
                .as("step 2 is vetted against step 1's write in the same pass").singleElement()
                .satisfies(identifier -> assertThat(identifier.identifierUri.value()).isEqualTo("857724694"));
    }

    /// Trust stays on the write side (TDR-CORE-0099): the guard vets a view built before its vet, and a source that
    /// turns Verified while the guard vets — after its view was built, before the step's write — still passes Verified
    /// on, because the step's [OnboardingRequestWriter] resolves the source on the live request when it writes.
    @Test
    void run_sourceVerifiedAfterTheGuardViewWasBuilt_derivationIsWrittenVerified() {
        var request = nlRequest();
        var kvk = request.legalEntityIdentifiersViaJoin().iterator().next();
        var verifyingGuard = new SourceVerifyingGuard(kvk);
        var run = new EnrichmentRun(new OnboardingEnrichments(List.of()), new OnboardingGuards(List.of(verifyingGuard)),
                new NoopRequestRepository(), runRecords, new ObjectMapper(), GENEROUS_TIMEOUT);

        run.run(request, List.of(new WriterBackedEuidEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(verifyingGuard.sourceStatusAtFirstVet).as("the guard vetted a view showing a Pending source")
                .isEqualTo(AttributeWithEvidence.Status.Pending);
        assertThat(request.legalEntityIdentifiersViaJoin())
                .filteredOn(identifier -> identifier.identifierUri.scheme().equals(EUID)).singleElement()
                .satisfies(euid -> assertThat(euid.validationStatus).as("the write inherited the live source status")
                        .isEqualTo(AttributeWithEvidence.Status.Verified));
    }

    /// COMP-192: an enricher that ran but derived nothing is NOTHING_TO_RUN — a normal recorded outcome, distinct from
    /// FAILED (a step threw) and never failure noise on the run.
    @Test
    void run_enricherDerivesNothing_reportsNothingToRunDistinctFromFailed() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new NothingToDeriveEnricher()), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED);
            assertThat(record.failureReason).isNull();
            var outcome = outcomeFor(outcomesOf(record), "NothingToDeriveEnricher");
            assertThat(outcome.outcome()).isEqualTo(EnricherOutcome.Outcome.NOTHING_TO_RUN);
            assertThat(outcome.failureReason()).isNull();
        });
    }

    /// An exception without a message (a bare NullPointerException deep in a step) must not land as the literal
    /// "SomeEnricher: null" — the recorded reason falls back to the exception class name.
    @Test
    void run_enricherThrowsWithoutMessage_fallsBackToExceptionClassName() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new MessagelessThrowingEnricher()), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            assertThat(outcomeFor(outcomesOf(record), "MessagelessThrowingEnricher").failureReason())
                    .isEqualTo("NullPointerException");
            assertThat(record.failureReason).contains("NullPointerException").doesNotContain("null");
        });
    }

    /// A normal-scoped (CDI-proxied) enricher lands in the run record under its REAL class name, never the generated
    /// `_ClientProxy` alias — the recorded name is what the admin and the run-level summary key on.
    @Test
    void run_proxiedEnricher_recordsContextualInstanceClassName() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new ClientProxyOfNothingToDerive()), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(outcomeFor(outcomesOf(record), "NothingToDeriveEnricher").outcome())
                        .isEqualTo(EnricherOutcome.Outcome.NOTHING_TO_RUN));
    }

    /// COMP-192: when multiple enrichers fail in one run, EACH keeps its own failure reason — the run-level reason no
    /// longer lets the last failure overwrite the earlier ones.
    @Test
    void run_twoEnrichersThrow_eachKeepsItsOwnFailureReason() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new ThrowingEnricher(), new OtherThrowingEnricher()),
                EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            var outcomes = outcomesOf(record);
            assertThat(outcomeFor(outcomes, "ThrowingEnricher").failureReason()).contains("register unavailable");
            assertThat(outcomeFor(outcomes, "OtherThrowingEnricher").failureReason()).contains("quota exhausted");
            assertThat(record.failureReason).as("the run-level summary keeps every failing enricher's reason")
                    .contains("register unavailable").contains("quota exhausted");
        });
    }

    /// Guard-before-write (ADR-00030 ruling 3, COMP-308 per-step): the guard runs and its blocked writes are drained
    /// **before** the step's `write`, so when `write` throws, the FAILED run record still carries the writes the guard
    /// blocked — no discrepancy vanishes with the throw.
    @Test
    void run_writeThrowsAfterBlockedWrite_conflictRecordStillCarriesTheBlockedWrite() {
        var request = nlRequest();
        request.addIdentifier(verifiedRsin("111111111"));
        var run = enrichmentRun();

        run.run(request, List.of(new BlockThenFailEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).as("a failure plus a conflict records CONFLICT")
                    .isEqualTo(EnrichmentRunRecord.Status.CONFLICT);
            assertThat(record.blockedWrites).as("the guard's blocked write survives the write failure").isNotNull()
                    .contains("857724694");
        });
    }

    /// ADR-00032 §6: a guard conflict ends the run. Step 1's verdict blocks an RSIN write while admitting an EUID; the
    /// EUID is still written, step 2 never runs, no second pass starts, and the record reads CONFLICT naming step 1.
    @Test
    void run_guardBlocksAWrite_writesTheStepsSurvivorsThenEndsTheRun() {
        var request = nlRequest();
        request.addIdentifier(verifiedRsin("111111111"));
        var enricher = new TwoStepCountingEnricher(List.of(derivedEuid(), derivedRsin("857724694")));
        var run = enrichmentRun();

        run.run(request, List.of(enricher), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(request.legalEntityIdentifiersViaJoin()).as("step 1's survivor is written")
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(EUID));
        assertThat(enricher.secondStepCalls).as("the conflict ends the run before step 2").isZero();
        assertThat(enricher.firstStepCalls).as("no second pass starts after a conflict").isEqualTo(1);
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.CONFLICT);
            assertThat(record.blockedWrites).contains("857724694");
            assertThat(record.failureReason).contains(TwoStepCountingEnricher.FIRST_STEP);
        });
    }

    /// A country or name block is reported, not a conflict: only a collision with a protected identifier ends the run.
    /// The refused LEI is proposed again on the second pass, and recorded once.
    @Test
    void run_foreignLeiBlocked_reportedOnceAndRunContinues() {
        var request = nlRequest();
        var foreignLei = new DerivedIdentifier(new IdentifierUri(new SchemeUri("urn:iso6523:0199"),
                "724500AAAAAAAAAAAA01"), new IdentifierUri(KVK, "68750110"), "LeiCheck", null,
                new ReportedSubject("DE", List.of("Acme GmbH")));
        var proposing = new TwoStepCountingEnricher(List.of(foreignLei));
        var run = enrichmentRun();

        run.run(request, List.of(proposing, new TwoStepEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(proposing.firstStepCalls).as("a second pass ran after the block").isEqualTo(2);
        assertThat(request.legalEntityIdentifiersViaJoin()).as("the later enricher still wrote")
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(STAGE_A));
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED);
            assertThat(record.blockedWrites).containsOnlyOnce("724500AAAAAAAAAAAA01").contains("FOREIGN_COUNTRY");
        });
    }

    /// A guard step that only narrows the proposed facts blocks no write, so the run carries on to step 2.
    @Test
    void run_guardOnlyNarrowsFacts_runContinues() {
        var request = nlRequest();
        var secondEuid = new DerivedIdentifier(new IdentifierUri(EUID, "NLNHR.12345678"),
                new IdentifierUri(KVK, "12345678"), NlEuidEnricher.EVIDENCE_TYPE);
        var enricher = new TwoStepCountingEnricher(List.of(derivedEuid(), secondEuid));
        var run = enrichmentRun();

        run.run(request, List.of(enricher), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .filteredOn(identifier -> identifier.identifierUri.scheme().equals(EUID))
                .as("the guard narrowed the two proposed EUIDs to the first")
                .singleElement()
                .satisfies(identifier -> assertThat(identifier.identifierUri).isEqualTo(derivedEuid().identifier()));
        assertThat(enricher.secondStepCalls).as("narrowing is no conflict").isPositive();
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED);
            assertThat(record.blockedWrites).as("narrowing blocks no write").isNull();
        });
    }

    /// Openness (ADR-00030 ruling 3, step-owned by COMP-308): an association-style step emits a custom fact kind the
    /// core has never heard of and persists it through **its own** `write` — the core wires `enrich → guard.vet →
    /// step.write` without any fact-kind registry, so the run succeeds and the custom `write` runs.
    @Test
    void run_associationCustomFactKind_persistedByItsOwnWrite_noCoreRegistry() {
        var recorded = new ArrayList<EnrichmentFact>();
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new CustomKindEnricher(recorded)), EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(recorded).as("the association's own write persisted its custom fact").hasSize(1);
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED));
    }

    @Test
    void runSubmission_noSubmissionEnricherSupportsCountry_isNoopButStillRecordsRun() {
        var review = new SpyReviewEnricher("NL");
        var run = enrichmentRunResolving(List.of(review));

        run.runSubmission(nlRequest());

        assertThat(review.invoked).isFalse();
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED));
    }

    /// Fixpoint termination (ADR-00030 ruling 4): a cascading step can only derive its stage-B fact once its stage-A
    /// fact was recorded by the previous pass, so the loop must re-run — deriving A (pass 1), then B (pass 2) — and stop
    /// on the pass that derives nothing new (pass 3). Termination is bounded by facts, not by any evaluation: the run
    /// has no Evaluator to consult.
    @Test
    void run_fixpoint_repeatsPassesUntilNoNewFacts_thenTerminates() {
        var cascading = new CascadingEnricher();
        var request = nlRequest();
        var run = enrichmentRun();

        run.run(request, List.of(cascading), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(request.legalEntityIdentifiersViaJoin()).extracting(identifier -> identifier.identifierUri.scheme())
                .contains(STAGE_A,
                        STAGE_B);
        assertThat(cascading.passes).as("two producing passes then one no-new-facts pass that stops the loop")
                .isEqualTo(3);
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED));
    }

    /// A bounded call handed a timeout it cannot meet returns a no-change timed-out result (ADR-00030 ruling 4): no
    /// facts land, the run is SUCCEEDED (not FAILED), the outcome is TIMED_OUT (distinct from NOTHING_TO_RUN), and —
    /// since it produced nothing — the loop terminates in one pass. A persistent timeout never stalls termination.
    @Test
    void run_boundedCallTimesOut_recordsTimedOutNoChange_andTerminates() {
        var slow = new BoundedWaitEnricher(Duration.ofSeconds(10));
        var request = nlRequest();
        var run = enrichmentRun(TIGHT_TIMEOUT);

        run.run(request, List.of(slow), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .noneMatch(identifier -> identifier.identifierUri.scheme().equals(RSIN));
        assertThat(slow.invocations).as("no other step progressed, so the timed-out step runs exactly once")
                .isEqualTo(1);
        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED);
            assertThat(outcomeFor(outcomesOf(record), "BoundedWaitEnricher").outcome())
                    .isEqualTo(EnricherOutcome.Outcome.TIMED_OUT);
        });
    }

    /// The timeout is a per-call budget the step honors (ADR-00030 ruling 4): handed a generous timeout the same
    /// bounded step completes and its fact lands, proving the parameter reaches the step's call path.
    @Test
    void run_boundedCall_withGenerousTimeout_completesAndRecords() {
        var slow = new BoundedWaitEnricher(Duration.ofSeconds(10));
        var request = nlRequest();
        var run = enrichmentRun(GENEROUS_TIMEOUT);

        run.run(request, List.of(slow), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(request.legalEntityIdentifiersViaJoin())
                .anyMatch(identifier -> identifier.identifierUri.scheme().equals(RSIN));
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(outcomeFor(outcomesOf(record), "BoundedWaitEnricher").outcome())
                        .isEqualTo(EnricherOutcome.Outcome.OK));
    }

    /// A timed-out call does not block termination but IS retried on the next pass while another step still makes
    /// progress (ADR-00030 ruling 4): the progressing step forces a second pass, so the timed-out step runs twice, and
    /// once the progressing step converges the loop stops.
    @Test
    void run_persistentTimeout_isRetriedWhileAnotherEnricherProgresses() {
        var slow = new BoundedWaitEnricher(Duration.ofSeconds(10));
        var cascading = new CascadingEnricher();
        var run = enrichmentRun(TIGHT_TIMEOUT);

        run.run(nlRequest(), List.of(slow, cascading), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(slow.invocations).as("retried on each pass the cascading step forced, never blocking it")
                .isEqualTo(cascading.passes);
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(outcomeFor(outcomesOf(record), "BoundedWaitEnricher").outcome())
                        .isEqualTo(EnricherOutcome.Outcome.TIMED_OUT));
    }

    /// Input-level idempotence composes with the fixpoint (ADR-00030 ruling 4): once the external step's output for an
    /// input is persisted, [EnrichmentView#hasOutputFrom] suppresses the redundant call on the next pass, so the
    /// external client is invoked exactly once across the whole run — the persisted facts are the ledger, no
    /// separate cache.
    @Test
    void run_idempotentExternalStep_callsClientOncePerInput_acrossTheFixpoint() {
        var input = new IdentifierUri(KVK, "68750110");
        var external = new LedgeredExternalEnricher(input);
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(external), EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(external.clientCalls).as("the already-present output suppresses the second call").isEqualTo(1);
        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.SUCCEEDED));
    }

    /// Each step lands in the record under its own name with its own outcome and reason, so a reader can tell which
    /// step of an enricher failed and which one succeeded.
    @Test
    void run_stepThrows_recordsEveryStepsOwnOutcome() {
        var run = enrichmentRun();

        run.run(nlRequest(), List.of(new ThrowThenDeriveEnricher()), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(outcomeFor(outcomesOf(record), "ThrowThenDeriveEnricher").steps())
                        .containsExactly(
                                new StepOutcome("ThrowingStep", EnricherOutcome.Outcome.FAILED, "first step down"),
                                new StepOutcome("SecondStep", EnricherOutcome.Outcome.OK, null)));
    }

    /// A step that timed out on every pass is recorded TIMED_OUT under its own name.
    @Test
    void run_boundedCallTimesOut_recordsTheTimedOutStepByName() {
        var run = enrichmentRun(TIGHT_TIMEOUT);

        run.run(nlRequest(), List.of(new BoundedWaitEnricher(Duration.ofSeconds(10))),
                EnrichmentRunRecord.TriggerKind.REVIEW);

        assertThat(runRecords.persisted).singleElement()
                .satisfies(record -> assertThat(outcomeFor(outcomesOf(record), "BoundedWaitEnricher").steps())
                        .containsExactly(new StepOutcome("BoundedWaitStep", EnricherOutcome.Outcome.TIMED_OUT, null)));
    }

    private List<EnricherOutcome> outcomesOf(EnrichmentRunRecord record) {
        assertThat(record.enricherOutcomes).as("every run records its per-enricher outcomes").isNotNull();
        try {
            return new ObjectMapper().readValue(record.enricherOutcomes, new TypeReference<>() {
            });
        } catch (JsonProcessingException unreadable) {
            throw new AssertionError("Unreadable enricher_outcomes JSON: " + record.enricherOutcomes, unreadable);
        }
    }

    private static EnricherOutcome outcomeFor(List<EnricherOutcome> outcomes, String enricher) {
        return outcomes.stream().filter(outcome -> outcome.enricher().equals(enricher)).findFirst()
                .orElseThrow(() -> new AssertionError("No outcome recorded for " + enricher + " in " + outcomes));
    }

    /// The view a step reads is rebuilt after a write, so a step sees in pass 2 the identifier it derived in pass 1 and
    /// does not propose it again: the derivation happens and is written once.
    @Test
    void run_stepSeesItsPassOneDerivationThroughTheNextPassView_derivesAndWritesItOnce() {
        var request = nlRequest();
        var enricher = new DeriveOnceEnricher();

        enrichmentRun().run(request, List.of(enricher), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(enricher.proposals).as("the derivation is proposed in pass 1 only").isEqualTo(1);
        assertThat(request.legalEntityIdentifiersViaJoin())
                .filteredOn(identifier -> identifier.identifierUri.scheme().equals(STAGE_A)).as("written once")
                .hasSize(1);
    }

    /// A step reads what an earlier step wrote in the same pass: the view is rebuilt after every write, so a dependency
    /// between sibling steps (the submit family's VAT feeding the review family's VIES step) costs no extra pass.
    @Test
    void run_laterStepSeesAnEarlierSiblingsWriteInTheSamePass() {
        var observer = new ObservingStep(STAGE_A);
        var enricher = new StepsEnricher(List.of(new WritingStep(STAGE_A, "A"), observer));

        enrichmentRun().run(nlRequest(), List.of(enricher), EnrichmentRunRecord.TriggerKind.MANUAL);

        assertThat(observer.sawScheme).as("the observer's pass-1 view already carries the sibling's write")
                .first().isEqualTo(true);
    }

    /// A view that cannot be built fails the step that needed it, as a read inside the step used to: the siblings still
    /// run and the run record is still persisted, rather than the exception escaping the run.
    @Test
    void run_viewCannotBeBuilt_failsTheStepAndStillPersistsTheRunRecord() {
        var request = nlRequest();
        request.addIdentifier(new LegalEntityIdentifier() {
            @Override
            public Set<String> liveAttestationTypes() {
                throw new IllegalStateException("evidence unreadable");
            }
        });

        enrichmentRun().run(request, List.of(new StepsEnricher(List.of(new WritingStep(STAGE_A, "A")))),
                EnrichmentRunRecord.TriggerKind.SUBMISSION);

        assertThat(runRecords.persisted).singleElement().satisfies(record -> {
            assertThat(record.status).isEqualTo(EnrichmentRunRecord.Status.FAILED);
            assertThat(record.failureReason).contains("evidence unreadable");
        });
    }

    private EnrichmentRun enrichmentRun() {
        return enrichmentRunResolving(List.of(), GENEROUS_TIMEOUT);
    }

    private EnrichmentRun enrichmentRun(Duration stepTimeout) {
        return enrichmentRunResolving(List.of(), stepTimeout);
    }

    private EnrichmentRun enrichmentRunResolving(List<OnboardingEnricher> enrichers) {
        return enrichmentRunResolving(enrichers, GENEROUS_TIMEOUT);
    }

    private EnrichmentRun enrichmentRunResolving(List<OnboardingEnricher> enrichers, Duration stepTimeout) {
        var guards = new OnboardingGuards(List.of(new DefaultOnboardingGuard(new SameCountryGuardStep(),
                new NameMatchGuardStep(), new OneDerivedValuePerSchemeGuardStep(),
                new VerifiedIdentifierWriteGuardStep())));
        return new EnrichmentRun(new OnboardingEnrichments(enrichers), guards, new NoopRequestRepository(), runRecords,
                new ObjectMapper(), stepTimeout);
    }

    private static OnboardingRequest nlRequest() {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KVK, "68750110");
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);
        return request;
    }

    private static LegalEntityIdentifier verifiedRsin(String value) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(RSIN, value);
        identifier.validationStatus = AttributeWithEvidence.Status.Verified;
        return identifier;
    }

    /// Attaches the derived identifiers among `survivors` straight onto the request — the minimal stand-in for the
    /// core-owned new-fact writer, enough for these loop tests to observe that a step's `write` persisted its own facts.
    private static void attachDerived(List<DerivedIdentifier> survivors, OnboardingRequest request) {
        for (var derived : survivors) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = derived.identifier();
            identifier.validationStatus = AttributeWithEvidence.Status.Pending;
            request.addIdentifier(identifier);
        }
    }

    private static DerivedIdentifier derivedRsin(String value) {
        return new DerivedIdentifier(new IdentifierUri(RSIN, value), new IdentifierUri(KVK, "68750110"),
                EvidenceTypes.REGISTER_EXTRACT);
    }

    private static DerivedIdentifier derivedEuid() {
        return new DerivedIdentifier(new IdentifierUri(EUID, "NLNHR.68750110"), new IdentifierUri(KVK, "68750110"),
                NlEuidEnricher.EVIDENCE_TYPE);
    }

    /// A single-step enricher whose step derives one EUID under a new scheme, recording whether it was invoked. Passed
    /// directly to [EnrichmentRun#run] in list-based tests, so it needs no trigger family of its own.
    private static class EuidAddingEnricher implements OnboardingEnricher {

        private final String country;
        boolean invoked;

        private EuidAddingEnricher(String country) {
            this.country = country;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return country.equals(intakeCountry);
        }

        @Override
        public String getName() {
            return "EuidAddingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EuidStep());
        }

        private final class EuidStep implements EnrichmentStep<DerivedIdentifier> {

            @Override
            public String getName() {
                return "EuidStep";
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                invoked = true;
                return new EnrichmentResult<>(List.of(derivedEuid()));
            }

            @Override
            public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                attachDerived(survivors, request);
            }
        }
    }

    /// A [SubmissionEnricher] spy that mints the EUID — used to prove submit resolves the Submission family.
    private static final class SpySubmissionEnricher extends EuidAddingEnricher implements SubmissionEnricher {

        private SpySubmissionEnricher(String country) {
            super(country);
        }

        @Override
        public String getName() {
            return "SpySubmissionEnricher";
        }
    }

    /// A [ReviewEnricher] spy whose single step records invocation but derives nothing — used to prove review-start
    /// resolves the Review family and submit never does. Its step keeps the interface default `write` (a no-op): it
    /// persists nothing.
    private static final class SpyReviewEnricher implements ReviewEnricher {

        private final String country;
        boolean invoked;

        private SpyReviewEnricher(String country) {
            this.country = country;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return country.equals(intakeCountry);
        }

        @Override
        public String getName() {
            return "SpyReviewEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new SpyStep());
        }

        private final class SpyStep implements EnrichmentStep<EnrichmentFact> {

            @Override
            public String getName() {
                return "SpyStep";
            }

            @Override
            public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
                invoked = true;
                return EnrichmentResult.empty();
            }
        }
    }

    /// A single-step enricher whose step always throws — the register-poll-down case.
    private static final class ThrowingEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "ThrowingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new ThrowingStep("register unavailable"));
        }
    }

    /// A second throwing enricher with a distinct reason, to prove per-enricher reasons never overwrite each
    /// other (COMP-192).
    private static final class OtherThrowingEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "OtherThrowingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new ThrowingStep("quota exhausted"));
        }
    }

    /// A step whose `enrich` throws an [IllegalStateException] with a fixed reason.
    private record ThrowingStep(String reason) implements EnrichmentStep<EnrichmentFact> {

        @Override
        public String getName() {
            return "ThrowingStep";
        }

        @Override
        public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
            throw new IllegalStateException(reason);
        }
    }

    /// A two-step enricher whose FIRST step throws and whose SECOND step derives and writes a STAGE_A identifier — the
    /// per-step failure-isolation probe (COMP-308 ruling 8): the throw must not abort the sibling step's write.
    private static final class ThrowThenDeriveEnricher implements OnboardingEnricher {

        boolean siblingStepWrote;

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "ThrowThenDeriveEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new ThrowingStep("first step down"), new SecondStep());
        }

        private final class SecondStep implements EnrichmentStep<DerivedIdentifier> {

            @Override
            public String getName() {
                return "SecondStep";
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                return new EnrichmentResult<>(List.of(new DerivedIdentifier(new IdentifierUri(STAGE_A, "A"),
                        new IdentifierUri(KVK, "68750110"), NlEuidEnricher.EVIDENCE_TYPE)));
            }

            @Override
            public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                if (!survivors.isEmpty()) {
                    siblingStepWrote = true;
                }
                attachDerived(survivors, request);
            }
        }
    }

    /// A two-step enricher: the first step derives and writes a STAGE_A identifier, the second derives a STAGE_B
    /// identifier. The per-step-vetting probe (COMP-308) pairs it with [RecordingGuard] to prove the second step's vet
    /// observes the first step's just-persisted write.
    private static final class TwoStepEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "TwoStepEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new WritingStep(STAGE_A, "A"), new WritingStep(STAGE_B, "B"));
        }
    }

    /// An enricher running the given steps in order.
    private record StepsEnricher(List<EnrichmentStep<?>> steps) implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "StepsEnricher";
        }
    }

    /// A step that derives nothing and records, on each call, whether its view carried an identifier under `scheme`.
    private static final class ObservingStep implements EnrichmentStep<DerivedIdentifier> {

        private final SchemeUri scheme;
        final List<Boolean> sawScheme = new ArrayList<>();

        private ObservingStep(SchemeUri scheme) {
            this.scheme = scheme;
        }

        @Override
        public String getName() {
            return "ObservingStep";
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            sawScheme.add(!request.identifiersUnder(scheme).isEmpty());
            return EnrichmentResult.empty();
        }
    }

    /// A step that derives one identifier under `scheme` and writes it back through [#attachDerived], **idempotent** on
    /// its own output: once its scheme is present it derives nothing, so the fixpoint converges after the
    /// producing pass.
    private record WritingStep(SchemeUri scheme, String value) implements EnrichmentStep<DerivedIdentifier> {

        @Override
        public String getName() {
            return "WritingStep-" + scheme.value();
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            if (!request.identifiersUnder(scheme).isEmpty()) {
                return EnrichmentResult.empty();
            }
            return new EnrichmentResult<>(List.of(new DerivedIdentifier(new IdentifierUri(scheme, value),
                    new IdentifierUri(KVK, "68750110"), NlEuidEnricher.EVIDENCE_TYPE)));
        }

        @Override
        public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
            attachDerived(survivors, request);
        }
    }

    /// A two-step enricher whose steps both propose the same RSIN on every pass and write their survivors through
    /// [#attachDerived], which adds an identifier for every survivor. Only the guard keeps the second step from writing
    /// the value again.
    private static final class SameProposalTwiceEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "SameProposalTwiceEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new ProposingRsinStep("FirstRsinStep"), new ProposingRsinStep("SecondRsinStep"));
        }
    }

    /// A step proposing the RSIN `857724694` whatever the request already carries.
    private record ProposingRsinStep(String name) implements EnrichmentStep<DerivedIdentifier> {

        @Override
        public String getName() {
            return name;
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            return new EnrichmentResult<>(List.of(derivedRsin("857724694")));
        }

        @Override
        public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
            attachDerived(survivors, request);
        }
    }

    /// A guard that allows every fact and records, at each `vet`, whether the `watched` scheme was already present on
    /// the request — proving per-step vetting sees earlier steps' writes.
    private static final class RecordingGuard implements ReportingGuardEvaluator {

        private final SchemeUri watched;
        private final List<Boolean> watchedPresentAtVet = new ArrayList<>();

        private RecordingGuard(SchemeUri watched) {
            this.watched = watched;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public <F extends EnrichmentFact> GuardVerdict<F> vetReporting(GuardView request, List<F> proposed) {
            watchedPresentAtVet.add(
                    request.identifiers().stream().anyMatch(id -> id.identifierUri().scheme().equals(watched)));
            return GuardVerdict.allowing(proposed);
        }
    }

    /// A guard that allows every fact and, while it vets, verifies the request's `source` identifier — a verification
    /// landing after the guard view was built and before the step's write. It records the source status its first
    /// view showed.
    private static final class SourceVerifyingGuard implements ReportingGuardEvaluator {

        private final LegalEntityIdentifier source;
        private AttributeWithEvidence.@Nullable Status sourceStatusAtFirstVet;

        private SourceVerifyingGuard(LegalEntityIdentifier source) {
            this.source = source;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public <F extends EnrichmentFact> GuardVerdict<F> vetReporting(GuardView request, List<F> proposed) {
            if (sourceStatusAtFirstVet == null) {
                sourceStatusAtFirstVet = request.identifiers().stream()
                        .filter(identifier -> identifier.identifierUri().equals(source.identifierUri)).findFirst()
                        .orElseThrow().validationStatus();
            }
            source.validationStatus = AttributeWithEvidence.Status.Verified;
            return GuardVerdict.allowing(proposed);
        }
    }

    /// A single-step enricher whose step derives the EUID until it is present and writes it through the real
    /// [OnboardingRequestWriter], so the derived identifier's status is the one the writer inherits from its source.
    private static final class WriterBackedEuidEnricher implements OnboardingEnricher {

        private final OnboardingRequestWriter writer = new OnboardingRequestWriter(inert(EvidenceService.class),
                inert(LegalEntityIdentifiers.class), inert(AttestationTypeResolver.class));

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "WriterBackedEuidEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EnrichmentStep<DerivedIdentifier>() {

                @Override
                public String getName() {
                    return "WriterBackedEuidStep";
                }

                @Override
                public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                    var euidWritten = !request.identifiersUnder(EUID).isEmpty();
                    return euidWritten ? EnrichmentResult.empty() : new EnrichmentResult<>(List.of(derivedEuid()));
                }

                @Override
                public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                    survivors.forEach(derived -> writer.writeIdentifier(request, derived.identifier(), derived.source(),
                            derived.evidenceType(), derived.note()));
                }
            });
        }
    }

    /// A stand-in for one of the writer's collaborators that persists nothing: a set-returning call answers empty, an
    /// Evidence-returning call a fresh Evidence, a void call nothing, and anything else is unsupported.
    @SuppressWarnings("unchecked")
    private static <T> T inert(Class<T> seam) {
        return (T) Proxy.newProxyInstance(seam.getClassLoader(), new Class<?>[] { seam }, (proxy, method, args) -> {
            var returns = method.getReturnType();
            if (returns == void.class) {
                return null;
            }
            if (returns == Set.class) {
                return Set.of();
            }
            if (returns == Evidence.class) {
                return new Evidence();
            }
            throw new UnsupportedOperationException(method.getName());
        });
    }

    /// Simulates the Arc client proxy of a normal-scoped [NothingToDeriveEnricher]: implements [ClientProxy] the way
    /// generated proxies do, delegating every call to the contextual instance.
    private static final class ClientProxyOfNothingToDerive implements OnboardingEnricher, ClientProxy {

        private final NothingToDeriveEnricher target = new NothingToDeriveEnricher();

        @Override
        public Object arc_contextualInstance() {
            return target;
        }

        @Override
        public InjectableBean<?> arc_bean() {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean supports(String intakeCountry) {
            return target.supports(intakeCountry);
        }

        @Override
        public String getName() {
            return target.getName();
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return target.steps();
        }
    }

    /// A single-step enricher whose step throws an exception carrying no message — the bare-NullPointerException case.
    private static final class MessagelessThrowingEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "MessagelessThrowingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EnrichmentStep<EnrichmentFact>() {

                @Override
                public String getName() {
                    return "MessagelessThrowingStep";
                }

                @Override
                public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
                    throw new NullPointerException();
                }
            });
        }
    }

    /// An enricher whose step runs fine but derives nothing — the NOTHING_TO_RUN case (COMP-192), e.g. a register
    /// lookup that legitimately found no record.
    private static final class NothingToDeriveEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "NothingToDeriveEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EnrichmentStep<EnrichmentFact>() {

                @Override
                public String getName() {
                    return "NothingToDeriveStep";
                }

                @Override
                public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
                    return EnrichmentResult.empty();
                }
            });
        }
    }

    /// A step that derives an RSIN colliding with the request's Verified RSIN (a blocked write) and whose `write`
    /// throws — the write-fails-after-a-blocked-write case. The guard blocks the RSIN and the run drains that blocked
    /// write before the throwing `write` runs, so the blocked write still reaches the FAILED run record.
    private static final class BlockThenFailEnricher implements OnboardingEnricher {

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "BlockThenFailEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EnrichmentStep<EnrichmentFact>() {

                @Override
                public String getName() {
                    return "BlockThenFailStep";
                }

                @Override
                public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
                    return new EnrichmentResult<>(List.of(new DerivedIdentifier(new IdentifierUri(RSIN, "857724694"),
                            new IdentifierUri(KVK, "68750110"), EvidenceTypes.REGISTER_EXTRACT)));
                }

                @Override
                public void write(List<EnrichmentFact> survivors, OnboardingRequest request) {
                    throw new IllegalStateException("write failed");
                }
            });
        }
    }

    /// A two-step enricher counting each step's calls. The first step proposes `firstStepFacts` until the EUID among
    /// them is written; the second derives nothing.
    private static final class TwoStepCountingEnricher implements OnboardingEnricher {

        static final String FIRST_STEP = "ProposingStep";

        private final List<DerivedIdentifier> firstStepFacts;
        int firstStepCalls;
        int secondStepCalls;

        private TwoStepCountingEnricher(List<DerivedIdentifier> firstStepFacts) {
            this.firstStepFacts = firstStepFacts;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "TwoStepCountingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new EnrichmentStep<DerivedIdentifier>() {

                @Override
                public String getName() {
                    return FIRST_STEP;
                }

                @Override
                public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                    firstStepCalls++;
                    var euidWritten = !request.identifiersUnder(EUID).isEmpty();
                    return euidWritten ? EnrichmentResult.empty() : new EnrichmentResult<>(firstStepFacts);
                }

                @Override
                public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                    attachDerived(survivors, request);
                }
            }, new EnrichmentStep<DerivedIdentifier>() {

                @Override
                public String getName() {
                    return "CountingStep";
                }

                @Override
                public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                    secondStepCalls++;
                    return EnrichmentResult.empty();
                }
            });
        }
    }

    /// An association-style enricher whose step emits a fact kind the core does not know, whose own `write` captures
    /// what it persisted. Proves openness: the core wires the triple with no fact-kind registry.
    private static final class CustomKindEnricher implements OnboardingEnricher {

        private final List<EnrichmentFact> recorded;

        private CustomKindEnricher(List<EnrichmentFact> recorded) {
            this.recorded = recorded;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "CustomKindEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new CustomStep());
        }

        private final class CustomStep implements EnrichmentStep<CustomFact> {

            @Override
            public String getName() {
                return "CustomStep";
            }

            @Override
            public EnrichmentResult<CustomFact> enrich(EnrichmentView request) {
                // Idempotent against its own captured ledger: once its custom fact is persisted it emits nothing more,
                // so the fixpoint converges (an append-only kind carries no guard dedup — the step must not re-emit).
                if (!recorded.isEmpty()) {
                    return EnrichmentResult.empty();
                }
                return new EnrichmentResult<>(List.of(new CustomFact()));
            }

            @Override
            public void write(List<CustomFact> survivors, OnboardingRequest request) {
                recorded.addAll(survivors);
            }
        }
    }

    /// A fact kind the ASR core has never heard of — an association's own kind.
    private record CustomFact() implements EnrichmentFact {
    }

    /// A staged enricher whose step models a cross-pass dependency: it derives its stage-B identifier only once its
    /// stage-A identifier is already present, so the fixpoint must run three passes — derive A, derive B, derive nothing
    /// — and counts the passes to prove the loop repeats and then stops on no-new-facts. Its step's `write` attaches the
    /// derived identifier so the next pass sees it.
    private static final class CascadingEnricher implements OnboardingEnricher {

        int passes;

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "CascadingEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new CascadingStep());
        }

        private final class CascadingStep implements EnrichmentStep<DerivedIdentifier> {

            @Override
            public String getName() {
                return "CascadingStep";
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                passes++;
                var source = new IdentifierUri(KVK, "68750110");
                boolean hasA = !request.identifiersUnder(STAGE_A).isEmpty();
                boolean hasB = !request.identifiersUnder(STAGE_B).isEmpty();
                if (!hasA) {
                    return derived(new IdentifierUri(STAGE_A, "A"), source);
                }
                if (!hasB) {
                    return derived(new IdentifierUri(STAGE_B, "B"), source);
                }
                return EnrichmentResult.empty();
            }

            @Override
            public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                attachDerived(survivors, request);
            }

            private static EnrichmentResult<DerivedIdentifier> derived(IdentifierUri identifier, IdentifierUri source) {
                return new EnrichmentResult<>(
                        List.of(new DerivedIdentifier(identifier, source, NlEuidEnricher.EVIDENCE_TYPE)));
            }
        }
    }

    /// An enricher whose step bounds a (simulated) asynchronous wait on the per-call timeout (ADR-00030 ruling 4):
    /// handed a timeout shorter than the work it needs it returns [EnrichmentResult#timedOut()] — a no-change result —
    /// otherwise it derives one RSIN. Counts its invocations so the fixpoint's retry behavior is observable. It touches
    /// no lazy state, so honoring the timeout stays a pure decision on the argument.
    private static final class BoundedWaitEnricher implements OnboardingEnricher {

        private final Duration workNeeds;
        int invocations;

        private BoundedWaitEnricher(Duration workNeeds) {
            this.workNeeds = workNeeds;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "BoundedWaitEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new BoundedWaitStep());
        }

        private final class BoundedWaitStep implements EnrichmentStep<DerivedIdentifier> {

            @Override
            public String getName() {
                return "BoundedWaitStep";
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                throw new UnsupportedOperationException("the loop must call the bounded overload");
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request, Duration timeout) {
                invocations++;
                if (timeout.compareTo(workNeeds) < 0) {
                    return EnrichmentResult.timedOut();
                }
                var rsin = new IdentifierUri(RSIN, "857724694");
                return new EnrichmentResult<>(List.of(new DerivedIdentifier(rsin, new IdentifierUri(KVK, "68750110"),
                        EvidenceTypes.REGISTER_EXTRACT)));
            }

            @Override
            public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                attachDerived(survivors, request);
            }
        }
    }

    /// An external-style enricher whose step's input-level idempotence is driven by the persisted facts
    /// ([EnrichmentView#hasOutputFrom]): it "calls its client" (counted) only when its RegisterExtract output for its
    /// input is not yet present, and its `write` appends that Automatic Evidence onto the input identifier — so the
    /// second fixpoint pass finds the output present and skips the call. Mirrors the register steps' shape.
    private static final class LedgeredExternalEnricher implements OnboardingEnricher {

        private final IdentifierUri input;
        int clientCalls;

        private LedgeredExternalEnricher(IdentifierUri input) {
            this.input = input;
        }

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "LedgeredExternalEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new LedgeredStep());
        }

        private final class LedgeredStep implements EnrichmentStep<RegisterFacts> {

            @Override
            public String getName() {
                return "LedgeredStep";
            }

            @Override
            public EnrichmentResult<RegisterFacts> enrich(EnrichmentView request) {
                if (request.hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, input)) {
                    return EnrichmentResult.empty();
                }
                clientCalls++;
                return new EnrichmentResult<>(List.of(new RegisterFacts(input, "Ledger BV", null, null)));
            }

            /// Attaches the Automatic RegisterExtract Evidence onto the input identifier directly, so
            /// [EnrichmentView#hasOutputFrom] can read it back next pass.
            @Override
            public void write(List<RegisterFacts> survivors, OnboardingRequest request) {
                if (survivors.isEmpty()) {
                    return;
                }
                request.legalEntityIdentifiersViaJoin().stream()
                        .filter(identifier -> identifier.identifierUri.equals(input)).findFirst()
                        .ifPresent(identifier -> {
                            var evidence = new Evidence();
                            evidence.type = EvidenceTypes.REGISTER_EXTRACT;
                            evidence.source = Evidence.Source.Automatic;
                            evidence.validationStatus = Evidence.Status.Approved;
                            identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT));
                        });
            }
        }
    }

    /// A mint step that consults [EnrichmentView#hasDerivedIdentifierUnder] before deriving, and whose `write` attests
    /// its output derived, so the next pass's view reports it. Counts the passes in which it proposed the derivation.
    private static final class DeriveOnceEnricher implements OnboardingEnricher {

        int proposals;

        @Override
        public boolean supports(String intakeCountry) {
            return true;
        }

        @Override
        public String getName() {
            return "DeriveOnceEnricher";
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of(new DeriveOnceStep());
        }

        private final class DeriveOnceStep implements EnrichmentStep<DerivedIdentifier> {

            @Override
            public String getName() {
                return "DeriveOnceStep";
            }

            @Override
            public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
                if (request.hasDerivedIdentifierUnder(STAGE_A)) {
                    return EnrichmentResult.empty();
                }
                proposals++;
                return new EnrichmentResult<>(List.of(new DerivedIdentifier(new IdentifierUri(STAGE_A, "derived"),
                        new IdentifierUri(KVK, "68750110"), "StageDerivation")));
            }

            @Override
            public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
                for (var derived : survivors) {
                    var identifier = new LegalEntityIdentifier();
                    identifier.identifierUri = derived.identifier();
                    identifier.validationStatus = AttributeWithEvidence.Status.Pending;
                    var evidence = new Evidence();
                    evidence.type = derived.evidenceType();
                    evidence.source = Evidence.Source.Automatic;
                    evidence.validationStatus = Evidence.Status.Approved;
                    identifier.addEvidence(evidence, Set.of(AttestationType.DERIVED));
                    request.addIdentifier(identifier);
                }
            }
        }
    }

    private static final class NoopRequestRepository extends OnboardingRequestRepository {
    }

    private static final class RecordingRunRecordRepository extends EnrichmentRunRecordRepository {

        private final List<EnrichmentRunRecord> persisted = new ArrayList<>();

        @Override
        public void persist(EnrichmentRunRecord record) {
            persisted.add(record);
        }
    }
}
