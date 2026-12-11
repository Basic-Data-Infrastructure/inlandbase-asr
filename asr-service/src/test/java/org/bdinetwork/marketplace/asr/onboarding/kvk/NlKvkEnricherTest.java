package org.bdinetwork.marketplace.asr.onboarding.kvk;

import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.ForbiddenException;
import jakarta.ws.rs.InternalServerErrorException;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.RegisterExtractArchival.ReasonCode;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingEvidenceWriter;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRegisterExtracts;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class NlKvkEnricherTest {

    private static final SchemeUri KVK_SCHEME = new SchemeUri("urn:iso6523:0106");

    private final KvkBasisprofielClient client = new KvkBasisprofielClient() {
        @Override
        public Basisprofiel basisprofiel(String kvkNummer) {
            if ("55505202".equals(kvkNummer)) {
                var response = Response.status(400)
                        .entity("{\"fout\":[{\"code\":\"IPD0004\",\"omschrijving\":\"Het KVK-nummer 55505202 is niet valide.\"}]}")
                        .build();
                throw new BadRequestException(response);
            }
            if ("noBody".equals(kvkNummer)) {
                throw new BadRequestException(Response.status(400).build());
            }
            if ("12345678".equals(kvkNummer)) {
                throw new NotFoundException(Response.status(404).build());
            }
            if ("forbidden".equals(kvkNummer)) {
                throw new ForbiddenException(Response.status(403).build());
            }
            if ("serverError".equals(kvkNummer)) {
                throw new InternalServerErrorException(Response.status(500).build());
            }
            if ("withOwner".equals(kvkNummer)) {
                return new Basisprofiel(kvkNummer, "Name", null, null, new Basisprofiel.Embedded(null,
                        new Basisprofiel.Eigenaar("Besloten Vennootschap")));
            }
            return new Basisprofiel(kvkNummer, "Name", null, null, null);
        }
    };

    @SuppressWarnings("NullAway")
    private final NlKvkEnricher enricher = new NlKvkEnricher(client, null, null, null);

    @Test
    void enrich_onBadRequestWithReason_returnsNegativeRegisterFacts() {
        var request = requestWithKvk("55505202");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).hasSize(1);
        var fact = (RegisterFacts) result.facts().getFirst();
        assertThat(fact.absence()).isEqualTo(RegisterFacts.Absence.REJECTED_AS_INVALID);
        assertThat(fact.source().value()).isEqualTo("55505202");
        assertThat(fact.officialName()).isNull();
    }

    @Test
    void enrich_onBadRequestWithNoBody_returnsNegativeRegisterFacts() {
        var request = requestWithKvk("noBody");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).hasSize(1);
        var fact = (RegisterFacts) result.facts().getFirst();
        assertThat(fact.absence()).isEqualTo(RegisterFacts.Absence.REJECTED_AS_INVALID);
        assertThat(fact.source().value()).isEqualTo("noBody");
        assertThat(fact.officialName()).isNull();
    }

    @Test
    void enrich_onNotFound_returnsNegativeRegisterFacts() {
        var request = requestWithKvk("12345678");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).hasSize(1);
        var fact = (RegisterFacts) result.facts().getFirst();
        assertThat(fact.absence()).isEqualTo(RegisterFacts.Absence.NOT_FOUND);
        assertThat(fact.source().value()).isEqualTo("12345678");
        assertThat(fact.officialName()).isNull();
    }

    /// TDR-INLANDBASE-0081: the register facts are the step's only output — no RSIN identifier is derived from
    /// the owner.
    @Test
    void enrich_profileWithOwner_yieldsRegisterFactsOnly() {
        var result = enricher.enrich(EnrichmentView.of(requestWithKvk("withOwner")));

        assertThat(result.facts()).singleElement().isInstanceOfSatisfying(RegisterFacts.class, fact -> {
            assertThat(fact.entryFound()).isTrue();
            assertThat(fact.legalForm()).isEqualTo("Besloten Vennootschap");
        });
    }

    @Test
    void enrich_onForbidden_throwsHumanReadableException() {
        var request = requestWithKvk("forbidden");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request)))
                .isInstanceOf(RuntimeException.class)
                .hasMessageContaining("Could not access the KvK API (unauthorized or forbidden)");
    }

    @Test
    void enrich_onServerError_throwsException() {
        var request = requestWithKvk("serverError");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request)))
                .isInstanceOf(RuntimeException.class)
                .hasMessageContaining("KvK API returned HTTP 500");
    }

    @Test
    void write_onNotFound_recordsRejectedEvidenceWithNotFoundReason() {
        assertThat(writtenEvidenceFor("12345678")).satisfies(evidence -> {
            assertThat(evidence.type()).isEqualTo(EvidenceTypes.REGISTER_EXTRACT);
            assertThat(evidence.validationStatus()).isEqualTo(Evidence.Status.Rejected);
            assertThat(evidence.reasonCode()).isEqualTo(ReasonCode.NotFoundInRegister.name());
            assertThat(evidence.reason()).isEqualTo(ReasonCode.NotFoundInRegister.reason());
        });
    }

    @Test
    void write_onBadRequest_recordsRejectedEvidenceWithRejectedByRegisterReason() {
        assertThat(writtenEvidenceFor("55505202")).satisfies(evidence -> {
            assertThat(evidence.validationStatus()).isEqualTo(Evidence.Status.Rejected);
            assertThat(evidence.reasonCode()).isEqualTo(ReasonCode.RejectedByRegister.name());
            assertThat(evidence.reason()).isEqualTo(ReasonCode.RejectedByRegister.reason());
        });
    }

    private NewEvidence writtenEvidenceFor(String kvkNummer) {
        var evidenceWriter = new RecordingEvidenceWriter();
        var writeEnricher = new NlKvkEnricher(client, new RecordingRequestWriter(), evidenceWriter,
                new RecordingRegisterExtracts());
        var request = requestWithKvk(kvkNummer);

        writeEnricher.write(writeEnricher.enrich(EnrichmentView.of(request)).facts(), request);

        assertThat(evidenceWriter.appended).hasSize(1);
        return evidenceWriter.appended.getFirst();
    }

    private OnboardingRequest requestWithKvk(String number) {
        var request = new OnboardingRequest();
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KVK_SCHEME, number);
        request.addIdentifier(identifier);
        return request;
    }
}
