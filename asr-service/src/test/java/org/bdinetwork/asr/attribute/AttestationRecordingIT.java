package org.bdinetwork.asr.attribute;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue.AttestationDeclaration;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.arc.All;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// DB-level pin of the attestation write path (ADR-00032 §3): evidence recorded through [EvidenceService] on the
/// attribute a catalogue declares persists exactly the Attestation Types that catalogue declares for it, for every
/// published evidence type and every Intake Country a catalogue covers, on both attribute kinds.
///
/// @implNote `entityManager` is an `Instance<...>`: the persistence unit is off in a tier that runs no
///           `requires-database` test, and a strict injection point fails every `@QuarkusTest` boot sharing
///           this profile.
@QuarkusTest
@Tag("requires-database")
class AttestationRecordingIT {

    /// The countries a country catalogue claims, plus one only the core default covers.
    private static final List<String> COUNTRIES = List.of("NL", "BE", "DE", "FR");

    /// The check id a judgement attribute is recorded against when the declaration names any decision attribute.
    private static final String JUDGED_CHECK_ID = "register.manual-judgement";

    /// The scheme an identifier is recorded under when the declaration names any identifier: one no catalogue names.
    private static final SchemeUri ANY_SCHEME = new SchemeUri("urn:bdi:legal-id:eori");

    @Inject
    EvidenceService evidenceService;

    @Inject
    AttestationTypeResolver attestationTypes;

    @Inject
    @All
    List<EvidenceTypeCatalogue> catalogues;

    @Inject
    Instance<EntityManager> entityManager;

    @Test
    @DisplayName("every declared evidence type attests what its catalogue declares, per country and target")
    void everyDeclaredEvidenceType_persistsTheDeclaredAttestations() {
        var recorded = new ArrayList<String>();
        for (var country : COUNTRIES) {
            for (var evidenceType : DeclaredEvidenceTypes.all()) {
                declaredByTarget(evidenceType, country).forEach((target, declaredTypes) -> {
                    var persisted = recordOn(target, evidenceType, country);
                    assertThat(persisted).as("%s evidence recorded on %s in %s", evidenceType, target, country)
                            .isEqualTo(declaredTypes);
                    recorded.add(target.getClass().getSimpleName());
                });
            }
        }
        assertThat(recorded).as("both attribute kinds were recorded on").contains("IdentifierScheme",
                "DecisionAttribute", "AnyDecisionAttribute");
    }

    @Test
    @DisplayName("evidence on an attribute nothing declares for it is refused, naming the evidence type and the target")
    void evidenceOnAnUndeclaredTarget_isRefused() {
        var vat = new AttestationTarget.IdentifierScheme(new SchemeUri("urn:bdi:legal-id:vat"));

        assertThatThrownBy(() -> recordOn(vat, "LeiCheck", "NL")).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("LeiCheck").hasMessageContaining("urn:bdi:legal-id:vat");
    }

    /// Returns the Attestation Types the catalogues applying to `country` declare for `evidenceType`, grouped by the
    /// target each names.
    private Map<AttestationTarget, Set<String>> declaredByTarget(String evidenceType, String country) {
        return catalogues.stream().filter(catalogue -> catalogue.supports(country))
                .flatMap(catalogue -> catalogue.declarationsFor(evidenceType).stream())
                .collect(Collectors.groupingBy(AttestationDeclaration::target,
                        Collectors.mapping(AttestationDeclaration::attestationType, Collectors.toSet())));
    }

    /// Records one `evidenceType` evidence on a fresh attribute matching `target`, then reads its attestations back in
    /// a new transaction.
    private Set<String> recordOn(AttestationTarget target, String evidenceType, String country) {
        var attribute = QuarkusTransaction.requiringNew().call(() -> {
            var newEvidence = new NewEvidence(evidenceType, Evidence.Source.Automatic, Evidence.Status.Approved, null);
            return switch (target) {
            case AttestationTarget.IdentifierScheme(var scheme) -> recordOnIdentifier(scheme, newEvidence,
                    evidenceType, country);
            case AttestationTarget.AnyIdentifierScheme() -> recordOnIdentifier(ANY_SCHEME, newEvidence, evidenceType,
                    country);
            case AttestationTarget.DecisionAttribute(var id) -> recordOnDecisionAttribute(id, false, newEvidence,
                    evidenceType, country);
            case AttestationTarget.AnyDecisionAttribute() -> recordOnDecisionAttribute(JUDGED_CHECK_ID, true,
                    newEvidence, evidenceType, country);
            };
        });
        return QuarkusTransaction.requiringNew().call(() -> {
            AttributeWithEvidence reloaded = attribute.identifierId() != null
                    ? entityManager.get().find(LegalEntityIdentifier.class, attribute.identifierId())
                    : entityManager.get().find(OnboardingDecisionAttribute.class, attribute.decisionAttributeId());
            return reloaded.getAttestations().stream().map(attestation -> attestation.attestationType)
                    .collect(Collectors.toSet());
        });
    }

    private AttributeKey recordOnIdentifier(
            SchemeUri scheme,
            NewEvidence newEvidence,
            String evidenceType,
            String country) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, UUID.randomUUID().toString());
        entityManager.get().persist(identifier);
        evidenceService.record(identifier, newEvidence,
                attestationTypes.attestationTypes(evidenceType, country, identifier));
        return new AttributeKey(identifier.id, null);
    }

    private AttributeKey recordOnDecisionAttribute(
            String type,
            boolean judgement,
            NewEvidence newEvidence,
            String evidenceType,
            String country) {
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = type;
        attribute.judgement = judgement;
        entityManager.get().persist(attribute);
        evidenceService.record(attribute, newEvidence,
                attestationTypes.attestationTypes(evidenceType, country, attribute));
        return new AttributeKey(null, attribute.id);
    }

    /// Which attribute a recording landed on: exactly one of the two ids is set.
    private record AttributeKey(@Nullable UUID identifierId, @Nullable UUID decisionAttributeId) {
    }
}
