package org.bdinetwork.asr.onboarding.keycloak;

import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/// What the email-OTP browser tests know about the access-code mail Keycloak sends from the theme's
/// `messages_en_override.properties`: its English subject and product name, the code line, and the check that the body
/// names the product. One copy, so a wording change in the bundle is one edit here.
final class AccessCodeMail {

    /// The subject of the access-code mail in the default (English) locale, naming the product.
    static final String SUBJECT = "Your access code for the Association register";

    /// The product name the English access-code mail body carries.
    static final String PRODUCT_NAME = "the Association register";

    /// The code line of that mail (`otpBody`/`otpBodyHtml`: "Code: {code}").
    private static final Pattern CODE = Pattern.compile("Code:\\s*(\\d{6})");

    private AccessCodeMail() {
    }

    /// Asserts the text part names the product and neither part leaves a sentence ending in " ." where a name should
    /// stand. Only the text part is checked for the name: the HTML layout footer names the product whatever the message
    /// bundle says.
    static void assertNamesTheProduct(MailpitInbox.Mail mail, String productName) {
        assertThat(mail.text()).as("the access-code mail text names the product").contains(productName)
                .doesNotContain(" .");
        assertThat(mail.html()).as("the access-code mail html leaves no nameless sentence").doesNotContain(" .");
    }

    /// The six-digit code in the mail, failing when neither part carries one.
    static String codeIn(MailpitInbox.Mail mail) {
        var code = CODE.matcher(mail.text() + mail.html());
        assertThat(code.find()).as("the access-code mail carries a six-digit code").isTrue();
        return code.group(1);
    }

    /// Whether the mail carries a six-digit code, for polling until one arrives.
    static boolean carriesCode(MailpitInbox.Mail mail) {
        return CODE.matcher(mail.text() + mail.html()).find();
    }
}
