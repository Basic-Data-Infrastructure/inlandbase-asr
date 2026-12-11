package nl.ctn.asr.onboarding;

/// Why [ImportRowMapper] could not resolve a spreadsheet row to an identifier. Each reason is one row error the admin
/// portal translates by its [#key], falling back to the fixed English [#message] when its catalog has no sentence.
///
/// @apiNote Every [#key] has a sentence in each portal-shared locale catalog; `RowMappingReasonCatalogTest` fails the
///          build when one is missing.
public enum RowMappingReason {

    /// The row fills none of the KvK, KBO or Registernummer columns.
    NO_IDENTIFIER("import.row.noIdentifier", "Row has no KvK, KBO or register number identifier"),

    /// A German row whose Registerart is blank or not one of the six register types. The row error carries the allowed
    /// types as the `allowedValues` param.
    UNKNOWN_REGISTERART("import.row.unknownRegisterart", "German register row has a blank or unknown Registerart"),

    /// A German register row whose Registergericht is blank or not in the BRIS court table.
    UNKNOWN_REGISTERGERICHT("import.row.unknownRegistergericht",
            "German register row has a blank or unknown Registergericht"),

    /// The identifier cell is filled, but minting refuses its value: nothing is left once separators are stripped, or
    /// it holds whitespace or a `:`.
    IDENTIFIER_REFUSED("import.row.identifierRefused", "Row identifier is not a usable register number");

    private final String key;
    private final String message;

    RowMappingReason(String key, String message) {
        this.key = key;
        this.message = message;
    }

    /// The translation key the row error carries.
    public String key() {
        return key;
    }

    /// The English sentence the row error carries.
    public String message() {
        return message;
    }
}
