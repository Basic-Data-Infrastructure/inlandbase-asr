package nl.ctn.asr.onboarding.dto;

import org.bdinetwork.asr.backgroundtask.dto.TaskOutcomeResp;
import org.eclipse.microprofile.openapi.annotations.extensions.Extension;
import org.eclipse.microprofile.openapi.annotations.media.Schema;

/// The outcome of a bulk import that failed on the identity service (Keycloak), down or refusing an account; nothing
/// was persisted.
@Schema(description = "The bulk import failed on the identity service and persisted nothing.", extensions = @Extension(name = TaskOutcomeResp.KEY_EXTENSION, value = BulkImportIdentityServiceUnavailableResp.KEY))
public record BulkImportIdentityServiceUnavailableResp() implements TaskOutcomeResp {

    /// The outcome key.
    public static final String KEY = "bulkImport.identityServiceUnavailable";

    @Override
    public String key() {
        return KEY;
    }
}
