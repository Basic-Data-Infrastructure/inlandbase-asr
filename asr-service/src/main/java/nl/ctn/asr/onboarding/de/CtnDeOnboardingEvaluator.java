package nl.ctn.asr.onboarding.de;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.AttributeRequirement;
import org.bdinetwork.asr.onboarding.BooleanAttributeId;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.marketplace.asr.checks.AliasSchemeIdentifierCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierAvailableCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierEuidVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;

/// The [OnboardingEvaluator] for German intake, holding an ordered list of `(check, submitObs, acceptObs)` requirements
/// over the reusable checks. Germany adds no country-local check. It assigns `identifier.euid.verified` at
/// [Severity#BLOCKS] on `acceptObs` — and because Germany keeps the default
/// [#approvalOverrideCeiling()] ([Severity#ADVISORY]) rather than raising it, the check is not overridable here in
/// practice.
///
/// @apiNote `identifier.euid.verified` is not overridable in Germany today. An unverified German identifier is an
///          identity claim nothing downstream has confirmed. Admission mints the participant's organization from that
///          identifier. Waiving the check would waive the identity check itself. Germany has no online register the
///          service can consult, so no enrichment step produces what the check reads: the administrator verifies the
///          identifier by hand, and until then the admin sees the check as not configured rather than waiting on a step.
///
///          `terms.signed` reads a real signature, so accepting the terms is the applicant's own act and nothing
///          downstream can supply it for them: its `submitObs` is [Severity#BLOCKS], which no override clears, so submit
///          stays refused. Its `acceptObs` is also [Severity#BLOCKS] (ADR-00024), but Germany keeps the default
///          [#approvalOverrideCeiling()] ([Severity#ADVISORY]), so it is not overridable here either.
///          `terms.signatory-authorized` still reports `AWAITING_JUDGEMENT` for every request and so stays
///          [Severity#ADVISORY] on both axes — at a blocking severity it would refuse every approval.
///
///          `terms.signature-accepted` reads the same signature by the administrator's verdict on it: `ADVISORY` at
///          submit, since the verdict comes during review, and [Severity#BLOCKS] at Accept, which the default ceiling
///          admits no override for, so a German approval waits until the administrator accepts the signature.
///
///          This evaluator out-ranks the core Default Evaluator for `DE`. Where this seam
///          sits: `bdi-core/docs/arc42/05-building-blocks/bdi-spi-seam-architecture.md`.
@Singleton
public class CtnDeOnboardingEvaluator implements OnboardingEvaluator {

    private static final String DE = "DE";

    static final BooleanAttributeId VALID_REGISTERED_COMPANY = new BooleanAttributeId("valid-registered-company",
            "Company registration is valid");

    /// The applicant signed the terms, and the person who signed was entitled to.
    static final BooleanAttributeId TERMS_AND_CONDITIONS_ACCEPTED = new BooleanAttributeId(
            OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED, "Terms & conditions signed");

    private final List<AttributeRequirement> attributeRequirements;

    CtnDeOnboardingEvaluator(
            IdentifierPresentCheck identifierPresent,
            IdentifierAvailableCheck identifierAvailable,
            AliasSchemeIdentifierCheck aliasScheme,
            IdentifierEuidVerifiedCheck euidVerified,
            TermsSignedCheck termsSigned,
            TermsSignatureAcceptedCheck termsSignatureAccepted,
            TermsSignatoryAuthorizedCheck termsSignatoryAuthorized) {
        var companyRequirements = List.of(
                new OnboardingRequirement(identifierPresent, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                new OnboardingRequirement(identifierAvailable, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
                // Admission requires the participant's primary legal identifier to be present — the EUID for
                // Germany, its configured scheme — so the rule blocks approval at the severity no override clears.
                new OnboardingRequirement(aliasScheme, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                new OnboardingRequirement(euidVerified, Severity.ADVISORY, Severity.BLOCKS));
        // See the class doc for why terms.signed blocks submit and terms.signatory-authorized does not: one
        // requirement states both severities (ADR-00024) rather than two dual-registered list entries.
        var signingRequirements = List.of(
                new OnboardingRequirement(termsSigned, Severity.BLOCKS, Severity.BLOCKS),
                new OnboardingRequirement(termsSignatureAccepted, Severity.ADVISORY, Severity.BLOCKS),
                new OnboardingRequirement(termsSignatoryAuthorized, Severity.ADVISORY, Severity.ADVISORY));
        this.attributeRequirements = List.of(new AttributeRequirement(VALID_REGISTERED_COMPANY, companyRequirements),
                new AttributeRequirement(TERMS_AND_CONDITIONS_ACCEPTED, signingRequirements));
    }

    @Override
    public boolean supports(String intakeCountry) {
        return DE.equals(intakeCountry);
    }

    @Override
    public List<AttributeRequirement> getAttributeRequirements(CheckView request) {
        return attributeRequirements;
    }
}
