package nl.ctn.asr.onboarding;

import java.time.Duration;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;

/// The row-count and upload-size caps [BulkImportService] enforces before parsing a bulk-import spreadsheet, and the
/// timeout of its commit, configurable under `bulkimport`.
@ConfigMapping(prefix = "bulkimport")
public interface BulkImportLimits {

    /// Returns the maximum number of data rows one upload may contain; an upload with more rows is rejected.
    @WithDefault("500")
    int maxRows();

    /// Returns the maximum accepted upload size in bytes; a stream exceeding it is rejected before parsing.
    @WithDefault("5242880")
    long maxUploadBytes();

    /// Returns the timeout of the transaction a bulk import's commit runs in; a commit exceeding it rolls back.
    ///
    /// @apiNote Keep it below `asr.background-task.stale-after`, or a commit already reported as lost can still finish.
    @WithDefault("PT10M")
    Duration transactionTimeout();
}
