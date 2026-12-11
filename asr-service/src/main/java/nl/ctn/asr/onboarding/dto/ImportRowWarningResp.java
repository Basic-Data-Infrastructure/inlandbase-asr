package nl.ctn.asr.onboarding.dto;

import java.util.Map;
import java.util.Objects;

import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.jspecify.annotations.Nullable;

/// A soft rule that fired on a row a bulk import created, as message parameters: a [RowWarningResp] without its
/// sentence.
///
/// @param row    the 1-based sheet row number, the header being row 1
/// @param key    the translation key a client words the warning by
/// @param column the template column of the identifier the warning names, null when it names none
/// @param params the values the message names, by placeholder name (`identifier`)
@Schema(requiredProperties = { "row", "key", "params" })
public record ImportRowWarningResp(int row, String key, @Nullable String column, Map<String, String> params) {

    public ImportRowWarningResp {
        Objects.requireNonNull(key, "key");
        params = Map.copyOf(params);
    }

    /// Returns `warning` without its sentence.
    public static ImportRowWarningResp of(RowWarningResp warning) {
        return new ImportRowWarningResp(warning.row(), warning.key(), warning.column(), warning.params());
    }
}
