package org.bdinetwork.asr.attribute.internal;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.attribute.DocumentEvidenceRepository;
import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.dto.EvidenceCreatorResp;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.internal.persistence.AttestationRepository;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.common.IdentityResolver;
import org.bdinetwork.asr.common.NameResolution;
import org.bdinetwork.asr.common.ResolvedName;
import org.bdinetwork.asr.document.DocumentService;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [EvidenceServiceImpl#toEvidenceResp]: the wire view names the user who recorded the
/// evidence, resolved from `Evidence.createdBy`, so an admin can see who uploaded a document and which version came from
/// whom — and names no one at all to a requestor.
class EvidenceServiceImplTest {

    private static final UUID ARDA = UUID.randomUUID();
    private static final UUID BRAM = UUID.randomUUID();
    private static final UUID GONE = UUID.randomUUID();
    private static final UUID UNREACHABLE = UUID.randomUUID();
    private static final Map<UUID, ResolvedName> NAMES = Map.of(
            ARDA, ResolvedName.known("Arda Yilmaz"),
            BRAM, ResolvedName.known("Bram de Vries"),
            GONE, ResolvedName.formerUser(),
            UNREACHABLE, ResolvedName.unavailable());

    private static final IdentityResolver IDENTITIES = sub -> NAMES.getOrDefault(sub, ResolvedName.formerUser());

    private final EvidenceServiceImpl service = new EvidenceServiceImpl(
            List.of(new AdminJudgementEvidenceDetailsProvider(IDENTITIES)), new EvidenceRepository(),
            new AttestationRepository(), new DocumentEvidenceRepository(),
            unreached(DocumentService.class), (type, key, action, actor, reason, payload) -> {
            },
            IDENTITIES);

    @Test
    @DisplayName("uploader known: name on row")
    void toEvidenceResp_namesTheUploader() {
        var resp = service.toEvidenceResp(uploadedBy(ARDA, Instant.parse("2026-10-13T12:05:00Z")),
                EvidenceAudience.Admin);

        assertThat(resp.createdBy()).isEqualTo(new EvidenceCreatorResp(ARDA, "Arda Yilmaz", NameResolution.Known));
        assertThat(resp.createdAt()).isEqualTo(Instant.parse("2026-10-13T12:05:00Z"));
    }

    @Test
    @DisplayName("each version: own uploader name")
    void toEvidenceResp_namesEachVersionsOwnUploader() {
        var predecessor = uploadedBy(ARDA, Instant.parse("2026-10-13T12:05:00Z"));
        var successor = uploadedBy(BRAM, Instant.parse("2026-10-14T08:30:00Z"));
        predecessor.supersededAt = successor.createdAt;
        predecessor.supersededByEvidenceId = successor.id;

        assertThat(service.toEvidenceResp(predecessor, EvidenceAudience.Admin).createdBy())
                .isEqualTo(new EvidenceCreatorResp(ARDA, "Arda Yilmaz", NameResolution.Known));
        assertThat(service.toEvidenceResp(successor, EvidenceAudience.Admin).createdBy())
                .isEqualTo(new EvidenceCreatorResp(BRAM, "Bram de Vries", NameResolution.Known));
    }

    @Test
    @DisplayName("no uploader: no name")
    void toEvidenceResp_withNoUploader_carriesNoName() {
        var seeded = uploadedBy(null, Instant.parse("2026-10-13T12:05:00Z"));
        seeded.source = Evidence.Source.Automatic;

        assertThat(service.toEvidenceResp(seeded, EvidenceAudience.Admin).createdBy()).isNull();
    }

    @Test
    @DisplayName("register recorded, admin reads: admin named")
    void toEvidenceResp_recordedByTheRegister_namesTheAdminToAnAdmin() {
        assertThat(service.toEvidenceResp(judgedBy(BRAM), EvidenceAudience.Admin).createdBy())
                .isEqualTo(new EvidenceCreatorResp(BRAM, "Bram de Vries", NameResolution.Known));
    }

    /// A requestor learns from the source that the register recorded it, never which admin did.
    @Test
    @DisplayName("register recorded, requestor reads: no one named")
    void toEvidenceResp_recordedByTheRegister_namesNoOneToTheRequestor() {
        var resp = service.toEvidenceResp(judgedBy(BRAM), EvidenceAudience.Requestor);

        assertThat(resp.createdBy()).isNull();
        assertThat(resp.source()).isEqualTo(Evidence.Source.ByAdmin);
    }

    /// Only an admin sees names: a requestor reading their own side's upload learns the source and the time, not who.
    @Test
    @DisplayName("participant upload, requestor reads: no one named")
    void toEvidenceResp_forTheRequestor_namesNotEvenTheirOwnUploader() {
        var resp = service.toEvidenceResp(uploadedBy(ARDA, Instant.parse("2026-10-13T12:05:00Z")),
                EvidenceAudience.Requestor);

        assertThat(resp.createdBy()).isNull();
        assertThat(resp.source()).isEqualTo(Evidence.Source.ByParticipant);
        assertThat(resp.createdAt()).isEqualTo(Instant.parse("2026-10-13T12:05:00Z"));
    }

    @Test
    @DisplayName("former user: id, no name")
    void toEvidenceResp_ofAFormerUser_carriesTheirIdWithoutAName() {
        var resp = service.toEvidenceResp(uploadedBy(GONE, Instant.parse("2026-10-13T12:05:00Z")),
                EvidenceAudience.Admin);

        assertThat(resp.createdBy()).isEqualTo(new EvidenceCreatorResp(GONE, null, NameResolution.FormerUser));
    }

    /// The identity provider failing to answer is not the user being gone: a portal says the name is unavailable for
    /// now rather than calling a living user a former one.
    @Test
    @DisplayName("IdP down: name unavailable")
    void toEvidenceResp_whileTheIdentityProviderFails_saysTheNameIsUnavailable() {
        var resp = service.toEvidenceResp(uploadedBy(UNREACHABLE, Instant.parse("2026-10-13T12:05:00Z")),
                EvidenceAudience.Admin);

        assertThat(resp.createdBy()).isEqualTo(new EvidenceCreatorResp(UNREACHABLE, null, NameResolution.Unavailable));
    }

    /// The judge of an admin judgement is an association admin: a requestor reading the request sees the verdict, when
    /// it was given and why, but not who gave it.
    @Test
    @DisplayName("requestor reads: judge left out")
    void toEvidenceResp_forTheRequestor_leavesTheJudgeOut() {
        var details = service.toEvidenceResp(judgedBy(BRAM), EvidenceAudience.Requestor).details();

        assertThat(details).doesNotContainKey("judgedBy").containsEntry("rationale", "Verified by phone.")
                .containsKey("judgedAt");
    }

    /// The service must route through the audience-aware details: a requestor read never reaches the identity provider,
    /// so an outage there costs a requestor nothing.
    @Test
    @DisplayName("requestor reads: identity resolver never called")
    void toEvidenceResp_forTheRequestor_neverResolvesAnyone() {
        IdentityResolver failing = sub -> {
            throw new AssertionError("identity resolver called for " + sub);
        };
        var requestorService = new EvidenceServiceImpl(
                List.of(new AdminJudgementEvidenceDetailsProvider(failing)), new EvidenceRepository(),
                new AttestationRepository(), new DocumentEvidenceRepository(),
                unreached(DocumentService.class), (type, key, action, actor, reason, payload) -> {
                },
                failing);

        var resp = requestorService.toEvidenceResp(judgedBy(BRAM), EvidenceAudience.Requestor);

        assertThat(resp.details()).doesNotContainKey("judgedBy");
        assertThat(resp.createdBy()).isNull();
    }

    @Test
    @DisplayName("admin reads: judge named")
    void toEvidenceResp_forAnAdmin_namesTheJudge() {
        var details = service.toEvidenceResp(judgedBy(BRAM), EvidenceAudience.Admin).details();

        assertThat(details).containsEntry("judgedBy",
                new EvidenceCreatorResp(BRAM, "Bram de Vries", NameResolution.Known));
    }

    private static Evidence judgedBy(UUID admin) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = Evidence.Status.Approved;
        evidence.createdBy = admin;
        evidence.createdAt = Instant.parse("2026-10-14T08:30:00Z");
        evidence.reason = "Verified by phone.";
        return evidence;
    }

    private static Evidence uploadedBy(@Nullable UUID createdBy, Instant createdAt) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = "ChamberOfCommerceExtract";
        evidence.source = Evidence.Source.ByParticipant;
        evidence.validationStatus = Evidence.Status.Pending;
        evidence.createdBy = createdBy;
        evidence.createdAt = createdAt;
        return evidence;
    }

    /// A collaborator that mapping evidence to its wire view never calls; any call fails the test loudly.
    private static <T> T unreached(Class<T> type) {
        return type
                .cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] { type }, (proxy, method, args) -> {
                    throw new UnsupportedOperationException(method.getName());
                }));
    }
}
