-- Archived 2026-11-14: DDL for a superseded ten-table target model. The schema is owned by Liquibase (asr-service/src/main/resources/db/changelog/); see ctn-asr-data-model-erd-as-built.md for the current tables.
--
-- =============================================================================
-- CTN Association Register (ASR) — PostgreSQL schema (SOLL / target state)
-- Reference DDL for the data model described in ctn-asr-data-model.md
-- Target: PostgreSQL 15+
--
-- Scope: ASR-owned tables only. Human/machine identities and M2M client
-- secrets live in Keycloak (see ADR-00003) and are referenced here by opaque
-- ID string, with NO database foreign key across the system boundary.
--
-- Meta-field convention (every table except audit_record):
--   created_at, updated_at, created_by, updated_by, is_deleted
--
-- NOTE: This is a CONSOLIDATED REFERENCE of the target schema. The ASR applies
-- schema through Flyway versioned migrations (src/main/resources/db/migration/,
-- V<n>__*.sql) per ctn-database-schema-management-azure.md — not via a single
-- create-all script or ORM auto-DDL. Use this file to seed V001__initial_schema.sql.
-- =============================================================================

BEGIN;

-- gen_random_uuid() is built into PostgreSQL 13+.
-- On older servers, enable it explicitly:
-- CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared trigger function: maintain updated_at on every UPDATE
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION asr_set_updated_at()
RETURNS trigger AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- participant — root entity; links to its Keycloak Organization
-- -----------------------------------------------------------------------------
CREATE TABLE participant (
    participant_id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    keycloak_organization_id varchar(255),
    owner_user_id            varchar(255),
    status                   varchar(20)  NOT NULL DEFAULT 'Prospective'
        CONSTRAINT participant_status_check
        CHECK (status IN ('Prospective','Active','Suspended','Terminated')),
    metadata                 jsonb,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    created_by               varchar(100),
    updated_by               varchar(100),
    is_deleted               boolean      NOT NULL DEFAULT false
);
COMMENT ON COLUMN participant.keycloak_organization_id IS
    'Link to Keycloak Organization (opaque ID, no DB FK; see ADR-00003)';
COMMENT ON COLUMN participant.owner_user_id IS
    'Keycloak user ID of the initial admin (opaque ID, no DB FK)';

CREATE UNIQUE INDEX uq_participant_kc_org
    ON participant (keycloak_organization_id)
    WHERE keycloak_organization_id IS NOT NULL;
CREATE INDEX idx_participant_status
    ON participant (status) WHERE is_deleted = false;

CREATE TRIGGER trg_participant_updated
    BEFORE UPDATE ON participant
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- legal_entity — verified legal identity behind a participant
-- -----------------------------------------------------------------------------
CREATE TABLE legal_entity (
    legal_entity_id    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id     uuid         NOT NULL
        REFERENCES participant (participant_id) ON DELETE CASCADE,
    primary_legal_name varchar(255) NOT NULL,
    address_line1      varchar(255),
    address_line2      varchar(255),
    postal_code        varchar(20),
    city               varchar(255),
    province           varchar(255),
    country_code       varchar(2),
    verified           boolean      NOT NULL DEFAULT false,
    metadata           jsonb,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    updated_at         timestamptz  NOT NULL DEFAULT now(),
    created_by         varchar(100),
    updated_by         varchar(100),
    is_deleted         boolean      NOT NULL DEFAULT false
);
CREATE INDEX idx_legal_entity_participant ON legal_entity (participant_id);
CREATE INDEX idx_legal_entity_name        ON legal_entity (primary_legal_name);
CREATE INDEX idx_legal_entity_active      ON legal_entity (participant_id) WHERE is_deleted = false;

CREATE TRIGGER trg_legal_entity_updated
    BEFORE UPDATE ON legal_entity
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- legal_entity_identifier — business identifiers (authoritative in ASR)
-- -----------------------------------------------------------------------------
CREATE TABLE legal_entity_identifier (
    identifier_id     uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    legal_entity_id   uuid         NOT NULL
        REFERENCES legal_entity (legal_entity_id) ON DELETE CASCADE,
    identifier_type   varchar(20)  NOT NULL
        CONSTRAINT legal_entity_identifier_type_check
        CHECK (identifier_type IN ('KVK','KBO','HRB','EUID','LEI','EORI','VAT','SIREN','CRN')),
    identifier_value  varchar(100) NOT NULL,
    registry_name     varchar(255),
    registry_url      varchar(500),
    valid_from        timestamptz,
    valid_to          timestamptz,
    validation_status varchar(20)  NOT NULL DEFAULT 'Pending'
        CONSTRAINT legal_entity_identifier_status_check
        CHECK (validation_status IN ('Pending','Verified','Rejected')),
    validation_source varchar(20)
        CONSTRAINT legal_entity_identifier_source_check
        CHECK (validation_source IN ('KvK','KBO','VIES','GLEIF','Manual')),
    validation_date   timestamptz,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    updated_at        timestamptz  NOT NULL DEFAULT now(),
    created_by        varchar(100),
    updated_by        varchar(100),
    is_deleted        boolean      NOT NULL DEFAULT false,
    CONSTRAINT uq_identifier UNIQUE (legal_entity_id, identifier_type, identifier_value)
);
CREATE INDEX idx_identifier_entity ON legal_entity_identifier (legal_entity_id);
CREATE INDEX idx_identifier_value  ON legal_entity_identifier (identifier_type, identifier_value);

