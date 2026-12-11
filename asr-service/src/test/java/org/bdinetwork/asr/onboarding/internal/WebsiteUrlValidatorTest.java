package org.bdinetwork.asr.onboarding.internal;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.Size;

import org.bdinetwork.asr.onboarding.WebsiteUrl;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_MAX_LENGTH;
import static org.bdinetwork.asr.error.ViolationMessages.WEBSITE_SIZE;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.httpsWebsite;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessHostPortWebsite;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessWebsite;

/// Table-driven coverage of the [WebsiteUrl] constraint, exercised through real Bean Validation: a website is empty, an
/// absolute `http`/`https` URL with a host, or a scheme-less website stored completed with `https://`, so a stored value
/// can never become a script link.
class WebsiteUrlValidatorTest {

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void closeFactory() {
        FACTORY.close();
    }

    @ParameterizedTest
    @ValueSource(strings = { "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<script>alert(1)</script>",
            "vbscript:msgbox(1)", "ftp://example.com", "foo", "http://", "https://", "http:example.com",
            "https:///path", "http://exa mple.com", "exa mple.com", "mailto:a@example.com" })
    void validate_notAWebsite_violatesConstraint(String website) {
        assertThat(VALIDATOR.validate(new WebsiteHolder(website))).isNotEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = { "http://example.com", "https://example.com", "https://www.example.co.uk/path?q=1#top",
            "HTTPS://Example.com", "Http://example.com:8080", "https://xn--80ak6aa92e.com", "https://bücher.de",
            "https://müller-spedition.de/kontakt", "example.com", "www.example.com", "//example.com",
            "www.example.com:8080" })
    void validate_httpOrHttpsUrlOrSchemeLessWebsite_isValid(String website) {
        assertThat(VALIDATOR.validate(new WebsiteHolder(website))).isEmpty();
    }

    @Test
    void validate_nullOrEmpty_isValid() {
        assertThat(VALIDATOR.validate(new WebsiteHolder(null))).isEmpty();
        assertThat(VALIDATOR.validate(new WebsiteHolder(""))).isEmpty();
    }

    @Test
    void validate_refusal_carriesTheWebsiteUrlMessageKey() {
        assertThat(VALIDATOR.validate(new WebsiteHolder("javascript:alert(1)")))
                .singleElement()
                .satisfies(violation -> assertThat(violation.getMessageTemplate())
                        .isEqualTo("{onboarding.validation.website.url}"));
    }

    @Test
    void validate_schemeLessWebsiteWhoseCompletedFormExceedsTheCap_carriesTheWebsiteSizeMessageKey() {
        String typed = schemeLessWebsite(250);

        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(typed)))
                .singleElement()
                .satisfies(violation -> {
                    assertThat(violation.getMessageTemplate()).isEqualTo(WEBSITE_SIZE);
                    assertThat(violation.getConstraintDescriptor().getAttributes())
                            .containsEntry("max", WEBSITE_MAX_LENGTH);
                });
    }

    @Test
    void validate_schemeLessWebsiteWhoseCompletedFormIsExactlyTheCap_isValid() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(schemeLessWebsite(247)))).isEmpty();
    }

    @Test
    void validate_schemeLessHostPortWebsiteWhoseCompletedFormExceedsTheCap_carriesTheWebsiteSizeMessageKey() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(schemeLessHostPortWebsite(248))))
                .singleElement()
                .satisfies(violation -> assertThat(violation.getMessageTemplate()).isEqualTo(WEBSITE_SIZE));
    }

    @Test
    void validate_schemeLessHostPortWebsiteWhoseCompletedFormIsExactlyTheCap_isValid() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(schemeLessHostPortWebsite(247)))).isEmpty();
    }

    @Test
    void validate_httpsWebsiteOfExactlyTheCap_isValid() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(httpsWebsite(255)))).isEmpty();
    }

    @Test
    void validate_httpsWebsiteOverTheCap_isRefusedOnceForItsLength() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(httpsWebsite(256))))
                .singleElement()
                .satisfies(violation -> assertThat(violation.getMessageTemplate()).isEqualTo(WEBSITE_SIZE));
    }

    @Test
    void validate_schemeLessWebsiteOverTheCapAsTyped_isRefusedOnceForItsLength() {
        assertThat(VALIDATOR.validate(new CappedWebsiteHolder(schemeLessWebsite(256))))
                .singleElement()
                .satisfies(violation -> assertThat(violation.getMessageTemplate()).isEqualTo(WEBSITE_SIZE));
    }

    private record CappedWebsiteHolder(
            @Size(max = WEBSITE_MAX_LENGTH, message = WEBSITE_SIZE) @WebsiteUrl @Nullable String value) {
    }

    private record WebsiteHolder(@WebsiteUrl @Nullable String value) {
    }
}
