package org.bdinetwork.asr.onboarding.internal;

import java.util.List;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.EnrichmentFact;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.GuardView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the **B3 write-guard** ([VerifiedIdentifierWriteGuardStep], TDR-CORE-0008) — one test per
/// collision branch, driven directly as a [GuardStep] (ADR-00030 ruling 2). Each asserts what the guard **decides**
/// (survive / drop / block) about proposed facts, with no writer in sight — the writer only ever sees survivors. A
/// collision reports a [BlockedIdentifierWrite]; it never throws.
///
/// Every fixture records evidence with the evidence type and Attestation Type the catalogue declares for its identifier
/// scheme: a derived RSIN comes from a `RegisterExtract`, a derived EUID from an `EuidDerivation`, a derived VAT number
/// from a `VatDerivation`, and a VIES check attests a VAT number `active` through a `VatValidation`.
class VerifiedIdentifierWriteGuardStepTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private static final String EUID_DERIVATION = "EuidDerivation";
    private static final String VAT_DERIVATION = "VatDerivation";

    private final VerifiedIdentifierWriteGuardStep guard = new VerifiedIdentifierWriteGuardStep();

    /// B3 branch 1 — same value under the same scheme: **idempotent drop**. The fact does not survive and nothing is
    /// blocked, so re-running enrichment never stacks a duplicate.
    @Test
    void sameValueAlreadyPresent_droppedAsIdempotentNoOp() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(derivedIdentifier(EUID, "NLNHR.68750110"));
        var euid = derivedFact(EUID, "NLNHR.68750110");

        var verdict = guard.vet(GuardView.of(request), List.of(euid));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).isEmpty();
    }

    /// A step that proposes the value already present still endorses it, so a sibling it proposes next to it under the
    /// same scheme is no overwrite: without this the stored value would flip between the two on every pass.
    @Test
    void presentValueProposedWithASibling_bothDropped() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(derivedIdentifier(EUID, "NLNHR.68750110"));
        var present = derivedFact(EUID, "NLNHR.68750110");
        var sibling = derivedFact(EUID, "NLNHR.12345678");

        var verdict = guard.vet(GuardView.of(request), List.of(sibling, present));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).isEmpty();
    }

    @Test
    void newSchemeNotYetPresent_survives() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        var euid = derivedFact(EUID, "NLNHR.68750110");

        var verdict = guard.vet(GuardView.of(request), List.of(euid));

        assertThat(verdict.survivors()).containsExactly(euid);
        assertThat(verdict.blocked()).isEmpty();
    }

    /// B3 branch 2 — differing value against a **Verified** identifier (admin-accepted reduces to Verified today): the
    /// fact is **blocked and reported** for the run report / admin checklist. Verified data is never clobbered and never
    /// silently contradicted.
    @Test
    void differingValueAgainstVerified_blockedAndReported() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(identifier(RSIN, "111111111", AttributeWithEvidence.Status.Verified));
        var rsin = derivedFact(RSIN, "857724694");

        var verdict = guard.vet(GuardView.of(request), List.of(rsin));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked())
                .containsExactly(new BlockedIdentifierWrite("urn:bdi:legal-id:rsin", "857724694", "111111111"));
    }

    /// B3 block branch, intake flavour — differing value against an **unverified intake** identifier (no evidence
    /// attests it derived, i.e. the requestor typed it): enrichment never overwrites intake values, so it is blocked and
    /// reported exactly like the verified case.
    @Test
    void differingValueAgainstUnverifiedIntakeValue_blockedAndReported() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(identifier(RSIN, "222222222", AttributeWithEvidence.Status.Pending));
        var rsin = derivedFact(RSIN, "857724694");

        var verdict = guard.vet(GuardView.of(request), List.of(rsin));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked())
                .containsExactly(new BlockedIdentifierWrite("urn:bdi:legal-id:rsin", "857724694", "222222222"));
    }

    /// B3 block branch, checked-intake flavour — the intake VAT number carries Automatic `VatValidation` evidence that
    /// attests it active, which confirms the typed value rather than derives it: a differing derived VAT number is still
    /// blocked and reported.
    @Test
    void differingValueAgainstValidatedIntakeVatNumber_blockedAndReported() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        var validatedIntake = identifier(VAT, "BE0417497106", AttributeWithEvidence.Status.Pending);
        validatedIntake.addEvidence(automaticEvidence(EvidenceTypes.VAT_VALIDATION), Set.of(AttestationType.ACTIVE));
        request.addIdentifier(validatedIntake);
        var vat = derivedFact(VAT, "BE0403170701");

        var verdict = guard.vet(GuardView.of(request), List.of(vat));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked())
                .containsExactly(new BlockedIdentifierWrite("urn:bdi:legal-id:vat", "BE0403170701", "BE0417497106"));
    }

    /// B3 branch 3 — differing value against an **unverified previously-derived** identifier (evidence from an earlier
    /// run attests it derived): the fact **survives** so the plain writer overwrites it in place — the latest derivation
    /// wins, an earlier automatic guess enjoys no tenure.
    @Test
    void differingValueAgainstUnverifiedDerivation_survivesForOverwrite() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        request.addIdentifier(derivedIdentifier(VAT, "BE0417497106"));
        var vat = derivedFact(VAT, "BE0403170701");

        var verdict = guard.vet(GuardView.of(request), List.of(vat));

        assertThat(verdict.survivors()).containsExactly(vat);
        assertThat(verdict.blocked()).isEmpty();
    }

    /// Append-only kinds (register snapshots, VAT verdicts, association-custom facts) never collide, so the write-guard
    /// leaves them untouched — they pass straight through as survivors.
    @Test
    void nonIdentifierFact_passesThroughUntouched() {
        var request = requestWith(identifier(KVK, "68750110", AttributeWithEvidence.Status.Pending));
        EnrichmentFact registerFacts = new RegisterFacts(new IdentifierUri(KVK, "68750110"), "Test BV", null, null);

        var verdict = guard.vet(GuardView.of(request), List.of(registerFacts));

        assertThat(verdict.survivors()).containsExactly(registerFacts);
        assertThat(verdict.blocked()).isEmpty();
    }

    private static DerivedIdentifier derivedFact(SchemeUri scheme, String value) {
        return new DerivedIdentifier(new IdentifierUri(scheme, value), new IdentifierUri(KVK, "68750110"),
                derivationEvidenceTypeFor(scheme));
    }

    /// Returns the evidence type the catalogue declares as attesting `scheme` derived.
    private static String derivationEvidenceTypeFor(SchemeUri scheme) {
        if (scheme.equals(RSIN)) {
            return EvidenceTypes.REGISTER_EXTRACT;
        }
        if (scheme.equals(EUID)) {
            return EUID_DERIVATION;
        }
        if (scheme.equals(VAT)) {
            return VAT_DERIVATION;
        }
        throw new IllegalArgumentException("No derivation evidence type declared for " + scheme);
    }

    private static Evidence automaticEvidence(String evidenceType) {
        var evidence = new Evidence();
        evidence.type = evidenceType;
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = Evidence.Status.Approved;
        return evidence;
    }

    private static OnboardingRequest requestWith(LegalEntityIdentifier identifier) {
        var request = new OnboardingRequest();
        request.addIdentifier(identifier);
        return request;
    }

    private static LegalEntityIdentifier identifier(
            SchemeUri scheme,
            String value,
            AttributeWithEvidence.Status status) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = status;
        return identifier;
    }

    /// An unverified identifier whose evidence attests it derived — the shape an earlier Enrichment Run leaves behind,
    /// and the only kind the B3 guard lets a differing value overwrite.
    private static LegalEntityIdentifier derivedIdentifier(SchemeUri scheme, String value) {
        var identifier = identifier(scheme, value, AttributeWithEvidence.Status.Pending);
        identifier.addEvidence(automaticEvidence(derivationEvidenceTypeFor(scheme)), Set.of(AttestationType.DERIVED));
        return identifier;
    }
}
