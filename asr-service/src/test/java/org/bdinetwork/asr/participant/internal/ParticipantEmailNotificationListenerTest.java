package org.bdinetwork.asr.participant.internal;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;

import org.bdinetwork.asr.common.AccountDetails;
import org.bdinetwork.asr.common.AccountLookup;
import org.bdinetwork.asr.common.AccountLookupFailedException;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.EmailRequest;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.internal.persistence.Contact;
import org.bdinetwork.asr.participant.internal.persistence.ContactRepository;
import org.bdinetwork.asr.participant.internal.persistence.LegalEntity;
import org.bdinetwork.asr.participant.internal.persistence.LegalEntityRepository;
import org.eclipse.microprofile.context.ManagedExecutor;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The suspend and reactivate mail's recipient and language. An account-backed Primary contact is mailed at the address
/// Keycloak holds for it now, a free one at its stored address (TDR-CORE-0084). The language is the recipient's account
/// locale, else the organisation country's language, else English, never the JVM default. Tier 1, on stubbed
/// repositories and a synchronous executor.
class ParticipantEmailNotificationListenerTest {

    private static final String RECIPIENT = "primary@example.test";

    private final Participant participant = new Participant();
    private final List<EmailRequest> sent = new ArrayList<>();
    private Locale jvmDefault;
    private Optional<Locale> accountLocale = Optional.empty();
    private int lookups;
    private boolean lookupThrows;

    private final Map<UUID, AccountDetails> accounts = new HashMap<>();
    private final List<String> emailLookups = new ArrayList<>();
    private final List<LogRecord> warnings = new ArrayList<>();
    private final Handler warningCollector = new Handler() {
        @Override
        public void publish(LogRecord record) {
            if (record.getLevel().intValue() >= Level.WARNING.intValue()) {
                warnings.add(record);
            }
        }

        @Override
        public void flush() {
            // Nothing buffered.
        }

        @Override
        public void close() {
            // Nothing held.
        }
    };

    private final AccountLookup lookup = new AccountLookup() {
        @Override
        public Optional<Locale> localeForEmail(String email) {
            lookups++;
            emailLookups.add(email);
            if (lookupThrows) {
                throw new IllegalStateException("backend unreachable");
            }
            return accountLocale;
        }

        @Override
        public Optional<AccountDetails> accountDetails(UUID sub) {
            lookups++;
            if (lookupThrows) {
                throw new AccountLookupFailedException(sub, new IllegalStateException("backend unreachable"));
            }
            return Optional.ofNullable(accounts.get(sub));
        }
    };

    private final Contact primaryContact = new Contact();
    private @Nullable UUID primaryAccount;
    private @Nullable String primaryEmail = RECIPIENT;
    private @Nullable String primaryPhone;

    @BeforeEach
    void pinNonEnglishJvmDefault() {
        jvmDefault = Locale.getDefault();
        Locale.setDefault(Locale.JAPAN);
        listenerLog().addHandler(warningCollector);
    }

    @AfterEach
    void restoreJvmDefault() {
        Locale.setDefault(jvmDefault);
        listenerLog().removeHandler(warningCollector);
    }

    private static java.util.logging.Logger listenerLog() {
        return java.util.logging.Logger.getLogger(ParticipantEmailNotificationListener.class.getName());
    }

