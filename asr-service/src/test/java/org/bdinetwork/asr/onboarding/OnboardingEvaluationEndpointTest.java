package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.EnrichmentRunRecord;
import org.bdinetwork.asr.onboarding.internal.persistence.EnrichmentRunRecordRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.EHerkenningClaims;
import org.bdinetwork.marketplace.asr.eherkenning.internal.EHerkenningEvidencePersister;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.blankOrNullString;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.oneOf;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The read API over the live [org.bdinetwork.asr.onboarding.Evaluation] (ADR-00024, COMP-173): `GET
/// /v1/onboarding-requests/{id}/evaluation`. Asserts the full checklist in requirements order with every field, the
/// server-derived rollup, on-demand recomputation (no stored snapshot), 404 for unknown/soft-deleted ids, and the
/// role/ownership guard. A `ZZ` request (no evaluator of its own) falls to the core Default Evaluator, whose four checks
/// (`identifier.present`, `identifier.available`, `identifier.alias-scheme`, `register.manual-judgement`) are stable
/// and known.
@QuarkusTest
@Tag("requires-database")
class OnboardingEvaluationEndpointTest {

    private static final String PATH = "/v1/onboarding-requests";

    private static final String SIGNING = "attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri SCHEME_0208 = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EnrichmentRunRecordRepository runRecords;

    @Inject
    EHerkenningEvidencePersister eherkenningEvidence;

    @Inject
    EvidenceService evidenceService;

    /// An admin reads the full Default-Evaluator checklist of a request whose country has no evaluator of its own: four
    /// checks in requirements order, each carrying its outcome, country-assigned `submitObs`/`acceptObs` and non-blank
    /// message, and the derived ATTENTION rollup (the AWAITING_JUDGEMENT `register.manual-judgement` at `acceptObs =
    /// BLOCKS`, nothing harder blocking).
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_asAdmin_countryWithoutOwnEvaluator_returnsFullChecklistInRequirementsOrder() {
        var requestId = seed("75145678", "ZZ", AttributeWithEvidence.Status.Verified);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("rollup", is("ATTENTION"))
                .body("checks.checkId",
                        contains("identifier.present", "identifier.available", "identifier.alias-scheme",
                                "register.manual-judgement"))
                .body("checks[0].outcome", is("SATISFIED")).body("checks[0].submitObs", is("BLOCKS"))
                .body("checks[0].acceptObs", is("BLOCKS_TECHNICAL"))
                .body("checks[0].messageKey", not(blankOrNullString()))
                .body("checks[0].defaultMessage", not(blankOrNullString())).body("checks[1].outcome", is("SATISFIED"))
                .body("checks[1].acceptObs", is("BLOCKS_TECHNICAL")).body("checks[2].outcome", is("SATISFIED"))
                .body("checks[2].acceptObs", is("BLOCKS_TECHNICAL"))
                .body("checks[3].outcome", is("AWAITING_JUDGEMENT")).body("checks[3].acceptObs", is("BLOCKS"));
    }

