package org.bdinetwork.asr.onboarding.internal;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.ResourceBundle;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.TextNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.qute.Engine;
import io.quarkus.qute.Template;
import io.quarkus.test.junit.QuarkusTest;

@QuarkusTest
class EmailTemplateRenderingTest {

    @Inject
    Engine qute;

    @ConfigProperty(name = "quarkus.mailer.from")
    String mailerFrom = "";

    /// COMP-410 folded the old separate under-review confirmation into this one submission mail, sent on entry into
    /// NeedsReview (submit lands there directly now, with no separate admin claim step).
    @Test
    void testSubmittedTemplate() {
        Template template = qute.getTemplate("marketplace/email/onboarding-needs-review.html");
        assertThat(template).isNotNull();
        String result = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "NeedsReview").render();

        assertThatResultHasBrandedLayout(result);
        assertThat(result).contains("Dear John Doe,");
        assertThat(result).contains(
                "Your application for Acme Corp is now under review by the register team.");
    }

    @Test
    void testChangesRequestedTemplate() {
        Template template = qute.getTemplate("marketplace/email/onboarding-sent-back.html");
        assertThat(template).isNotNull();

        // With note
        String resultWithNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "SentBack").data("note", "Please provide more details.").render();

        assertThat(resultWithNote).contains("Dear John Doe,");
        assertThat(resultWithNote)
                .contains("A reviewer has sent it back with a question.");
        assertThat(elementContent(resultWithNote, "data-email-reviewer-note"))
                .contains("Please provide more details.");

        // Without note
        String resultWithoutNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "SentBack").data("note", null).render();
        assertThat(resultWithoutNote).doesNotContain("data-email-reviewer-note");
    }

    @Test
    void testApprovedTemplate() {
        Template template = qute.getTemplate("marketplace/email/onboarding-approved.html");
        assertThat(template).isNotNull();
        String result = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "Approved").render();

        assertThatResultHasBrandedLayout(result);
        assertThat(result).contains("Dear John Doe,");
        assertThat(result)
                .contains("Acme Corp is now an active participant in the association register.");
    }

    @Test
    void testRejectedTemplate() {
        Template template = qute.getTemplate("marketplace/email/onboarding-declined.html");
        assertThat(template).isNotNull();

        // With note
        String resultWithNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "Declined").data("note", "Invalid documents.").render();

        assertThatResultHasBrandedLayout(resultWithNote);
        assertThat(resultWithNote).contains("Dear John Doe,");
        assertThat(resultWithNote)
                .contains(
                        "The application for Acme Corp did not meet the acceptance criteria for the association register.");
        assertThat(elementContent(resultWithNote, "data-email-reviewer-reason")).contains("Invalid documents.");

        // Without note
        String resultWithoutNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "Declined").data("note", null).render();
        assertThat(resultWithoutNote).doesNotContain("data-email-reviewer-reason");
    }

    /// COMP-415: a reminder mail carries no status fragment — `status` never moves when a reminder is sent.
    ///
    /// COMP-649 split the one generic reminder into two, and both must read as different asks: an applicant who never
    /// activated their account cannot log in yet, so telling them to "log in and continue" is advice they cannot follow.
    @Test
    void testReminderTemplates() {
        String activate = qute.getTemplate("marketplace/email/onboarding-reminder-activate.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").render();

        assertThatResultHasBrandedLayout(activate);
        assertThat(activate).contains("Dear John Doe,");
        assertThat(activate).contains(
                "The registration for Acme Corp has not been confirmed yet.");
        assertThat(activate).contains("Set a password to activate the account and open your application.");

        String complete = qute.getTemplate("marketplace/email/onboarding-reminder-complete.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").render();

        assertThat(complete).contains(
                "The application for Acme Corp is still open.");
        assertThat(complete).contains("We only start the review once you submit.");
    }

    /// COMP-649 overrides the earlier "redundant with silent activation" stance: activation is exactly where the
    /// applicant learns their application is started but unfinished, so `InProgress` mails rather than staying silent.
    @Test
    void inProgressAndCancelled_bothCarryTheirOwnMailNow() {
        assertThat(EmailOnboardingRequestListener.templateIdFor(Status.InProgress))
                .contains("onboarding-in-progress.html");
        assertThat(EmailOnboardingRequestListener.templateIdFor(Status.Cancelled))
                .contains("onboarding-cancelled.html");
    }

    /// The internal cancelled notification is a second mail about the same status, addressed to staff rather than the
    /// applicant, so it is not part of the status -> template derivation and needs its own coverage.
    @Test
    void adminCancelledNotification_rendersWithoutTheApplicantGreeting() {
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled-admin.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp")
                .data("requestId", "8bf3a1c0-0000-0000-0000-000000000001").render();

        assertThat(result).contains("Onboarding notification");
        assertThat(result).doesNotContain("Dear John Doe,");
        assertThat(result)
                .contains("The onboarding request for <strong>Acme Corp</strong> was cancelled and is now closed.");
        assertThat(result).contains("8bf3a1c0-0000-0000-0000-000000000001");
    }

    /// The applicant's own cancellation mail is a written record of why the process stopped, and it carries the admin's
    /// note when there is one.
    @Test
    void testCancelledTemplate() {
        Template template = qute.getTemplate("marketplace/email/onboarding-cancelled.html");

        String withNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "Cancelled").data("note", "Withdrawn by the applicant.").render();

        assertThatResultHasBrandedLayout(withNote);
        assertThat(withNote).contains("Dear John Doe,");
        assertThat(withNote).contains(
                "You withdrew the application for Acme Corp, so it is no longer being processed.");
        assertThat(withNote).contains("Withdrawn by the applicant.");

        String withoutNote = template.instance().setLocale(Locale.ENGLISH).data("locale_tag", "en")
                .data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", "Cancelled").data("note", null).render();
        assertThat(withoutNote).doesNotContain("<strong>Reason:</strong>");
    }

    @Test
    void testInProgressTemplate() {
        String result = qute.getTemplate("marketplace/email/onboarding-in-progress.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "InProgress").render();

        assertThat(result).contains("Dear John Doe,");
        assertThat(result).contains(
                "You can now log in to the participant portal and complete the application for Acme Corp.");
    }

    /// COMP-1398: every participant-facing onboarding mail ends in a call-to-action button plus the same address as
    /// plain text, for the mail clients that block the button. The target is data the listener builds from the
    /// configured portal base URL, so the template never carries a host.
    @ParameterizedTest
    @ValueSource(strings = { "applicant-invitation", "onboarding-approved", "onboarding-cancelled",
            "onboarding-confirm-application", "onboarding-declined", "onboarding-in-progress",
            "onboarding-needs-review",
            "onboarding-reminder-activate",
            "onboarding-reminder-complete", "onboarding-sent-back" })
    void everyParticipantFacingOnboardingMail_carriesACtaLinkAndTheFallbackUrl(String templateName) {
        var ctaUrl = "https://portal.example.test/my-requests/apply?requestId=" + UUID.randomUUID();

        String result = qute.getTemplate("marketplace/email/" + templateName + ".html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "SentBack").data("note", null)
                .data("requestId", "r-1").data("ctaUrl", ctaUrl).render();

        assertThat(result).contains("<a href=\"" + ctaUrl + "\"");
        assertThat(result).contains(">" + ctaUrl + "</");
        assertThat(result).contains("If the button does not work");
    }

    /// The mail that asks a claimed account's owner to answer a request: the button reads "review", never "confirm", so
    /// logging in does not read as the confirmation itself, and it leads to the requests list.
    @ParameterizedTest
    @CsvSource({ "en, Log in to review", "nl, Inloggen om te bekijken", "de, Anmelden und prüfen" })
    void confirmApplicationMail_ctaReadsReviewAndLinksToTheRequestsList(String tag, String expectedCta) {
        var ctaUrl = "https://portal.example.test/my-requests";

        String result = qute.getTemplate("marketplace/email/onboarding-confirm-application.html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("ctaUrl", ctaUrl).render();

        var buttons = Jsoup.parse(result).select("a[href='" + ctaUrl + "']");
        assertThat(buttons).isNotEmpty();
        assertThat(buttons.get(0).text()).isEqualTo(expectedCta);
        assertThat(result).contains("Acme Corp");
    }

    /// COMP-1398: the frame the 2026-09-21 email drop gives every mail: a hidden preheader, a status eyebrow, the
    /// sign-off and the footer's reason line.
    @Test
    void layout_rendersPreheaderEyebrowSignOffAndFooterReason() {
        String result = qute.getTemplate("marketplace/email/onboarding-sent-back.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "SentBack").data("note", "More detail please.")
                .data("ctaUrl", "https://portal.example.test/x").render();

        assertThat(result).contains("Add what is asked and resubmit your application."); // preheader
        assertThat(result).contains("display:none"); // the preheader is hidden in the body
        assertThat(elementCarrying(result, "data-email-eyebrow").text()).isEqualTo("Sent back"); // eyebrow
        assertThat(result).contains("Kind regards,");
        assertThat(result).contains("You received this email because you submitted an application for Acme Corp.");
    }

    private static final String INVITATION_CTA_URL = "https://portal.example.test/reset-credentials?request-id=r-1&sub=s-1";

    private String renderInvitation(String tag, String legalName) {
        return qute.getTemplate("marketplace/email/applicant-invitation.html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "Petra de Vries")
                .data("legalName", legalName).data("ctaUrl", INVITATION_CTA_URL).render();
    }

    /// TDR-CORE-0076: the invitation ASR sends ports the Keycloak theme's "Register invitation" copy in every language
    /// — the hidden preheader, the INVITED eyebrow, a greeting by the entered name, the organisation the admin entered,
    /// an Activate account button carrying the access-code link, and the footer saying why the mail came — and tells the
    /// applicant that a code follows, so the second mail is expected.
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "en|You have been invited to the Association register. Activate your account to get started.|Invited|You have been invited to register|Dear Petra de Vries,|An administrator has added Rotterdam Trade B.V. to the Association register so you can take part.|Activate your account, set a password and complete your registration as a participant.|we send you a one-time access code by email|Activate account|You received this email because an administrator added Rotterdam Trade B.V. to the Association register.",
            "nl|U bent uitgenodigd voor het associatieregister. Activeer uw account om te beginnen.|Uitgenodigd|U bent uitgenodigd om u te registreren|Beste Petra de Vries,|Een beheerder heeft Rotterdam Trade B.V. toegevoegd aan het associatieregister, zodat u kunt deelnemen.|Activeer uw account, stel een wachtwoord in en rond uw registratie als deelnemer af.|een eenmalige toegangscode|Account activeren|U ontvangt deze e-mail omdat een beheerder Rotterdam Trade B.V. heeft toegevoegd aan het associatieregister.",
            "de|Sie wurden zum Assoziationsregister eingeladen. Aktivieren Sie Ihr Konto, um zu beginnen.|Eingeladen|Sie wurden zur Registrierung eingeladen|Guten Tag Petra de Vries,|Ein Administrator hat Rotterdam Trade B.V. zum Assoziationsregister hinzugef\u00fcgt, damit Sie teilnehmen k\u00f6nnen.|Aktivieren Sie Ihr Konto, legen Sie ein Passwort fest und schlie\u00dfen Sie Ihre Registrierung als Teilnehmer ab.|einen einmaligen Zugangscode|Konto aktivieren|Sie erhalten diese E-Mail, weil ein Administrator Rotterdam Trade B.V. zum Assoziationsregister hinzugef\u00fcgt hat." })
    void invitation_portsTheInvitationCopyAndAnnouncesTheAccessCode(
            String tag,
            String preheader,
            String eyebrow,
            String title,
            String greeting,
            String body,
            String action,
            String accessCode,
            String button,
            String footer) {
        String result = renderInvitation(tag, "Rotterdam Trade B.V.");

        assertThat(result).containsPattern("(?s)<div[^>]*display:none[^>]*>\\s*" + Pattern.quote(preheader));
        assertThat(elementCarrying(result, "data-email-eyebrow").text()).isEqualTo(eyebrow);
        assertThat(Jsoup.parse(result).select("h1").eachText()).containsExactly(title);
        assertThat(textNodes(result)).contains(greeting, body, action);
        assertThat(String.join(" ", textNodes(result))).contains(accessCode);
        assertThat(Jsoup.parse(result).select("a[href=" + INVITATION_CTA_URL + "]").eachText()).contains(button);
        assertThat(footerBand(result).text()).contains(footer);
        assertThat(result).doesNotContain("emailInvitation").doesNotContain("null");
    }

    /// An invitation with no organisation name takes the no-organisation sentence, and its footer falls back to the
    /// automated-message line rather than naming nobody.
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "en|An administrator has started an application for your organisation in the Association register.",
            "nl|Een beheerder heeft een aanvraag voor uw organisatie gestart in het associatieregister.",
            "de|Ein Administrator hat einen Antrag f\u00fcr Ihre Organisation im Assoziationsregister gestartet." })
    void invitation_withoutAnOrganisation_rendersTheNoOrganisationSentence(String tag, String sentence) {
        String automated = ResourceBundle.getBundle("messages.msg", Locale.forLanguageTag(tag))
                .getString("asrEmailAutomatedMessage");
        for (String legalName : new String[] { null, "   " }) {
            String result = renderInvitation(tag, legalName);
            assertThat(textNodes(result)).as("legalName=[%s]", legalName).contains(sentence);
            assertThat(footerBand(result).text()).as("legalName=[%s]", legalName).contains(automated);
        }
    }

    /// The subject an invitation is sent with is the invitation wording the Keycloak theme used, in every language.
    @ParameterizedTest
    @CsvSource({ "en, You have been invited to register in the association register",
            "nl, U bent uitgenodigd om u te registreren in het associatieregister",
            "de, 'Sie wurden eingeladen, sich im Assoziationsregister zu registrieren'" })
    void invitation_subjectIsTheInvitationWording(String tag, String subject) {
        assertThat(ResourceBundle.getBundle("messages.msg", Locale.forLanguageTag(tag))
                .getString(ApplicantInvitationListener.INVITATION_SUBJECT_KEY)).isEqualTo(subject);
    }

    @Test
    void senderCarriesTheNetworkDisplayName() {
        assertThat(mailerFrom).isEqualTo("Connected Trade Network <noreply@inlandbase.com>");
    }

    /// DESIGN-FEEDBACK item 69: the suspended and reactivated mails keep the admin's reason and motivation.
    @Test
    void participantMails_stillRenderReasonAndMotivationWhenGiven() {
        String suspended = qute.getTemplate("marketplace/email/participant-suspended.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("legalName", "Acme Corp")
                .data("reason", "Unpaid dues.").data("motivation", null).render();
        assertThat(suspended).contains("Unpaid dues.");
        assertThat(suspended).contains("You received this email because you are the contact for Acme Corp");

        String reactivated = qute.getTemplate("marketplace/email/participant-reactivated.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("legalName", "Acme Corp")
                .data("reason", null).data("motivation", "Dues paid.").render();
        assertThat(reactivated).contains("Dues paid.");
    }

    /// The drop gives each mail its own eyebrow tone: accent for in-progress, review amber for mails waiting on a
    /// reviewer or a nudge, green for good news, red for a refusal, grey for sent-back and cancelled.
    @ParameterizedTest
    @CsvSource({ "onboarding-approved, Approved, #17864f", "onboarding-declined, Declined, #c33a2e",
            "onboarding-sent-back, SentBack, #667085", "onboarding-in-progress, InProgress, #2f3ee0",
            "onboarding-needs-review, NeedsReview, #a86400", "onboarding-cancelled, Cancelled, #667085",
            "onboarding-reminder-activate, SentBack, #a86400", "onboarding-reminder-complete, SentBack, #a86400",
            "participant-suspended, , #a86400", "participant-reactivated, , #17864f" })
    void eyebrow_takesItsToneFromTheMail(String templateName, String status, String expectedColour) {
        String result = qute.getTemplate("marketplace/email/" + templateName + ".html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", status).data("note", null).data("reason", null)
                .data("motivation", null).data("requestId", "r-1").data("ctaUrl", "https://portal.example.test/")
                .render();

        var eyebrow = Pattern.compile("color:\\s*(#[0-9a-fA-F]{6})")
                .matcher(elementCarrying(result, "data-email-eyebrow").attr("style"));
        assertThat(eyebrow.find()).as("eyebrow colour present").isTrue();
        assertThat(eyebrow.group(1)).isEqualTo(expectedColour);
    }

    /// The organisation-name fallback is localised copy, so a mail for a participant with no name reads naturally in
    /// the recipient's language instead of carrying an English literal the listener put there.
    @Test
    void suspendedMail_withoutALegalName_usesTheLocalisedOrganisationFallback() {
        String result = qute.getTemplate("marketplace/email/participant-suspended.html").instance()
                .setLocale(Locale.forLanguageTag("nl")).data("locale_tag", "nl").data("legalName", null)
                .data("reason", null).data("motivation", null).render();

        assertThat(result).contains("De registerbeheerder heeft uw organisatie geschorst.");
        assertThat(result).doesNotContain("null");
    }

    /// A mail about a participant with no name reads as its own sentence in each language: the title has a no-name
    /// variant instead of a substituted noun. The title element's own text is compared exactly.
    @ParameterizedTest
    @CsvSource({
            "participant-suspended, en, Your organisation has been suspended",
            "participant-reactivated, en, Your organisation has been reactivated",
            "participant-suspended, nl, Uw organisatie is geschorst",
            "participant-reactivated, nl, Uw organisatie is geheractiveerd",
            "participant-suspended, de, Ihre Organisation wurde gesperrt",
            "participant-reactivated, de, Ihre Organisation wurde reaktiviert" })
    void participantMails_withoutALegalName_useNoNameTitles(String templateName, String tag, String title) {
        String result = qute.getTemplate("marketplace/email/" + templateName + ".html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("legalName", null)
                .data("reason", null).data("motivation", null).render();

        var heading = Jsoup.parse(result).selectFirst("h1");
        if (heading == null) {
            throw new AssertionError("no title element");
        }
        assertThat(heading.text()).isEqualTo(title);
    }

    static Stream<Arguments> noNameSweep() throws IOException {
        List<String> templates;
        try (Stream<Path> files = Files.list(Path.of("src/main/resources/templates/marketplace/email"))) {
            templates = files.map(f -> f.getFileName().toString())
                    .filter(n -> n.endsWith(".html") && !n.equals("layout.html") && !n.equals("test-template.html"))
                    .sorted().toList();
        }
        return templates.stream().flatMap(t -> Stream.of("en", "nl", "de").flatMap(tag -> Stream
                .of((String) null, "   ").map(name -> Arguments.of(t, tag, name))));
    }

    /// Every mail, in every language, with no usable organisation name (absent or blank) reads as plain prose: the
    /// localised fallback appears at most once per text node, never opens a sentence in lower case, and no `null`
    /// leaks out.
    @ParameterizedTest(name = "{0} {1} legalName=[{2}]")
    @MethodSource("noNameSweep")
    void everyMail_withoutALegalName_readsAsPlainProse(String template, String tag, String legalName) {
        Locale locale = Locale.forLanguageTag(tag);
        String result = qute.getTemplate("marketplace/email/" + template).instance().setLocale(locale)
                .data("locale_tag", tag).data("applicantName", "John Doe").data("legalName", legalName)
                .data("status", "SentBack").data("note", "A note.").data("reason", "A reason.")
                .data("motivation", "A motivation.").data("requestId", "r-1")
                .data("ctaUrl", "https://portal.example.test/").render();

        String fallback = ResourceBundle.getBundle("messages.msg", locale).getString("emailOrganisationFallback");
        String lowerStart = Character.toLowerCase(fallback.charAt(0)) + fallback.substring(1);
        assertThat(result).doesNotContain("null");
        for (String node : textNodes(result)) {
            assertThat(occurrences(node.toLowerCase(locale), fallback.toLowerCase(locale)))
                    .as("fallback occurrences in [%s]", node).isLessThanOrEqualTo(1);
            assertThat(node).as("sentence start in [%s]", node).doesNotStartWith(lowerStart)
                    .doesNotContain(". " + lowerStart);
        }
    }

    /// A name of only whitespace is no name, so the Approved mail takes its no-name wording rather than opening with
    /// a gap.
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "en|Your organisation is now an active participant in the association register.",
            "nl|Uw organisatie is nu een actieve deelnemer in het associatieregister.",
            "de|Ihre Organisation ist jetzt ein aktiver Teilnehmer im Assoziationsregister." })
    void approvedMail_withoutALegalName_opensWithTheNoNameSentence(String tag, String sentence) {
        for (String legalName : new String[] { null, "   " }) {
            String result = qute.getTemplate("marketplace/email/onboarding-approved.html").instance()
                    .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                    .data("legalName", legalName).data("status", "Approved").render();
            assertThat(textNodes(result)).as("legalName=[%s]", legalName).contains(sentence);
        }
    }

    private static Stream<Arguments> paddedNameTemplates() {
        return Stream.of("applicant-invitation", "onboarding-approved", "onboarding-cancelled",
                "participant-reactivated", "participant-suspended")
                .flatMap(t -> Stream.of("en", "nl", "de").map(tag -> Arguments.of(t, tag)));
    }

    /// Every name slot strips a padded legal name, so no template prints a gap or a double space around it.
    @ParameterizedTest(name = "{0} {1}")
    @MethodSource("paddedNameTemplates")
    void everyNamedMail_withAPaddedLegalName_printsTheStrippedName(String template, String tag) {
        String result = qute.getTemplate("marketplace/email/" + template + ".html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", " Rotterdam Cargo Solutions B.V. ").data("status", "Approved")
                .data("note", "A note.")
                .data("reason", "A reason.").data("motivation", "A motivation.").data("requestId", "r-1")
                .data("ctaUrl", "https://portal.example.test/").render();

        assertThat(result).contains("Rotterdam Cargo Solutions B.V.")
                .doesNotContain("  Rotterdam").doesNotContain("B.V.  ")
                .doesNotContain("> Rotterdam").doesNotContain("B.V. <");
    }

    private static Stream<Arguments> footerSweep() {
        return Stream.of("onboarding-approved", "onboarding-cancelled", "onboarding-declined",
                "onboarding-in-progress", "onboarding-needs-review", "onboarding-sent-back")
                .flatMap(t -> Stream.of("en", "nl", "de").map(tag -> Arguments.of(t, tag)));
    }

    private Element renderFooterBand(String template, String tag, String legalName) {
        return footerBand(qute.getTemplate("marketplace/email/" + template + ".html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", legalName).data("status", "SentBack").data("note", "A note.")
                .data("reason", "A reason.").data("motivation", "A motivation.").data("requestId", "r-1")
                .data("ctaUrl", "https://portal.example.test/").render());
    }

    /// A legal name that already ends in a period closes the footer sentence by itself: the mail never prints "..".
    @ParameterizedTest(name = "{0} {1}")
    @MethodSource("footerSweep")
    void footer_withANameEndingInAPeriod_neverPrintsADoubleStop(String template, String tag) {
        String band = renderFooterBand(template, tag, "Rotterdam Cargo Solutions B.V.").text();

        assertThat(band).contains("Rotterdam Cargo Solutions B.V.").doesNotContain("..");
    }

    /// The in-progress body sentence also ends in the legal name, so it gets the same single full stop.
    @Test
    void inProgressBody_withANameEndingInAPeriod_neverPrintsADoubleStop() {
        String html = qute.getTemplate("marketplace/email/onboarding-in-progress.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Rotterdam Cargo Solutions B.V.").data("status", "InProgress")
                .data("requestId", "r-1").data("ctaUrl", "https://portal.example.test/").render();

        assertThat(html).contains("complete the application for Rotterdam Cargo Solutions B.V.")
                .doesNotContain("B.V..");
    }

    /// A name without a trailing period still gets the sentence's own full stop.
    @ParameterizedTest(name = "{0}")
    @CsvSource({ "onboarding-approved", "onboarding-cancelled", "onboarding-declined", "onboarding-in-progress",
            "onboarding-needs-review", "onboarding-sent-back" })
    void footer_withANameWithoutATrailingPeriod_stillEndsInOneStop(String template) {
        String band = renderFooterBand(template, "en", "Acme Corp").text();

        assertThat(band).contains("Acme Corp.").doesNotContain("..");
    }

    private static final String CTA_URL = "https://portal.example.test/my-requests/apply?requestId=r-1";

    private String renderFrame(String templateName, String status) {
        return qute.getTemplate("marketplace/email/" + templateName + ".html").instance().setLocale(Locale.ENGLISH)
                .data("locale_tag", "en").data("applicantName", "John Doe").data("legalName", "Acme Corp")
                .data("status", status).data("note", "A note.").data("reason", "A reason.")
                .data("motivation", "A motivation.").data("ctaUrl", CTA_URL).render();
    }

    /// The first element carrying the attribute `marker`.
    private static Element elementCarrying(String html, String marker) {
        var element = Jsoup.parse(html).selectFirst("[" + marker + "]");
        if (element == null) {
            throw new AssertionError("no element carrying " + marker);
        }
        return element;
    }

    /// The drop's frame separates the brand row from the body with a hairline.
    @Test
    void frame_putsAHairlineUnderTheBrandRow() {
        assertThat(Jsoup.parse(renderFrame("onboarding-sent-back", "SentBack"))
                .select("td[style*=\"border-bottom:1px solid #eceef2\"] > span[style*=\"rotate(45deg)\"]:first-child"))
                .as("the brand row's hairline cell holding the rotated mark").isNotEmpty();
    }

    /// With no footer setting configured the grey band keeps the network name and the reason line and leaves out every
    /// configurable item: no address, no link, no placeholder href and no dangling separator.
    @Test
    void frame_footerWithNoSettingsLeavesOutAddressAndLinks() {
        Element band = footerBand(renderFrame("onboarding-sent-back", "SentBack"));

        assertThat(band.text()).contains("Connected Trade Network").contains("You received this email because");
        assertThat(band.text()).doesNotContain("Privacy statement").doesNotContain("Contact the register team")
                .doesNotContain("Ezelsveldlaan").doesNotContain("inlandbase").doesNotContain("·");
        assertThat(band.outerHtml()).doesNotContain("Ezelsveldlaan").doesNotContain("inlandbase");
        assertThat(band.select("[href]")).as("no link of any kind in the footer band").isEmpty();
    }

    private static Element footerBand(String html) {
        var band = Jsoup.parse(html).selectFirst("td[style*=\"background-color:#f7f8fa\"]");
        if (band == null) {
            throw new AssertionError("no grey footer band");
        }
        return band;
    }

    /// The reviewer boxes take the status tone for their left rule instead of the hard-coded accent.
    @ParameterizedTest
    @CsvSource({ "onboarding-declined, Declined, data-email-reviewer-reason, #c33a2e",
            "onboarding-sent-back, SentBack, data-email-reviewer-note, #667085" })
    void reviewerBox_borderTakesTheStatusTone(String template, String status, String marker, String tone) {
        assertThat(elementCarrying(renderFrame(template, status), marker).attr("style"))
                .contains("border-left:3px solid " + tone);
    }

    /// The blockquote rule takes the mail's tone, not a neutral grey.
    @ParameterizedTest
    @CsvSource({ "onboarding-cancelled, Cancelled, #667085", "participant-suspended, Suspended, #a86400",
            "participant-reactivated, Reactivated, #17864f" })
    void blockquote_borderTakesTheMailTone(String template, String status, String tone) {
        var styles = Jsoup.parse(renderFrame(template, status)).select("style").stream().map(Element::data)
                .collect(Collectors.joining("\n"));
        assertThat(styles)
                .containsPattern("(?s)blockquote\\s*\\{[^}]*border-left:\\s*3px solid " + Pattern.quote(tone));
    }

    /// Eyebrow, quote label and the fallback URL use the monospace stack; the URL is a real link.
    @Test
    void frame_setsEyebrowQuoteLabelAndFallbackUrlInMonospace() {
        String result = renderFrame("participant-suspended", "Suspended");
        assertThat(elementCarrying(result, "data-email-eyebrow").attr("style")).contains("monospace");
        assertThat(elementCarrying(result, "data-email-quote-label").attr("style")).contains("monospace");

        String sentBack = renderFrame("onboarding-sent-back", "SentBack");
        var fallbackUrl = elementCarrying(sentBack, "data-email-cta-fallback-url");
        assertThat(fallbackUrl.attr("style")).contains("monospace");
        assertThat(fallbackUrl.attr("href")).isEqualTo(CTA_URL);
    }

    /// The sign-off reads "The register team".
    @Test
    void frame_signsOffAsTheRegisterTeam() {
        assertThat(textNodes(renderFrame("onboarding-approved", "Approved"))).contains("The register team");
    }

    private static List<String> textNodes(String html) {
        var document = Jsoup.parse(html);
        document.select("style, title, script").remove();
        return document.getAllElements().stream().flatMap(element -> element.textNodes().stream())
                .map(TextNode::text).map(String::strip).filter(t -> !t.isEmpty()).toList();
    }

    private static int occurrences(String text, String needle) {
        int count = 0;
        for (int i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length())) {
            count++;
        }
        return count;
    }

    @Test
    void suspendedMail_withoutALegalName_footerNamesTheContactForYourOrganisation() {
        String result = qute.getTemplate("marketplace/email/participant-suspended.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("legalName", null)
                .data("reason", null).data("motivation", null).render();

        assertThat(result).contains("because you are the contact for your organisation in the association register.");
    }

    /// The internal notification is read by register staff, so a missing name is "an unnamed organisation" and never
    /// the participant-facing "your organisation".
    @Test
    void adminCancelledNotification_withoutALegalName_usesANeutralFallback() {
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled-admin.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", null).data("status", "Cancelled")
                .data("requestId", "8bf3a1c0-0000-0000-0000-000000000001").render();

        assertThat(result).contains("an unnamed organisation").doesNotContain("your organisation");
    }

    /// The legal name is typed by the applicant, so markup in it reaches register staff as text, never as a live link
    /// or tracking pixel — in every language, with the name still set in bold.
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "en|The onboarding request for|was cancelled and is now closed.",
            "nl|De aanvraag voor|is geannuleerd en nu gesloten.",
            "de|Der Antrag für|wurde storniert und ist nun geschlossen." })
    void adminCancelledNotification_escapesMarkupInTheLegalName(String tag, String lead, String tail) {
        String hostile = "<a href=\"https://evil.example\">x</a><img src=\"https://evil.example/t.png\">";
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled-admin.html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", hostile).data("status", "Cancelled")
                .data("requestId", "8bf3a1c0-0000-0000-0000-000000000001").render();

        var document = Jsoup.parse(result);
        assertThat(document.select("a[href*=evil.example], img[src*=evil.example]")).isEmpty();
        assertThat(result).doesNotContain("<a href=\"https://evil.example\"").doesNotContain("<img src=\"https://evil");
        assertThat(document.select("strong").eachText()).contains(hostile);
        assertThat(document.select("p:has(strong)").eachText()).contains(lead + " " + hostile + " " + tail);
    }

    /// Without a name the staff fallback takes the name's place in the sentence, still in bold, in every language.
    @ParameterizedTest
    @CsvSource({ "en", "nl", "de" })
    void adminCancelledNotification_withoutALegalName_boldsTheFallbackInEveryLanguage(String tag) {
        String fallback = ResourceBundle.getBundle("messages.msg", Locale.forLanguageTag(tag))
                .getString("emailOrganisationFallbackAdmin");
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled-admin.html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", null).data("status", "Cancelled")
                .data("requestId", "8bf3a1c0-0000-0000-0000-000000000001").render();

        assertThat(Jsoup.parse(result).select("strong").eachText()).contains(fallback);
    }

    /// No locale's body message carries markup: the bold lives in the template, so the message can be escaped.
    @ParameterizedTest
    @CsvSource({ "messages/msg.properties", "messages/msg_nl.properties", "messages/msg_de.properties" })
    void adminCancelledBodyMessages_carryNoHtml(String bundle) throws IOException {
        var messages = loadBundle(bundle);
        var bodyKeys = messages.stringPropertyNames().stream()
                .filter(key -> key.startsWith("emailOnboardingCancelledAdminBody")).toList();

        assertThat(bodyKeys).isNotEmpty();
        bodyKeys.forEach(key -> assertThat(messages.getProperty(key)).as(key).doesNotContain("<", ">"));
    }

    /// The Cancelled status label is shared by both actors, so it must not carry the applicant's verb either — it
    /// labels the admin notification too.
    @ParameterizedTest
    @CsvSource({ "en, withdr", "nl, ingetrokken", "de, zurückgezogen" })
    void cancelledStatusLabel_isActorNeutral(String tag, String applicantVerb) {
        Locale locale = Locale.forLanguageTag(tag);
        String label = ResourceBundle.getBundle("messages.msg", locale).getString("emailOnboardingStatusCancelled");
        assertThat(label.toLowerCase(locale)).doesNotContain(applicantVerb);
    }

    /// The internal notification is signed by nobody: the register team is not writing to itself.
    @Test
    void adminCancelledNotification_carriesNoRegisterTeamSignOff() {
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled-admin.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "Cancelled")
                .data("requestId", "8bf3a1c0-0000-0000-0000-000000000001").render();

        assertThat(result).doesNotContain("The register team").doesNotContain("Kind regards,");
    }

    /// The applicant's cancelled mail uses the applicant's own wording in every language.
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "en|You withdrew the application for Acme Corp",
            "nl|U heeft de aanvraag voor Acme Corp ingetrokken",
            "de|Sie haben den Antrag für Acme Corp zurückgezogen" })
    void cancelledMail_usesTheApplicantsOwnWording(String tag, String sentence) {
        String result = qute.getTemplate("marketplace/email/onboarding-cancelled.html").instance()
                .setLocale(Locale.forLanguageTag(tag)).data("locale_tag", tag).data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "Cancelled").data("note", null).render();

        assertThat(result).contains(sentence);
    }

    /// The content of the first element carrying `marker`, up to that element's own closing tag, so an assertion about
    /// the reviewer's text fails when the text sits anywhere else in the mail. The parsed element owns exactly its own
    /// subtree, so nesting needs no special care.
    private static String elementContent(String html, String marker) {
        var element = Jsoup.parse(html).selectFirst("div[" + marker + "]");
        if (element == null) {
            throw new AssertionError("no div carrying " + marker);
        }
        return element.text();
    }

    /// The approved mail hands a new participant to the portal's post-login dispatch, which decides where they land.
    /// Both the button and the plain-text fallback carry that link; which link an approval gets is pinned by
    /// `EmailOnboardingRequestListenerCtaUrlTest`, in Core.
    @Test
    void approvedMail_linksButtonAndFallbackToThePostLoginDispatch() {
        var ctaUrl = "https://portal.example.test/home";

        String result = qute.getTemplate("marketplace/email/onboarding-approved.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "Approved").data("ctaUrl", ctaUrl).render();

        var buttons = Jsoup.parse(result).select("a[href]:not([data-email-cta-fallback-url])");
        assertThat(buttons).isNotEmpty();
        assertThat(buttons.get(0).attr("href")).isEqualTo(ctaUrl);
        var fallbackUrl = elementCarrying(result, "data-email-cta-fallback-url");
        assertThat(fallbackUrl.attr("href")).isEqualTo(ctaUrl);
        assertThat(fallbackUrl.text()).isEqualTo(ctaUrl);
    }

    /// COMP-1399: the en-GB subject of every mail, as the 2026-09-21 email drop words it. The two participant subjects
    /// carry the organisation name as a `{legalName}` placeholder that the provider fills in at send time.
    @Test
    void subjects_matchTheDesignDrop() throws IOException {
        var english = loadBundle("messages/msg.properties");

        assertThat(english.getProperty("email_onboarding_subject_needsreview"))
                .isEqualTo("We have received your application");
        assertThat(english.getProperty("email_onboarding_subject_sentback")).isEqualTo("We need more information");
        assertThat(english.getProperty("email_onboarding_subject_approved"))
                .isEqualTo("Your application has been approved");
        assertThat(english.getProperty("email_onboarding_subject_declined"))
                .isEqualTo("Your application has been declined");
        assertThat(english.getProperty("email_onboarding_subject_inprogress")).isEqualTo("Complete your application");
        assertThat(english.getProperty("email_onboarding_subject_cancelled"))
                .isEqualTo("Your application has been cancelled");
        assertThat(english.getProperty("email_onboarding_subject_reminder_activate"))
                .isEqualTo("Reminder: activate your account");
        assertThat(english.getProperty("email_onboarding_subject_reminder_complete"))
                .isEqualTo("Reminder: complete your application");
        assertThat(english.getProperty("email_onboarding_subject_invitation"))
                .isEqualTo("You have been invited to register in the association register");
        assertThat(english.getProperty("email_participant_subject_suspended"))
                .isEqualTo("{legalName} has been suspended");
        assertThat(english.getProperty("email_participant_subject_reactivated"))
                .isEqualTo("{legalName} has been reactivated");
    }

    /// Every subject key any mail can send, in every language: a key missing from `msg_nl` or `msg_de` would send the
    /// raw key as the subject line.
    @Test
    void everySubjectKeyIsDefinedInEveryLanguage() throws IOException {
        var english = loadBundle("messages/msg.properties");
        var subjectKeys = english.stringPropertyNames().stream()
                .filter(key -> key.startsWith("email_onboarding_subject_")
                        || key.startsWith("email_participant_subject_"))
                .toList();

        assertThat(subjectKeys).hasSize(15);
        for (String bundleFile : MESSAGE_BUNDLE_FILES) {
            assertThat(loadBundle(bundleFile).stringPropertyNames()).as(bundleFile).containsAll(subjectKeys);
        }
    }

    @Test
    void declinedMail_putsTheReasonInTheReviewerReasonBlock() {
        String result = qute.getTemplate("marketplace/email/onboarding-declined.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "Declined").data("note", "Invalid documents.")
                .data("ctaUrl", "https://portal.example.test/").render();

        assertThat(elementContent(result, "data-email-reviewer-reason")).contains("Invalid documents.");
        assertThat(result).contains("Reason given by the reviewer");
    }

    @Test
    void sentBackMail_putsTheNoteInTheReviewerNoteBlock() {
        String result = qute.getTemplate("marketplace/email/onboarding-sent-back.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "SentBack").data("note", "Upload a current extract.")
                .data("ctaUrl", "https://portal.example.test/").render();

        assertThat(elementContent(result, "data-email-reviewer-note")).contains("Upload a current extract.");
        assertThat(result).contains("Note from the reviewer");
    }

    @Test
    void suspendedMail_saysTheDataIsKept_andReactivatedSaysSystemsStayOff() {
        String suspended = qute.getTemplate("marketplace/email/participant-suspended.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("legalName", "Acme Corp")
                .data("reason", null).data("motivation", null).render();
        assertThat(suspended)
                .contains("Your data and credentials are kept. Access is restored once the suspension is lifted.");
        assertThat(suspended).contains("the systems connected to your organisation have been suspended as well");

        String reactivated = qute.getTemplate("marketplace/email/participant-reactivated.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("legalName", "Acme Corp")
                .data("reason", null).data("motivation", null).render();
        assertThat(reactivated).contains(
                "Connected systems are not reactivated automatically. Reactivate each system individually in My systems.");
    }

    @Test
    void greeting_saysDearAndTheName() {
        String result = qute.getTemplate("marketplace/email/onboarding-approved.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "Approved").render();

        assertThat(result).contains("Dear John Doe,");
    }

    private static final List<String> MESSAGE_BUNDLE_FILES = List.of(
            "messages/msg.properties",
            "messages/msg_nl.properties",
            "messages/msg_de.properties");

    /// COMP-579: pins the onboarding-lifecycle mail vocabulary against `Status.values()` directly, so a status added or
    /// renamed on the backend enum fails this test by name rather than silently leaving a stale template or subject key
    /// behind. The *rename* half is already caught by `javac` (the switch in
    /// [EmailOnboardingRequestListener#templateIdFor] is exhaustive with no `default` arm); this test closes the gap
    /// `javac` cannot see — a freestanding template file name or message-bundle key drifting from the status that
    /// names it.
    @Test
    void everyMailedStatusHasATemplateAndASubjectKeyInEveryLanguage() throws IOException {
        for (Status status : Status.values()) {
            var templateId = EmailOnboardingRequestListener.templateIdFor(status);
            if (templateId.isEmpty()) {
                continue;
            }

            assertThat(qute.getTemplate("marketplace/email/" + templateId.get()))
                    .as("Qute template for status %s (expected marketplace/email/%s on the classpath)", status,
                            templateId.get())
                    .isNotNull();

            String subjectKey = "email_onboarding_subject_" + status.name().toLowerCase(Locale.ROOT);
            for (String bundleFile : MESSAGE_BUNDLE_FILES) {
                assertThat(loadBundle(bundleFile).containsKey(subjectKey)).as(
                        "%s is missing key %s for status %s", bundleFile, subjectKey, status).isTrue();
            }
        }
    }

    private static Properties loadBundle(String classpathResource) throws IOException {
        var properties = new Properties();
        try (InputStream in = EmailTemplateRenderingTest.class.getClassLoader()
                .getResourceAsStream(classpathResource)) {
            assertThat(in).as("%s is present on the classpath", classpathResource).isNotNull();
            properties.load(in);
        }
        return properties;
    }

    private void assertThatResultHasBrandedLayout(String result) {
        assertThat(result).contains("<html lang=\"en\">");
        assertThat(result).contains("background-color:#eef0f5"); // canvas background
        assertThat(result).contains("background-color:#ffffff"); // card background
        assertThat(result).contains("Association register"); // brand name (from messages.properties)
        assertThat(result).contains("You received this email because"); // footer reason (from messages.properties)
        assertThat(result).contains("Connected Trade Network"); // footer network name
    }
}
