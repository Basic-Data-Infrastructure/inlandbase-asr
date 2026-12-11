-- Moves the LEI from the BDI-private scheme urn:bdi:legal-id:lei to its ISO 6523 identity urn:iso6523:0199.
--
-- Step 0 records which Keycloak organizations still name the old scheme in their legal_identifiers attribute: every
-- live Participant with an organization that ever linked an old-form LEI, retired rows and links included, since the
-- attribute is a snapshot taken at admission. LeiSchemeOrganizationSync works through that list and empties it.
-- Step 1 merges duplicates, but only within one organisation: a Participant together with its onboarding requests (a
-- request with no Participant is its own organisation). Admission links a Participant to the very identifier rows its
-- request holds, so an organisation's rows are its own; two organisations that each hold the same LEI keep a row each,
-- because identifier_uri is not unique and merging across them would make one organisation's status changes another's.
-- Within an organisation, the live rows of one LEI (old and new form) are merged only when an old-form row is among
-- them. The survivor is Verified first, then the one carrying live attestations, then the new form, then the lowest id.
-- Every survivor of a retired loser takes over its live attestations, so derived GLEIF evidence is never stranded on a
-- deleted row whatever the ranking chose.
-- Step 2 rewrites every remaining old-form URI, deleted rows included, so no row is left under the old scheme.
-- Step 3 rewrites the scheme inside the enrichment run reports.
-- Re-running the file changes nothing.

-- The changeset runs while old pods may still be serving. Holding off their link writes until this transaction ends
-- keeps step 1c's "nothing links the loser any more" true until the loser is retired; readers are not blocked.
lock table participant_legal_entity_identifier, onboarding_request_legal_entity_identifier
    in share row exclusive mode;

-- Step 0: the Keycloak organizations whose snapshot still names the old scheme.
insert into lei_scheme_keycloak_pending (keycloak_organization_id)
select distinct p.keycloak_organization_id
from participant p
         join participant_legal_entity_identifier l on l.participant_id = p.participant_id
         join legal_entity_identifier i on i.legal_entity_identifier_id = l.legal_entity_identifier_id
where not p.is_deleted
  and p.keycloak_organization_id is not null
  and i.identifier_uri like 'urn:bdi:legal-id:lei:%'
on conflict do nothing;

drop table if exists lei_link;
drop table if exists lei_merge;
drop table if exists lei_retired;

-- Every live link, whichever table holds it, tagged with the organisation it belongs to.
create temporary table lei_link as
select 'participant'::text                       as kind,
       l.participant_legal_entity_identifier_id   as link_id,
       l.participant_id                           as holder_id,
       l.participant_id                           as organisation_id,
       l.legal_entity_identifier_id               as identifier_id
from participant_legal_entity_identifier l
where not l.is_deleted
union all
select 'request'::text,
       l.onboarding_request_legal_entity_identifier_id,
       l.onboarding_request_id,
       coalesce(r.participant_id, r.request_id),
       l.legal_entity_identifier_id
from onboarding_request_legal_entity_identifier l
         join onboarding_request r on r.request_id = l.onboarding_request_id
where not l.is_deleted;

-- One row per (organisation, LEI, loser): the identifier to retire and the one that takes over its links.
create temporary table lei_merge as
with lei_row as (
    select i.legal_entity_identifier_id as identifier_id,
           i.identifier_uri like 'urn:bdi:legal-id:lei:%' as is_old,
           case when i.identifier_uri like 'urn:bdi:legal-id:lei:%'
                then substr(i.identifier_uri, length('urn:bdi:legal-id:lei:') + 1)
                else substr(i.identifier_uri, length('urn:iso6523:0199:') + 1) end as lei,
           i.validation_status = 'Verified' as is_verified,
           exists (select 1 from attestation a
                   where a.legal_entity_identifier_id = i.legal_entity_identifier_id
                     and not a.is_deleted) as has_attestation
    from legal_entity_identifier i
    where not i.is_deleted
      and (i.identifier_uri like 'urn:bdi:legal-id:lei:%' or i.identifier_uri like 'urn:iso6523:0199:%')
),
member as (
    select distinct k.organisation_id, r.*
    from lei_link k
             join lei_row r on r.identifier_id = k.identifier_id
),
ranked as (
    select m.*,
           first_value(m.identifier_id) over (
               partition by m.organisation_id, m.lei
               order by m.is_verified desc, m.has_attestation desc, m.is_old, m.identifier_id::text) as survivor_id,
           bool_or(m.is_old) over (partition by m.organisation_id, m.lei) as group_has_old
    from member m
)
select organisation_id, identifier_id as loser_id, survivor_id
from ranked
where group_has_old
  and identifier_id <> survivor_id;

-- Step 1a: every link of the organisation to a loser is re-pointed to the survivor.
update participant_legal_entity_identifier l
set legal_entity_identifier_id = m.survivor_id,
    updated_at = now()
