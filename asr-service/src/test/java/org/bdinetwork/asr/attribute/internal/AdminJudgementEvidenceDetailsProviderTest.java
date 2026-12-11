package org.bdinetwork.asr.attribute.internal;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.dto.EvidenceCreatorResp;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.NameResolution;
import org.bdinetwork.asr.common.ResolvedName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [AdminJudgementEvidenceDetailsProvider]: it reports who judged, when, and the rationale
/// either way, and the examined artefact only when the judgement carries one.
class AdminJudgementEvidenceDetailsProviderTest {

    private final AdminJudgementEvidenceDetailsProvider provider = new AdminJudgementEvidenceDetailsProvider(
            sub -> ResolvedName.known("Annelies Admin"));

    @Test
    void supports_onlyTheAdminJudgementType() {
        assertThat(provider.supports(EvidenceTypes.ADMIN_JUDGEMENT)).isTrue();
        assertThat(provider.supports(EvidenceTypes.REGISTER_EXTRACT)).isFalse();
    }

    @Test
    void getDetails_withAnExaminedArtefact_reportsIt() {
        var judgedBy = UUID.randomUUID();
        var judgedAt = Instant.now();
        var examined = UUID.randomUUID();

        var evidence = new Evidence();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.createdBy = judgedBy;
        evidence.createdAt = judgedAt;
        evidence.reason = "Verified by phone with the chamber of commerce.";
        evidence.examinedEvidenceId = examined;

        var details = provider.getDetails(evidence);

        assertThat(details)
                .containsEntry("judgedBy", new EvidenceCreatorResp(judgedBy, "Annelies Admin", NameResolution.Known))
                .containsEntry("judgedAt", judgedAt)
                .containsEntry("rationale", "Verified by phone with the chamber of commerce.")
                .containsEntry("examinedEvidenceId", examined);
    }

    /// A judgement with no examined artefact is equally valid: the key is absent, not present with a null value.
    @Test
    void getDetails_withNoExaminedArtefact_omitsTheKey() {
        var evidence = new Evidence();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.createdBy = UUID.randomUUID();
        evidence.createdAt = Instant.now();
        evidence.reason = "Register checked manually.";

        var details = provider.getDetails(evidence);

        assertThat(details)
                .containsEntry("judgedBy",
                        new EvidenceCreatorResp(evidence.createdBy, "Annelies Admin", NameResolution.Known))
                .containsKeys("judgedAt", "rationale")
                .doesNotContainKey("examinedEvidenceId");
    }

    @Test
    void getDetails_ofAFormerUser_hasNoNameButKeepsTheIdAndResolution() {
        var admin = UUID.randomUUID();
        var details = new AdminJudgementEvidenceDetailsProvider(sub -> ResolvedName.formerUser())
                .getDetails(judgedBy(admin));

        assertThat(details).containsEntry("judgedBy", new EvidenceCreatorResp(admin, null, NameResolution.FormerUser))
                .doesNotContainKeys("judgedById", "judgedByResolution");
    }

    @Test
    void getDetails_whileTheIdentityProviderFails_isUnavailable() {
        var admin = UUID.randomUUID();
        var details = new AdminJudgementEvidenceDetailsProvider(sub -> ResolvedName.unavailable())
                .getDetails(judgedBy(admin));

        assertThat(details).containsEntry("judgedBy", new EvidenceCreatorResp(admin, null, NameResolution.Unavailable));
    }

    /// The judge's id, name and resolution are staff identity, all inside the one `judgedBy` value the requestor
    /// audience strips.
    @Test
    void associationAdminDetails_listsEveryKeyThatIdentifiesTheJudge() {
        assertThat(provider.associationAdminDetails()).containsExactly("judgedBy");
    }

    /// The requestor never sees the judge, so the identity provider is not asked for them at all.
    @Test
    void getDetails_forARequestor_omitsJudgedByWithoutResolvingTheJudge() {
        var calls = new AtomicInteger();
        var counting = new AdminJudgementEvidenceDetailsProvider(sub -> {
            calls.incrementAndGet();
            return ResolvedName.known("Annelies Admin");
        });

        var details = counting.getDetails(judgedBy(UUID.randomUUID()), EvidenceAudience.Requestor);

        assertThat(calls).hasValue(0);
        assertThat(details).doesNotContainKey("judgedBy").containsKeys("judgedAt", "rationale");
    }

    @Test
    void getDetails_forAnAdmin_stillResolvesTheJudge() {
        var admin = UUID.randomUUID();

        assertThat(provider.getDetails(judgedBy(admin), EvidenceAudience.Admin)).containsEntry("judgedBy",
                new EvidenceCreatorResp(admin, "Annelies Admin", NameResolution.Known));
    }

    /// The requestor view is derived from the declared admin keys, not from a second hand-kept list: whatever the
    /// provider declares disappears, and the judge is looked up only while `judgedBy` is not declared.
    @Test
    void getDetails_forARequestor_dropsExactlyWhatAssociationAdminDetailsDeclares() {
        var calls = new AtomicInteger();
        var declaringRationale = new AdminJudgementEvidenceDetailsProvider(sub -> {
            calls.incrementAndGet();
            return ResolvedName.known("Annelies Admin");
        }) {
            @Override
            public Set<String> associationAdminDetails() {
                return Set.of("rationale", "judgedAt");
            }
        };

        var evidence = judgedBy(UUID.randomUUID());
        evidence.examinedEvidenceId = UUID.randomUUID();

        var details = declaringRationale.getDetails(evidence, EvidenceAudience.Requestor);

        assertThat(details).containsOnlyKeys("judgedBy", "examinedEvidenceId");
        assertThat(calls).hasValue(1);
    }

    private static Evidence judgedBy(UUID admin) {
        var evidence = new Evidence();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.createdBy = admin;
        evidence.createdAt = Instant.now();
        evidence.reason = "Checked.";
        return evidence;
    }
}
