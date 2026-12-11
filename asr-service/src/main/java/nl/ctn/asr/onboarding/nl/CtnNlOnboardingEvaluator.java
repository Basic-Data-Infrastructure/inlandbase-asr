package nl.ctn.asr.onboarding.nl;

import java.util.List;

import jakarta.inject.Singleton;

import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.AttributeRequirement;
import org.bdinetwork.asr.onboarding.BooleanAttributeId;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.marketplace.asr.checks.AddressLine1PresentCheck;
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
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCompositionCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedEherkenningCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedMandateCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignatureAcceptedCheck;
import org.bdinetwork.marketplace.asr.checks.TermsSignedCheck;
import org.bdinetwork.marketplace.asr.checks.VerificationOnFileCheck;

/// The [OnboardingEvaluator] for Dutch intake, composing its acceptance decisions with the `(check, submitObs,
/// acceptObs)` requirements that back them, over the reusable checks and the NL-local
/// [AddressLine1PresentCheck]. Severity is assigned here, not in the checks: the address rule sits at
/// [Severity#BLOCKS] on `submitObs` and `acceptObs`, which the admin may override since NL raises
/// [#approvalOverrideCeiling()] to [Severity#BLOCKS]. Register existence (`register.entry-present`) sits at
/// [Severity#BLOCKS] on `acceptObs`. Derived identifiers (`identifier.euid.verified`, `identifier.lei.verified`) sit at
/// [Severity#ADVISORY].
///
/// @apiNote The decision groups are advisory towards the admin's judgement and carried on
///          [org.bdinetwork.asr.onboarding.dto.EvaluationResp], but no service-side decision reads them —
///          [Severity] alone is enforced; `CONTACT_PERSON_IDENTITY` has no backing check — the admin judges it alone
///          (ADR-00032 §4) — but is still declared so the admin still answers it.
///
///          `terms.signed` reads a real signature, so accepting the terms is the applicant's own act and nothing
///          downstream can supply it for them: its `submitObs` is [Severity#BLOCKS], which no override clears, so submit
///          stays refused. Its `acceptObs` is *also* [Severity#BLOCKS] (ADR-00024), so an admin who judges a signature
///          good enough by other means can override it at Accept, since NL's ceiling admits `BLOCKS`.
///          `terms.signatory-authorized` composes two paths to signing authority, the eHerkenning path
///          (`terms.signatory-authorized.eherkenning`) and the mandate path (`terms.signatory-authorized.mandate`): it is
///          satisfied when either path is, and an administrator's judgement on it wins. Both path checks are display
///          rows, [Severity#ADVISORY] on both axes, because the composition carries the rule. The composition is
///          [Severity#ADVISORY] at submit, since the mandate is judged during review and blocking submit would refuse
///          every request, and [Severity#BLOCKS] at Accept, since one green path is required for acceptance. It is
///          `BLOCKS` and not `BLOCKS_TECHNICAL` so that the administrator can still override a red, which NL's
///          [#approvalOverrideCeiling()] admits.
///
///          `terms.signature-accepted` reads the same signature by the administrator's verdict on it: `ADVISORY` at
///          submit, since the verdict comes during review, and [Severity#BLOCKS] at Accept, so a signature still pending
///          refuses approval until it is accepted or overridden with a reason.
///
///          `verification.on-file` refuses submit and resubmit until a matched eHerkenning control evidence or an
///          unflagged Mandate document is on file; it is [Severity#ADVISORY] at Accept, where the admin judges it.
///
///          This evaluator out-ranks the core Default Evaluator for `NL`. Where this seam
///          sits: `bdi-core/docs/arc42/05-building-blocks/bdi-spi-seam-architecture.md`.
@Singleton
public class CtnNlOnboardingEvaluator implements OnboardingEvaluator {

    private static final String NL = "NL";

    static final BooleanAttributeId VALID_REGISTERED_COMPANY = new BooleanAttributeId("valid-registered-company",
            "Company registration is valid");

    /// The admin judges this decision alone (ADR-00032 §4), so it is declared with an empty check group. A decision the
    /// response publishes need not have any backing check; the admin still answers it.
    static final BooleanAttributeId CONTACT_PERSON_IDENTITY = new BooleanAttributeId("contact-person-identity",
            "Identity of the contact person");

