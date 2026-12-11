package org.bdinetwork.asr.onboarding;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.UUID;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.testsupport.RolledBackTransaction;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Re-runs the `runOnChange` dev demo seed against a database the running application has already written to, the way
/// every edit of the seed file re-applies it on dev. Enrichment records a register extract on a demo request's
/// identifier at runtime, with generated ids the seed never inserted; the seed's delete-first cleanup must clear it, or
/// the re-run aborts on `fk_register_extract_evidence` and the API pod's Liquibase init container never succeeds.
///
/// Shares [DevSeedAppliedTest]'s profile, so its database, and rolls the re-run back so the other seed tests see the
/// seed exactly as Liquibase applied it.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevSeedAppliedTest.DevContextProfile.class)
class DevSeedRerunTest {

    private static final String SEED_SQL = "/db/changelog/dev-seed/onboarding-demo-data.sql";

    /// The register identifier the seed gives the first demo request.
    private static final UUID DEMO_REQUEST_IDENTIFIER = UUID.fromString("00000000-0000-4000-8000-000000000b01");

    /// A register identifier the seed gives participant f02 and no demo request, so only the participant branch of the
    /// cleanup reaches it.
    private static final UUID PARTICIPANT_ONLY_IDENTIFIER = UUID.fromString("00000000-0000-4000-8000-000000000b80");

    /// The register identifier of the ready-to-approve a10 demo, which approval admits to a minted Participant.
    private static final UUID ADMITTED_DEMO_IDENTIFIER = UUID.fromString("00000000-0000-4000-8000-000000000b10");

    /// The seeded current Dutch terms (2.0.0) and their document, which every real onboarding on dev signs.
    private static final UUID SEEDED_CURRENT_NL_TERMS = UUID.fromString("00000000-0000-4000-8000-000000000304");

    private static final UUID SEEDED_CURRENT_NL_TERMS_DOCUMENT = UUID
            .fromString("00000000-0000-4000-8000-000000000204");

    /// A signer outside the seed: the user who signed on a request a running dev instance created.
    private static final UUID NON_DEMO_SIGNER = UUID.fromString("5e1f0000-0000-4000-8000-00000000c0de");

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
    void rerun_clearsARegisterExtractEnrichmentRecordedOnADemoRequest() throws Exception {
        var evidence = insertRegisterExtractOn(DEMO_REQUEST_IDENTIFIER);

        transaction.runScript(SEED_SQL);

        assertThat(count("select count(*) from register_extract where evidence_id = ?", evidence))
                .as("register extract on the re-seeded demo request").isZero();
        assertThat(count("select count(*) from evidence where evidence_id = ?", evidence))
                .as("its evidence").isZero();
    }

    @Test
    void rerun_clearsARegisterExtractRecordedOnAnIdentifierOnlyASeedParticipantHolds() throws Exception {
        var evidence = insertRegisterExtractOn(PARTICIPANT_ONLY_IDENTIFIER);

        transaction.runScript(SEED_SQL);

        assertThat(count("select count(*) from evidence where evidence_id = ?", evidence))
                .as("register extract evidence on the re-seeded participant's identifier").isZero();
    }

    /// Approving the a10 demo admits its identifier to a Participant minted with a generated id, so neither the demo
    /// request nor the seed's participant prefix reaches it any more; the seed names it by its fixed id.
    @Test
    void rerun_clearsARegisterExtractOnTheIdentifierApprovalMovedOffItsDemoRequest() throws Exception {
        update("delete from onboarding_request_legal_entity_identifier where legal_entity_identifier_id = ?",
                ADMITTED_DEMO_IDENTIFIER);
        var evidence = insertRegisterExtractOn(ADMITTED_DEMO_IDENTIFIER);

        transaction.runScript(SEED_SQL);

        assertThat(count("select count(*) from evidence where evidence_id = ?", evidence))
                .as("register extract evidence on the admitted demo identifier").isZero();
    }

