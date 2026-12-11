package org.bdinetwork.asr.attribute.internal;

import java.io.InputStream;
import java.time.LocalDate;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.dto.EvidenceCreatorResp;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.NameResolution;
import org.bdinetwork.asr.common.ResolvedName;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.DocumentService;
import org.bdinetwork.asr.document.DocumentTypes;
import org.bdinetwork.asr.document.NewDocument;
import org.bdinetwork.asr.document.RetrievedDocument;
import org.bdinetwork.asr.document.dto.DocumentResp;
import org.bdinetwork.asr.governance.entity.TermsAndConditions;
import org.bdinetwork.asr.governance.entity.TermsAndConditionsSignature;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [TermsAndConditionsSignatureEvidenceDetailsProvider] against a fake [DocumentService]: the
/// degrade case a signed-but-since-deleted document leaves nothing for {@link FakeDocumentService#find} to answer, so
/// `documentId` must be absent from the details map exactly like `fileName` already was.
class TermsAndConditionsSignatureEvidenceDetailsProviderTest {

    private static final UUID DOCUMENT_ID = UUID.randomUUID();
    private static final UUID SIGNER_ID = UUID.randomUUID();

    @Test
    void getDetails_reportsDocumentIdAndFileName_whenTheDocumentIsStillStored() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.of(new DocumentResp(DOCUMENT_ID, DocumentTypes.TERMS_AND_CONDITIONS,
                        "application/pdf", "terms.pdf", 42L, null, null, null))),
                sub -> ResolvedName.known("Alex Applicant"));

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID));

        assertThat(details)
                .containsEntry("documentId", DOCUMENT_ID)
                .containsEntry("fileName", "terms.pdf")
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, "Alex Applicant", NameResolution.Known))
                .doesNotContainKey("signedByResolution");
    }

    @Test
    void getDetails_omitsDocumentIdAndFileName_whenTheDocumentIsNoLongerStored() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()),
                sub -> ResolvedName.known("Alex Applicant"));

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID));

        assertThat(details)
                .doesNotContainKey("documentId")
                .doesNotContainKey("fileName")
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, "Alex Applicant", NameResolution.Known))
                .doesNotContainKey("signedByResolution");
    }

    /// The id is what proves who signed (names are not unique); the name is what an admin reads.
    @Test
    void getDetails_reportsTheSignersIdBesideTheirResolvedName() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()),
                sub -> ResolvedName.known(SIGNER_ID.equals(sub) ? "Alex Applicant" : "someone else"));

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID));

        assertThat(details)
                .containsEntry("signerUserId", SIGNER_ID)
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, "Alex Applicant", NameResolution.Known))
                .doesNotContainKey("signedByResolution");
    }

    @Test
    void getDetails_ofAFormerUser_hasNoSignerNameButKeepsTheId() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()), sub -> ResolvedName.formerUser());

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID));

        assertThat(details).containsEntry("signerUserId", SIGNER_ID)
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, null, NameResolution.FormerUser));
    }

    @Test
    void getDetails_whileTheIdentityProviderFails_isUnavailable() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()), sub -> ResolvedName.unavailable());

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID));

        assertThat(details)
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, null, NameResolution.Unavailable));
    }

    @Test
    void accountHolderDetails_listsEveryKeyThatIdentifiesTheSigner() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()), sub -> ResolvedName.known("Alex Applicant"));

        assertThat(provider.accountHolderDetails()).containsExactlyInAnyOrder("signerUserId", "signedBy");
        assertThat(provider.associationAdminDetails()).isEmpty();
    }

    @Test
    void getDetails_forAProfileReader_omitsSignerUserIdAndSignedByWithoutResolvingTheSigner() {
        var calls = new AtomicInteger();
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.of(new DocumentResp(DOCUMENT_ID, DocumentTypes.TERMS_AND_CONDITIONS,
                        "application/pdf", "terms.pdf", 42L, null, null, null))),
                sub -> {
                    calls.incrementAndGet();
                    return ResolvedName.known("Alex Applicant");
                });

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID), EvidenceAudience.ProfileReader);

        assertThat(calls).hasValue(0);
        assertThat(details)
                .doesNotContainKey("signerUserId")
                .doesNotContainKey("signedBy")
                .containsEntry("version", "1.0.0")
                .containsEntry("documentId", DOCUMENT_ID)
                .containsEntry("fileName", "terms.pdf");
    }

    /// The applicant reading their own onboarding request still sees who signed: the signer is on their side.
    @Test
    void getDetails_forARequestor_namesTheSigner() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()),
                sub -> ResolvedName.known("Alex Applicant"));

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID), EvidenceAudience.Requestor);

        assertThat(details)
                .containsEntry("signerUserId", SIGNER_ID)
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, "Alex Applicant", NameResolution.Known));
    }

    @Test
    void getDetails_forAnAdmin_stillResolvesTheSigner() {
        var provider = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()),
                sub -> ResolvedName.known("Alex Applicant"));

        var details = provider.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID), EvidenceAudience.Admin);

        assertThat(details)
                .containsEntry("signerUserId", SIGNER_ID)
                .containsEntry("signedBy", new EvidenceCreatorResp(SIGNER_ID, "Alex Applicant", NameResolution.Known))
                .containsEntry("version", "1.0.0");
    }

    @Test
    void getDetails_forAProfileReader_dropsExactlyWhatAccountHolderDetailsDeclares() {
        var calls = new AtomicInteger();
        var declaringVersion = new TermsAndConditionsSignatureEvidenceDetailsProvider(
                new FakeDocumentService(Optional.empty()), sub -> {
                    calls.incrementAndGet();
                    return ResolvedName.known("Alex Applicant");
                }) {
            @Override
            public Set<String> accountHolderDetails() {
                return Set.of("version");
            }
        };

        var details = declaringVersion.getDetails(evidenceSigning(DOCUMENT_ID, SIGNER_ID),
                EvidenceAudience.ProfileReader);

        assertThat(details).containsOnlyKeys("signerUserId", "signedBy");
        assertThat(calls).hasValue(1);
    }

    private static Evidence evidenceSigning(UUID documentId, UUID signerId) {
        var terms = new TermsAndConditions();
        terms.version = "1.0.0";
        terms.documentId = documentId;

        var signature = new TermsAndConditionsSignature();
        signature.termsAndConditions = terms;
        signature.signerUserId = signerId;

        var evidence = new Evidence();
        evidence.termsAndConditionsSignature = signature;
        return evidence;
    }

    /// Answers {@link DocumentService#find} with a fixed result and fails any other call — this provider reads through
    /// no other seam of the interface.
    private record FakeDocumentService(Optional<DocumentResp> found) implements DocumentService {

        @Override
        public DocumentResp store(CallerContext caller, NewDocument request, InputStream content) {
            throw new UnsupportedOperationException("not exercised by this provider");
        }

        @Override
        public RetrievedDocument read(CallerContext caller, UUID documentId) {
            throw new UnsupportedOperationException("not exercised by this provider");
        }

        @Override
        public Optional<DocumentResp> find(UUID documentId) {
            return found;
        }

        @Override
        public RetrievedDocument readTrusted(CallerContext caller, UUID documentId, @Nullable UUID evidenceId) {
            throw new UnsupportedOperationException("not exercised by this provider");
        }

        @Override
        public DocumentResp correct(
                CallerContext caller,
                UUID documentId,
                @Nullable String newDocumentTypeCode,
                @Nullable LocalDate newExpiry) {
            throw new UnsupportedOperationException("not exercised by this provider");
        }
    }
}
