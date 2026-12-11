package nl.ctn.asr.onboarding.be;

/// The Belgian identifier shapes, declared once and referenced by the anonymous intake, admin create and edit records.
public final class BeIdentifierRules {

    /// Enterprise number: ten digits, or the dotted `NNNN.NNN.NNN` form.
    public static final String ENTERPRISE_NUMBER_PATTERN = "\\d{10}|\\d{4}\\.\\d{3}\\.\\d{3}";

    private BeIdentifierRules() {
    }
}
