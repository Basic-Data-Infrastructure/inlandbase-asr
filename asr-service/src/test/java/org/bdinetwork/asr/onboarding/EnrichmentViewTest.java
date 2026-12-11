package org.bdinetwork.asr.onboarding;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain unit test of [EnrichmentView], what an [EnrichmentStep] reads about the request it enriches (TDR-CORE-0099).
/// Pins the builder, the input-level idempotence ledger (ADR-00030 ruling 4) — append-on-input Evidence
/// ([EnrichmentView#hasOutputFrom]) and a machine-derived identifier ([EnrichmentView#hasDerivedIdentifierUnder]), and
/// what each excludes — and that the view carries no validation status: a step derives from what the request holds,
/// never from how far it was verified.
class EnrichmentViewTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");
    private static final IdentifierUri INPUT = new IdentifierUri(KVK, "68750110");

    @Test
    void of_copiesTheIdentifierUrisInRequestOrder() {
        var request = new OnboardingRequest();
        request.addIdentifier(identifier(new IdentifierUri(VAT, "NL861785721B01"), AttestationType.PRESENT));
        request.addIdentifier(identifier(INPUT, AttestationType.PRESENT));
        request.addIdentifier(identifier(new IdentifierUri(LEI, "724500A"), AttestationType.PRESENT));

        assertThat(EnrichmentView.of(request).identifierUris()).containsExactly(
                new IdentifierUri(VAT, "NL861785721B01"), INPUT, new IdentifierUri(LEI, "724500A"));
    }

    @Test
    void identifiersUnder_keepsOnlyThatSchemeInRequestOrder() {
        var request = new OnboardingRequest();
        request.addIdentifier(identifier(new IdentifierUri(KVK, "90004760"), AttestationType.PRESENT));
        request.addIdentifier(identifier(new IdentifierUri(VAT, "NL861785721B01"), AttestationType.PRESENT));
        request.addIdentifier(identifier(INPUT, AttestationType.PRESENT));

        assertThat(EnrichmentView.of(request).identifiersUnder(KVK))
                .containsExactly(new IdentifierUri(KVK, "90004760"), INPUT);
    }

    @Test
    void hasOutputFrom_automaticEvidenceOfThatTypeOnTheInput_isTrue() {
        var view = viewOf(identifier(INPUT, AttestationType.PRESENT, automatic(EvidenceTypes.REGISTER_EXTRACT)));

        assertThat(view.hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isTrue();
    }

    /// The in-memory half of the interning trap: `outputType` and the persisted evidence's `type` are equal but not the
    /// same String instance, so a `==` comparison would read this as false. `hasOutputFrom` must compare by value.
    @Test
    void hasOutputFrom_equalButNotIdenticalTypeString_isTrue() {
        var view = viewOf(identifier(INPUT, AttestationType.PRESENT,
                automatic(new String(EvidenceTypes.REGISTER_EXTRACT.toCharArray()))));

        assertThat(view.hasOutputFrom(new String(EvidenceTypes.REGISTER_EXTRACT.toCharArray()), INPUT)).isTrue();
    }

    @Test
    void hasOutputFrom_noEvidenceOnTheInput_isFalse() {
        var view = viewOf(identifier(INPUT, AttestationType.PRESENT));

        assertThat(view.hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isFalse();
    }

    @Test
    void hasOutputFrom_evidenceOfADifferentTypeOrOnADifferentIdentifier_isFalse() {
        var view = viewOf(identifier(INPUT, AttestationType.PRESENT, automatic(EvidenceTypes.VAT_VALIDATION)),
                identifier(new IdentifierUri(KVK, "99999999"), AttestationType.PRESENT,
                        automatic(EvidenceTypes.REGISTER_EXTRACT)));

        assertThat(view.hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isFalse();
    }

    @Test
    void hasOutputFrom_nonAutomaticEvidence_isFalse() {
        var evidence = automatic(EvidenceTypes.REGISTER_EXTRACT);
        evidence.source = Evidence.Source.ByParticipant;

        assertThat(viewOf(identifier(INPUT, AttestationType.PRESENT, evidence))
                .hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isFalse();
    }

    @Test
    void hasOutputFrom_deletedEvidence_isFalse() {
        var evidence = automatic(EvidenceTypes.REGISTER_EXTRACT);
        evidence.deleted = true;

        assertThat(viewOf(identifier(INPUT, AttestationType.PRESENT, evidence))
                .hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isFalse();
    }

    @Test
    void hasDerivedIdentifierUnder_machineDerivedIdentifier_isTrue() {
        var view = viewOf(
                identifier(new IdentifierUri(LEI, "724500A"), AttestationType.DERIVED, automatic("LeiCheck")));

        assertThat(view.hasDerivedIdentifierUnder(LEI)).isTrue();
    }

    @Test
    void hasDerivedIdentifierUnder_onlyANonDerivedAttestation_isFalse() {
        var view = viewOf(identifier(new IdentifierUri(VAT, "NL861785721B01"), AttestationType.ACTIVE,
                automatic(EvidenceTypes.VAT_VALIDATION)));

        assertThat(view.hasDerivedIdentifierUnder(VAT)).isFalse();
    }

    @Test
    void hasDerivedIdentifierUnder_deletedDerivationEvidence_isFalse() {
        var derivation = automatic("LeiCheck");
        derivation.deleted = true;

        assertThat(viewOf(identifier(new IdentifierUri(LEI, "724500C"), AttestationType.DERIVED, derivation))
                .hasDerivedIdentifierUnder(LEI)).isFalse();
    }

    /// An intake identifier under the same scheme is not attested derived, verified or not, so the mint step
    /// still runs.
    @Test
    void hasDerivedIdentifierUnder_verifiedIntakeIdentifierUnderTheSameScheme_isFalse() {
        var intake = identifier(new IdentifierUri(LEI, "724500B"), AttestationType.PRESENT);
        intake.validationStatus = AttributeWithEvidence.Status.Verified;

        assertThat(viewOf(intake).hasDerivedIdentifierUnder(LEI)).isFalse();
    }

    @Test
    void hasDerivedIdentifierUnder_noIdentifierUnderThatScheme_isFalse() {
        var view = viewOf(identifier(INPUT, AttestationType.PRESENT, automatic(EvidenceTypes.REGISTER_EXTRACT)));

        assertThat(view.hasDerivedIdentifierUnder(LEI)).isFalse();
    }

    /// A step test needs no entity: the view is a plain record.
    @Test
    void builtDirectlyWithNoEntity_answersTheProvenanceQuestions() {
        var view = new EnrichmentView(UUID.randomUUID(), List.of(
                new EnrichmentView.Identifier(INPUT, Set.of(EvidenceTypes.REGISTER_EXTRACT), Set.of()),
                new EnrichmentView.Identifier(new IdentifierUri(LEI, "724500A"), Set.of("LeiCheck"),
                        Set.of(AttestationType.DERIVED))));

        assertThat(view.hasOutputFrom(EvidenceTypes.REGISTER_EXTRACT, INPUT)).isTrue();
        assertThat(view.hasDerivedIdentifierUnder(LEI)).isTrue();
        assertThat(view.hasDerivedIdentifierUnder(KVK)).isFalse();
    }

    /// A step must not branch on how far an identifier was verified, so the view does not carry it — nor may a nested
    /// type smuggle it in, which is why the identifier view the checks and guards read is not reused here.
    @Test
    void exposesNoValidationStatus() {
        var offending = new ArrayList<String>();
        collectStatusMembers(EnrichmentView.class, offending, new HashSet<>());

        assertThat(offending).as("status-bearing members reachable from EnrichmentView").isEmpty();
    }

    private static void collectStatusMembers(Class<?> type, List<String> offending, Set<Class<?>> seen) {
        if (!seen.add(type)) {
            return;
        }
        if (type.isRecord()) {
            for (RecordComponent component : type.getRecordComponents()) {
                check(type.getSimpleName() + "." + component.getName(), component.getName(),
                        component.getGenericType(), offending, seen);
            }
        }
        for (Method method : type.getDeclaredMethods()) {
            if (Modifier.isPublic(method.getModifiers()) && !Modifier.isStatic(method.getModifiers())) {
                check(type.getSimpleName() + "#" + method.getName(), method.getName(), method.getGenericReturnType(),
                        offending, seen);
            }
        }
    }

    private static void check(String member, String name, Type type, List<String> offending, Set<Class<?>> seen) {
        if (name.toLowerCase(Locale.ROOT).contains("status")) {
            offending.add(member + " is named for a status");
        }
        for (Class<?> raw : rawTypesOf(type)) {
            if (raw.equals(AttributeWithEvidence.Status.class)) {
                offending.add(member + " has type " + raw.getName());
            }
            if (raw.getPackageName().startsWith("org.bdinetwork")) {
                collectStatusMembers(raw, offending, seen);
            }
        }
    }

    /// Returns the raw class of `type` and of every type argument inside it, so a status nested in a collection counts.
    private static List<Class<?>> rawTypesOf(Type type) {
        var raws = new ArrayList<Class<?>>();
        if (type instanceof Class<?> raw) {
            raws.add(raw);
        } else if (type instanceof ParameterizedType parameterized) {
            raws.addAll(rawTypesOf(parameterized.getRawType()));
            for (Type argument : parameterized.getActualTypeArguments()) {
                raws.addAll(rawTypesOf(argument));
            }
        }
        return raws;
    }

    private static EnrichmentView viewOf(LegalEntityIdentifier... identifiers) {
        var request = new OnboardingRequest();
        for (var identifier : identifiers) {
            request.addIdentifier(identifier);
        }
        return EnrichmentView.of(request);
    }

    private static Evidence automatic(String type) {
        var evidence = new Evidence();
        evidence.type = type;
        evidence.source = Evidence.Source.Automatic;
        return evidence;
    }

    private static LegalEntityIdentifier identifier(IdentifierUri uri, String attestationType, Evidence... evidences) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = uri;
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        for (var evidence : evidences) {
            identifier.addEvidence(evidence, Set.of(attestationType));
        }
        return identifier;
    }
}
