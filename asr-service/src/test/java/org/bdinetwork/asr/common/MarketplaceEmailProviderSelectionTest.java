package org.bdinetwork.asr.common;

import java.util.Map;

import jakarta.enterprise.inject.spi.BeanManager;
import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.FakeEmailProvider;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/// With `bdi-marketplace-email` installed, its SMTP provider is the one [EmailProvider] resolves to and Core's
/// [LoggingEmailProvider] default is gone. The `@Mock` [FakeEmailProvider] is excluded from this app, because it would
/// otherwise replace whichever real provider is present and make the check pass or fail for the wrong reason.
@QuarkusTest
@TestProfile(MarketplaceEmailProviderSelectionTest.WithoutMockProvider.class)
class MarketplaceEmailProviderSelectionTest {

    public static class WithoutMockProvider implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("quarkus.arc.exclude-types", FakeEmailProvider.class.getName());
        }
    }

    private static final String SMTP_PROVIDER = "org.bdinetwork.marketplace.asr.email.internal.SmtpEmailProvider";

    @Inject
    BeanManager beanManager;

    @Test
    @DisplayName("the marketplace SMTP provider replaces Core's logging default")
    void emailProvider_withMarketplaceEmail_isSmtpNotTheDefault() {
        var beanClasses = beanManager.getBeans(EmailProvider.class).stream().map(bean -> bean.getBeanClass().getName())
                .toList();

        assertThat(beanClasses).contains(SMTP_PROVIDER)
                .doesNotContain(LoggingEmailProvider.class.getName());
    }
}
