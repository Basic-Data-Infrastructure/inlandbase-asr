package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.AttestationRead;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

/// Unit tests for the per-scheme identifier verification checks. Every subclass is run through the same cases, which
/// pins both the identity it declares and that it reads its own scheme alone; the roll-up precedence shared by
/// [IdentifierSchemeVerifiedCheck] is pinned once, on one representative scheme.
class IdentifierSchemeVerifiedCheckTest {

    private static final SchemeUri KVK_SCHEME = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO_SCHEME = new SchemeUri("urn:iso6523:0208");

    private static final SchemeUri LEI_SCHEME = new SchemeUri("urn:iso6523:0199");

    /// A scheme no per-scheme check under test claims, so an identifier under it must leave every one of
    /// them `NOT_APPLICABLE`.
    private static final SchemeUri FOREIGN_SCHEME = new SchemeUri("urn:bdi:legal-id:eori");

    /// One check under test, with the identity it declares and a sample identifier under its own scheme.
    private record SchemeCase(
            IdentifierSchemeVerifiedCheck check,
            SchemeUri scheme,
            String checkId,
            String defaultMessage,
            String sample,
            String verificationType) {

        @Override
        public String toString() {
            return checkId;
        }
    }

    private static Stream<SchemeCase> schemeCases() {
        return Stream.of(
                new SchemeCase(new IdentifierKvkVerifiedCheck(List.of()), KVK_SCHEME,
                        "identifier.kvk.verified", "KvK number is verified", "68750110",
                        EvidenceTypes.REGISTER_EXTRACT),
                new SchemeCase(new IdentifierKboVerifiedCheck(List.of()), KBO_SCHEME,
                        "identifier.kbo.verified", "KBO/BCE number is verified", "0439291125",
                        EvidenceTypes.REGISTER_EXTRACT),
                new SchemeCase(new IdentifierEuidVerifiedCheck(List.of()), new SchemeUri("urn:bdi:legal-id:euid"),
                        "identifier.euid.verified", "EUID is verified", "NL.KVK.68750110",
                        NlEuidEnricher.EVIDENCE_TYPE),
                new SchemeCase(new IdentifierLeiVerifiedCheck(List.of()), new SchemeUri("urn:iso6523:0199"),
                        "identifier.lei.verified", "LEI is verified", "7245009WXYZ123456789",
                        GleifEnricher.EVIDENCE_TYPE));
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void checkId_andDefaultMessage_areTheDeclaredIdentity(SchemeCase testCase) {
        assertThat(testCase.check().checkId()).isEqualTo(testCase.checkId());
        assertThat(testCase.check().defaultMessage()).isEqualTo(testCase.defaultMessage());
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void evaluate_noIdentifiers_notApplicable(SchemeCase testCase) {
        assertThat(testCase.check().evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void evaluate_onlyAnotherSchemePresent_notApplicable(SchemeCase testCase) {
        var request = requestWith(identifier(FOREIGN_SCHEME, "NL123456789", Status.Verified));
        assertThat(testCase.check().evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void evaluate_ownSchemeVerified_satisfied(SchemeCase testCase) {
        var request = requestWith(identifier(testCase.scheme(), testCase.sample(), Status.Verified));
        assertThat(testCase.check().evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void evaluate_ownSchemePending_pending(SchemeCase testCase) {
        var request = requestWith(identifier(testCase.scheme(), testCase.sample(), Status.Pending));
        assertThat(testCase.check().evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void evaluate_ownSchemeRejected_failed(SchemeCase testCase) {
        var request = requestWith(identifier(testCase.scheme(), testCase.sample(), Status.Rejected));
        assertThat(testCase.check().evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_multipleUnderOneScheme_rejectedDominatesPending() {
        var request = requestWith(identifier(KVK_SCHEME, "68750110", Status.Pending),
                identifier(KVK_SCHEME, "68750111", Status.Rejected));
        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_multipleUnderOneScheme_pendingDominatesVerified() {
        var request = requestWith(identifier(KVK_SCHEME, "68750110", Status.Verified),
                identifier(KVK_SCHEME, "68750111", Status.Pending));
        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_multipleUnderOneScheme_allVerified_satisfied() {
        var request = requestWith(identifier(KVK_SCHEME, "68750110", Status.Verified),
                identifier(KVK_SCHEME, "68750111", Status.Verified));
        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_oneSchemesStatusDoesNotLeakIntoAnother() {
        var request = requestWith(identifier(KVK_SCHEME, "68750110", Status.Verified),
                identifier(LEI_SCHEME, "7245009WXYZ123456789", Status.Pending));

        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.SATISFIED);
        assertThat(new IdentifierLeiVerifiedCheck(List.of()).evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.PENDING);
    }

    /// A request carrying no identifier under this scheme gets an empty declaration, not `null`.
    ///
    /// @apiNote `null` is the SPI's "this check reads no attestations at all"; these checks do read them, and
    ///          `NOT_APPLICABLE` already carries the "no identifier under this scheme" fact.
    @ParameterizedTest
    @MethodSource("schemeCases")
    void declaredAttestations_noIdentifiers_isEmpty(SchemeCase testCase) {
        assertThat(testCase.check().evaluate(CheckView.of(new OnboardingRequest())).attestations()).isNotNull()
                .isEmpty();
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void declaredAttestations_ownSchemeIdentifierWithNoEvidenceYet_isEmpty(SchemeCase testCase) {
        var request = requestWith(identifier(testCase.scheme(), testCase.sample(), Status.Pending));
        assertThat(testCase.check().evaluate(CheckView.of(request)).attestations()).isNotNull().isEmpty();
    }

    @ParameterizedTest
    @MethodSource("schemeCases")
    void declaredAttestations_ownSchemeIdentifierWithLiveEvidence_carriesItsIdentity(SchemeCase testCase) {
        var id = identifier(testCase.scheme(), testCase.sample(), Status.Verified);
        var evidence = evidence(id, testCase.verificationType(), Instant.now(), null, false);

        assertThat(testCase.check().evaluate(CheckView.of(requestWith(id))).attestations())
                .extracting(AttestationRead::evidenceId, AttestationRead::evidenceType,
                        AttestationRead::attestationType, AttestationRead::support)
                .containsExactly(tuple(evidence.id, evidence.type, AttestationType.PRESENT,
                        AttestationSupport.Supported));
    }

    /// No check declares evidence it does not read: an identifier under one scheme's evidence never leaks into another
    /// scheme's check, exactly like [#evaluate_oneSchemesStatusDoesNotLeakIntoAnother].
    @Test
    void declaredAttestations_oneSchemesEvidenceDoesNotLeakIntoAnother() {
        var kvkId = identifier(KVK_SCHEME, "68750110", Status.Verified);
        evidence(kvkId, EvidenceTypes.REGISTER_EXTRACT, Instant.now(), null, false);
        var leiId = identifier(LEI_SCHEME, "7245009WXYZ123456789", Status.Verified);
        evidence(leiId, GleifEnricher.EVIDENCE_TYPE, Instant.now(), null, false);
        var request = requestWith(kvkId, leiId);

        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).attestations())
                .extracting(AttestationRead::evidenceType).containsExactly(EvidenceTypes.REGISTER_EXTRACT);
        assertThat(new IdentifierLeiVerifiedCheck(List.of()).evaluate(CheckView.of(request)).attestations())
                .extracting(AttestationRead::evidenceType).containsExactly(GleifEnricher.EVIDENCE_TYPE);
    }

    /// A check declares only the evidence its own verdict rests on. An applicant's uploaded document is recorded
    /// against a [LegalEntityIdentifier] too (by `DocumentEvidenceService`), but it is reviewed on its own path and no
    /// scheme verdict reads it, so declaring it would claim a basis this check never had.
    @Test
    void declaredAttestations_documentRecordedAgainstOwnIdentifier_isNotDeclared() {
        var kvkId = identifier(KVK_SCHEME, "68750110", Status.Verified);
        var extract = evidence(kvkId, EvidenceTypes.REGISTER_EXTRACT, Instant.now(), null, false);
        evidence(kvkId, DocumentEvidenceTypes.EVIDENCE_TYPE, Instant.now(), null, false);

        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(requestWith(kvkId))).attestations())
                .extracting(AttestationRead::evidenceId, AttestationRead::evidenceType)
                .containsExactly(tuple(extract.id, extract.type));
    }

    @Test
    void declaredAttestations_supersededOrSoftDeletedEvidence_isExcluded() {
        var id = identifier(KVK_SCHEME, "68750110", Status.Verified);
        evidence(id, EvidenceTypes.REGISTER_EXTRACT, Instant.now().minusSeconds(60), Instant.now(), false);
        evidence(id, EvidenceTypes.REGISTER_EXTRACT, Instant.now(), null, true);
        var current = evidence(id, EvidenceTypes.REGISTER_EXTRACT, Instant.now(), null, false);

        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(requestWith(id))).attestations())
                .extracting(AttestationRead::evidenceId, AttestationRead::evidenceType)
                .containsExactly(tuple(current.id, current.type));
    }

    /// Evidence backing more than one check appears under each.
    ///
    /// @apiNote Evidence links to identifiers n:m through its attestations, so one evidence row can back two identifiers
    ///          at once. A check declares whatever verification attestations the check's own identifiers carry, with no
    ///          evaluator-level deduplication or ownership check, so both checks declare it independently. KvK and KBO
    ///          are the pair used because a register extract is a verification type for both, so the row survives each
    ///          check's own type filter.
    @Test
    void declaredAttestations_oneEvidenceRowReachableFromTwoChecks_appearsUnderBoth() {
        var kvkId = identifier(KVK_SCHEME, "68750110", Status.Verified);
        var kboId = identifier(KBO_SCHEME, "0439291125", Status.Verified);
        var shared = new Evidence();
        shared.id = UUID.randomUUID();
        shared.type = EvidenceTypes.REGISTER_EXTRACT;
        shared.validationStatus = Evidence.Status.Approved;
        shared.source = Evidence.Source.Automatic;
        shared.createdAt = Instant.now();
        kvkId.addEvidence(shared, Set.of(AttestationType.PRESENT));
        kboId.addEvidence(shared, Set.of(AttestationType.PRESENT));
        var request = requestWith(kvkId, kboId);

        assertThat(new IdentifierKvkVerifiedCheck(List.of()).evaluate(CheckView.of(request)).attestations())
                .extracting(AttestationRead::evidenceId, AttestationRead::evidenceType)
                .containsExactly(tuple(shared.id, shared.type));
        assertThat(new IdentifierKboVerifiedCheck(List.of()).evaluate(CheckView.of(request)).attestations())
                .extracting(AttestationRead::evidenceId, AttestationRead::evidenceType)
                .containsExactly(tuple(shared.id, shared.type));
    }

    private static OnboardingRequest requestWith(LegalEntityIdentifier... identifiers) {
        var request = new OnboardingRequest();
        for (var identifier : identifiers) {
            request.addIdentifier(identifier);
        }
        return request;
    }

    private static LegalEntityIdentifier identifier(SchemeUri scheme, String value, Status status) {
        var id = new LegalEntityIdentifier();
        id.identifierUri = new IdentifierUri(scheme, value);
        id.validationStatus = status;
        return id;
    }

    private static Evidence evidence(
            LegalEntityIdentifier owner,
            String type,
            Instant createdAt,
            @Nullable Instant supersededAt,
            boolean deleted) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = type;
        evidence.validationStatus = Evidence.Status.Approved;
        evidence.source = Evidence.Source.Automatic;
        evidence.createdAt = createdAt;
        evidence.supersededAt = supersededAt;
        evidence.deleted = deleted;
        owner.addEvidence(evidence, Set.of(AttestationType.PRESENT));
        return evidence;
    }
}
