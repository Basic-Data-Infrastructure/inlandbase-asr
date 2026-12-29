/* eslint-disable @typescript-eslint/no-unused-vars */
import { i18nBuilder } from "keycloakify/login";
import type { ThemeName } from "../kc.gen";

/**
 * Our own asr* copy, plus the gap-filling translations that keep Dutch pages from falling back to
 * English.
 *
 * accountTemporarilyDisabledMessage and accountPermanentlyDisabledMessage repeat invalidUserMessage
 * (wrong username or password), so that a lockout does not reveal that the account exists.
 * Keycloakify's default for the temporary one does reveal it, and it has no default for the other.
 *
 * NOTE: All translations must be declared as a single, static object literal to satisfy
 * Keycloakify's build-time analysis (no imports, no spreads).
 *
 * @see: https://docs.keycloakify.dev/features/i18n
 */
const { useI18n, ofTypeI18n } = i18nBuilder
    .withThemeName<ThemeName>()
    .withCustomTranslations({
        en: {
            asrBrandName: "Association register",
            asrFooter: "Connected Trade Network · Association register",
            asrAdminBadge: "Administration",
            asrActivateTitle: "Activate your account",
            asrActivateLead:
                "Choose a password to activate your Association register account. You'll then land straight in your applications.",
            asrLinkExpiredTitle: "This link has expired",
            asrLinkExpiredLead:
                "For your security this link is only valid for a limited time. Go back to the login page to continue.",
            asrLinkExpiredBackToLogin: "Back to login",
            accountTemporarilyDisabledMessage: "Invalid username or password.",
            accountPermanentlyDisabledMessage: "Invalid username or password.",
            acceptTerms: "I agree to the terms and conditions",
            "auth-recovery-code-header": "Login with a recovery authentication code",
            "auth-recovery-code-prompt": "Recovery code #{0}",
            confirmOverrideIdpContinue: "Yes, override link with current account",
            confirmOverrideIdpTitle: "Broker link already exists",
            deleteAccountConfirm: "Delete account confirmation",
            deleteCredentialMessage: "Do you want to delete {0}?",
            deleteCredentialTitle: "Delete {0}",
            deletingImplies: "Deleting your account implies:",
            doLogout: "Logout",
            doResend: "Resend",
            emailInstructionUsername:
                "Enter your username and we will send you instructions on how to create a new password.",
            emailOtpForm: "Please enter the six digit code that was delivered to your email address.",
            errasingData: "Erasing all your data",
            finalDeletionConfirmation:
                "If you delete your account, it cannot be restored. To keep your account, click Cancel.",
            "frontchannel-logout.message": "You are logging out from following apps",
            "frontchannel-logout.title": "Logging out",
            irreversibleAction: "This action is irreversible",
            loggingOutImmediately: "Logging you out immediately",
            loginChooseAuthenticator: "Select login method",
            loginIdpReviewProfileTitle: "Update Account Information",
            loginTotpStep3DeviceName: "Provide a Device Name to help you manage your OTP devices.",
            logoutConfirmHeader: "Do you want to log out?",
            logoutConfirmTitle: "Logging out",
            logoutOtherSessions: "Sign out from other devices",
            oauth2DeviceVerificationTitle: "Device Login",
            oauthGrantInformation: "Make sure you trust {0} by learning how {0} will handle your data.",
            oauthGrantPolicy: "privacy policy.",
            oauthGrantReview: "You could review the ",
            oauthGrantTos: "terms of service.",
            "otp-reset-description": "Which OTP configuration should be removed?",
            "passkey-autofill-select": "Select your passkey",
            "passkey-available-authenticators": "Available Passkeys",
            "passkey-createdAt-label": "Created",
            "passkey-login-title": "Passkey login",
            "passkey-unsupported-browser-text":
                "Passkey is not supported by this browser. Try another one or contact your administrator.",
            "recovery-code-config-header": "Recovery Authentication Codes",
            "recovery-code-config-warning-message":
                "Make sure to print, download, or copy them to a password manager and keep them save. Canceling this setup will remove these recovery codes from your account.",
            "recovery-code-config-warning-title":
                "These recovery codes won't appear again after leaving this page",
            "recovery-codes-action-cancel": "Cancel setup",
            "recovery-codes-action-complete": "Complete setup",
            "recovery-codes-confirmation-message": "I have saved these codes somewhere safe",
            "recovery-codes-copy": "Copy",
            "recovery-codes-download": "Download",
            "recovery-codes-download-file-date": "These codes were generated on",
            "recovery-codes-download-file-description":
                "Recovery codes are single-use passcodes that allow you to sign in to your account if you do not have access to your authenticator.",
            "recovery-codes-download-file-header": "Keep these recovery codes somewhere safe.",
            "recovery-codes-label-default": "Recovery codes",
            "recovery-codes-print": "Print",
            requiredFields: "Required fields",
            restartLoginTooltip: "Restart login",
            "saml.post-form.js-disabled":
                "JavaScript is disabled. We strongly recommend to enable it. Click the button below to continue. ",
            "saml.post-form.message": "Redirecting, please wait.",
            "saml.post-form.title": "Authentication Redirect",
            updateEmailTitle: "Update email",
            verifyOAuth2DeviceUserCode: "Enter the code provided by your device and click Submit",
            "webauthn-available-authenticators": "Available Passkeys",
            "webauthn-createdAt-label": "Created",
            "webauthn-doAuthenticate": "Sign in with Passkey",
            "webauthn-error-title": "Passkey Error",
            "webauthn-login-title": "Passkey login",
            "webauthn-registration-init-label": "Passkey (Default Label)",
            "webauthn-registration-init-label-prompt": "Please input your registered passkey's label",
            "webauthn-registration-title": "Passkey Registration",
            "webauthn-unsupported-browser-text":
                "WebAuthn is not supported by this browser. Try another one or contact your administrator."
        },
        nl: {
            asrBrandName: "Associatieregister",
            asrFooter: "Connected Trade Network · Associatieregister",
            asrAdminBadge: "Beheer",
            asrActivateTitle: "Activeer uw account",
            asrActivateLead:
                "Kies een wachtwoord om uw account bij het associatieregister te activeren. Daarna komt u direct bij uw aanvragen terecht.",
            asrLinkExpiredTitle: "Deze link is verlopen",
            asrLinkExpiredLead:
                "Om veiligheidsredenen is deze link beperkte tijd geldig. Ga terug naar de inlogpagina om verder te gaan.",
            asrLinkExpiredBackToLogin: "Terug naar inloggen",
            accountTemporarilyDisabledMessage: "Ongeldige gebruikersnaam of wachtwoord.",
            accountPermanentlyDisabledMessage: "Ongeldige gebruikersnaam of wachtwoord.",
            acceptTerms: "Ik ga akkoord met de algemene voorwaarden",
            "auth-recovery-code-header": "Inloggen met een herstelcode",
            "auth-recovery-code-prompt": "Herstelcode #{0}",
            confirmOverrideIdpContinue: "Ja, vervang de koppeling door het huidige account",
            confirmOverrideIdpTitle: "Er bestaat al een koppeling met een identiteitsaanbieder",
            deleteAccountConfirm: "Verwijderen van account bevestigen",
            deleteCredentialMessage: "Wilt u {0} verwijderen?",
            deleteCredentialTitle: "{0} verwijderen",
            deletingImplies: "Het verwijderen van uw account betekent:",
            doLogout: "Uitloggen",
            doResend: "Opnieuw versturen",
            emailInstructionUsername:
                "Voer uw gebruikersnaam in en wij sturen u een e-mailbericht met instructies voor het aanmaken van een nieuw wachtwoord.",
            emailOtpForm: "Voer de 6-cijferige code in die naar uw e&#8209mailadres is gestuurd.",
            errasingData: "Al uw gegevens worden gewist",
            finalDeletionConfirmation:
                "Als u uw account verwijdert, kan het niet worden hersteld. Klik op Annuleren om uw account te behouden.",
            "frontchannel-logout.message": "U wordt uitgelogd bij de volgende applicaties",
            "frontchannel-logout.title": "Uitloggen",
            irreversibleAction: "Deze actie kan niet worden teruggedraaid",
            loggingOutImmediately: "U wordt direct uitgelogd",
            loginChooseAuthenticator: "Kies een inlogmethode",
            loginIdpReviewProfileTitle: "Accountgegevens bijwerken",
            loginTotpStep3DeviceName: "Geef een apparaatnaam op om uw OTP-apparaten te kunnen beheren.",
            logoutConfirmHeader: "Wilt u uitloggen?",
            logoutConfirmTitle: "Uitloggen",
            logoutOtherSessions: "Uitloggen op andere apparaten",
            oauth2DeviceVerificationTitle: "Inloggen op apparaat",
            oauthGrantInformation: "Zorg ervoor dat u {0} vertrouwt en lees na hoe {0} met uw gegevens omgaat.",
            oauthGrantPolicy: "privacyverklaring.",
            oauthGrantReview: "Bekijk de ",
            oauthGrantTos: "gebruiksvoorwaarden.",
            "otp-reset-description": "Welke OTP-configuratie moet worden verwijderd?",
            "passkey-autofill-select": "Selecteer uw passkey",
            "passkey-available-authenticators": "Beschikbare passkeys",
            "passkey-createdAt-label": "Aangemaakt",
            "passkey-login-title": "Inloggen met passkey",
            "passkey-unsupported-browser-text":
                "Passkey wordt niet ondersteund door deze browser. Probeer een andere browser of neem contact op met uw beheerder.",
            "recovery-code-config-header": "Herstelcodes",
            "recovery-code-config-warning-message":
                "Druk ze af, download ze of kopieer ze naar een wachtwoordmanager en bewaar ze op een veilige plek. Als u het instellen annuleert, worden deze herstelcodes van uw account verwijderd.",
            "recovery-code-config-warning-title":
                "Deze herstelcodes worden niet meer weergegeven nadat u deze pagina verlaat",
            "recovery-codes-action-cancel": "Instellen annuleren",
            "recovery-codes-action-complete": "Instellen voltooien",
            "recovery-codes-confirmation-message": "Ik heb deze codes op een veilige plek bewaard",
            "recovery-codes-copy": "Kopiëren",
            "recovery-codes-download": "Downloaden",
            "recovery-codes-download-file-date": "Deze codes zijn gegenereerd op",
            "recovery-codes-download-file-description":
                "Herstelcodes zijn eenmalig te gebruiken codes waarmee u kunt inloggen als u geen toegang hebt tot uw authenticator.",
            "recovery-codes-download-file-header": "Bewaar deze herstelcodes op een veilige plek.",
            "recovery-codes-label-default": "Herstelcodes",
            "recovery-codes-print": "Afdrukken",
            requiredFields: "Verplichte velden",
            restartLoginTooltip: "Opnieuw inloggen",
            "saml.post-form.js-disabled":
                "JavaScript is uitgeschakeld. Wij raden u sterk aan het in te schakelen. Klik op de knop hieronder om verder te gaan. ",
            "saml.post-form.message": "U wordt doorgestuurd, een moment geduld.",
            "saml.post-form.title": "Doorsturen voor authenticatie",
            updateEmailTitle: "E-mailadres bijwerken",
            verifyOAuth2DeviceUserCode: "Voer de code van uw apparaat in en klik op Verzenden",
            "webauthn-available-authenticators": "Beschikbare passkeys",
            "webauthn-createdAt-label": "Aangemaakt",
            "webauthn-doAuthenticate": "Inloggen met passkey",
            "webauthn-error-title": "Passkey-fout",
            "webauthn-login-title": "Inloggen met passkey",
            "webauthn-registration-init-label": "Passkey (standaardnaam)",
            "webauthn-registration-init-label-prompt": "Voer de naam van uw geregistreerde passkey in",
            "webauthn-registration-title": "Passkey registreren",
            "webauthn-unsupported-browser-text":
                "WebAuthn wordt niet ondersteund door deze browser. Probeer een andere browser of neem contact op met uw beheerder."
        },
        de: {
            asrBrandName: "Assoziationsregister",
            asrFooter: "Connected Trade Network · Assoziationsregister",
            asrAdminBadge: "Verwaltung",
            asrActivateTitle: "Konto aktivieren",
            asrActivateLead:
                "Legen Sie ein Passwort fest, um Ihr Assoziationsregister-Konto zu aktivieren. Sie gelangen dann direkt zu Ihren Anwendungen.",
            asrLinkExpiredTitle: "Dieser Link ist abgelaufen",
            asrLinkExpiredLead:
                "Aus Sicherheitsgründen ist dieser Link nur begrenzte Zeit gültig. Kehren Sie zur Anmeldeseite zurück, um fortzufahren.",
            asrLinkExpiredBackToLogin: "Zurück zur Anmeldung",
            accountTemporarilyDisabledMessage: "Ungültiger Benutzername oder Passwort.",
            accountPermanentlyDisabledMessage: "Ungültiger Benutzername oder Passwort.",
            acceptTerms: "Ich stimme den Allgemeinen Geschäftsbedingungen zu",
            "auth-recovery-code-header": "Anmeldung mit einem Wiederherstellungscode",
            "auth-recovery-code-prompt": "Wiederherstellungscode #{0}",
            confirmOverrideIdpContinue: "Ja, die Verknüpfung mit dem neuen Benutzerkonto ersetzen.",
            confirmOverrideIdpTitle: "Es besteht bereits eine Verknüpfung mit einem Identitätsanbieter",
            deleteAccountConfirm: "Löschung des Kontos bestätigen",
            deleteCredentialMessage: "Wollen Sie {0} löschen?",
            deleteCredentialTitle: "{0} löschen",
            deletingImplies: "Die Löschung Ihres Kontos bedeutet:",
            doLogout: "Abmelden",
            doResend: "Erneut senden",
            emailInstructionUsername:
                "Geben Sie Ihren Benutzernamen ein und klicken Sie auf Absenden. Danach werden wir Ihnen eine E-Mail mit weiteren Instruktionen zusenden.",
            emailOtpForm: "Geben Sie den 6-stelligen Code ein, der an Ihre E-Mail&#8209Adresse gesendet wurde.",
            errasingData: "Löschen aller Ihrer Daten",
            finalDeletionConfirmation:
                "Wenn Sie Ihr Konto löschen, kann es nicht wiederhergestellt werden. Um Ihr Konto zu behalten, klicken Sie auf Abbrechen.",
            "frontchannel-logout.message": "Sie melden sich von folgenden Anwendungen ab",
            "frontchannel-logout.title": "Abmelden",
            irreversibleAction: "Diese Aktion ist unwiderruflich",
            loggingOutImmediately: "Sofortige Abmeldung",
            loginChooseAuthenticator: "Anmeldemethode auswählen",
            loginIdpReviewProfileTitle: "Kontoinformationen aktualisieren",
            loginTotpStep3DeviceName: "Geben Sie einen Gerätenamen an, um die Verwaltung Ihrer OTP-Geräte zu erleichtern.",
            logoutConfirmHeader: "Wollen Sie sich abmelden?",
            logoutConfirmTitle: "Abmelden",
            logoutOtherSessions: "Von anderen Geräten abmelden",
            oauth2DeviceVerificationTitle: "Geräte-Login",
            oauthGrantInformation: "Stellen Sie sicher, dass Sie {0} vertrauen können und informieren Sie sich darüber, wie {0} mit Ihren Daten umgeht.",
            oauthGrantPolicy: "Datenschutzrichtlinie.",
            oauthGrantReview: "Prüfen Sie gerne die ",
            oauthGrantTos: "Nutzungsbedingungen.",
            "otp-reset-description": "Welche OTP-Konfiguration soll entfernt werden?",
            "passkey-autofill-select": "Wählen Sie Ihren Passkey",
            "passkey-available-authenticators": "Verfügbare Passkeys",
            "passkey-createdAt-label": "Angelegt",
            "passkey-login-title": "Anmeldung mit Passkey",
            "passkey-unsupported-browser-text":
                "Passkey wird von diesem Browser nicht unterstützt. Versuchen Sie es mit einem anderen oder wenden Sie sich an Ihren Administrator.",
            "recovery-code-config-header": "Wiederherstellungscode",
            "recovery-code-config-warning-message":
                "Drucken Sie sie aus, laden Sie sie herunter oder kopieren Sie sie in einen Passwort-Manager und speichern Sie sie. Wenn Sie diese Einrichtung abbrechen, werden die Wiederherstellungscodes von Ihrem Konto entfernt.",
            "recovery-code-config-warning-title":
                "Diese Wiederherstellungscodes werden nach Verlassen dieser Seite nicht mehr angezeigt",
            "recovery-codes-action-cancel": "Abbrechen",
            "recovery-codes-action-complete": "Fertigstellen",
            "recovery-codes-confirmation-message": "Ich habe diese Codes an einem sicheren Ort gespeichert",
            "recovery-codes-copy": "Kopieren",
            "recovery-codes-download": "Herunterladen",
            "recovery-codes-download-file-date": "Diese Codes wurden generiert am",
            "recovery-codes-download-file-description":
                "Wiederherstellungscodes sind einmalig verwendbare Passwörter, mit denen Sie sich bei Ihrem Konto anmelden können, wenn Sie keinen Zugriff auf Ihren Authentifikator haben.",
            "recovery-codes-download-file-header": "Bewahren Sie diese Wiederherstellungscodes an einem sicheren Ort auf.",
            "recovery-codes-label-default": "Wiederherstellungscodes",
            "recovery-codes-print": "Drucken",
            requiredFields: "Pflichtfelder",
            restartLoginTooltip: "Login neu starten",
            "saml.post-form.js-disabled":
                "JavaScript ist deaktiviert. Wir empfehlen dringend, es zu aktivieren. Klicken Sie auf die Schaltfläche unten, um fortzufahren. ",
            "saml.post-form.message": "Sie werden weitergeleitet, bitte warten.",
            "saml.post-form.title": "Authentifizierungsumleitung",
            updateEmailTitle: "E-Mail aktualisieren",
            verifyOAuth2DeviceUserCode: "Geben Sie den Code von Ihrem Gerät ein und klicken Sie auf Senden",
            "webauthn-available-authenticators": "Verfügbare Passkeys",
            "webauthn-createdAt-label": "Angelegt",
            "webauthn-doAuthenticate": "Anmelden mit Passkey",
            "webauthn-error-title": "Passkeyfehler",
            "webauthn-login-title": "Anmeldung mit Passkey",
            "webauthn-registration-init-label": "Passkey (Standardbezeichnung)",
            "webauthn-registration-init-label-prompt": "Bitte geben Sie die Bezeichnung Ihres registrierten Passkeys ein",
            "webauthn-registration-title": "Passkey registrieren",
            "webauthn-unsupported-browser-text":
                "WebAuthn wird von diesem Browser nicht unterstützt. Versuchen Sie es mit einem anderen oder wenden Sie sich an Ihren Administrator."
        }
    })
    .build();

type I18n = typeof ofTypeI18n;

export { useI18n, type I18n };
