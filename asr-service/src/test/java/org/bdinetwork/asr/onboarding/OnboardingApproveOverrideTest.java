package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.attribute.entity.RegisterExtract;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.IllegalTransitionException;
import org.bdinetwork.asr.onboarding.exceptions.InvalidOverrideException;
import org.bdinetwork.asr.onboarding.internal.AuditingOnboardingRequestListener;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingDecisionAttributeRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The override-aware approve verb (ADR-00024, COMP-176), judged live against the freshly computed Evaluation inside
/// the approve transaction, with the reason + applied overrides written only to the audit record. Uses the real
/// evaluator beans via CDI and sources severities from the Default floor:
/// - `register.manual-judgement` is not-good at `acceptObs=BLOCKS` (overridable);
/// - `identifier.available` is `acceptObs=BLOCKS_TECHNICAL` (never overridable), failing when the identifier is held by
///   an active participant;
/// - `identifier.present` is `submitObs=BLOCKS`, satisfied here.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveOverrideTest {

    private static final String REGISTER_MANUAL_JUDGEMENT = "register.manual-judgement";

    private static final String IDENTIFIER_AVAILABLE = "identifier.available";

    private static final String IDENTIFIER_PRESENT = "identifier.present";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    ParticipantRepository participantRepository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceRepository evidenceRepository;

    @Inject
    OnboardingDecisionAttributeRepository decisionAttributeRepository;

    @Inject
    RegisterExtractRepository registerExtractRepository;

    @Inject
    AttestationTypeResolver attestationTypes;

    @Inject
    ObjectMapper objectMapper;

    private final Actor admin = new Actor(UUID.randomUUID());

    /// (a) Overriding the only overridable block (`register.manual-judgement`, AWAITING_JUDGEMENT at acceptObs=BLOCKS)
    /// lets a Default-Evaluator request move UnderReview -> Approved.
    @Test
    void approve_overridesOverridableBlock_movesToApproved() {
        var requestId = seed("77145678", "ZZ", AttributeWithEvidence.Status.Verified);

        transitions.approve(requestId, admin,
                new ApproveOnboardingReq("trusted register", List.of(override(REGISTER_MANUAL_JUDGEMENT, "vetted"))));

        assertThat(reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// `register.manual-judgement` no longer sits unconditionally in the approve-time waiver list: once an admin has
    /// recorded an approved judgement, the check itself reports SATISFIED, so a clean approve with empty overrides
    /// succeeds without exercising the override mechanism at all.
    @Test
    void approve_withApprovedJudgementRecorded_movesToApprovedWithNoOverride() {
        var requestId = seed("77845678", "ZZ", AttributeWithEvidence.Status.Verified);
        recordApprovedJudgement(requestId, REGISTER_MANUAL_JUDGEMENT);

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// Negative control: without a recorded judgement, the same clean approve still fails, naming
    /// `register.manual-judgement` — proving the previous test's green comes from the judgement, not from a rule change
    /// that dropped the block entirely.
    @Test
    void approve_withoutAJudgementRecorded_stillBlockedNamingTheCheck() {
        var requestId = seed("77945678", "ZZ", AttributeWithEvidence.Status.Verified);

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class,
                        e -> assertThat(e.violations()).extracting(ViolationError::field)
                                .contains(REGISTER_MANUAL_JUDGEMENT));

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// (b) Overriding an `acceptObs=BLOCKS_TECHNICAL` check (identifier held by an active participant) does not make
    /// approve succeed — a technical block is never overridable, so approve is still refused and the request
    /// stays UnderReview.
    @Test
    void approve_overrideOfHardBlock_stillApprovalBlocked() {
        var requestId = seed("77245678", "ZZ", AttributeWithEvidence.Status.Verified);
        seedActiveParticipant("77245678");

        assertThatThrownBy(() -> transitions.approve(requestId, admin,
                new ApproveOnboardingReq("please",
                        List.of(override(IDENTIFIER_AVAILABLE, "trust me"),
                                override(REGISTER_MANUAL_JUDGEMENT, "vetted")))))
                .isInstanceOfSatisfying(ApprovalBlockedException.class,
                        // The refusal names the blocker that survived, and drops the one the override cleared
                        // (COMP-388).
                        e -> assertThat(e.violations()).extracting(ViolationError::field)
                                .contains(IDENTIFIER_AVAILABLE).doesNotContain(REGISTER_MANUAL_JUDGEMENT));

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// (c) An override naming a check absent from the live Evaluation refuses the approve; the transition does
    /// not occur.
    @Test
    void approve_overrideOfUnknownCheck_refusedNoTransition() {
        var requestId = seed("77345678", "ZZ", AttributeWithEvidence.Status.Verified);

        assertThatThrownBy(() -> transitions.approve(requestId, admin,
                new ApproveOnboardingReq("x", List.of(override("does.not.exist", "why")))))
                .isInstanceOf(InvalidOverrideException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// (d) An override naming a present but good (SATISFIED) check refuses the approve; the transition does not occur.
    @Test
    void approve_overrideOfGoodCheck_refusedNoTransition() {
        var requestId = seed("77445678", "ZZ", AttributeWithEvidence.Status.Verified);

        assertThatThrownBy(() -> transitions.approve(requestId, admin,
                new ApproveOnboardingReq("x", List.of(override(IDENTIFIER_PRESENT, "already fine")))))
                .isInstanceOf(InvalidOverrideException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// (e) A clean approve (nothing failing above ADVISORY) still succeeds with empty overrides — COMP-171 preserved.
    /// An NL request with a verified identifier, an address and a register extract has no not-good check above ADVISORY.
    @Test
    void approve_cleanRequestEmptyOverrides_succeeds() {
        var requestId = seed("77545678", "NL", AttributeWithEvidence.Status.Verified);
        recordRegisterExtract(requestId);

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// (f) A request not NeedsReview is an illegal transition — enforced before override validation or the approval
    /// gate, so an otherwise-invalid override never surfaces its own error first.
    @Test
    void approve_wrongState_illegalTransitionBeforeOverrideChecks() {
        var requestId = seed("77645678", "ZZ", AttributeWithEvidence.Status.Verified, Status.Created);

        assertThatThrownBy(() -> transitions.approve(requestId, admin,
                new ApproveOnboardingReq("x", List.of(override("does.not.exist", "why")))))
                .isInstanceOf(IllegalTransitionException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    /// (g) After a successful override-approve, the Approved transition's audit record carries the decision reason and
    /// every applied override (check id + per-override reason).
    @Test
    void approve_withOverride_isAuditedWithReasonAndOverrides() {
        var requestId = seed("77745678", "ZZ", AttributeWithEvidence.Status.Verified);

        transitions.approve(requestId, admin, new ApproveOnboardingReq("trusted register",
                List.of(override(REGISTER_MANUAL_JUDGEMENT, "manually vetted"))));

        var approvedAudit = given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream().filter(r -> r.entityKey().equals(requestId.toString())
                        && r.payload() != null && r.payload().path("to").asText().equals(Status.Approved.name()))
                .findFirst().orElseThrow();

        var change = objectMapper.convertValue(approvedAudit.payload(),
                AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.note()).isEqualTo("trusted register");
        assertThat(change.overrides()).singleElement().satisfies(o -> {
            assertThat(o.checkId()).isEqualTo(REGISTER_MANUAL_JUDGEMENT);
            assertThat(o.reason()).isEqualTo("manually vetted");
        });
    }

    private static CheckOverrideReq override(String checkId, String reason) {
        return new CheckOverrideReq(checkId, reason);
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
    }

    private UUID seed(String kvkNumber, String intakeCountry, AttributeWithEvidence.Status validationStatus) {
        return seed(kvkNumber, intakeCountry, validationStatus, Status.NeedsReview);
    }

    private UUID seed(
            String kvkNumber,
            String intakeCountry,
            AttributeWithEvidence.Status validationStatus,
            Status status) {
        var request = new OnboardingRequest();
        request.legalName = "Override Probe B.V.";
        request.applicantName = "Ola Override";
        request.applicantEmail = "ola@probe.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = intakeCountry;
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();
        OnboardingFixtures.acceptTerms(request);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        identifier.validationStatus = validationStatus;
        request.addIdentifier(identifier);

        OnboardingLifecycleSeed.driveTo(request, status);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }

    /// Records an entry-found register extract on the request's identifier, attesting what the catalogues declare for
    /// the register extract under the request's Intake Country.
    private void recordRegisterExtract(UUID requestId) {
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var identifier = request.legalEntityIdentifiersViaJoin().iterator().next();
            var evidence = new Evidence();
            evidence.type = EvidenceTypes.REGISTER_EXTRACT;
            evidence.source = Evidence.Source.Automatic;
            evidence.validationStatus = Evidence.Status.Approved;
            identifier.addEvidence(evidence,
                    attestationTypes.attestationTypes(evidence.type, request.intakeCountry, identifier));
            evidenceRepository.persist(evidence);

            var extract = new RegisterExtract();
            extract.evidence = evidence;
            extract.entryFound = true;
            extract.officialName = request.legalName;
            extract.address = request.street + " " + request.houseNumber;
            registerExtractRepository.persist(extract);
        });
    }

    private void recordApprovedJudgement(UUID requestId, String checkId) {
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var judgement = new OnboardingDecisionAttribute();
            judgement.type = checkId;
            judgement.judgement = true;
            request.addDecisionAttribute(judgement);
            decisionAttributeRepository.persistAndFlush(judgement);

            var evidence = new Evidence();
            evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
            evidence.source = Evidence.Source.ByAdmin;
            evidence.validationStatus = Evidence.Status.Approved;
            evidence.reason = "Verified manually.";
            judgement.addEvidence(evidence, Set.of(AttestationType.JUDGED));
            evidenceRepository.persist(evidence);
        });
    }

    private void seedActiveParticipant(String kvkNumber) {
        QuarkusTransaction.requiringNew().run(() -> {
            var participant = new Participant();
            participant.status = Participant.Status.Active;
            participantRepository.persist(participant);

            var identifier = new LegalEntityIdentifier();
            participant.addIdentifier(identifier);
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
            identifierRepository.persist(identifier);
        });
    }
}
