package org.bdinetwork.marketplace.asr.email.internal;

import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.onboarding.keycloak.MailpitTestResource;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Profile for [SmtpEmailProviderIT] and [EmailBrandingE2EIT]: turns the mailer back on so the SMTP send is real, and
/// starts the Mailpit sink it is aimed at.
///
/// `quarkus.mailer.mock=true` is the `%test` default, because [MailpitTestResource] starts only for the profiles that
/// declare it and no other test has an SMTP sink to dial. These classes assert on what actually arrives, so they need an
/// unmocked mailer. Mailpit is declared here rather than on each class, so the two classes share one
/// Quarkus augmentation.
public class SmtpEmailProviderProfile implements QuarkusTestProfile {

    @Override
    public List<TestResourceEntry> testResources() {
        return List.of(new TestResourceEntry(MailpitTestResource.class));
    }

    @Override
    public Map<String, String> getConfigOverrides() {
        return Map.of("quarkus.mailer.mock", "false");
    }
}
