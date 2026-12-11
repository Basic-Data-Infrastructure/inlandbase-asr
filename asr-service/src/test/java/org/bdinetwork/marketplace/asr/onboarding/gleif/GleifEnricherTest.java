package org.bdinetwork.marketplace.asr.onboarding.gleif;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.ReportedSubject;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the GLEIF LEI enricher (COMP-193), client stubbed at the [GleifLeiClient] interface — no
/// network. Pins the register-authority mapping (NL KVK -> RA000463; BE KBO -> RA000025, NEVER RA000027 which is Benin),
/// the BE dotted-then-bare fallback (GLEIF stores `registeredAs` unnormalised — the one logical lookup per
/// TDR-CORE-0008), and that a LAPSED/RETIRED LEI still lands with its registration status visible (the old Poort8
/// experiment wrongly took the first record blind).
class GleifEnricherTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");
    private static final String NL_LEI = "724500XQ0D59JOI0P785";

    private final StubGleifLeiClient gleif = new StubGleifLeiClient();
    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final GleifEnricher enricher = new GleifEnricher(gleif, requestWriter);

    @Test
    void enrich_nlKvkRequest_queriesKvkAuthorityAndLandsLeiWithStatusNote() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED");
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000463", "68750110"));
        assertThat(result.facts()).singleElement().satisfies(derived -> {
            assertThat(derived.identifier()).isEqualTo(new IdentifierUri(LEI, NL_LEI));
            assertThat(derived.source()).isEqualTo(new IdentifierUri(KVK, "68750110"));
            assertThat(derived.evidenceType()).isEqualTo(GleifEnricher.EVIDENCE_TYPE);
            assertThat(derived.note()).contains("ISSUED");
        });
    }

    /// The entity GLEIF says holds the LEI rides along, so the guards can refuse a foreign or misnamed match.
    @Test
    @DisplayName("found LEI carries GLEIF's country and names")
    void enrich_foundLei_carriesReportedSubject() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED", new LeiRecords.Entity(new LeiRecords.Name("Acme BV"),
                List.of(new LeiRecords.Name("Acme Logistics")), new LeiRecords.Address("NL"), "NL"));
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).singleElement().satisfies(derived -> assertThat(derived.subject())
                .isEqualTo(new ReportedSubject("NL", List.of("Acme BV", "Acme Logistics"))));
    }

    /// The country a company belongs to is where it is incorporated, so a Dutch BV with a Belgian office address keeps
    /// its LEI through the same-country guard.
    @Test
    @DisplayName("reported country is the jurisdiction, not the address")
    void enrich_jurisdictionDiffersFromAddress_reportsJurisdiction() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED", new LeiRecords.Entity(new LeiRecords.Name("Acme BV"),
                List.of(), new LeiRecords.Address("BE"), "NL"));
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).singleElement().satisfies(derived -> assertThat(derived.subject())
                .isEqualTo(new ReportedSubject("NL", List.of("Acme BV"))));
    }

    @Test
    @DisplayName("blank jurisdiction falls back to the address country")
    void enrich_blankJurisdiction_reportsAddressCountry() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED", new LeiRecords.Entity(new LeiRecords.Name("Acme BV"),
                List.of(), new LeiRecords.Address("NL"), "  "));
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).singleElement().satisfies(derived -> assertThat(derived.subject())
                .isEqualTo(new ReportedSubject("NL", List.of("Acme BV"))));
    }

    @Test
    @DisplayName("padded jurisdiction is trimmed")
    void enrich_paddedJurisdiction_trimmed() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED", new LeiRecords.Entity(new LeiRecords.Name("Acme BV"),
                List.of(), new LeiRecords.Address("BE"), " nl "));
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).singleElement().satisfies(derived -> assertThat(derived.subject())
                .isEqualTo(new ReportedSubject("NL", List.of("Acme BV"))));
    }

    /// GLEIF stores Belgian `registeredAs` values both dotted and bare (research quirk #1) — an exact-match filter on
    /// the wrong form silently returns zero rows. The enricher tries the dotted form first, then the bare form, before
    /// concluding no-LEI; the two attempts are the ONE logical lookup of the run.
    @Test
    void enrich_beKboRequest_triesDottedThenBareFormBeforeConcludingNoLei() {
        gleif.respondWith("0417497106", "529900GB7KCA94ACC940", "ISSUED"); // only the bare form hits
        var request = requestWith("BE", KBO, "0417497106");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000025", "0417.497.106"),
                new StubGleifLeiClient.Query("RA000025", "0417497106"));
        assertThat(result.facts()).singleElement()
                .satisfies(derived -> assertThat(derived.identifier().value()).isEqualTo("529900GB7KCA94ACC940"));
    }

    @Test
    void enrich_beKboRequest_dottedFormHits_noSecondCall() {
        gleif.respondWith("0417.497.106", "529900GB7KCA94ACC940", "ISSUED");
        var request = requestWith("BE", KBO, "0417497106");

        enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000025", "0417.497.106"));
    }

    /// A stored KBO value dotted() can't re-group (already dotted, malformed — unreachable today, SchemeMint strips
    /// separators at mint time) would make both attempts the identical query: the equal-forms guard keeps the lookup at
    /// ONE call instead of re-asking GLEIF the same thing.
    @Test
    void enrich_beKboValueNotBareTenDigits_neverIssuesTheSameQueryTwice() {
        var request = requestWith("BE", KBO, "0417.497.106");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000025", "0417.497.106"));
        assertThat(result.isEmpty()).isTrue();
    }

    /// A LAPSED (or RETIRED) LEI is still THE company's LEI — it lands, with the status visible in the note, never
    /// silently dropped or filtered (GLEIF returns such records by default; filtering them would hide the fact from
    /// the admin).
    @Test
    void enrich_lapsedLei_stillLandsWithLapsedStatusVisible() {
        gleif.respondWith("68750110", NL_LEI, "LAPSED");
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.facts()).singleElement().satisfies(derived -> {
            assertThat(derived.identifier().value()).isEqualTo(NL_LEI);
            assertThat(derived.note()).contains("LAPSED");
        });
    }

    /// Most SMEs have no LEI: zero rows on both forms is a NORMAL outcome — an empty result (COMP-192 records it as
    /// nothing-to-run), never a failure.
    @Test
    void enrich_noLeiFound_returnsEmptyResult() {
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.isEmpty()).isTrue();
    }

    /// COMP-267: every KvK source is looked up (no findFirst) — N sources yield N queries and one LEI each, in request
    /// order. Narrowing to one company is a downstream guard's job.
    @Test
    void enrich_multipleKvkSources_looksUpEachAndLandsLeiPerSourceInOrder() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED");
        gleif.respondWith("90004760", "529900GB7KCA94ACC940", "ISSUED");
        var request = requestWith("NL", KVK, "68750110", "90004760");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000463", "68750110"),
                new StubGleifLeiClient.Query("RA000463", "90004760"));
        assertThat(result.facts()).extracting(derived -> derived.identifier().value()).containsExactly(NL_LEI,
                "529900GB7KCA94ACC940");
    }

    /// COMP-267: a single GLEIF query may carry several LEI records — the enricher mints one derived identifier per
    /// record, in response order, rather than taking only the first.
    @Test
    void enrich_singleQueryReturnsMultipleLeiRecords_mintsOnePerRecordInOrder() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED");
        gleif.respondWith("68750110", "529900GB7KCA94ACC940", "LAPSED");
        var request = requestWith("NL", KVK, "68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(gleif.queries).containsExactly(new StubGleifLeiClient.Query("RA000463", "68750110"));
        assertThat(result.facts()).extracting(derived -> derived.identifier().value()).containsExactly(NL_LEI,
                "529900GB7KCA94ACC940");
    }

    @Test
    void enrich_requestWithoutRegisterIdentifier_returnsEmptyWithoutQuerying() {
        var request = requestWith("NL", new SchemeUri("urn:bdi:legal-id:euid"), "NLNHR.68750110");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(result.isEmpty()).isTrue();
        assertThat(gleif.queries).isEmpty();
    }

    /// COMP-308 write-back: the step persists the found LEI as a derived identifier through its own new-fact writer,
    /// carrying the GLEIF registration-status note on the Evidence `reason`.
    @Test
    void write_persistsDerivedLeiWithStatusNoteThroughTheNewFactWriter() {
        gleif.respondWith("68750110", NL_LEI, "ISSUED");
        var request = requestWith("NL", KVK, "68750110");
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(requestWriter.written).singleElement().satisfies(written -> {
            assertThat(written.identifier()).isEqualTo(new IdentifierUri(LEI, NL_LEI));
            assertThat(written.source()).isEqualTo(new IdentifierUri(KVK, "68750110"));
            assertThat(written.evidenceType()).isEqualTo(GleifEnricher.EVIDENCE_TYPE);
            assertThat(written.note()).contains("ISSUED");
        });
    }

    @Test
    void enrich_gleifApiThrows_throwsHumanReadableException() {
        gleif.failWith(403);
        var request = requestWith("NL", KVK, "68750110");

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request)))
                .isInstanceOf(RuntimeException.class)
                .hasMessageContaining("Could not access the GLEIF API (unauthorized or forbidden)");
    }

    private static OnboardingRequest requestWith(String country, SchemeUri scheme, String... values) {
        var request = new OnboardingRequest();
        request.intakeCountry = country;
        for (var value : values) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(scheme, value);
            identifier.validationStatus = AttributeWithEvidence.Status.Pending;
            request.addIdentifier(identifier);
        }
        return request;
    }

    /// Stub at the client interface: records every (registrationAuthority, registeredAs) query and answers with a
    /// canned single-record page when the registeredAs value was canned, else the empty page (GLEIF's no-match shape).
    private static final class StubGleifLeiClient implements GleifLeiClient {
        record Query(String registrationAuthority, String registeredAs) {
        }

        private final List<Query> queries = new ArrayList<>();
        private final Map<String, List<LeiRecords.LeiRecord>> cannedByRegisteredAs = new HashMap<>();
        private int failureStatus;

        void failWith(int status) {
            this.failureStatus = status;
        }

        /// Cans one LEI record for `registeredAs`; calling it more than once for the same value accumulates records, so
        /// a single query can return several LEI rows (the COMP-267 multi-record case).
        void respondWith(String registeredAs, String lei, String registrationStatus) {
            respondWith(registeredAs, lei, registrationStatus, null);
        }

        /// Cans one LEI record for `registeredAs` held by `entity`.
        void respondWith(
                String registeredAs,
                String lei,
                String registrationStatus,
                LeiRecords.@Nullable Entity entity) {
            cannedByRegisteredAs.computeIfAbsent(registeredAs, key -> new ArrayList<>()).add(new LeiRecords.LeiRecord(
                    new LeiRecords.Attributes(lei, new LeiRecords.Registration(registrationStatus), entity)));
        }

        @Override
        public LeiRecords byRegisterNumber(String registrationAuthority, String registeredAs) {
            if (failureStatus != 0) {
                var response = jakarta.ws.rs.core.Response.status(failureStatus).build();
                throw new jakarta.ws.rs.ForbiddenException(response);
            }
            queries.add(new Query(registrationAuthority, registeredAs));
            var canned = cannedByRegisteredAs.get(registeredAs);
            return new LeiRecords(canned == null ? List.of() : List.copyOf(canned));
        }
    }
}
