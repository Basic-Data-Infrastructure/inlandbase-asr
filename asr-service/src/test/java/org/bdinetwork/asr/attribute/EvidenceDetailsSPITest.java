package org.bdinetwork.asr.attribute;

import java.util.Map;
import java.util.Set;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the default [EvidenceDetailsSPI#getDetails(Evidence, EvidenceAudience)]: a requestor gets
/// every detail except exactly the keys the provider declares in [EvidenceDetailsSPI#associationAdminDetails()]; a
/// profile reader also loses those in [EvidenceDetailsSPI#accountHolderDetails()].
class EvidenceDetailsSPITest {

    private static final Map<String, Object> DETAILS = Map.of("judgedBy", "a", "reviewedBy", "b", "rationale", "r");

    private static EvidenceDetailsSPI provider(Set<String> adminKeys) {
        return provider(adminKeys, Set.of());
    }

    private static EvidenceDetailsSPI provider(Set<String> adminKeys, Set<String> accountHolderKeys) {
        return new EvidenceDetailsSPI() {
            @Override
            public Set<String> accountHolderDetails() {
                return accountHolderKeys;
            }

            @Override
            public boolean supports(String type) {
                return true;
            }

            @Override
            public Map<String, Object> getDetails(Evidence evidence) {
                return DETAILS;
            }

            @Override
            public Set<String> associationAdminDetails() {
                return adminKeys;
            }
        };
    }

    @Test
    void requestor_losesExactlyTheDeclaredAdminKeys() {
        var details = provider(Set.of("judgedBy", "reviewedBy")).getDetails(new Evidence(), EvidenceAudience.Requestor);

        assertThat(details).containsOnlyKeys("rationale");
    }

    @Test
    void requestor_losesOnlyWhatIsDeclared() {
        var details = provider(Set.of("reviewedBy")).getDetails(new Evidence(), EvidenceAudience.Requestor);

        assertThat(details).containsOnlyKeys("judgedBy", "rationale");
    }

    @Test
    void admin_getsEveryDetail() {
        var details = provider(Set.of("judgedBy", "reviewedBy")).getDetails(new Evidence(), EvidenceAudience.Admin);

        assertThat(details).containsOnlyKeys("judgedBy", "reviewedBy", "rationale");
    }

    @Test
    void requestor_ofAProviderDeclaringNone_getsEveryDetail() {
        var details = provider(Set.of()).getDetails(new Evidence(), EvidenceAudience.Requestor);

        assertThat(details).containsOnlyKeys("judgedBy", "reviewedBy", "rationale");
    }

    @Test
    void requestor_keepsTheAccountHolderKeys() {
        var details = provider(Set.of("judgedBy"), Set.of("reviewedBy"))
                .getDetails(new Evidence(), EvidenceAudience.Requestor);

        assertThat(details).containsOnlyKeys("reviewedBy", "rationale");
    }

    @Test
    void profileReader_losesBothTheAdminAndTheAccountHolderKeys() {
        var details = provider(Set.of("judgedBy"), Set.of("reviewedBy"))
                .getDetails(new Evidence(), EvidenceAudience.ProfileReader);

        assertThat(details).containsOnlyKeys("rationale");
    }

    @Test
    void admin_keepsTheAccountHolderKeys() {
        var details = provider(Set.of("judgedBy"), Set.of("reviewedBy"))
                .getDetails(new Evidence(), EvidenceAudience.Admin);

        assertThat(details).containsOnlyKeys("judgedBy", "reviewedBy", "rationale");
    }
}
