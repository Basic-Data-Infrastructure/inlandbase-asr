package nl.ctn.asr.onboarding.be;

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
import org.bdinetwork.marketplace.asr.checks.IdentifierLeiVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierPresentCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierVatValidCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterActiveCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterEntryPresentCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterNameMatchCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterNoBlockedWritesCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;

/// The [OnboardingEvaluator] for Belgian intake, holding an ordered list of `(check, submitObs, acceptObs)`
/// requirements over the reusable checks. Belgium adds no country-local check. It composes no KBO/BCE verification
/// check: the `valid-registered-company` judgement covers the KBO number (TDR-INLANDBASE-0064). It assigns
/// `identifier.euid.verified` and `identifier.lei.verified` at [Severity#ADVISORY] on both axes, so an unverified
/// derived identifier is shown to the admin and blocks nothing. Belgium raises [#approvalOverrideCeiling()] to
/// [Severity#BLOCKS] (ADR-00024's own precedent, already applied to NL), so a `BLOCKS`-tier `acceptObs` block such as
/// `terms.signed` or `register.entry-present` is overridable here via an explicit admin override, same as NL.
/// `BLOCKS_TECHNICAL` stays an absolute floor no ceiling clears.
///
/// @apiNote `terms.signed` reads a real signature, so accepting the terms is the applicant's own act and nothing
///          downstream can supply it for them: its `submitObs` is [Severity#BLOCKS], which no override clears, so submit
///          stays refused. Its `acceptObs` is also [Severity#BLOCKS] (ADR-00024), and Belgium's raised override ceiling
///          now admits it, so an admin may still approve with an explicit override. `terms.signatory-authorized` still
///          reports `AWAITING_JUDGEMENT` for every request and so stays [Severity#ADVISORY] on both axes — at a blocking
///          severity it would refuse every approval.
///
///          `terms.signature-accepted` reads the same signature by the administrator's verdict on it: `ADVISORY` at
///          submit, since the verdict comes during review, and [Severity#BLOCKS] at Accept, so a signature still pending
///          refuses approval until it is accepted or overridden with a reason.
///
///          This evaluator out-ranks the core Default Evaluator for `BE`. Where this seam
///          sits: `bdi-core/docs/arc42/05-building-blocks/bdi-spi-seam-architecture.md`.
@Singleton
public class CtnBeOnboardingEvaluator implements OnboardingEvaluator {

    private static final String BE = "BE";

    static final BooleanAttributeId VALID_REGISTERED_COMPANY = new BooleanAttributeId("valid-registered-company",
            "Company registration is valid");

    static final BooleanAttributeId TERMS_AND_CONDITIONS_ACCEPTED = new BooleanAttributeId(
            OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED, "Terms & conditions signed");

    private final List<AttributeRequirement> attributeRequirements;

    CtnBeOnboardingEvaluator(
            IdentifierPresentCheck identifierPresent,
            IdentifierAvailableCheck identifierAvailable,
            AliasSchemeIdentifierCheck aliasScheme,
            IdentifierEuidVerifiedCheck euidVerified,
            IdentifierLeiVerifiedCheck leiVerified,
            RegisterNameMatchCheck registerNameMatch,
            RegisterEntryPresentCheck registerEntryPresent,
            RegisterActiveCheck registerActive,
            IdentifierVatValidCheck registerVatValid,
            RegisterNoBlockedWritesCheck registerNoBlockedWrites,
            TermsSignedCheck termsSigned,
            TermsSignatureAcceptedCheck termsSignatureAccepted,
            TermsSignatoryAuthorizedCheck termsSignatoryAuthorized) {
        var companyRequirements = List.of(
                new OnboardingRequirement(identifierPresent, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                new OnboardingRequirement(identifierAvailable, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
                // Admission requires the participant's primary legal identifier to be present — the KBO/BCE
                // number for Belgium — so the rule blocks approval at the severity no override clears.
                new OnboardingRequirement(aliasScheme, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                // The derived identifiers are an automatic convenience, not an onboarding requirement, so their
                // absence is shown to the admin and blocks nothing.
                new OnboardingRequirement(euidVerified, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(leiVerified, Severity.ADVISORY, Severity.ADVISORY),
                // A register discrepancy — a legal name matching no denomination, a deregistered enterprise, a VAT
                // number VIES rejects, an enrichment write the gatekeeper blocked — is an explicit admin decision, so
                // every register check stays ADVISORY. The checks are register-generic; composing them here is what
                // makes them Belgian.
                new OnboardingRequirement(registerNameMatch, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerEntryPresent, Severity.ADVISORY, Severity.BLOCKS),
                new OnboardingRequirement(registerActive, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerNoBlockedWrites, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerVatValid, Severity.ADVISORY, Severity.ADVISORY));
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
        return BE.equals(intakeCountry);
    }

    @Override
    public List<AttributeRequirement> getAttributeRequirements(CheckView request) {
        return attributeRequirements;
    }

    /// Raised to [Severity#BLOCKS] (ADR-00024's own precedent, already applied to NL): an admin may now override a
    /// `BLOCKS`-tier `acceptObs` block for Belgium too, such as `register.entry-present` or `terms.signed` above —
    /// needed for a BE request that has no register entry yet or whose terms are unsigned to still be approvable via an
    /// explicit admin override. `BLOCKS_TECHNICAL` checks stay an absolute floor no ceiling clears, regardless of
    /// this raise.
    @Override
    public Severity approvalOverrideCeiling() {
        return Severity.BLOCKS;
    }
}