    @Test
    void accountBackedPrimary_isMailedAtTheAccountsEmail_inTheAccountsLocale_withoutAnEmailSearch() {
        var owner = UUID.randomUUID();
        accounts.put(owner, new AccountDetails("Olga Owner", "olga@owner.example", Locale.GERMAN));
        accountBackedPrimary(owner);
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).singleElement().satisfies(mail -> {
            assertThat(mail.to()).isEqualTo("olga@owner.example");
            assertThat(mail.locale()).isEqualTo(Locale.GERMAN);
        });
        assertThat(emailLookups).as("the locale comes from the account itself, not an e-mail search").isEmpty();
    }

    @Test
    void ownerChangesTheirEmailInKeycloak_theNextMailGoesToTheNewAddress_withNoContactWrite() {
        var owner = UUID.randomUUID();
        accounts.put(owner, new AccountDetails("Olga Owner", "old@owner.example", null));
        accountBackedPrimary(owner);
        var listener = listenerFor("NL");
        listener.onStatusChanged(event(Participant.Status.Suspended));

        accounts.put(owner, new AccountDetails("Olga Owner", "new@owner.example", null));
        listener.onStatusChanged(event(Participant.Status.Active));

        assertThat(sent).extracting(EmailRequest::to).containsExactly("old@owner.example", "new@owner.example");
        assertThat(primaryContact.email).as("the contact row still stores no e-mail").isNull();
        assertThat(primaryContact.fullName).isNull();
    }

    @Test
    void freeContact_isMailedAtItsStoredEmail() {
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).singleElement().extracting(EmailRequest::to).isEqualTo(RECIPIENT);
    }

    @Test
    void accountLookupFails_skipsTheMail_warnsNamingParticipantAndUser_andDoesNotThrow() {
        var owner = UUID.randomUUID();
        accounts.put(owner, new AccountDetails("Olga Owner", "olga@owner.example", null));
        accountBackedPrimary(owner);
        lookupThrows = true;
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).isEmpty();
        assertThat(warnings).as("one WARN carries the context, the failure and the skip")
                .singleElement().satisfies(warning -> assertThat(formatted(warning))
                        .contains(participant.id.toString()).contains(owner.toString())
                        .contains("backend unreachable").contains("skipping"));
    }

    @Test
    void accountGoneFromKeycloak_skipsTheMail_warnsNamingParticipantAndUser() {
        var owner = UUID.randomUUID();
        accountBackedPrimary(owner);
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).isEmpty();
        assertThat(warnings).anySatisfy(warning -> assertThat(formatted(warning)).contains(participant.id.toString())
                .contains(owner.toString()));
    }

    @Test
    void noPrimaryContact_skipsTheMail() {
        primaryEmail = null;
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).isEmpty();
        assertThat(warnings).anySatisfy(warning -> assertThat(formatted(warning)).contains("No primary contact"));
    }

    @Test
    void freePrimaryWithOnlyAPhone_isNotMailed() {
        primaryEmail = null;
        primaryPhone = "+31 10 123 4567";
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).isEmpty();
        assertThat(warnings).anySatisfy(warning -> assertThat(formatted(warning)).contains("No primary contact"));
    }

    @Test
    void freePrimaryWithABlankEmail_isNotMailed() {
        primaryEmail = "  ";
        primaryPhone = "+31 10 123 4567";
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).isEmpty();
        assertThat(warnings).anySatisfy(warning -> assertThat(formatted(warning)).contains("No primary contact"));
    }

    private void accountBackedPrimary(UUID owner) {
        primaryAccount = owner;
        primaryEmail = null;
    }

    private static String formatted(LogRecord record) {
        var parameters = record.getParameters();
        var message = record.getMessage();
        return parameters == null || parameters.length == 0 ? message : String.format(message, parameters);
    }

    @Test
    void suspendAndReactivate_accountLocaleDe_sendsGermanOnAnNlOrganisation() {
        accountLocale = Optional.of(Locale.GERMAN);
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));
        listener.onStatusChanged(event(Participant.Status.Active));

        assertThat(sent).hasSize(2);
        assertThat(sent).extracting(EmailRequest::locale).containsOnly(Locale.GERMAN);
        assertThat(sent.get(0).templateId()).isEqualTo("participant-suspended.html");
        assertThat(sent.get(1).templateId()).isEqualTo("participant-reactivated.html");
    }

    @Test
    void contactWithoutAnAccount_nlOrganisation_getsDutch() {
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).singleElement().extracting(EmailRequest::locale).isEqualTo(Locale.forLanguageTag("nl"));
    }

    @Test
    void contactWithoutAnAccount_beOrganisation_getsEnglish_notTheJvmDefault() {
        var listener = listenerFor("BE");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).singleElement().extracting(EmailRequest::locale).isEqualTo(Locale.ENGLISH);
    }

    @Test
    void unreachableAccountBackend_stillSendsOnTheCountryFallback_andDoesNotThrow() {
        lookupThrows = true;
        var listener = listenerFor("NL");

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(lookups).isEqualTo(1);
        assertThat(sent).singleElement().extracting(EmailRequest::locale).isEqualTo(Locale.forLanguageTag("nl"));
    }

    @Test
    void contactWithoutAnAccount_neverCreatesOrInvitesAnAccount() {
        var fake = new FakeApplicantAccountProvisioner();
        var listener = listenerFor("NL", fake);

        listener.onStatusChanged(event(Participant.Status.Suspended));
        listener.onStatusChanged(event(Participant.Status.Active));

        assertThat(sent).hasSize(2);
        assertThat(fake.createOrInviteCalls()).isZero();
    }

    @Test
    void accountBackendOutage_ignoresTheStoredLocale_andFallsBackToTheCountryLanguage() {
        var fake = new FakeApplicantAccountProvisioner();
        fake.seedExistingAccount(RECIPIENT, "de");
        fake.setLookupOutage(true);
        var listener = listenerFor("NL", fake);

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(sent).singleElement().extracting(EmailRequest::locale).isEqualTo(Locale.forLanguageTag("nl"));
        assertThat(fake.createOrInviteCalls()).isZero();
    }

    @Test
    void locale_isResolvedBeforeTheSendIsScheduled() {
        accountLocale = Optional.of(Locale.GERMAN);
        var scheduled = new ArrayList<Runnable>();
        var listener = listenerFor("NL", lookup, deferredExecutor(scheduled));

        listener.onStatusChanged(event(Participant.Status.Suspended));

        assertThat(lookups).as("the lookup ran on the observer's thread").isEqualTo(1);
        assertThat(sent).as("nothing is sent until the scheduled task runs").isEmpty();
        accountLocale = Optional.of(Locale.ENGLISH);
        scheduled.forEach(Runnable::run);
        assertThat(lookups).as("the scheduled task does no lookup of its own").isEqualTo(1);
        assertThat(sent).singleElement().extracting(EmailRequest::locale).isEqualTo(Locale.GERMAN);
    }

    private ParticipantEmailNotificationListener listenerFor(String countryCode) {
        return listenerFor(countryCode, lookup);
    }

    private ParticipantEmailNotificationListener listenerFor(String countryCode, AccountLookup lookup) {
        return listenerFor(countryCode, lookup, directExecutor());
    }

    private ParticipantEmailNotificationListener listenerFor(
            String countryCode,
            AccountLookup lookup,
            ManagedExecutor executor) {
        participant.id = UUID.randomUUID();
        var legalEntity = new LegalEntity();
        legalEntity.id = UUID.randomUUID();
        legalEntity.participant = participant;
        legalEntity.primaryLegalName = "Acme Corp";
        legalEntity.countryCode = countryCode;
        primaryContact.contactType = Contact.ContactType.Primary;
        primaryContact.keycloakUserId = primaryAccount;
        primaryContact.email = primaryEmail;
        primaryContact.phone = primaryPhone;
        var contact = primaryContact;
        var legalEntities = new LegalEntityRepository() {
            @Override
            public Optional<LegalEntity> findByParticipant(UUID participantId) {
                return Optional.of(legalEntity);
            }
        };
        var contacts = new ContactRepository() {
            @Override
            public List<Contact> findByLegalEntity(UUID legalEntityId) {
                return List.of(contact);
            }
        };
        return new ParticipantEmailNotificationListener(sent::add, legalEntities, contacts, executor, lookup);
    }

    private ParticipantStatusChangedEvent event(Participant.Status to) {
        return new ParticipantStatusChangedEvent(participant, to, new Actor(UUID.randomUUID()), "reason", null);
    }

    /// A [ManagedExecutor] that runs `runAsync` on the calling thread, so the assertions need no waiting.
    private static ManagedExecutor directExecutor() {
        return executor(Runnable::run);
    }

    /// A [ManagedExecutor] that only collects what `runAsync` is given, so a test runs it when it chooses.
    private static ManagedExecutor deferredExecutor(List<Runnable> scheduled) {
        return executor(scheduled::add);
    }

    private static ManagedExecutor executor(Consumer<Runnable> onRunAsync) {
        return (ManagedExecutor) Proxy.newProxyInstance(ManagedExecutor.class.getClassLoader(),
                new Class<?>[] { ManagedExecutor.class }, (proxy, method, args) -> {
                    if (method.getName().equals("runAsync")) {
                        onRunAsync.accept((Runnable) args[0]);
                        return CompletableFuture.completedFuture(null);
                    }
                    throw new UnsupportedOperationException(method.getName());
                });
    }
}
