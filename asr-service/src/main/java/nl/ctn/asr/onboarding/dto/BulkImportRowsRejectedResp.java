package nl.ctn.asr.onboarding.dto;

import java.util.List;

import org.bdinetwork.asr.backgroundtask.dto.TaskOutcomeResp;
import org.eclipse.microprofile.openapi.annotations.extensions.Extension;
import org.eclipse.microprofile.openapi.annotations.media.Schema;

/// The outcome of a bulk import whose commit-time gate rejected rows; nothing was persisted.
///
/// @param errors the row errors, addressed as the upload's 400 addresses them
@Schema(description = "The bulk import's commit rejected rows and persisted nothing.", requiredProperties = {
        "errors" }, extensions = @Extension(name = TaskOutcomeResp.KEY_EXTENSION, value = BulkImportRowsRejectedResp.KEY))
public record BulkImportRowsRejectedResp(List<ImportRowErrorResp> errors) implements TaskOutcomeResp {

    /// The outcome key.
    public static final String KEY = "bulkImport.rowsRejected";

    public BulkImportRowsRejectedResp {
        errors = List.copyOf(errors);
    }

    @Override
    public String key() {
        return KEY;
    }
}