    /// The acceptance decisions the country declares (TDR-CORE-0016, advisory only) are discoverable purely from the
    /// response: each decision carries its own evidence and its own backend-derived suggested rollup, so no client
    /// regroups checks by a tag or recomputes a per-decision light. The suggested light is derived per decision from
    /// that decision's own evidence, so the same request publishes different lights: this NL seed leaves the
    /// register-standing decision WAITING (its advisory register checks await an extract) while
    /// `terms-and-conditions-accepted` is RED (`terms.signed` is MISSING at `submitObs = BLOCKS`) — a projection
    /// publishing one constant light for every non-empty group is exactly what those two distinct values rule out
    /// (COMP-694, folded into this test rather than duplicated as a separate re-seed under COMP-702).
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_carriesEachDecisionWithItsOwnEvidenceAndSuggestedRollup() {
        var requestId = seed("75845678", "NL", AttributeWithEvidence.Status.Verified);
        // An unverified NL request blocks submit, which turns the company decision RED; this one is the verified case.
        QuarkusTransaction.requiringNew().run(() -> OnboardingFixtures.recordMandate(repository.findById(requestId)));

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("attributeRequirements.id",
                        contains("valid-registered-company", "contact-person-identity",
                                "terms-and-conditions-accepted"))
                .body("attributeRequirements.find { it.id == 'contact-person-identity' }.defaultLabel",
                        not(blankOrNullString()))
                .body("attributeRequirements.find { it.id == 'valid-registered-company' }.checks.checkId",
                        hasItem("identifier.present"))
                .body("attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }.checks.checkId",
                        hasItem("terms.signed"))
                .body("attributeRequirements.find { it.id == 'valid-registered-company' }.suggestedRollup",
                        is("WAITING"))
                .body("attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }.suggestedRollup",
                        is("RED"));
    }

    /// the admin checklist of an NL, BE or DE request carries none of the four removed checks, and
    /// `identifier.alias-scheme` sits at `submitObs = BLOCKS`, `acceptObs = BLOCKS_TECHNICAL` for all three countries.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_nlBeDe_omitRemovedChecksAndBlockAliasSchemeOnBothAxes() {
        var nl = seed("75845611", "NL", AttributeWithEvidence.Status.Verified);
        var be = seed(SCHEME_0208, "0314595811", "BE", AttributeWithEvidence.Status.Verified);
        var de = seed(new SchemeUri("urn:bdi:legal-id:euid"), "DEK1101R.HRB75845613", "DE",
                AttributeWithEvidence.Status.Verified);

