package nl.ctn.asr.onboarding.dto;

import java.util.List;
import java.util.UUID;

import org.bdinetwork.asr.backgroundtask.dto.TaskOutcomeResp;
import org.eclipse.microprofile.openapi.annotations.extensions.Extension;
import org.eclipse.microprofile.openapi.annotations.media.Schema;

/// The outcome of a bulk import that created every row: the created request ids and the rows a soft rule warned on.
///
/// @param created  the created onboarding request ids, in sheet order
/// @param warnings the rows a soft rule fired on, empty when the file was clean; a warned row is also in `created`
@Schema(description = "The bulk import created every row.", requiredProperties = { "created",
        "warnings" }, extensions = @Extension(name = TaskOutcomeResp.KEY_EXTENSION, value = BulkImportSucceededResp.KEY))
public record BulkImportSucceededResp(List<UUID> created, List<ImportRowWarningResp> warnings)
        implements
            TaskOutcomeResp {

    /// The outcome key.
    public static final String KEY = "bulkImport.succeeded";

    public BulkImportSucceededResp {
        created = List.copyOf(created);
        warnings = List.copyOf(warnings);
    }

    @Override
    public String key() {
        return KEY;
    }
}