CREATE TRIGGER trg_identifier_updated
    BEFORE UPDATE ON legal_entity_identifier
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- contact — business contacts (NOT authentication users; those live in Keycloak)
-- -----------------------------------------------------------------------------
CREATE TABLE contact (
    contact_id      uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    legal_entity_id uuid         NOT NULL
        REFERENCES legal_entity (legal_entity_id) ON DELETE CASCADE,
    contact_type    varchar(20)  NOT NULL
        CONSTRAINT contact_type_check
        CHECK (contact_type IN ('PRIMARY','BILLING','TECHNICAL','LEGAL')),
    full_name       varchar(255) NOT NULL,
    first_name      varchar(100),
    last_name       varchar(100),
    email           varchar(255) NOT NULL,
    phone           varchar(50),
    mobile          varchar(50),
    job_title       varchar(100),
    is_primary      boolean      NOT NULL DEFAULT false,
    is_active       boolean      NOT NULL DEFAULT true,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    created_by      varchar(100),
    updated_by      varchar(100),
    is_deleted      boolean      NOT NULL DEFAULT false
);
COMMENT ON TABLE contact IS
    'Business contact persons. Authentication users are managed in Keycloak (ADR-00003).';
CREATE INDEX idx_contact_entity ON contact (legal_entity_id);
CREATE INDEX idx_contact_email  ON contact (email);

CREATE TRIGGER trg_contact_updated
    BEFORE UPDATE ON contact
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- endpoint — provider API endpoints with lifecycle status
-- -----------------------------------------------------------------------------
CREATE TABLE endpoint (
    endpoint_id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id        uuid         NOT NULL
        REFERENCES participant (participant_id) ON DELETE CASCADE,
    endpoint_name         varchar(255) NOT NULL,
    endpoint_url          varchar(500),
    endpoint_description  text,
    data_category         varchar(100),
    endpoint_type         varchar(50)  NOT NULL DEFAULT 'REST_API',
    authentication_method varchar(50),
    lifecycle_status      varchar(20)  NOT NULL DEFAULT 'Registered'
        CONSTRAINT endpoint_lifecycle_check
        CHECK (lifecycle_status IN ('Registered','Validated','Suspended','Retired')),
    is_active             boolean      NOT NULL DEFAULT true,
    created_at            timestamptz  NOT NULL DEFAULT now(),
    updated_at            timestamptz  NOT NULL DEFAULT now(),
    created_by            varchar(100),
    updated_by            varchar(100),
    is_deleted            boolean      NOT NULL DEFAULT false
);
CREATE INDEX idx_endpoint_participant ON endpoint (participant_id);
CREATE INDEX idx_endpoint_status      ON endpoint (lifecycle_status) WHERE is_deleted = false;

CREATE TRIGGER trg_endpoint_updated
    BEFORE UPDATE ON endpoint
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- verification — one auditable row per verification check (authoritative in ASR)
-- -----------------------------------------------------------------------------
CREATE TABLE verification (
    verification_id uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id  uuid         NOT NULL
        REFERENCES participant (participant_id) ON DELETE CASCADE,
    type            varchar(40)  NOT NULL
        CONSTRAINT verification_type_check
        CHECK (type IN ('KvkCheck','KboCheck','LeiCheck','VatCheck','DnsVerification',
                        'EmailVerification','EHerkenning','OnboardingApproval',
                        'BusinessRegisterExtract','ConditionsOfUseAcceptance')),
    category        varchar(20)  NOT NULL
        CONSTRAINT verification_category_check
        CHECK (category IN ('Admin','Automatic','Organization')),
    status          varchar(20)  NOT NULL DEFAULT 'Pending'
        CONSTRAINT verification_status_check
        CHECK (status IN ('Pending','Approved','Rejected','Revoked')),
    handled_at      timestamptz,
    handled_by      varchar(100),
    evidence        text,
    reason          text,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    created_by      varchar(100),
    updated_by      varchar(100),
    is_deleted      boolean      NOT NULL DEFAULT false
);
CREATE INDEX idx_verification_participant ON verification (participant_id);
CREATE INDEX idx_verification_status      ON verification (status) WHERE is_deleted = false;

