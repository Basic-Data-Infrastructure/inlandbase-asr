package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceLifecycleAction;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.ReachedAttributes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.IllegalTransitionException;
import org.bdinetwork.asr.onboarding.internal.AuditingOnboardingRequestListener;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingAuditingIT {

    @Inject
    OnboardingCallback service;

    @Inject
    OnboardingReads reads;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingActivity activity;

    @Inject
    OnboardingNotes notes;

    @Inject
    EvidenceService evidenceService;

    @Inject
    ObjectMapper objectMapper;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    private List<AuditRecordResp> findByEntityKey(String entityKey) {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream().filter(r -> r.entityKey().equals(entityKey)).toList();
    }

    @Test
    void intake_isAudited() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000001")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();

        var resp = service.save(intake, "audited-intake@example.com");

        var audits = findByEntityKey(resp.id().toString());
        assertThat(audits).hasSize(1);
        var audit = audits.get(0);
        assertThat(audit.entityType()).isEqualTo("OnboardingRequest");
        assertThat(audit.action()).isEqualTo(Action.Added);

        var change = objectMapper.convertValue(audit.payload(), AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.to()).isEqualTo(Status.Created.name());
        assertThat(change.from()).isNull();
    }

    /// The activation promotion is a lifecycle edge like any other, so it owes the trail an entry of its own
    /// (COMP-410): without it the applicant's `Created -> InProgress` move would be the one status change that
    /// happens invisibly.
    @Test
    void activationOnFirstMineRead_isAudited() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000003")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-activation@example.com");
        var owner = ownerOf(resp.id());

        reads.listOwnedBy(owner.sub());

        var audits = findByEntityKey(resp.id().toString());
        assertThat(audits).hasSize(2);

        var audit = audits.stream()
                .filter(a -> a.payload() != null && a.payload().path("to").asText().equals(Status.InProgress.name()))
                .findFirst().orElseThrow();
        assertThat(audit.action()).isEqualTo(Action.Modified);
        assertThat(audit.performedBy()).isEqualTo(owner.sub().toString());

        var change = objectMapper.convertValue(audit.payload(), AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.from()).isEqualTo(Status.Created.name());
        assertThat(change.to()).isEqualTo(Status.InProgress.name());
    }

    /// A second read adds nothing: the promotion is idempotent, so the trail must not grow a duplicate entry.
    @Test
    void repeatedMineReads_auditTheActivationOnce() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000004")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-activation-twice@example.com");
        var owner = ownerOf(resp.id());

        reads.listOwnedBy(owner.sub());
        reads.listOwnedBy(owner.sub());

        assertThat(findByEntityKey(resp.id().toString())).hasSize(2);
    }

    @Test
    void transition_isAudited() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000002")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-transition@example.com");
        // Intake carries no terms; the wizard's Step 3 tick does. Stand in for it, terms.signed being
        // submitObs=BLOCKS.
        fixtures.acceptTerms(resp.id());
        var owner = ownerOf(resp.id());
        transitions.submit(resp.id(), owner);

        // Two audit records now (COMP-410 folded startReview's claim step into submit): the Created intake (Added)
        // and the applicant's own submit straight into NeedsReview (Modified) — no separate admin claim entry.
        var audits = findByEntityKey(resp.id().toString());
        assertThat(audits).hasSize(2);

        var audit = audits.stream()
                .filter(a -> a.payload() != null && a.payload().path("to").asText().equals(Status.NeedsReview.name()))
                .findFirst().orElseThrow();
        assertThat(audit.action()).isEqualTo(Action.Modified);
        assertThat(audit.entityType()).isEqualTo("OnboardingRequest");
        assertThat(audit.performedBy()).isEqualTo(owner.sub().toString());

        var change = objectMapper.convertValue(audit.payload(), AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.from()).isEqualTo(Status.Created.name());
        assertThat(change.to()).isEqualTo(Status.NeedsReview.name());
    }

    @Test
    void rejectionWithNote_isAudited() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000003")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-reject@example.com");
        // Intake carries no terms; the wizard's Step 3 tick does. Stand in for it, terms.signed being
        // submitObs=BLOCKS.
        fixtures.acceptTerms(resp.id());
        transitions.submit(resp.id(), ownerOf(resp.id()));

        transitions.reject(resp.id(), admin, "Wrong documents");

        var audits = findByEntityKey(resp.id().toString());
        var audit = audits.stream()
                .filter(a -> a.payload() != null && a.payload().path("to").asText().equals(Status.Declined.name()))
                .findFirst().orElseThrow();

        assertThat(audit.action()).isEqualTo(Action.Modified);

        var change = objectMapper.convertValue(audit.payload(), AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.note()).isEqualTo("Wrong documents");
        assertThat(audit.reason()).as("the note is the decision's reason, held on the record itself (TDR-CORE-0080)")
                .isEqualTo("Wrong documents");
    }

    /// COMP-572: the soft reject writes a real `NeedsReview -> Archived` audit record with no marker, which is what
    /// tells a reader of the feed that a decision was taken rather than a queue tidied.
    ///
    /// COMP-479's double-archive defect is re-guarded here too: the second archive is refused by the topology (there is
    /// no edge out of `Archived`), so it writes no second entry.
    @Test
    void archivingRequestUnderReview_writesOneRealStatusChangeAndRefusesTheSecondArchive() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000005")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-archive-twice@example.com");
        fixtures.acceptTerms(resp.id());
        transitions.submit(resp.id(), ownerOf(resp.id()));
        transitions.archive(resp.id(), admin);

        var archiveAudit = findByEntityKey(resp.id().toString()).stream()
                .filter(a -> a.payload() != null && a.payload().path("to").asText().equals(Status.Archived.name()))
                .findFirst().orElseThrow();
        var change = objectMapper.convertValue(archiveAudit.payload(),
                AuditingOnboardingRequestListener.StatusChange.class);
        assertThat(change.from()).isEqualTo(Status.NeedsReview.name());
        assertThat(change.marker()).isNull();

        var auditsAfterFirstArchive = findByEntityKey(resp.id().toString());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.archive(resp.id(), admin));

        assertThat(findByEntityKey(resp.id().toString())).hasSameSizeAs(auditsAfterFirstArchive);
        assertThat(reads.findById(resp.id()).status()).isEqualTo(Status.Archived);
    }

    /// COMP-431: the cross-request recent-activity read returns events from more than one request, newest first, and a
    /// note-added event (no status change at all) appears alongside a real transition.
    @Test
    void recentActivity_mergesEventsAcrossRequestsNewestFirst() {
        var first = CreateOnboardingReq
                .builder("Legal Name One", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000010")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var firstResp = service.save(first, "audited-recent-1@example.com");
        fixtures.acceptTerms(firstResp.id());
        transitions.submit(firstResp.id(), ownerOf(firstResp.id()));

        var second = CreateOnboardingReq
                .builder("Legal Name Two", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000011")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var secondResp = service.save(second, "audited-recent-2@example.com");
        notes.addNote(secondResp.id(), admin, "Called the applicant.");

        var events = activity.listRecentActivity(50);

        var firstRequestEvents = events.stream().filter(e -> e.requestId().equals(firstResp.id())).toList();
        assertThat(firstRequestEvents).isNotEmpty();
        assertThat(firstRequestEvents.get(0).legalName()).isEqualTo("Legal Name One");

        var noteEvent = events.stream().filter(e -> e.requestId().equals(secondResp.id())).findFirst().orElseThrow();
        assertThat(noteEvent.legalName()).isEqualTo("Legal Name Two");
        assertThat(noteEvent.kind()).isEqualTo("note-added");
        assertThat(noteEvent.reason()).isEqualTo("Called the applicant.");

        // Newest first: the note (written last) does not sort after an earlier event from the other request.
        var noteIndex = events.indexOf(noteEvent);
        var earliestFirstRequestIndex = events.indexOf(firstRequestEvents.get(firstRequestEvents.size() - 1));
        assertThat(noteIndex).isLessThan(earliestFirstRequestIndex);
    }

    /// COMP-431: `limit` bounds the cross-request feed.
    @Test
    void recentActivity_isBoundedByLimit() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000012")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-recent-limit@example.com");
        fixtures.acceptTerms(resp.id());
        transitions.submit(resp.id(), ownerOf(resp.id()));

        assertThat(activity.listRecentActivity(1)).hasSize(1);
    }

    /// COMP-524: an evidence verdict (approve/reject/expire) is a different entity type's own audit trail (`Evidence`,
    /// not `OnboardingRequest`) — this proves it still surfaces on the request's OWN activity feed, carrying the acting
    /// admin and the timestamp, and that the request's own status is untouched by it (only a persisted status read can
    /// prove that; a frontend assertion cannot).
    @Test
    void evidenceVerdict_appearsOnTheRequestsOwnActivityFeedWithoutMovingStatus() {
        var intake = CreateOnboardingReq
                .builder("Legal Name", List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "20000013")),
                        "Applicant Name")
                .street("Line 1").houseNumber("1").postalCode("1234").city("City").countryCode("NL").intakeCountry("NL")
                .build();
        var resp = service.save(intake, "audited-evidence-verdict@example.com");
        var evidence = QuarkusTransaction.requiringNew().call(() -> {
            var identifier = reads.findById(resp.id()).legalEntityIdentifiersViaJoin().iterator().next();
            return evidenceService.record(identifier,
                    new NewEvidence(DocumentEvidenceTypes.EVIDENCE_TYPE, Evidence.Source.ByParticipant,
                            Evidence.Status.Pending,
                            null),
                    Set.of(AttestationType.SIGNATORY));
        });

        QuarkusTransaction.requiringNew().run(() -> evidenceService.transition(
                new ReachedAttributes(reads.findById(resp.id()).legalEntityIdentifiersViaJoin(), List.of()),
                evidence.id,
                EvidenceLifecycleAction.approve, "Extract checked", admin));

        var events = activity.listActivity(resp.id());
        var verdictEvent = events.stream().filter(e -> "evidence-approved".equals(e.kind())).findFirst()
                .orElseThrow(() -> new AssertionError("No evidence-approved event on request " + resp.id()));
        assertThat(verdictEvent.actor()).isEqualTo(admin.sub());
        assertThat(verdictEvent.occurredAt()).isNotNull();

        // The evidence verdict must not silently move the request between statuses.
        assertThat(reads.findById(resp.id()).status()).isEqualTo(Status.Created);
    }

    /// The acting owner of a request: intake stamped `applicantUserId` from the (fake) account provisioner, and the
    /// owner-guarded submit verb (COMP-252) demands exactly that sub.
    private Actor ownerOf(UUID requestId) {
        return new Actor(Objects.requireNonNull(reads.findById(requestId).applicantUserId));
    }
}
