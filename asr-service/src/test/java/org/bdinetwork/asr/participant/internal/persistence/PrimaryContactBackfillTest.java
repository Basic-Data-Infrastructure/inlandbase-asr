package org.bdinetwork.asr.participant.internal.persistence;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.testsupport.RolledBackTransaction;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Re-runs the exact SQL file the contact changeset includes against raw rows, since a booted test database has already
/// migrated past it. Participants admitted before admission wrote a Primary contact get one pointing at their owner
/// (TDR-CORE-0084); running it again adds nothing.
@QuarkusTest
@Tag("requires-database")
class PrimaryContactBackfillTest {

    private static final String BACKFILL_SQL = "/db/changelog/sql/021-backfill-primary-contact.sql";

    /// `Instance<DataSource>` because the no-docker profile deactivates the datasource bean.
    @Inject
    Instance<DataSource> dataSource;

    private RolledBackTransaction transaction;

    private Connection connection;

    @BeforeEach
    void openTransaction() throws SQLException {
        transaction = RolledBackTransaction.open(dataSource.get());
        connection = transaction.connection();
    }

    @AfterEach
    void rollBack() throws SQLException {
        transaction.close();
    }

    @Test
    void ownedParticipantWithoutPrimary_getsOneAccountBackedPrimary_andARerunAddsNothing() throws Exception {
        var owner = UUID.randomUUID();
        var legalEntity = insertParticipantWithLegalEntity(owner, false);

        runBackfill();
        runBackfill();

        assertThat(contactsOf(legalEntity)).singleElement().satisfies(contact -> {
            assertThat(contact.type()).isEqualTo("Primary");
            assertThat(contact.keycloakUserId()).isEqualTo(owner);
            assertThat(contact.fullName()).isNull();
            assertThat(contact.email()).isNull();
        });
    }

    @Test
    void participantThatAlreadyHasAPrimary_keepsOnlyThatOne() throws Exception {
        var legalEntity = insertParticipantWithLegalEntity(UUID.randomUUID(), false);
        insertFreeContact(legalEntity, "Primary", false);

        runBackfill();

        assertThat(contactsOf(legalEntity)).singleElement()
                .satisfies(contact -> assertThat(contact.keycloakUserId()).isNull());
    }

    @Test
    void participantWithOnlyANonPrimaryOrADeletedPrimary_getsAnAccountBackedPrimary() throws Exception {
        var owner = UUID.randomUUID();
        var legalEntity = insertParticipantWithLegalEntity(owner, false);
        insertFreeContact(legalEntity, "Technical", false);
        insertFreeContact(legalEntity, "Primary", true);

        runBackfill();

        assertThat(contactsOf(legalEntity)).filteredOn(contact -> owner.equals(contact.keycloakUserId()))
                .singleElement().satisfies(contact -> assertThat(contact.type()).isEqualTo("Primary"));
    }

    @Test
    void participantWithoutOwner_getsNoContact() throws Exception {
        var legalEntity = insertParticipantWithLegalEntity(null, false);

        runBackfill();

        assertThat(contactsOf(legalEntity)).isEmpty();
    }

    @Test
    void deletedParticipant_getsNoContact() throws Exception {
        var legalEntity = insertParticipantWithLegalEntity(UUID.randomUUID(), true);

        runBackfill();

        assertThat(contactsOf(legalEntity)).isEmpty();
    }

    private void runBackfill() throws IOException, SQLException {
        transaction.runScript(BACKFILL_SQL);
    }

    private UUID insertParticipantWithLegalEntity(@Nullable UUID owner, boolean deleted) throws SQLException {
        var participantId = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into participant (participant_id, status, owner_user_id, created_at, is_deleted)
                values (?, 'Active', ?, now(), ?)
                """)) {
            statement.setObject(1, participantId);
            statement.setObject(2, owner);
            statement.setBoolean(3, deleted);
            statement.execute();
        }
        var legalEntityId = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into legal_entity (legal_entity_id, participant_id, verified, created_at, is_deleted)
                values (?, ?, false, now(), false)
                """)) {
            statement.setObject(1, legalEntityId);
            statement.setObject(2, participantId);
            statement.execute();
        }
        return legalEntityId;
    }

    private void insertFreeContact(UUID legalEntityId, String type, boolean deleted) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into contact
                    (contact_id, legal_entity_id, contact_type, full_name, email, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, 'Reception', 'info@company.example', now(), ?)
                """)) {
            statement.setObject(1, legalEntityId);
            statement.setString(2, type);
            statement.setBoolean(3, deleted);
            statement.execute();
        }
    }

    private record ContactRow(
            String type,
            @Nullable UUID keycloakUserId,
            @Nullable String fullName,
            @Nullable String email) {
    }

    private List<ContactRow> contactsOf(UUID legalEntityId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                select contact_type, keycloak_user_id, full_name, email
                from contact where legal_entity_id = ? and not is_deleted
                """)) {
            statement.setObject(1, legalEntityId);
            try (var rows = statement.executeQuery()) {
                var contacts = new ArrayList<ContactRow>();
                while (rows.next()) {
                    contacts.add(new ContactRow(rows.getString(1), rows.getObject(2, UUID.class), rows.getString(3),
                            rows.getString(4)));
                }
                return contacts;
            }
        }
    }
}
