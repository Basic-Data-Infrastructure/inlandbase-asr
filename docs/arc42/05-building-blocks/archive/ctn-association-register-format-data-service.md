---
status: Archived
lastUpdate: 2026-11-14
---

# CTN Association Register - Format and Data Service Specification

> **Archived on 2026-11-14.** This specification (transcribed from a BDI document) matches neither the API the Association Register exposes nor its data model. The as-built API is the generated OpenAPI description in `bdi-core/portal-shared/openapi/openapi.json`; the data model is in [ctn-asr-data-model-erd-as-built.md](../../../../inlandbase/docs/arc42/05-building-blocks/asr-data-model-erd-as-built.md); the component overview is [ctn-building-blocks.md](../../../../inlandbase/docs/arc42/05-building-blocks/building-blocks.md).

*Based on BDI Association Register Format and Data Service Documentation*  

## Overview

This document specifies the data formats, API contracts, and service interfaces for the BDI Association Register. It defines how data is structured, how services are accessed, and the protocols used for communication.

## Data Formats

### Participant Profile Format

```json
{
  "participant_id": "uuid",
  "client_id": "string",
  "legal_entity": {
    "primary_legal_name": "string",
    "lei": "string (20 chars)",
    "coc_number": "string",
    "eori": "string",
    "country_code": "string (ISO 3166-1 alpha-2)",
    "address": {
      "line1": "string",
      "line2": "string (optional)",
      "postal_code": "string",
      "city": "string",
      "province": "string (optional)",
      "country": "string (ISO 3166-1 alpha-2)"
    },
    "entity_legal_form": "string",
    "registered_at": "string",
    "direct_parent_lei": "string (optional)",
    "ultimate_parent_lei": "string (optional)"
  },
  "participation": {
    "status": "enum (pending|active|suspended|terminated)",
    "identity_assurance_level": "enum (ial1|ial2|ial3)",
    "joined_date": "datetime (ISO 8601)",
    "renewal_date": "datetime (ISO 8601)"
  },
  "contacts": [{
    "contact_id": "uuid",
    "type": "enum (primary|technical|billing)",
    "name": "string",
    "email": "string",
    "phone": "string (optional)"
  }],
  "created_at": "datetime",
  "updated_at": "datetime"
}
```

### VAD Token Format (JWT)

**Header:**
```json
{
  "alg": "RS256",
  "typ": "JWT",
  "kid": "key-id"
}
```

**Payload:**
```json
{
  "iss": "https://association.ctn.network",
  "sub": "client_id",
  "aud": "https://ctn.network",
  "iat": 1704063600,
  "exp": 1704150000,
  "nbf": 1704063600,
  "jti": "unique-token-id",
  "participant_claims": {
    "legal_name": "string",
    "lei": "string",
    "coc_number": "string",
    "eori": "string",
    "country_code": "string",
    "participation_status": "active",
    "identity_assurance_level": "substantial",
    "verified_at": "datetime"
  }
}
```

## API Service Interfaces

### Participant Management API

#### Create Participant Application
```http
POST /v1/applications
Content-Type: application/json
Authorization: Bearer <oauth_token>

{
  "legal_name": "string",
  "coc_number": "string",
  "country_code": "string",
  "contact_email": "string"
}

Response: 201 Created
{
  "application_id": "uuid",
  "status": "pending_documents",
  "upload_url": "string"
}
```

#### Get Participant Profile
```http
GET /v1/participants/{clientId}
Authorization: Bearer <vad_token>

Response: 200 OK
{
  // Participant profile as defined above
}
```

#### Update Participant Profile
```http
PATCH /v1/participants/{clientId}
Content-Type: application/json
Authorization: Bearer <vad_token>

{
  "contacts": [/* updated contacts */],
  "address": {/* updated address */}
}

Response: 200 OK
```

### Directory Lookup API

#### Lookup by LEI
```http
GET /v1/directory/lei/{lei}
Authorization: Bearer <vad_token>

Response: 200 OK
{
  "client_id": "string",
  "legal_name": "string",
  "participation_status": "string",
  "verified": true
}
```

#### Lookup by CoC Number
```http
GET /v1/directory/coc/{country_code}/{coc_number}
Authorization: Bearer <vad_token>

Response: 200 OK
{
  "client_id": "string",
  "legal_name": "string",
  "participation_status": "string",
  "verified": true
}
```

#### Lookup by EORI
```http
GET /v1/directory/eori/{eori}
Authorization: Bearer <vad_token>

Response: 200 OK
{
  "client_id": "string",
  "legal_name": "string",
  "participation_status": "string",
  "verified": true
}
```

### VAD Token API

#### Request VAD Token
```http
POST /v1/tokens/vad
Content-Type: application/json
Authorization: Bearer <oauth_token>

{
  "client_id": "string",
  "audience": ["string"],
  "validity_period": "number (seconds)"
}

Response: 200 OK
{
  "vad_token": "string (JWT)",
  "expires_at": "datetime",
  "token_type": "Bearer"
}
```

#### Validate VAD Token
```http
POST /v1/tokens/validate
Content-Type: application/json

{
  "token": "string (JWT)"
}

Response: 200 OK
{
  "valid": true,
  "claims": {/* token claims */},
  "expires_at": "datetime"
}
```