    /// Groups the signing checks; the severity each carries is stated in the terms.* apiNote of the class.
    static final BooleanAttributeId TERMS_AND_CONDITIONS_ACCEPTED = new BooleanAttributeId(
            OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED, "Terms & conditions signed");

    private final List<AttributeRequirement> attributeRequirements;

    CtnNlOnboardingEvaluator(
            IdentifierPresentCheck identifierPresent,
            AddressLine1PresentCheck addressLine1Present,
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
            TermsSignatoryAuthorizedCompositionCheck termsSignatoryAuthorized,
            TermsSignatoryAuthorizedEherkenningCheck termsSignatoryEherkenning,
            TermsSignatoryAuthorizedMandateCheck termsSignatoryMandate,
            VerificationOnFileCheck verificationOnFile) {
        var companyAttributeRequirements = List.of(
                new OnboardingRequirement(identifierPresent, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                // The address rule is not about the register standing, but it is part of being a real, locatable
                // company, so it is grouped here rather than left without a decision of its own.
                new OnboardingRequirement(addressLine1Present, Severity.BLOCKS, Severity.BLOCKS),
                new OnboardingRequirement(identifierAvailable, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
                // Admission requires the participant's primary legal identifier to be present — the one of the
                // country's configured scheme — so the rule blocks both submit and approval at the severity no override
                // clears. Submit severity BLOCKS also hides a satisfied row from the admin review panel (TDR-INLANDBASE-0081).
                new OnboardingRequirement(aliasScheme, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                // The derived identifiers are an automatic convenience, not an onboarding requirement, so a missing
                // one is shown to the admin and blocks nothing.
                new OnboardingRequirement(euidVerified, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(leiVerified, Severity.ADVISORY, Severity.ADVISORY),
                // A register discrepancy — a legal name mismatch, a deregistered company, a VAT number VIES rejects,
                // an enrichment write the gatekeeper blocked — is an explicit admin decision, so every register check
                // stays ADVISORY. The checks are register-generic; composing them here is what makes them Dutch.
                new OnboardingRequirement(registerNameMatch, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerEntryPresent, Severity.ADVISORY, Severity.BLOCKS),
                new OnboardingRequirement(registerActive, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerNoBlockedWrites, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(registerVatValid, Severity.ADVISORY, Severity.ADVISORY),
                // Control of the company must be shown before submit: a matched eHerkenning round or an unflagged
                // mandate document. Blocks submit only; the admin judges the substance at Accept.
                new OnboardingRequirement(verificationOnFile, Severity.BLOCKS, Severity.ADVISORY));
        // See the class doc for why terms.signed blocks submit and terms.signatory-authorized does not: one
        // requirement states both severities (ADR-00024) rather than two dual-registered list entries.
        var signingAttributeRequirements = List.of(
                new OnboardingRequirement(termsSigned, Severity.BLOCKS, Severity.BLOCKS),
                new OnboardingRequirement(termsSignatureAccepted, Severity.ADVISORY, Severity.BLOCKS),
                new OnboardingRequirement(termsSignatoryEherkenning, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(termsSignatoryMandate, Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(termsSignatoryAuthorized, Severity.ADVISORY, Severity.BLOCKS));

        this.attributeRequirements = List.of(
                new AttributeRequirement(VALID_REGISTERED_COMPANY, companyAttributeRequirements),
                new AttributeRequirement(CONTACT_PERSON_IDENTITY, List.of()),
                new AttributeRequirement(TERMS_AND_CONDITIONS_ACCEPTED, signingAttributeRequirements));
    }

    @Override
    public boolean supports(String intakeCountry) {
        return NL.equals(intakeCountry);
    }

    @Override
    public List<AttributeRequirement> getAttributeRequirements(CheckView request) {
        return attributeRequirements;
    }

    /// Raised to [Severity#BLOCKS] (ADR-00024): NL is the one country whose admin may override a `BLOCKS`-tier
    /// `acceptObs` block, such as `register.entry-present` or `terms.signed` above.
    @Override
    public Severity approvalOverrideCeiling() {
        return Severity.BLOCKS;
    }
}
