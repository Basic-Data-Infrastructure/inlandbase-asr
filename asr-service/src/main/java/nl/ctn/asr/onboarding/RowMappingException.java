package nl.ctn.asr.onboarding;

import java.util.Map;

/// Thrown when one spreadsheet row cannot be mapped to an intake request, for instance when it carries no usable
/// business register identifier.
///
/// @apiNote [ImportRowMapper#map] catches this and reports it as [ImportRowMapper.MappedRow#unmappableReason] and
///          [ImportRowMapper.MappedRow#unmappableColumn], so it never escapes the mapper.
public class RowMappingException extends RuntimeException {

    private final RowMappingReason reason;
    private final String column;
    private final Map<String, String> params;

    /// @param reason why the row cannot be mapped; its English sentence becomes this exception's message
    /// @param column the template column the admin has to fix
    public RowMappingException(RowMappingReason reason, String column) {
        this(reason, column, Map.of());
    }

    /// @param reason why the row cannot be mapped; its English sentence becomes this exception's message
    /// @param column the template column the admin has to fix
    /// @param params the values the reason's sentence interpolates, such as the register types a cell may hold
    public RowMappingException(RowMappingReason reason, String column, Map<String, String> params) {
        super(reason.message());
        this.reason = reason;
        this.column = column;
        this.params = Map.copyOf(params);
    }

    /// @param reason why the row cannot be mapped; its English sentence becomes this exception's message
    /// @param column the template column the admin has to fix
    /// @param cause  the refusal underneath the reason, such as minting's rejection of the identifier value
    public RowMappingException(RowMappingReason reason, String column, Throwable cause) {
        super(reason.message(), cause);
        this.reason = reason;
        this.column = column;
        this.params = Map.of();
    }

    /// Why the row cannot be mapped.
    public RowMappingReason reason() {
        return reason;
    }

    /// The values the reason's sentence interpolates; empty when it has none.
    public Map<String, String> params() {
        return params;
    }

    /// The template column the admin has to fix.
    public String column() {
        return column;
    }
}