    /// eHerkenning evidence is `signatory` on an identifier and on the Terms and Conditions decision attribute at once;
    /// clearing it target by target left one attestation pointing at the evidence and aborted the re-run.
    @Test
    void rerun_clearsEHerkenningEvidenceAttestedOnBothAnIdentifierAndADecisionAttribute() throws Exception {
        var signedRequest = queryUuid("""
                select onboarding_request_id from onboarding_request_decision_attribute
                where onboarding_request_id::text like '%-0000-4000-8000-000000000a%' and type = ?
                order by onboarding_request_id limit 1""", OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED);
        var termsAttribute = queryUuid("""
                select onboarding_decision_attribute_id from onboarding_request_decision_attribute
                where onboarding_request_id = ? and type = ?""", signedRequest,
                OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED);
        var identifier = queryUuid("""
                select legal_entity_identifier_id from onboarding_request_legal_entity_identifier
                where onboarding_request_id = ? order by legal_entity_identifier_id limit 1""", signedRequest);
        var evidence = insertEvidence("EHerkenning");
        update("""
                insert into eherkenning_evidence (eherkenning_evidence_id, evidence_id, represents, created_at,
                                                  is_deleted)
                values (gen_random_uuid(), ?, true, now(), false)""", evidence);
        update("""
                insert into attestation (attestation_id, evidence_id, legal_entity_identifier_id,
                                         onboarding_decision_attribute_id, attestation_type, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, null, ?, now(), false),
                       (gen_random_uuid(), ?, null, ?, ?, now(), false)""", evidence, identifier,
                AttestationType.SIGNATORY, evidence, termsAttribute, AttestationType.SIGNATORY);

        transaction.runScript(SEED_SQL);

        assertThat(count("select count(*) from eherkenning_evidence where evidence_id = ?", evidence))
                .as("eHerkenning detail of the re-seeded demo request").isZero();
        assertThat(count("select count(*) from evidence where evidence_id = ?", evidence))
                .as("its evidence").isZero();
    }

    /// On dev the seeded terms are the current ones, so every real onboarding signs them; the re-run must neither abort
    /// on that signature nor take it, its evidence or the signed document away from a request it does not own.
    @Test
    void rerun_keepsANonDemoRequestsSignatureOfTheSeededCurrentTerms() throws Exception {
        var signature = insertSignatureOfTheSeededCurrentNlTerms();
        var evidence = insertSignatureEvidence(signature);
        update("""
                insert into document_evidence (document_evidence_id, evidence_id, document_id, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, now(), false)""", evidence, SEEDED_CURRENT_NL_TERMS_DOCUMENT);

        transaction.runScript(SEED_SQL);

        assertThat(
                count("select count(*) from terms_and_conditions_signature where terms_and_conditions_signature_id = ?",
                        signature))
                .as("the non-demo signature").isOne();
        assertThat(count("select count(*) from evidence where evidence_id = ?", evidence)).as("its evidence").isOne();
        assertThat(count("select count(*) from document_evidence where evidence_id = ?", evidence))
                .as("its link to the signed terms document").isOne();
    }

    /// Re-signing a demo request in the wizard writes a signature with a generated id, its evidence `accepted` on the
    /// request's terms decision attribute. The seed's fixed-id signatures are re-inserted afterwards, so this one must
    /// go: its evidence goes with the demo cleanup, which leaves the signature unreferenced.
    @Test
    void rerun_clearsASignatureADemoRequestReSignedAtRuntime() throws Exception {
        var termsAttribute = queryUuid("""
                select onboarding_decision_attribute_id from onboarding_request_decision_attribute
                where onboarding_request_id::text like '%-0000-4000-8000-000000000a%' and type = ?
                order by onboarding_request_id limit 1""", OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED);
        var signature = insertSignatureOfTheSeededCurrentNlTerms();
        var evidence = insertSignatureEvidence(signature);
        update("""
                insert into attestation (attestation_id, evidence_id, onboarding_decision_attribute_id, attestation_type,
                                         created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, now(), false)""",
                evidence, termsAttribute,
                AttestationType.ACCEPTED);

        transaction.runScript(SEED_SQL);

        assertThat(
                count("select count(*) from terms_and_conditions_signature where terms_and_conditions_signature_id = ?",
                        signature))
                .as("the demo request's runtime signature").isZero();
    }