        for (var requestId : List.of(nl, be, de)) {
            given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                    .body("checks.checkId",
                            everyItem(not(oneOf("identifier.euid-present", "identifier.lei-present",
                                    "identifier.vat.verified", "identifier.rsin-present"))))
                    .body("checks.find { it.checkId == 'identifier.alias-scheme' }.submitObs", is("BLOCKS"))
                    .body("checks.find { it.checkId == 'identifier.alias-scheme' }.acceptObs",
                            is("BLOCKS_TECHNICAL"));
        }
    }

    /// A decision with no evidence at all keeps its row and offers no suggestion — there is nothing to suggest from —
    /// and the flat checklist no longer tags a check with a single owning decision, since evidence is many-to-many.
    ///
    /// @implNote The key must be PRESENT and null, not omitted: the client distinguishes "no suggestion" from a stated
    ///           one, so a DTO that dropped the field entirely would read as an absent suggestion to a lenient parser
    ///           while telling a strict one nothing at all.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_evidencelessDecisionHasNoSuggestionAndChecksCarryNoTag() {
        var requestId = seed("75845678", "NL", AttributeWithEvidence.Status.Verified);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("attributeRequirements.find { it.id == 'contact-person-identity' }.checks", empty())
                .body("attributeRequirements.find { it.id == 'contact-person-identity' }", hasKey("suggestedRollup"))
                .body("attributeRequirements.find { it.id == 'contact-person-identity' }.suggestedRollup", nullValue())
                .body("checks[0]", not(hasKey("criterion")));
    }

    /// The evaluation response carries, per check, the attestations it read with their support (TDR-CORE-0070): the NL
    /// `terms-and-conditions-accepted` decision's `terms.signed` and `terms.signature-accepted` both carry the pending
    /// signature's `accepted` attestation, with its [Evidence]'s own id and `AwaitingJudgement`, while the same
    /// decision's `terms.signatory-authorized` carries an empty array until an administrator records a judgement for it:
    /// the wire field is present, distinguishing "no verdict yet" from a dropped field.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_carriesTheSignatureAttestationWithItsSupportAndDistinguishesNoExpectation() {
        var requestId = seed("75945678", "NL", AttributeWithEvidence.Status.Verified);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var signed = new OnboardingDecisionAttribute();
            signed.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
            request.addDecisionAttribute(signed);

            var evidence = new Evidence();
            evidence.type = EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE;
            evidence.validationStatus = Evidence.Status.Pending;
            evidence.source = Evidence.Source.ByParticipant;
            signed.addEvidence(evidence, Set.of(AttestationType.ACCEPTED));

            repository.persist(request);
        });
        var evidenceId = QuarkusTransaction.requiringNew().call(() -> {
            var signed = Objects.requireNonNull(repository.findById(requestId).termsAndConditionsSigned());
            return signed.getEvidences().get(0).id;
        });

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signed' }.evidence.evidenceId",
                        contains(evidenceId.toString()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signed' }.evidence.attestationType",
                        contains("accepted"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signed' }.evidence.support",
                        contains("AwaitingJudgement"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signed' }.evidence.attestationId",
                        contains(notNullValue()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signed' }.outcome", is("SATISFIED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signature-accepted' }.evidence.evidenceId",
                        contains(evidenceId.toString()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signature-accepted' }.outcome",
                        is("AWAITING_JUDGEMENT"))
                .body("attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }"
                        + ".checks.find { it.checkId == 'terms.signatory-authorized' }", hasKey("evidence"))
                .body("attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }"
                        + ".checks.find { it.checkId == 'terms.signatory-authorized' }.evidence", empty());
    }

    /// The two paths to signing authority are rows of their own under `terms-and-conditions-accepted`, each declaring
    /// the evidence it read. An eHerkenning step-up that reports `represents` makes the eHerkenning path `SATISFIED`
    /// with that evidence's own id and the composing `terms.signatory-authorized` `SATISFIED`; the mandate path, which
    /// the applicant did not take, is `NOT_APPLICABLE` with no evidence.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_carriesTheEherkenningPathRowWithItsEvidence() {
        var requestId = seed("76045678", "NL", AttributeWithEvidence.Status.Verified);
        var evidenceId = recordEherkenning(requestId, true);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body(SIGNING + ".checks.checkId", hasItems("terms.signatory-authorized.eherkenning",
                        "terms.signatory-authorized.mandate", "terms.signatory-authorized"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.eherkenning' }.outcome",
                        is("SATISFIED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.eherkenning' }"
                        + ".evidence.evidenceId", contains(evidenceId.toString()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.eherkenning' }"
                        + ".evidence.attestationType", contains("signatory"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }.outcome",
                        is("NOT_APPLICABLE"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }.evidence",
                        empty())
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.outcome",
                        is("SATISFIED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.evidence.evidenceId",
                        contains(evidenceId.toString()));
    }

    /// A step-up whose Machtigingenregister answer denies representation fails the eHerkenning path and, with no
    /// mandate, the composition, which the admin can still approve over.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_eherkenningThatDoesNotRepresent_failsThePathAndTheComposition() {
        var requestId = seed("76145678", "NL", AttributeWithEvidence.Status.Verified);
        recordEherkenning(requestId, false);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.eherkenning' }.outcome",
                        is("FAILED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.outcome", is("FAILED"));
    }

    /// The mandate path is a row of its own: an uploaded mandate with no judgement awaits the administrator and leaves
    /// the composition awaiting too; once she approves the mandate, the path row declares both the mandate and her
    /// judgement as evidence and the composition is `SATISFIED` with the mandate's evidence among its own.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_carriesTheMandatePathRowAndTheCompositionWithTheirEvidence() {
        var requestId = seed("76245678", "NL", AttributeWithEvidence.Status.Verified);
        var mandateId = QuarkusTransaction.requiringNew().call(() -> {
            var identifier = repository.findById(requestId).legalEntityIdentifiersViaJoin().iterator().next();
            return evidenceService.record(identifier, new NewEvidence(DocumentEvidenceTypes.EVIDENCE_TYPE,
                    Evidence.Source.ByParticipant, Evidence.Status.Pending, null),
                    Set.of(AttestationType.SIGNATORY)).id;
        });

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }.outcome",
                        is("AWAITING_JUDGEMENT"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }"
                        + ".evidence.evidenceId", contains(mandateId.toString()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.outcome",
                        is("AWAITING_JUDGEMENT"));

        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var judgement = new OnboardingDecisionAttribute();
            judgement.type = "terms.signatory-authorized.mandate";
            judgement.judgement = true;
            request.addDecisionAttribute(judgement);
            var verdict = new Evidence();
            verdict.type = EvidenceTypes.ADMIN_JUDGEMENT;
            verdict.source = Evidence.Source.ByAdmin;
            verdict.validationStatus = Evidence.Status.Approved;
            judgement.addEvidence(verdict, Set.of(AttestationType.JUDGED));
            repository.persist(request);
        });
        var judgementId = QuarkusTransaction.requiringNew().call(() -> Objects
                .requireNonNull(repository.findById(requestId).judgementFor("terms.signatory-authorized.mandate"))
                .getEvidences().getLast().id);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }.outcome",
                        is("SATISFIED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.mandate' }"
                        + ".evidence.evidenceId", hasItems(mandateId.toString(), judgementId.toString()))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized.eherkenning' }.outcome",
                        is("NOT_APPLICABLE"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.outcome",
                        is("SATISFIED"))
                .body(SIGNING + ".checks.find { it.checkId == 'terms.signatory-authorized' }.evidence.evidenceId",
                        hasItem(mandateId.toString()));
    }

    private UUID recordEherkenning(UUID requestId, boolean represents) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var identifier = repository.findById(requestId).legalEntityIdentifiersViaJoin().iterator().next();
            eherkenningEvidence.persist(identifier,
                    new EHerkenningClaims(identifier.identifierUri.value(), "loa3", "pseudo-1", represents),
                    Evidence.Status.Approved, null, "NL");
            return identifier.getEvidences().getLast().id;
        });
    }

    /// The evaluation response carries the register attestation behind a register check: a BE request's verified KBO
    /// identifier carries a live register-extract [Evidence] row attested `present`, and the response's
    /// `register.entry-present` check — grouped under `valid-registered-company` — carries that evidence's own id and
    /// its support.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_carriesTheRegisterExtractEvidenceUnderRegisterEntryPresent() {
        var requestId = seed(SCHEME_0208, "0750456789", "BE", AttributeWithEvidence.Status.Verified);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var identifier = request.legalEntityIdentifiersViaJoin().iterator().next();

            var evidence = new Evidence();
            evidence.type = EvidenceTypes.REGISTER_EXTRACT;
            evidence.validationStatus = Evidence.Status.Approved;
            evidence.source = Evidence.Source.Automatic;
            identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT));

            repository.persist(request);
        });
        var evidenceId = QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().iterator().next()
                        .getEvidences().get(0).id);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("attributeRequirements.find { it.id == 'valid-registered-company' }"
                        + ".checks.find { it.checkId == 'register.entry-present' }.evidence.evidenceId",
                        contains(evidenceId.toString()))
                .body("attributeRequirements.find { it.id == 'valid-registered-company' }"
                        + ".checks.find { it.checkId == 'register.entry-present' }.evidence.support",
                        contains("Supported"));
    }

    /// The owning requestor may read their own request's evaluation (applicant checklist).
    @Test
    @TestSecurity(user = "eval-owner", roles = Roles.REQUESTOR)
    void get_asOwningRequestor_returnsEvaluation() {
        var requestId = seedOwned("75245678", syntheticSub("eval-owner"));

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).body("checks.checkId",
                contains("identifier.present", "identifier.available", "identifier.alias-scheme",
                        "register.manual-judgement"));
    }

    /// A requestor reading someone else's evaluation is refused (403) — mirrors the byId owner scope.
    @Test
    @TestSecurity(user = "eval-stranger", roles = Roles.REQUESTOR)
    void get_asNonOwningRequestor_returns403() {
        var requestId = seedOwned("75345678", UUID.randomUUID());

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_unknownId_returns404() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/evaluation").then().statusCode(404).body("status",
                is(404));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_softDeletedId_returns404() {
        var requestId = seed("75445678", "ZZ", AttributeWithEvidence.Status.Verified);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            request.deleted = true;
            repository.persist(request);
        });

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(404);
    }

    /// The evaluation is recomputed every call — no stored snapshot. A BE request seeded with a still-`Pending` KBO
    /// number and EUID reads `identifier.euid.verified = PENDING`; after the identifiers are `Rejected` between calls,
    /// the very next GET reports `identifier.euid.verified = FAILED`. A cached/persisted evaluation could not change.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_repeatedAfterDataChange_recomputes() {
        var requestId = seed(SCHEME_0208, "0755456789", "BE", AttributeWithEvidence.Status.Pending);
        addIdentifier(requestId, new IdentifierUri(SCHEME_EUID, "BEKBOBCE.0755.456.789"));

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.find { it.checkId == 'identifier.euid.verified' }.outcome", is("PENDING"));

        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            request.legalEntityIdentifiersViaJoin()
                    .forEach(i -> i.validationStatus = AttributeWithEvidence.Status.Rejected);
            repository.persist(request);
        });

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.find { it.checkId == 'identifier.euid.verified' }.outcome", is("FAILED"));
    }

    /// In the Netherlands, identifier.kvk.verified is superseded by the valid-registered-company admin judgement
    /// (TDR-INLANDBASE-0064) and is not present in the checks list.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_nl_doesNotContainIdentifierKvkVerified() {
        var requestId = seed("75545679", "NL", AttributeWithEvidence.Status.Pending);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.checkId", not(hasItem("identifier.kvk.verified")));
    }

    /// Belgium composes no `identifier.kbo.verified`: the valid-registered-company admin judgement covers the KBO
    /// number (TDR-INLANDBASE-0064), so the checks list does not carry it.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_evaluation_be_doesNotContainIdentifierKboVerified() {
        var requestId = seed(SCHEME_0208, "0756456789", "BE", AttributeWithEvidence.Status.Pending);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.checkId", not(hasItem("identifier.kbo.verified")));
    }

    /// The test profile sets no `kvk.api.key`, so the KvK step is not composed and a pending register check reads
    /// not-configured, while the always-composed VIES step is what a pending VAT check waits for.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_asAdmin_pendingChecksNameTheStepTheyAwait() {
        var requestId = seedWithVatNumber("75545681", "NL856234971B01", null);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.find { it.checkId == 'register.active' }.outcome", is("PENDING"))
                .body("checks.find { it.checkId == 'register.active' }.awaitingStep", is("not-configured"))
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.outcome", is("PENDING"))
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.awaitingStep", is("ViesEnricher"))
                .body("checks.find { it.checkId == 'identifier.present' }.awaitingStep", nullValue());
    }

    /// When the awaited VIES step FAILED on the latest run, an admin reads the failure and its reason on the check,
    /// whose own outcome stays PENDING.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void get_asAdmin_pendingCheckWhoseStepFailed_carriesTheFailureReason() {
        var requestId = seedWithVatNumber("75545683", "NL856234973B01", null);
        seedRunWhereViesFailed(requestId);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.outcome", is("PENDING"))
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.awaitingStep", is("ViesEnricher"))
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.awaitingStepOutcome", is("FAILED"))
                .body("checks.find { it.checkId == 'identifier.vat-valid' }.awaitingStepFailureReason",
                        is("VIES unavailable"));
    }

    /// The awaited step describes this deployment's configuration, so the owning requestor reads none, nor its failure,
    /// as with each decision's `validationStatus`.
    @Test
    @TestSecurity(user = "eval-await-owner", roles = Roles.REQUESTOR)
    void get_asOwningRequestor_seesNoAwaitedStep() {
        var requestId = seedWithVatNumber("75545682", "NL856234972B01", syntheticSub("eval-await-owner"));
        seedRunWhereViesFailed(requestId);

        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .body("checks.find { it.checkId == 'register.active' }.outcome", is("PENDING"))
                .body("checks.awaitingStep", everyItem(nullValue()))
                .body("checks.awaitingStepOutcome", everyItem(nullValue()))
                .body("checks.awaitingStepFailureReason", everyItem(nullValue()))
                .body("attributeRequirements.checks.flatten().awaitingStep", everyItem(nullValue()));
    }

    /// Persists a FAILED Enrichment Run whose ViesEnricher step threw.
    private void seedRunWhereViesFailed(UUID requestId) {
        var run = new EnrichmentRunRecord();
        run.requestId = requestId;
        run.trigger = EnrichmentRunRecord.TriggerKind.MANUAL;
        run.status = EnrichmentRunRecord.Status.FAILED;
        run.failureReason = "CtnNlReviewEnricher: VIES unavailable";
        run.enricherOutcomes = """
                [{"enricher":"CtnNlReviewEnricher","outcome":"FAILED","failureReason":"VIES unavailable",\
                "failedStep":"ViesEnricher","steps":[{"step":"ViesEnricher","outcome":"FAILED",\
                "failureReason":"VIES unavailable"}]}]""";
        QuarkusTransaction.requiringNew().run(() -> runRecords.persist(run));
    }

    @Test
    void get_withoutToken_returns401() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/evaluation").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void get_withoutAdminOrRequestorRole_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/evaluation").then().statusCode(403);
    }

    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    private UUID seed(String kvkNumber, String intakeCountry, AttributeWithEvidence.Status validationStatus) {
        return seed(SCHEME_0106, kvkNumber, intakeCountry, validationStatus, null);
    }

    /// Seeds a Dutch request carrying a pending KvK number and a pending VAT number, and no enrichment output yet.
    private UUID seedWithVatNumber(String kvkNumber, String vatNumber, @Nullable UUID applicantUserId) {
        var requestId = seed(SCHEME_0106, kvkNumber, "NL", AttributeWithEvidence.Status.Pending, applicantUserId);
        addIdentifier(requestId, new IdentifierUri(new SchemeUri("urn:bdi:legal-id:vat"), vatNumber));
        return requestId;
    }

    /// Adds a pending identifier to an already-seeded request.
    private void addIdentifier(UUID requestId, IdentifierUri identifierUri) {
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = identifierUri;
            identifier.validationStatus = AttributeWithEvidence.Status.Pending;
            request.addIdentifier(identifier);
            identifierRepository.persist(identifier);
        });
    }

    private UUID seedOwned(String kvkNumber, UUID applicantUserId) {
        return seed(SCHEME_0106, kvkNumber, "ZZ", AttributeWithEvidence.Status.Verified, applicantUserId);
    }

    private UUID seed(
            SchemeUri scheme,
            String identifierValue,
            String intakeCountry,
            AttributeWithEvidence.Status validationStatus) {
        return seed(scheme, identifierValue, intakeCountry, validationStatus, null);
    }

    private UUID seed(
            SchemeUri scheme,
            String identifierValue,
            String intakeCountry,
            AttributeWithEvidence.Status validationStatus,
            @Nullable UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Eval Probe B.V.";
        request.applicantName = "Eve Eval";
        request.applicantEmail = "eve@probe.example";
        request.intakeCountry = intakeCountry;
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.applicantUserId = applicantUserId;
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, identifierValue);
        identifier.validationStatus = validationStatus;
        request.addIdentifier(identifier);

        OnboardingLifecycleSeed.driveTo(request, Status.NeedsReview);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }
}
