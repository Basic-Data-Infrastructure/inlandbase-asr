package nl.ctn.asr.onboarding.dto;

import java.util.Map;

import org.bdinetwork.asr.error.ViolationError;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.jspecify.annotations.Nullable;

/// A row error of a bulk import, as message parameters: the upload 400's [ViolationError] without its sentence.
///
/// @param field  the row-scoped API field, `row[N].<apiField>`
/// @param key    the translation key a client words the error by
/// @param column the template column of the cell to fix, null when the error maps to none
/// @param params the values the message names, by placeholder name
@Schema(requiredProperties = { "field", "key", "params" })
public record ImportRowErrorResp(String field, String key, @Nullable String column, Map<String, String> params) {

    public ImportRowErrorResp {
        params = Map.copyOf(params);
    }

    /// Returns `error` without its sentence.
    public static ImportRowErrorResp of(ViolationError error) {
        return new ImportRowErrorResp(error.field(), error.key(), error.column(), error.params());
    }
}