from lei_link k
         join lei_merge m on m.organisation_id = k.organisation_id and m.loser_id = k.identifier_id
where k.kind = 'participant'
  and l.participant_legal_entity_identifier_id = k.link_id;

update onboarding_request_legal_entity_identifier l
set legal_entity_identifier_id = m.survivor_id,
    updated_at = now()
from lei_link k
         join lei_merge m on m.organisation_id = k.organisation_id and m.loser_id = k.identifier_id
where k.kind = 'request'
  and l.onboarding_request_legal_entity_identifier_id = k.link_id;

-- Step 1b: a holder now linking a survivor more than once keeps only its lowest link.
update participant_legal_entity_identifier l
set is_deleted = true,
    updated_at = now()
where not l.is_deleted
  and l.legal_entity_identifier_id in (select survivor_id from lei_merge)
  and exists (select 1 from participant_legal_entity_identifier d
              where d.participant_id = l.participant_id
                and d.legal_entity_identifier_id = l.legal_entity_identifier_id
                and not d.is_deleted
                and d.participant_legal_entity_identifier_id::text < l.participant_legal_entity_identifier_id::text);

update onboarding_request_legal_entity_identifier l
set is_deleted = true,
    updated_at = now()
where not l.is_deleted
  and l.legal_entity_identifier_id in (select survivor_id from lei_merge)
  and exists (select 1 from onboarding_request_legal_entity_identifier d
              where d.onboarding_request_id = l.onboarding_request_id
                and d.legal_entity_identifier_id = l.legal_entity_identifier_id
                and not d.is_deleted
                and d.onboarding_request_legal_entity_identifier_id::text
                    < l.onboarding_request_legal_entity_identifier_id::text);

-- Step 1c: retire a loser once nothing links it any more. One still linked by another organisation stays live. A
-- retired loser is paired with every survivor that took over its links: one per organisation that held it.
create temporary table lei_retired as
select distinct m.loser_id, m.survivor_id
from lei_merge m
where not exists (select 1 from participant_legal_entity_identifier l
                  where l.legal_entity_identifier_id = m.loser_id and not l.is_deleted)
  and not exists (select 1 from onboarding_request_legal_entity_identifier l
                  where l.legal_entity_identifier_id = m.loser_id and not l.is_deleted);

update legal_entity_identifier i
set is_deleted = true,
    updated_at = now()
where i.legal_entity_identifier_id in (select loser_id from lei_retired);

-- Step 1d: every survivor of a retired loser ends with a live attestation for each (evidence, type) the loser had
-- live. The unique key (evidence, identifier, type) counts soft-deleted rows too, so a survivor's deleted copy is
-- revived rather than duplicated; a survivor with none gets a copy. Copying rather than moving is what lets a loser
-- shared by two organisations hand its evidence to both their survivors.
update attestation s
set is_deleted = false,
    updated_at = now()
from attestation x
         join lei_retired r on r.loser_id = x.legal_entity_identifier_id
where not x.is_deleted
  and s.is_deleted
  and s.legal_entity_identifier_id = r.survivor_id
  and s.evidence_id = x.evidence_id
  and s.attestation_type = x.attestation_type;

insert into attestation (attestation_id, evidence_id, legal_entity_identifier_id, attestation_type, created_at,
                         is_deleted)
select gen_random_uuid(), c.evidence_id, c.survivor_id, c.attestation_type, now(), false
from (select distinct x.evidence_id, r.survivor_id, x.attestation_type
      from attestation x
               join lei_retired r on r.loser_id = x.legal_entity_identifier_id
      where not x.is_deleted) c
where not exists (select 1 from attestation y
                  where y.evidence_id = c.evidence_id
                    and y.legal_entity_identifier_id = c.survivor_id
                    and y.attestation_type = c.attestation_type);

-- Step 1e: the loser's own attestations are retired with it; their evidence now lives on through the survivors.
update attestation a
set is_deleted = true,
    updated_at = now()
where a.legal_entity_identifier_id in (select loser_id from lei_retired)
  and not a.is_deleted;

drop table lei_retired;
drop table lei_merge;
drop table lei_link;

-- Step 2: the prefix rewrite proper.
update legal_entity_identifier
set identifier_uri = 'urn:iso6523:0199:' || substr(identifier_uri, length('urn:bdi:legal-id:lei:') + 1),
    updated_at = now()
where identifier_uri like 'urn:bdi:legal-id:lei:%';

-- Step 3: the scheme named inside the enrichment run reports.
update enrichment_run
set blocked_writes = replace(blocked_writes::text, 'urn:bdi:legal-id:lei', 'urn:iso6523:0199')::jsonb
where blocked_writes::text like '%urn:bdi:legal-id:lei%';

update enrichment_run
set enricher_outcomes = replace(enricher_outcomes::text, 'urn:bdi:legal-id:lei', 'urn:iso6523:0199')::jsonb
where enricher_outcomes::text like '%urn:bdi:legal-id:lei%';