CREATE TRIGGER trg_verification_updated
    BEFORE UPDATE ON verification
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- participant_role — dataspace participation roles ONLY
-- (user/auth roles admin/member/signatory live in Keycloak Organization Groups)
-- -----------------------------------------------------------------------------
CREATE TABLE participant_role (
    role_id             uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id      uuid         NOT NULL
        REFERENCES participant (participant_id) ON DELETE CASCADE,
    role                varchar(20)  NOT NULL
        CONSTRAINT participant_role_check
        CHECK (role IN ('DataOwner','DataConsumer','DataProvider','ServiceProvider')),
    start_date          date,
    end_date            date,
    loa                 varchar(20),
    compliancy_verified boolean      NOT NULL DEFAULT false,
    created_at          timestamptz  NOT NULL DEFAULT now(),
    updated_at          timestamptz  NOT NULL DEFAULT now(),
    created_by          varchar(100),
    updated_by          varchar(100),
    is_deleted          boolean      NOT NULL DEFAULT false
);
COMMENT ON TABLE participant_role IS
    'Dataspace participation roles only. User/authentication roles live in Keycloak (ADR-00003).';
CREATE INDEX idx_participant_role_participant ON participant_role (participant_id);

CREATE TRIGGER trg_participant_role_updated
    BEFORE UPDATE ON participant_role
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- system — A software system operated by a participant (NO secret)
-- -----------------------------------------------------------------------------
CREATE TABLE system (
    system_id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id           uuid         NOT NULL
        REFERENCES participant (participant_id) ON DELETE CASCADE,
    name                     varchar(255) NOT NULL,
    keycloak_client_id       varchar(255) NOT NULL,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    created_by               varchar(100),
    updated_by               varchar(100),
    is_deleted               boolean      NOT NULL DEFAULT false,
    CONSTRAINT uq_system_kc_client UNIQUE (keycloak_client_id)
);
COMMENT ON TABLE system IS
    'Reference to a Keycloak M2M client. The client secret is held ONLY in Keycloak (ADR-00003); never stored here.';
CREATE INDEX idx_system_participant ON system (participant_id) WHERE is_deleted = false;

CREATE TRIGGER trg_system_updated
    BEFORE UPDATE ON system
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- onboarding_request — intake; links to participant once approved
-- -----------------------------------------------------------------------------
CREATE TABLE onboarding_request (
    request_id      uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id      uuid
        REFERENCES participant (participant_id) ON DELETE SET NULL,
    applicant_user_id   varchar(255),
    applicant_email     varchar(255) NOT NULL,
    applicant_name      varchar(255) NOT NULL,
    applicant_job_title varchar(255),
    applicant_phone     varchar(50),
    legal_name          varchar(255) NOT NULL,
    kvk_number          varchar(50),
    lei                 varchar(20),
    company_address     text,
    postal_code         varchar(20),
    city                varchar(100),
    country             varchar(100),
    status              varchar(20)  NOT NULL
        CONSTRAINT onboarding_request_status_check
        -- COMP-410 vocabulary
        CHECK (status IN ('Created','InProgress','SentBack','NeedsReview',
                          'Approved','Declined')),
    submitted_at        timestamptz  NOT NULL DEFAULT now(),
    reviewed_at         timestamptz,
    reviewed_by         varchar(255),
    created_at          timestamptz  NOT NULL DEFAULT now(),
    updated_at          timestamptz  NOT NULL DEFAULT now(),
    created_by          varchar(100),
    updated_by          varchar(100),
    is_deleted          boolean      NOT NULL DEFAULT false
);
COMMENT ON COLUMN onboarding_request.participant_id IS
    'Set when the application is approved and a participant is created.';
COMMENT ON COLUMN onboarding_request.reviewed_by IS
    'Keycloak user ID of the reviewer (opaque ID, no DB FK).';
CREATE INDEX idx_onboarding_request_status ON onboarding_request (status);
CREATE INDEX idx_onboarding_request_email  ON onboarding_request (applicant_email);

CREATE TRIGGER trg_onboarding_request_updated
    BEFORE UPDATE ON onboarding_request
    FOR EACH ROW EXECUTE FUNCTION asr_set_updated_at();

-- -----------------------------------------------------------------------------
-- audit_record — append-only change log (no updated_at / is_deleted by design)
-- -----------------------------------------------------------------------------
CREATE TABLE audit_record (
    audit_record_id uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type     varchar(100) NOT NULL,
    entity_key      varchar(255) NOT NULL,
    action          varchar(20)  NOT NULL
        CONSTRAINT audit_record_action_check
        CHECK (action IN ('Added','Modified','Deleted')),
    performed_by    varchar(100),
    reason          text,
    actor_role      text,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    payload         jsonb
);
CREATE INDEX idx_audit_record_entity ON audit_record (entity_type, entity_key);
CREATE INDEX idx_audit_record_created ON audit_record (created_at);

COMMIT;
