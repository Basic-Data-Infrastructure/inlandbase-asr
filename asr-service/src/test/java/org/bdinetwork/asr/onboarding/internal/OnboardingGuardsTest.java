package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.EnrichmentFact;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.GuardEvaluator;
import org.bdinetwork.asr.onboarding.GuardView;
import org.bdinetwork.asr.onboarding.ReportedSubject;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of [OnboardingGuards] — the guard resolver mirroring
/// [OnboardingEvaluations]: `supports(country)` first-match resolution, Intake-Country normalisation, refusal of a guard
/// that cannot report its blocked writes, and the total-resolution floor via the universal [DefaultOnboardingGuard].
class OnboardingGuardsTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");

    @Test
    void resolve_firstGuardSupportingTheCountryWins() {
        var nl = new FakeGuard("NL");
        var universal = new FakeGuard(null);
        var guards = new OnboardingGuards(List.of(nl, universal));

        assertThat(guards.resolve("NL")).containsSame(nl);
        assertThat(guards.resolve("BE")).containsSame(universal);
    }

    @Test
    void resolve_intakeCountryNormalisedToUpperCase() {
        var nl = new FakeGuard("NL");
        var guards = new OnboardingGuards(List.of(nl, new FakeGuard(null)));

        assertThat(guards.resolve("nl")).containsSame(nl);
    }

    @Test
    void resolve_nullCountry_matchesTheUniversalGuard() {
        var universal = new FakeGuard(null);
        var guards = new OnboardingGuards(List.of(universal));

        assertThat(guards.resolve(null)).containsSame(universal);
    }

    /// A reporting guard (the core B3 guard) surfaces its blocked writes through [OnboardingGuards#vet].
    @Test
    void vet_reportingGuardResolved_survivorsAndBlockedWritesReturned() {
        var request = nlRequestWithVerifiedRsin();
        var guards = new OnboardingGuards(List.of(defaultGuard()));

        var verdict = guards.vet(GuardView.of(request), List.of(derivedFact(RSIN, "857724694")));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked())
                .containsExactly(new BlockedIdentifierWrite("urn:bdi:legal-id:rsin", "857724694", "111111111"));
    }

    /// The collision check runs first: an LEI the requestor entered at intake that GLEIF returns again is already
    /// present, so it is dropped as a no-op, whatever country or name GLEIF reports.
    @Test
    @DisplayName("an intake LEI found again by GLEIF is a no-op, not a country or name block")
    void vet_intakeLeiFoundAgain_droppedNotBlocked() {
        var request = nlRequestWithIntakeLei("724500AAAAAAAAAAAA01", "Acme Logistics");
        var guards = new OnboardingGuards(List.of(defaultGuard()));

        var verdict = guards.vet(GuardView.of(request),
                List.of(gleifLei("724500AAAAAAAAAAAA01", "DE", "Other Holding GmbH")));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).isEmpty();
    }

    /// GLEIF returning the intake LEI next to a foreign sister's means the lookup still confirms the intake one; the
    /// sister is no collision and no country block, just another company's record.
    @Test
    @DisplayName("intake LEI found again next to a foreign sister: nothing blocked")
    void vet_intakeLeiFoundWithForeignSister_nothingBlocked() {
        var request = nlRequestWithIntakeLei("724500AAAAAAAAAAAA01", "Acme Logistics");
        var guards = new OnboardingGuards(List.of(defaultGuard()));

        var verdict = guards.vet(GuardView.of(request),
                List.of(gleifLei("724500AAAAAAAAAAAA01", "NL", "Acme Logistics B.V."),
                        gleifLei("724500AAAAAAAAAAAA09", "DE", "Acme Logistics GmbH")));

        assertThat(verdict.survivors()).isEmpty();
        assertThat(verdict.blocked()).isEmpty();
    }

    /// A different LEI than the intake one is reported as the collision it is, the more actionable discrepancy, even
    /// when its name does not match either.
    @Test
    @DisplayName("a different LEI than the intake one is a collision, even when its name also differs")
    void vet_otherLeiThanIntake_reportedAsCollision() {
        var request = nlRequestWithIntakeLei("724500AAAAAAAAAAAA01", "Acme Logistics");
        var guards = new OnboardingGuards(List.of(defaultGuard()));

        var verdict = guards.vet(GuardView.of(request),
                List.of(gleifLei("724500AAAAAAAAAAAA02", "NL", "Other Holding B.V.")));

        assertThat(verdict.blocked()).singleElement()
                .satisfies(write -> assertThat(write.reason()).isEqualTo(BlockedIdentifierWrite.Reason.COLLISION));
    }

    /// A guard that cannot report the writes it blocks would turn a conflict into a silent narrowing that never ends
    /// the Enrichment Run (ADR-00032 §6), so it is refused outright, by name, rather than resolved.
    @Test
    void constructor_guardThatCannotReportBlockedWrites_refusedByName() {
        var dropEverything = new GuardEvaluator() {
            @Override
            public boolean supports(String intakeCountry) {
                return true;
            }

            @Override
            public <F extends EnrichmentFact> List<F> vet(GuardView request, List<F> proposed) {
                return List.of();
            }
        };

        assertThatThrownBy(() -> new OnboardingGuards(List.of(dropEverything, defaultGuard())))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining(dropEverything.getClass().getName());
    }

    private static DefaultOnboardingGuard defaultGuard() {
        return new DefaultOnboardingGuard(new SameCountryGuardStep(), new NameMatchGuardStep(),
                new OneDerivedValuePerSchemeGuardStep(),
                new VerifiedIdentifierWriteGuardStep());
    }

    private static DerivedIdentifier derivedFact(SchemeUri scheme, String value) {
        return new DerivedIdentifier(new IdentifierUri(scheme, value), new IdentifierUri(KVK, "68750110"),
                EvidenceTypes.REGISTER_EXTRACT);
    }

    private static OnboardingRequest nlRequestWithIntakeLei(String lei, String legalName) {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        request.legalName = legalName;
        var intakeLei = new LegalEntityIdentifier();
        intakeLei.identifierUri = new IdentifierUri(LEI, lei);
        request.addIdentifier(intakeLei);
        return request;
    }

    private static DerivedIdentifier gleifLei(String lei, String country, String name) {
        return new DerivedIdentifier(new IdentifierUri(LEI, lei), new IdentifierUri(KVK, "68750110"), "LeiCheck", null,
                new ReportedSubject(country, List.of(name)));
    }

    private static OnboardingRequest nlRequestWithVerifiedRsin() {
        var request = new OnboardingRequest();
        request.intakeCountry = "NL";
        var rsin = new LegalEntityIdentifier();
        rsin.identifierUri = new IdentifierUri(RSIN, "111111111");
        rsin.validationStatus = AttributeWithEvidence.Status.Verified;
        request.addIdentifier(rsin);
        return request;
    }

    /// A guard that supports one country (or every country when `country` is null), returning all facts unfiltered.
    private record FakeGuard(@Nullable String country) implements ReportingGuardEvaluator {

        @Override
        public boolean supports(String intakeCountry) {
            return country == null || country.equals(intakeCountry);
        }

        @Override
        public <F extends EnrichmentFact> GuardVerdict<F> vetReporting(GuardView request, List<F> proposed) {
            return GuardVerdict.allowing(proposed);
        }
    }
}