## Data Service Specifications

### Caching Strategy

**Redis Cache Usage:**
- **Key Pattern**: `lei:{lei}` → `{client_id, legal_name, participation_status}`
- **Key Pattern**: `coc:{country}:{number}` → `{client_id, legal_name, participation_status}`
- **Key Pattern**: `eori:{eori}` → `{client_id, legal_name, participation_status}`
- **TTL**: 24 hours
- **Invalidation**: On participant data update

### Database Schema

**Key Tables:**
- `party_reference`: Core party information
- `legal_entity`: Legal entity details
- `legal_entity_number`: External identifiers (LEI, CoC, EORI)
- `agreement`: Membership agreements
- `agreement_item`: Agreement line items
- `legal_entity_contact`: Contact information
- `legal_entity_endpoint`: API endpoints

### Event Schema

**Participant Events:**

```json
{
  "event_id": "uuid",
  "event_type": "enum",
  "timestamp": "datetime",
  "source": "association-register",
  "data": {
    "client_id": "string",
    "event_details": {}
  }
}
```

**Event Types:**
- `participant.application.created`
- `participant.application.approved`
- `participant.application.rejected`
- `participant.activated`
- `participant.suspended`
- `participant.terminated`
- `participant.profile.updated`
- `vad.issued`
- `vad.revoked`

## Integration Protocols

### OAuth 2.0 Client Credentials Flow

```mermaid
sequenceDiagram
    participant Client
    participant AuthServer as OAuth Server
    participant API as Association Register

    Client->>AuthServer: POST /oauth/token
    Note right of Client: grant_type=client_credentials<br/>client_id, client_secret
    AuthServer->>Client: Access Token (JWT)
    Client->>API: GET /v1/participants/{id}
    Note right of Client: Authorization: Bearer <token>
    API->>AuthServer: Validate Token
    AuthServer->>API: Token Valid + Claims
    API->>Client: Participant Data
```

### VAD Token Usage Flow

```mermaid
sequenceDiagram
    participant Consumer as Data Consumer
    participant ASR as Association Register
    participant Provider as Data Provider

    Consumer->>ASR: Request VAD Token (OAuth client credentials)
    ASR->>ASR: Verify Participation
    ASR->>Consumer: VAD Token (JWS)
    Consumer->>Provider: Request data (Bearer VAD)
    Provider->>ASR: Fetch JWKS (cached)
    ASR->>Provider: Public keys
    Provider->>Provider: Validate VAD, apply local policy
    Provider->>Consumer: Data (or 403 Forbidden)
```

## Data Validation Rules

### LEI Validation
- Format: 20 alphanumeric characters
- Checksum validation (ISO 17442)
- GLEIF verification required

### CoC Number Validation
- Format varies by country
- Netherlands: 8 digits
- Cross-reference with Chamber API

### EORI Validation
- Format: Country code + up to 15 characters
- EU EORI validation service
- Required for customs operations

## Error Codes and Handling

### HTTP Status Codes

- `200 OK`: Success
- `201 Created`: Resource created
- `400 Bad Request`: Invalid input
- `401 Unauthorized`: Missing/invalid authentication
- `403 Forbidden`: Insufficient permissions
- `404 Not Found`: Resource not found
- `409 Conflict`: Duplicate resource
- `422 Unprocessable Entity`: Validation error
- `429 Too Many Requests`: Rate limit exceeded
- `500 Internal Server Error`: Server error
- `503 Service Unavailable`: Service down

### Error Response Format

```json
{
  "error": {
    "code": "string",
    "message": "string",
    "details": [
      {
        "field": "string",
        "issue": "string"
      }
    ],
    "request_id": "uuid"
  }
}
```

## Performance Requirements

### Response Times
- Directory lookups: < 200ms (cached)
- Participant profile retrieval: < 500ms
- VAD token generation: < 1 second
- Participant updates: < 2 seconds

### Throughput
- Support 1000+ concurrent requests
- Handle 10,000+ directory lookups/minute
- Process 100+ participant applications/day

### Availability
- 99.9% uptime SLA
- Graceful degradation
- Automatic failover

## Security Specifications

### Authentication
- OAuth 2.0 Client Credentials
- JWT-based access tokens
- Mutual TLS (optional)

### Authorization
- Role-based access control (RBAC)
- Scope-based permissions
- Participation-status enforcement

### Data Protection
- Encryption at rest (AES-256)
- Encryption in transit (TLS 1.3)
- PII masking in logs
- GDPR compliance

## Monitoring and Observability

### Metrics
- API request rate
- Response times (p50, p95, p99)
- Error rates
- Cache hit rates
- Database query performance

### Logging
- Structured JSON logs
- Correlation IDs
- Request/response logging
- Audit trail

### Alerting
- SLA violations
- Error rate spikes
- Service degradation
- Security events

---

## Related Documentation

- [Association Register Architecture](../../../../inlandbase/docs/arc42/05-building-blocks/association-register.md)
- [Member Onboarding Workflow](../../../../inlandbase/docs/arc42/05-building-blocks/member-onboarding-workflow.md)

## Source

Based on: `BDI Association Register Format and Data Service.docx` (processed 2025-10-05)
