package nl.ctn.asr.onboarding.nl;

import org.bdinetwork.asr.onboarding.IdentifierShapes;

/// The Dutch identifier shapes, declared once and referenced by the anonymous intake, admin create and edit records.
public final class NlIdentifierRules {

    /// KvK number: exactly eight digits.
    public static final String KVK_NUMBER_PATTERN = IdentifierShapes.KVK_NUMBER_PATTERN;

    private NlIdentifierRules() {
    }
}
