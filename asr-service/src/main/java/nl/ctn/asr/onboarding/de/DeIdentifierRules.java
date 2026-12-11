package nl.ctn.asr.onboarding.de;

import org.bdinetwork.asr.onboarding.IdentifierShapes;

/// The German identifier shapes, declared once and referenced by the anonymous intake, admin create and edit records.
public final class DeIdentifierRules {

    /// Commercial register type.
    public static final String REGISTER_TYPE_PATTERN = IdentifierShapes.REGISTER_TYPE_PATTERN;

    /// Commercial register number: digits only.
    public static final String REGISTER_NUMBER_PATTERN = IdentifierShapes.REGISTER_NUMBER_PATTERN;

    private DeIdentifierRules() {
    }
}