    /// An admin on dev can publish newer terms and make them current; the one-current-per-locale index then forbids the
    /// seed from forcing its own version current again, so the re-run must leave the admin's choice alone.
    @Test
    void rerun_leavesTermsAnAdminMadeCurrentCurrent() throws Exception {
        var document = UUID.randomUUID();
        update("""
                insert into document (document_id, document_type_code, content_type, file_name, size_bytes, created_at,
                                      is_deleted)
                values (?, 'TermsAndConditions', 'application/pdf', 'admin tc - version 3 - nl.pdf', 1, now(), false)""",
                document);
        update("update terms_and_conditions set is_current = false where terms_and_conditions_id = ?",
                SEEDED_CURRENT_NL_TERMS);
        var adminTerms = UUID.randomUUID();
        update("""
                insert into terms_and_conditions (terms_and_conditions_id, version, locale, is_current, document_id,
                                                  created_at, is_deleted)
                values (?, '3.0.0', 'nl', true, ?, now(), false)""", adminTerms, document);

        transaction.runScript(SEED_SQL);

        assertThat(count("select count(*) from terms_and_conditions where terms_and_conditions_id = ? and is_current",
                adminTerms)).as("the admin's current nl terms").isOne();
    }

    private UUID insertSignatureOfTheSeededCurrentNlTerms() throws SQLException {
        var signature = UUID.randomUUID();
        update("""
                insert into terms_and_conditions_signature
                    (terms_and_conditions_signature_id, terms_and_conditions_id, signer_user_id, created_at, created_by,
                     is_deleted)
                values (?, ?, ?, now(), ?, false)""", signature, SEEDED_CURRENT_NL_TERMS, NON_DEMO_SIGNER,
                NON_DEMO_SIGNER);
        return signature;
    }

    private UUID insertSignatureEvidence(UUID signature) throws SQLException {
        var evidence = insertEvidence(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
        update("update evidence set terms_and_conditions_signature_id = ? where evidence_id = ?", signature, evidence);
        return evidence;
    }

    /// Records a register extract the way enrichment does: its own evidence row, attested `present` on `identifier`.
    private UUID insertRegisterExtractOn(UUID identifier) throws SQLException {
        var evidence = insertEvidence(EvidenceTypes.REGISTER_EXTRACT);
        update("""
                insert into register_extract (register_extract_id, evidence_id, official_name, created_at, is_deleted)
                values (gen_random_uuid(), ?, 'Enriched At Runtime B.V.', now(), false)""", evidence);
        update("""
                insert into attestation (attestation_id, evidence_id, legal_entity_identifier_id, attestation_type,
                                         created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, now(), false)""", evidence, identifier, AttestationType.PRESENT);
        return evidence;
    }

    private UUID insertEvidence(String type) throws SQLException {
        var evidence = UUID.randomUUID();
        update("""
                insert into evidence (evidence_id, validation_status, source, type, created_at, is_deleted)
                values (?, 'Approved', 'Automatic', ?, now(), false)""", evidence, type);
        return evidence;
    }

    private UUID queryUuid(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int i = 0; i < parameters.length; i++) {
                statement.setObject(i + 1, parameters[i]);
            }
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).as("a row for %s", sql).isTrue();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void update(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int i = 0; i < parameters.length; i++) {
                statement.setObject(i + 1, parameters[i]);
            }
            statement.executeUpdate();
        }
    }

    private long count(String sql, UUID id) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, id);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getLong(1);
            }
        }
    }
}
