package nl.ctn.asr.onboarding;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.EmailRequest;
import org.bdinetwork.asr.onboarding.ApplicantNameGuess;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.FakeEmailProvider;
import org.bdinetwork.asr.onboarding.OnboardingReads;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;

/// The anonymous intake `POST`s of the three country wizards accept exactly the legal name, the country's identifier
/// field(s), the applicant email and the locale. The applicant name is always derived from the email, and every other
/// field is ignored and never stored.
@QuarkusTest
@Tag("requires-database")
class AnonymousIntakeContractTest {

    enum Country {
        NL("/v1/onboarding/ctn-nl", Map.of("kvkNumber", "70145679")),
        BE("/v1/onboarding/ctn-be", Map.of("enterpriseNumber", "0721456702")),
        DE("/v1/onboarding/ctn-de",
                Map.of("registerCourt", "München", "registerType", "HRB", "registerNumber", "71145"));

        final String path;
        final Map<String, Object> identifierFields;

        Country(String path, Map<String, Object> identifierFields) {
            this.path = path;
            this.identifierFields = identifierFields;
        }

        Map<String, Object> body(String email) {
            var body = new HashMap<String, Object>(identifierFields);
            body.put("legalName", "Contract Logistics");
            body.put("applicantEmail", email);
            return body;
        }
    }

    @Inject
    OnboardingReads reads;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    FakeEmailProvider emailProvider;

    @BeforeEach
    void clearMail() {
        emailProvider.clear();
    }

    private static String uniqueEmail(String localPart) {
        return localPart + "." + UUID.randomUUID().toString().substring(0, 8) + "@contract.example";
    }

    private static String guess(String email) {
        return ApplicantNameGuess.guess(email).displayName().orElseThrow();
    }

    private UUID post(Country country, Map<String, Object> body) {
        return UUID.fromString(given().contentType(ContentType.JSON).body(body).when().post(country.path).then()
                .statusCode(201).extract().path("request.id").toString());
    }

    @ParameterizedTest
    @EnumSource(Country.class)
    void create_withoutApplicantNameOrOptionalFields_returns201(Country country) {
        var email = uniqueEmail("minimal");

        var stored = reads.findById(post(country, country.body(email)));

        assertThat(stored.legalName).as(country.name()).isEqualTo("Contract Logistics");
    }

    @ParameterizedTest
    @EnumSource(Country.class)
    void create_withLocale_storesIt(Country country) {
        var body = country.body(uniqueEmail("lena.locale"));
        body.put("locale", "de");

        var stored = reads.findById(post(country, body));

        assertThat(stored.applicantLocale).as(country.name()).isEqualTo("de");
    }

    @ParameterizedTest
    @EnumSource(Country.class)
    void create_withDroppedFields_ignoresAndNeverStoresThem(Country country) {
        var email = uniqueEmail("bea.example");
        var body = country.body(email);
        body.put("applicantName", "Bob");
        body.put("street", "Kade");
        body.put("houseNumber", "5");
        body.put("addition", "A");
        body.put("postalCode", "1011AB");
        body.put("city", "Amsterdam");
        body.put("countryCode", "NL");
        body.put("representativeRole", "Director");
        body.put("representativePhone", "+31 6 1234 5678");
        body.put("website", "https://contract.example");

        var stored = reads.findById(post(country, body));

        assertThat(stored.applicantName).as(country.name()).isEqualTo(guess(email));
        assertThat(stored.street).as(country.name()).isNull();
        assertThat(stored.houseNumber).as(country.name()).isNull();
        assertThat(stored.addition).as(country.name()).isNull();
        assertThat(stored.postalCode).as(country.name()).isNull();
        assertThat(stored.city).as(country.name()).isNull();
        assertThat(stored.countryCode).as(country.name()).isNull();
        assertThat(stored.representativeRole).as(country.name()).isNull();
        assertThat(stored.representativePhone).as(country.name()).isNull();
        assertThat(stored.website).as(country.name()).isNull();
    }

    @ParameterizedTest
    @EnumSource(Country.class)
    void create_claimedAccountWithApplicantName_greetsTheHolderWithTheGuessNeverTheEnteredName(Country country) {
        var email = uniqueEmail("clara.claimed");
        provisioner.seedExistingAccount(email);
        var body = country.body(email);
        body.put("applicantName", "Bob");

        post(country, body);

        var mail = awaitConfirmMail(email);
        assertThat(mail.data()).as(country.name()).containsEntry("applicantName", guess(email));
        assertThat(String.valueOf(mail.data().get("applicantName"))).doesNotContain("Bob");
    }

    @ParameterizedTest
    @EnumSource(Country.class)
    void create_emailWithoutNameGuess_storesNullAndMailGreetsWithTheNoNameFallback(Country country) {
        var email = "%%+" + UUID.randomUUID() + "@contract.example";
        provisioner.seedExistingAccount(email);

        var stored = reads.findById(post(country, country.body(email)));

        assertThat(stored.applicantName).as(country.name()).isNull();
        var mail = awaitConfirmMail(email);
        assertThat(mail.data()).as(country.name()).containsEntry("applicantName", "Applicant");
    }

    private EmailRequest awaitConfirmMail(String to) {
        return await().atMost(Duration.ofSeconds(5)).pollInterval(Duration.ofMillis(10))
                .alias("confirm-application mail to " + to).until(() -> emailProvider.getSentRequests().stream()
                        .filter(m -> to.equals(m.to()) && "onboarding-confirm-application.html".equals(m.templateId()))
                        .findFirst(), Optional::isPresent)
                .orElseThrow();
    }
}
