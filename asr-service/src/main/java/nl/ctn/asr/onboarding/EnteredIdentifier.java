package nl.ctn.asr.onboarding;

import org.bdinetwork.asr.common.SchemeDisplay;
import org.bdinetwork.asr.common.SchemeUri;
import org.jspecify.annotations.Nullable;

/// A business register identifier as the admin typed it into a sheet row or the single form, not as intake minted it.
///
/// @param value the identifier as typed, trimmed: `0456.789.232`, or the register entry `München HRB 12345`
/// @param label `value` as a sentence names it, behind its register's prefix: `KBO 0456.789.232`; a register entry names
///              its own register and is its own label
record EnteredIdentifier(String value, String label) {

    private static final SchemeDisplay SCHEMES = SchemeDisplay.defaults();

    /// A number typed for `scheme`, labelled with the scheme's display prefix.
    static EnteredIdentifier number(SchemeUri scheme, String typed) {
        var value = typed.strip();
        return new EnteredIdentifier(value, SCHEMES.prefix(scheme).map(prefix -> prefix + " " + value).orElse(value));
    }

    /// A German register entry, `München HRB 12345`: the number identifies a company only together with its court and
    /// register type.
    static EnteredIdentifier registerEntry(@Nullable String court, String registerType, String number) {
        var entry = (court == null || court.isBlank() ? "" : court.strip() + " ") + registerType.strip() + " "
                + number.strip();
        return new EnteredIdentifier(entry, entry);
    }
}
