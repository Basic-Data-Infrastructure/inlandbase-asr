package nl.ctn.asr.onboarding.dto;

import java.util.Map;
import java.util.Objects;

import com.fasterxml.jackson.annotation.JsonInclude;

/// A soft business rule that fired on a request an admin created through the single form, worded for that admin.
///
/// @param message the warning's English sentence
/// @param key     the translation key a client words the warning by
/// @param params  the values the sentence names, by placeholder name (`identifier`); omitted when empty
@JsonInclude(JsonInclude.Include.NON_NULL)
public record RequestWarningResp(
        String message,
        String key,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) Map<String, String> params) {

    public RequestWarningResp {
        Objects.requireNonNull(key, "key");
        params = Map.copyOf(params);
    }

    /// The warning of a row-less import result, its column dropped: the single form names its own identifier field.
    public static RequestWarningResp of(RowWarningResp warning) {
        return new RequestWarningResp(warning.message(), warning.key(), warning.params());
    }
}
