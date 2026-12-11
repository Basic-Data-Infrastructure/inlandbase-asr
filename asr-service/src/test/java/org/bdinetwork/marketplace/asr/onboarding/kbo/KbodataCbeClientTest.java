package org.bdinetwork.marketplace.asr.onboarding.kbo;

import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot.Denomination;
import org.bdinetwork.marketplace.asr.onboarding.kbo.KbodataEnterprise.AddressEnvelope;
import org.bdinetwork.marketplace.asr.onboarding.kbo.KbodataEnterprise.DenominationEnvelope;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

/// Offline unit test of the kbodata.app REST wrapper mapping (TDR-MARKETPLACE-0097 Amendment 1): the replies recorded
/// from production (`docs/ai/research/kbo-kbodata-wrapper-research.md`) deserialised via plain Jackson (no HTTP, no CDI)
/// and mapped by [KbodataCbeClient#map] into the [EnterpriseSnapshot] domain shape, including the wrapper's semantic
/// denomination types translated onto CBE's numeric codes. Production wraps each resource in an envelope named after it
/// and serves names and address as sub-resources, so the fixtures keep that shape.
class KbodataCbeClientTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /// Recorded from production for enterprise 0439291125 (Contargo Road Logistics Belgium).
    private static final String ENTERPRISE = """
            {"Enterprise": {"enterpriseNumber": "0439291125", "enterpriseNumberFormatted": "0439.291.125",
              "vatNumber": "BE0439291125", "status": "AC", "active": true, "type": "2",
              "typeDescription": {"nl": "Rechtspersoon", "en": "Legal person"},
              "dateStart": "1989-12-14", "dateEnd": null,
              "JuridicalSituation": {"juridicalSituationCode": "000"},
              "JuridicalForm": {"juridicalFormCode": "610",
                "description": {"nl": "Besloten Vennootschap", "fr": "Société à responsabilité limitée",
                  "de": "Gesellschaft mit beschränkter Haftung", "en": "Private limited company"},
                "abbreviation": {"nl": "BV", "fr": "SRL", "de": "GmbH", "en": "PLC"}}}}
            """;

    private static final String DENOMINATIONS = """
            [{"Denomination": {"entityNumber": "0439291125", "language": "nl",
              "value": "Contargo Road Logistics Belgium", "type": "social",
              "typeDescription": {"nl": "Maatschappelijke naam", "en": "Social name"}, "dateStart": "2024-03-22"}}]
            """;

    private static final String ADDRESS = """
            {"Address": {"entityNumber": "0439291125", "street": {"nl": "Noorderlaan", "fr": "Noorderlaan"},
              "addressNumber": "139", "addressAdditional": null, "postOfficeBox": null, "zipcode": "2030",
              "city": {"nl": "Antwerpen", "fr": "Antwerpen"}, "countryCode": "be",
              "country": {"nl": "België", "fr": "Belgique"}, "dateStart": "2026-08-27"}}
            """;

    @Test
    void map_productionReplies_yieldNameAddressLegalFormAndStartDate() throws Exception {
        var snapshot = KbodataCbeClient.map("0439291125", enterprise(ENTERPRISE), denominations(DENOMINATIONS),
                address(ADDRESS));

        assertThat(snapshot.enterpriseNumber()).isEqualTo("0439291125");
        assertThat(snapshot.denominations())
                .containsExactly(new Denomination("001", "nl", "Contargo Road Logistics Belgium"));
        assertThat(snapshot.addressLine()).isEqualTo("Noorderlaan 139, 2030 Antwerpen");
        assertThat(snapshot.legalForm()).isEqualTo("Besloten Vennootschap");
        assertThat(snapshot.startDate()).isEqualTo(LocalDate.of(1989, 12, 14));
        assertThat(snapshot.cessationDate()).isNull();
    }

    /// The wrapper's `dateEnd` carries CBE's registration end date, inside the `Enterprise` envelope, so a dissolved
    /// enterprise must land it as the snapshot's cessation date for `register.active` to fail on.
    @Test
    void map_dateEndInsideEnterpriseEnvelope_yieldsCessationDate() throws Exception {
        var dissolved = ENTERPRISE.replace("\"dateEnd\": null", "\"dateEnd\": \"2011-03-23\"")
                .replace("\"active\": true", "\"active\": false");

        var snapshot = KbodataCbeClient.map("0439291125", enterprise(dissolved), denominations(DENOMINATIONS),
                address(ADDRESS));

        assertThat(snapshot.cessationDate()).isEqualTo(LocalDate.of(2011, 3, 23));
    }

    /// Every denomination keeps its language, and the wrapper's semantic types land on CBE's numeric codes.
    @Test
    void map_severalDenominations_translateTypesToCbeCodes() throws Exception {
        var snapshot = KbodataCbeClient.map("0439291125", enterprise(ENTERPRISE), denominations("""
                [{"Denomination": {"language": "nl", "value": "Federale Overheidsdienst Economie", "type": "social"}},
                 {"Denomination": {"language": "fr", "value": "Service public fédéral Economie", "type": "social"}},
                 {"Denomination": {"language": "nl", "value": "FOD Economie", "type": "abbreviation"}},
                 {"Denomination": {"language": "fr", "value": "SPF Economie", "type": "commercial"}}]
                """), null);

        assertThat(snapshot.denominations()).containsExactly(
                new Denomination("001", "nl", "Federale Overheidsdienst Economie"),
                new Denomination("001", "fr", "Service public fédéral Economie"),
                new Denomination("002", "nl", "FOD Economie"), new Denomination("003", "fr", "SPF Economie"));
        assertThat(snapshot.addressLine()).isNull();
    }

    @Test
    void map_walloonAddress_fallsBackToFrenchText() throws Exception {
        var snapshot = KbodataCbeClient.map("0439291125", enterprise(ENTERPRISE), denominations(DENOMINATIONS),
                address("""
                        {"Address": {"street": {"nl": null, "fr": "Rue du Progrès"}, "addressNumber": "50",
                          "zipcode": "1210", "city": {"fr": "Saint-Josse-ten-Noode"}}}
                        """));

        assertThat(snapshot.addressLine()).isEqualTo("Rue du Progrès 50, 1210 Saint-Josse-ten-Noode");
    }

    /// A `dateEnd` that fails to parse degrades to `null` (WARN-logged) instead of failing the whole Enrichment Run —
    /// the documented absent-fact convention for wire drift, never a silent wrong value.
    @Test
    void map_unparseableDateEnd_degradesToNullCessationDate() throws Exception {
        var snapshot = KbodataCbeClient.map("0439291125",
                enterprise(ENTERPRISE.replace("\"dateEnd\": null", "\"dateEnd\": \"not-a-date\"")),
                denominations(DENOMINATIONS), null);

        assertThat(snapshot.cessationDate()).isNull();
    }

    /// An unrecognised denomination type (a wrapper schema change from the three documented values) is passed through
    /// raw rather than thrown away — the "never silently drop" convention for a register fact.
    @Test
    void map_unrecognisedDenominationType_passesThroughRawType() throws Exception {
        var snapshot = KbodataCbeClient.map("0439291125", enterprise(ENTERPRISE), denominations("""
                [{"Denomination": {"language": "nl", "value": "Iets Nieuws", "type": "branch-name"}}]
                """), null);

        assertThat(snapshot.denominations()).containsExactly(new Denomination("branch-name", "nl", "Iets Nieuws"));
    }

    /// The sandbox shape (no envelope) deserialises to nulls without an error, so the mapping must refuse it rather
    /// than hand back a snapshot holding only the requested number.
    @Test
    void map_replyWithoutEnterpriseEnvelope_failsLoudly() throws Exception {
        var unwrapped = enterprise("{\"enterpriseNumber\": \"0439291125\", \"active\": true}");

        assertThatIllegalStateException()
                .isThrownBy(() -> KbodataCbeClient.map("0439291125", unwrapped, List.of(), null))
                .withMessageContaining("0439291125");
    }

    // ----- HTTP outcomes -----

    /// The three calls share one deadline: a sub-resource that hangs after a prompt enterprise reply fails the read
    /// once the shared budget runs out, rather than after its own full client timeout, so the run's transaction is
    /// not held.
    @Test
    void readEnterprise_slowSubResource_failsAtTheSharedDeadline() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public KbodataEnterprise enterprise(String enterpriseNumber) {
                return enterpriseUnchecked(ENTERPRISE);
            }

            @Override
            public List<DenominationEnvelope> denominations(String enterpriseNumber) {
                try {
                    Thread.sleep(Duration.ofSeconds(5));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                return List.of();
            }
        }, Duration.ofMillis(200));

        var started = System.nanoTime();
        assertThatIllegalStateException().isThrownBy(() -> client.readEnterprise("0439.291.125"))
                .withMessageContaining("deadline");
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofSeconds(2));
    }

    @Test
    void readEnterprise_enterpriseNotFound_isEmpty() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public KbodataEnterprise enterprise(String enterpriseNumber) {
                throw new WebApplicationException(Response.status(404).build());
            }
        });

        assertThat(client.readEnterprise("0439.291.125")).isEqualTo(Optional.empty());
    }

    /// A found enterprise whose sub-resources answer 404 maps to a snapshot without names or address; the enricher, not
    /// the client, decides what a missing name means.
    @Test
    void readEnterprise_subResourcesNotFound_yieldsSnapshotWithoutNamesOrAddress() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public KbodataEnterprise enterprise(String enterpriseNumber) {
                return enterpriseUnchecked(ENTERPRISE);
            }

            @Override
            public List<DenominationEnvelope> denominations(String enterpriseNumber) {
                throw new WebApplicationException(Response.status(404).build());
            }

            @Override
            public AddressEnvelope address(String enterpriseNumber) {
                throw new WebApplicationException(Response.status(404).build());
            }
        });

        var snapshot = client.readEnterprise("0439291125").orElseThrow();

        assertThat(snapshot.denominations()).isEmpty();
        assertThat(snapshot.addressLine()).isNull();
        assertThat(snapshot.legalForm()).isEqualTo("Besloten Vennootschap");
    }

    /// A JSON `null` body on a sub-resource means the same as its 404: the register holds no names or no address.
    @Test
    void readEnterprise_subResourcesAnswerNullBody_yieldsSnapshotWithoutNamesOrAddress() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public KbodataEnterprise enterprise(String enterpriseNumber) {
                return enterpriseUnchecked(ENTERPRISE);
            }

            @Override
            public @Nullable List<DenominationEnvelope> denominations(String enterpriseNumber) {
                return null;
            }

            @Override
            public @Nullable AddressEnvelope address(String enterpriseNumber) {
                return null;
            }
        });

        var snapshot = client.readEnterprise("0439291125").orElseThrow();

        assertThat(snapshot.denominations()).isEmpty();
        assertThat(snapshot.addressLine()).isNull();
    }

    /// A JSON `null` body on the enterprise resource is no answer at all: the read fails and names the number, rather
    /// than escaping as a bare NullPointerException.
    @Test
    void readEnterprise_enterpriseAnswersNullBody_failsTheReadNamingTheNumber() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public @Nullable KbodataEnterprise enterprise(String enterpriseNumber) {
                return null;
            }
        });

        assertThatIllegalStateException().isThrownBy(() -> client.readEnterprise("0439291125"))
                .withMessageContaining("0439291125");
    }

    @Test
    void readEnterprise_serverError_failsTheRead() {
        var client = new KbodataCbeClient(new StubApi() {
            @Override
            public KbodataEnterprise enterprise(String enterpriseNumber) {
                throw new WebApplicationException(Response.status(500).build());
            }
        });

        assertThatIllegalStateException().isThrownBy(() -> client.readEnterprise("0439291125"))
                .withMessageContaining("HTTP 500");
    }

    // ----- enterprise number normalisation -----

    @Test
    void bareNumber_stripsDotsAndWhitespace() {
        assertThat(KbodataCbeClient.bareNumber("0314.595.348")).isEqualTo("0314595348");
        assertThat(KbodataCbeClient.bareNumber("0314595348")).isEqualTo("0314595348");
    }

    @Test
    void bareNumber_rejectsNonTenDigitEnterpriseNumber() {
        assertThatIllegalArgumentException().isThrownBy(() -> KbodataCbeClient.bareNumber("123"))
                .withMessageContaining("123");
        assertThatIllegalArgumentException().isThrownBy(() -> KbodataCbeClient.bareNumber("0314.595.34"))
                .withMessageContaining("0314.595.34");
    }

    // ----- fixtures -----

    private static KbodataEnterprise enterprise(String json) throws Exception {
        return MAPPER.readValue(json, KbodataEnterprise.class);
    }

    private static KbodataEnterprise enterpriseUnchecked(String json) {
        try {
            return enterprise(json);
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }

    private static List<DenominationEnvelope> denominations(String json) throws Exception {
        return MAPPER.readValue(json, new TypeReference<>() {
        });
    }

    private static AddressEnvelope address(String json) throws Exception {
        return MAPPER.readValue(json, AddressEnvelope.class);
    }

    /// A [KbodataApi] whose enterprise call fails the test unless a case overrides it, and whose sub-resources
    /// are empty.
    private abstract static class StubApi implements KbodataApi {
        @Override
        public @Nullable KbodataEnterprise enterprise(String enterpriseNumber) {
            throw new AssertionError("unexpected enterprise call");
        }

        @Override
        public @Nullable List<DenominationEnvelope> denominations(String enterpriseNumber) {
            return List.of();
        }

        @Override
        public @Nullable AddressEnvelope address(String enterpriseNumber) {
            return new AddressEnvelope(null);
        }
    }
}
