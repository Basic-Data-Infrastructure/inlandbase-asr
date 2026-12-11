package org.bdinetwork.asr.onboarding;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceLifecycleAction;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue.AttestationDeclaration;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.LegalEntityIdentifiers;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.ReachedAttributes;
import org.bdinetwork.asr.attribute.dto.EvidenceDetailsResp;
import org.bdinetwork.asr.attribute.dto.EvidenceResp;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.RetrievedDocument;
import org.bdinetwork.asr.governance.entity.TermsAndConditionsSignature;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of the new-fact writer over an [OnboardingRequest] ([OnboardingRequestWriter], ADR-00030 ruling
/// 3, reshaped by COMP-291): the write path that *adds* derived identifiers to a request (attach a new-scheme
/// identifier, overwrite the identifier already under a scheme in place, inherit trust from the source, land a note as
/// the Evidence reason) and resolves an existing identifier for the append path. It sees only facts the guard already
/// let through, so — like the deleted per-kind recorders it took over from — it never blocks; the write cases here moved
/// from `PlainEvidenceWriterTest`.
class OnboardingRequestWriterTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");

    private final RecordingEvidenceService evidenceService = new RecordingEvidenceService();

    @Test
    void writeIdentifier_newScheme_derivedFromVerifiedSource_attachesVerifiedAsAutomaticEvidence() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Verified));
        var euid = new IdentifierUri(EUID, "NLNHR.68750110");

        writer().writeIdentifier(request, euid, new IdentifierUri(KVK, "68750110"),
                NlEuidEnricher.EVIDENCE_TYPE, null);

        assertThat(request.legalEntityIdentifiersViaJoin()).extracting(id -> id.identifierUri).contains(euid);
        // The derived EUID inherits Verified from its verified national source (ADR-00026).
        assertThat(recorded(request, euid).validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
        assertThat(evidenceService.recorded).hasSize(1);
        assertThat(evidenceService.recorded.getFirst().newEvidence.source()).isEqualTo(Evidence.Source.Automatic);
    }

    @Test
    void writeIdentifier_newScheme_derivedFromUnverifiedSource_landsPending() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        var euid = new IdentifierUri(EUID, "NLNHR.68750110");

        writer().writeIdentifier(request, euid, new IdentifierUri(KVK, "68750110"),
                NlEuidEnricher.EVIDENCE_TYPE, null);

        assertThat(evidenceService.recorded).hasSize(1);
        // A derivation may never claim a verification its source has not earned: Pending source -> Pending derivation.
        assertThat(recorded(request, euid).validationStatus).isEqualTo(AttributeWithEvidence.Status.Pending);
    }

    @Test
    void writeIdentifier_withExistingEvidence_linksEvidenceWithoutCreatingNewEvidence() {
        var kvk = identifier(KVK, "68750110", AttributeWithEvidence.Status.Verified);
        var request = requestWith(kvk);
        var extractEvidence = new Evidence();
        extractEvidence.type = EvidenceTypes.REGISTER_EXTRACT;
        extractEvidence.source = Evidence.Source.Automatic;
        extractEvidence.validationStatus = Evidence.Status.Approved;
        kvk.addEvidence(extractEvidence, List.of(AttestationType.PRESENT, AttestationType.ACTIVE));

        var rsin = new IdentifierUri(RSIN, "857724694");
        writer().writeIdentifier(request, rsin, new IdentifierUri(KVK, "68750110"), extractEvidence);

        assertThat(evidenceService.recorded).isEmpty(); // No new evidence created
        var rsinIdentifier = recorded(request, rsin);
        assertThat(rsinIdentifier.validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
        assertThat(rsinIdentifier.getEvidences()).containsExactly(extractEvidence);
        assertThat(rsinIdentifier.getAttestations()).singleElement()
                .satisfies(att -> assertThat(att.attestationType).isEqualTo(AttestationType.DERIVED));
    }

    /// The overwrite path: when an identifier under that scheme is already present (the guard only lets an unverified
    /// earlier derivation reach the writer here), the writer replaces it in place — no duplicate row appears.
    @Test
    void writeIdentifier_schemeAlreadyPresent_overwrittenInPlace() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(identifier(RSIN, "333333333", AttributeWithEvidence.Status.Pending));

        writer().writeIdentifier(request, new IdentifierUri(RSIN, "857724694"), new IdentifierUri(KVK, "68750110"),
                EvidenceTypes.REGISTER_EXTRACT, null);

        var rsins = request.legalEntityIdentifiersViaJoin().stream()
                .filter(id -> id.identifierUri.scheme().equals(RSIN)).toList();
        assertThat(rsins).hasSize(1);
        assertThat(rsins.getFirst().identifierUri.value()).isEqualTo("857724694");
    }

    /// COMP-193 — a derivation can carry a caller-readable note (e.g. the GLEIF registration status of a found LEI);
    /// the writer hands it to the Evidence write as the `reason`, so the admin sees WHY/HOW the value was derived.
    @Test
    void writeIdentifier_derivedWithNote_landsNoteAsEvidenceReason() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        var lei = new IdentifierUri(new SchemeUri("urn:iso6523:0199"), "724500XQ0D59JOI0P785");

        writer().writeIdentifier(request, lei, new IdentifierUri(KVK, "68750110"), GleifEnricher.EVIDENCE_TYPE,
                "GLEIF registration status: LAPSED");

        assertThat(evidenceService.recorded).singleElement()
                .matches(call -> "GLEIF registration status: LAPSED".equals(call.newEvidence.reason()));
    }

    /// The resolution path the append writers use: `require` returns the identifier the request carries.
    @Test
    void require_identifierOnRequest_returnsIt() {
        var kvk = identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending);
        var request = requestWith(kvk);

        assertThat(writer().require(request, new IdentifierUri(KVK, "68750110"))).isSameAs(kvk);
    }

    /// Fail-fast contract: resolving an identifier the request does not carry is a programming error (a fact
    /// referencing a value no earlier fact created), so `require` throws rather than returning null.
    @Test
    void require_identifierNotOnRequest_throws() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));

        assertThatThrownBy(() -> writer().require(request, new IdentifierUri(RSIN, "857724694")))
                .isInstanceOf(IllegalStateException.class);
    }

    /// Resolves `derived` for every write, the Attestation Type each writer path here records.
    private static final AttestationTypeResolver DERIVED = new AttestationTypeResolver() {
        @Override
        public Set<AttestationDeclaration> declarationsFor(String evidenceType, @Nullable String intakeCountry) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Set<String> attestationTypes(
                String evidenceType,
                @Nullable String intakeCountry,
                LegalEntityIdentifier identifier) {
            return Set.of(AttestationType.DERIVED);
        }

        @Override
        public Set<String> attestationTypes(
                String evidenceType,
                @Nullable String intakeCountry,
                OnboardingDecisionAttribute attribute) {
            throw new UnsupportedOperationException();
        }
    };

    private OnboardingRequestWriter writer() {
        return new OnboardingRequestWriter(evidenceService, new NoopIdentifierRepository(), DERIVED);
    }

    private static OnboardingRequest requestWith(LegalEntityIdentifier identifier) {
        var request = new OnboardingRequest();
        request.addIdentifier(identifier);
        return request;
    }

    private static LegalEntityIdentifier recorded(OnboardingRequest request, IdentifierUri uri) {
        return request.legalEntityIdentifiersViaJoin().stream().filter(id -> id.identifierUri.equals(uri)).findFirst()
                .orElseThrow();
    }

    private static LegalEntityIdentifier identifier(
            SchemeUri scheme,
            String value,
            AttributeWithEvidence.Status status) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = status;
        return identifier;
    }

    /// Captures every [EvidenceService#record] call and — like the real seam — links the created Evidence to the
    /// identifier. All other seam methods are unused by the writer.
    private static final class RecordingEvidenceService implements EvidenceService {

        private record Recorded(LegalEntityIdentifier identifier, NewEvidence newEvidence) {
        }

        private final List<Recorded> recorded = new ArrayList<>();

        @Override
        public Evidence record(
                LegalEntityIdentifier identifier,
                NewEvidence newEvidence,
                Collection<String> attestationTypes) {
            recorded.add(new Recorded(identifier, newEvidence));
            var evidence = new Evidence();
            evidence.source = newEvidence.source();
            evidence.validationStatus = newEvidence.validationStatus();
            evidence.type = newEvidence.type();
            identifier.addEvidence(evidence, attestationTypes);
            return evidence;
        }

        @Override
        public void link(
                LegalEntityIdentifier identifier,
                Evidence evidence,
                Collection<String> attestationTypes) {
            identifier.addEvidence(evidence, attestationTypes);
        }

        @Override
        public List<EvidenceResp> listEvidence(LegalEntityIdentifier identifier, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public EvidenceResp toEvidenceResp(Evidence evidence, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<String, Object> detailsOf(UUID evidenceId, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void changeStatus(UUID evidenceId, Evidence.Status target, @Nullable String reason, String actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void removeAttestation(ReachedAttributes reached, UUID evidenceId, UUID attestationId, Actor actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void transition(
                ReachedAttributes reached,
                UUID evidenceId,
                EvidenceLifecycleAction action,
                String reason,
                Actor actor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public @Nullable EvidenceDetailsResp evidenceDetailsFor(
                Collection<LegalEntityIdentifier> identifiers,
                EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<UUID, EvidenceDetailsResp> latestControlEvidence(
                Map<UUID, ? extends Collection<LegalEntityIdentifier>> identifiersByRequestId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Evidence record(
                OnboardingDecisionAttribute attribute,
                NewEvidence newEvidence,
                Collection<String> attestationTypes) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void linkSignature(Evidence evidence, TermsAndConditionsSignature signature) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void linkDocument(Evidence evidence, UUID documentId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public List<EvidenceResp> listEvidence(OnboardingDecisionAttribute signed, EvidenceAudience audience) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Map<UUID, Set<UUID>> evidenceIdsByDocument(Collection<UUID> evidenceIds) {
            throw new UnsupportedOperationException();
        }

        @Override
        public RetrievedDocument downloadDocument(
                OnboardingDecisionAttribute signed,
                UUID evidenceId,
                CallerContext caller) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Optional<Evidence> findAmongIdentifiers(Collection<LegalEntityIdentifier> identifiers, UUID evidenceId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean belongsToAny(
                Collection<LegalEntityIdentifier> identifiers,
                Collection<OnboardingDecisionAttribute> decisionAttributes,
                UUID evidenceId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public Optional<Evidence> replaceableDocumentEvidence(LegalEntityIdentifier identifier, String evidenceType) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void supersede(Evidence predecessor, Evidence successor) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void auditUpload(
                Evidence evidence,
                UUID documentId,
                String fileName,
                @Nullable Evidence superseded,
                Actor actor) {
            throw new UnsupportedOperationException();
        }
    }

    /// A seam whose writes are no-ops — the writer's unit test does not touch a database.
    private static final class NoopIdentifierRepository implements LegalEntityIdentifiers {

        @Override
        public List<LegalEntityIdentifier> findByIdentifierUri(IdentifierUri identifierUri) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean existsById(UUID id) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void write(LegalEntityIdentifier identifier) {
            // no database in this unit test
        }

        @Override
        public void writeAndFlush(LegalEntityIdentifier identifier) {
            // no database in this unit test
        }
    }
}
