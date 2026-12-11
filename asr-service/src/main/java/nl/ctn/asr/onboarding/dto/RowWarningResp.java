package nl.ctn.asr.onboarding.dto;

import java.util.Map;
import java.util.Objects;

import org.jspecify.annotations.Nullable;

import com.fasterxml.jackson.annotation.JsonInclude;

/// One persisted row of a successful bulk import that a soft business rule fired on, so the importing admin sees it.
/// The open-request guard is such a rule: another onboarding request is already open for the same business register
/// identifier, which the import allows and warns about.
///
/// @apiNote A warning row leaves the import whole — the upload either passes intake validation and persists every row,
///          or it fails and persists none. Shaped like a row error, so a client words both alike.
/// @param row     the 1-based sheet row number, the header being row 1 and the first data row row 2
/// @param message the warning's English sentence
/// @param key     the translation key a client words the warning by
/// @param column  the template column of the identifier the warning names; omitted when it names none
/// @param params  the values the sentence names, by placeholder name (`identifier`); omitted when empty
@JsonInclude(JsonInclude.Include.NON_NULL)
public record RowWarningResp(
        int row,
        String message,
        String key,
        @Nullable String column,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) Map<String, String> params) {

    public RowWarningResp {
        Objects.requireNonNull(key, "key");
        params = Map.copyOf(params);
    }
}
