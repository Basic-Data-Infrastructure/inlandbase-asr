package org.bdinetwork.asr.onboarding.internal;

import java.util.List;
import java.util.UUID;

import jakarta.transaction.Status;

import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Only a confirmed rollback deletes the minted accounts: a commit keeps them, and an outcome that may still have
/// committed (unknown, heuristic) keeps them too, rather than stranding committed requests without their accounts.
class MintedAccountsRollbackCompensationTest {

    private final FakeApplicantAccountProvisioner provisioner = new FakeApplicantAccountProvisioner();
    private final List<UUID> minted = List.of(UUID.randomUUID(), UUID.randomUUID());
    private final MintedAccountsRollbackCompensation compensation = new MintedAccountsRollbackCompensation(provisioner,
            minted);

    @Test
    void afterCompletion_rolledBack_deletesEveryMintedAccount() {
        compensation.afterCompletion(Status.STATUS_ROLLEDBACK);

        assertThat(provisioner.deletedSubs()).containsExactlyElementsOf(minted);
    }

    @ParameterizedTest
    @ValueSource(ints = { Status.STATUS_COMMITTED, Status.STATUS_UNKNOWN, Status.STATUS_NO_TRANSACTION })
    void afterCompletion_notAConfirmedRollback_keepsTheAccounts(int status) {
        compensation.afterCompletion(status);

        assertThat(provisioner.deletedSubs()).isEmpty();
    }
}
