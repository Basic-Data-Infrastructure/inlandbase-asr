#!/usr/bin/env bash
# Regenerate the as-built ASR ERD (Markdown doc + interactive HTML) from the schema Liquibase actually builds.
#
# Migrates a throwaway postgres:17 with asr-service's changelog (--contexts=prod, so the dev seed is excluded),
# extracts columns / FKs / unique indexes from the catalog, and hands them to build.py. Liquibase owns the schema
# and Hibernate validates nothing, so the changelog, not the JPA entities, is the authority.
#
# Usage: generate.sh [--check]
#   --check  write nothing; exit 1 when the committed doc or HTML is stale.
# Needs: docker, python3. Run from anywhere inside the repo (a linked worktree works).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(git -C "$HERE" rev-parse --show-toplevel)"
# Pinned to the Liquibase core version the Quarkus BOM manages (liquibase-core 4.33.0): 5.x ships without the
# PostgreSQL driver.
LB_IMAGE="liquibase/liquibase:4.33"

ID="asr-erd-$$"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/asr-erd.XXXXXX")"
cleanup() { docker rm -f "$ID-pg" >/dev/null 2>&1 || true; docker network rm "$ID" >/dev/null 2>&1 || true; rm -rf "$OUT"; }
trap cleanup EXIT

docker network create "$ID" >/dev/null
docker run -d --rm --name "$ID-pg" --network "$ID" -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=asr postgres:17 >/dev/null
for _ in $(seq 60); do
  docker exec "$ID-pg" psql -U postgres -d asr -c 'select 1' >/dev/null 2>&1 && break
  sleep 1
done

docker run --rm --network "$ID" \
  -v "$REPO/asr-service/src/main/resources:/liquibase/asr:ro" \
  -v "$REPO/bdi-core-runtime/src/main/resources:/liquibase/core:ro" \
  -v "$REPO/bdi-marketplace/bdi-marketplace-eherkenning/src/main/resources:/liquibase/eherkenning:ro" \
  -v "$REPO/bdi-marketplace/bdi-marketplace-document/src/main/resources:/liquibase/document:ro" \
  "$LB_IMAGE" \
  --changelog-file=db/changelog/changelog-master.yaml \
  --search-path=/liquibase/asr,/liquibase/core,/liquibase/eherkenning,/liquibase/document \
  --url="jdbc:postgresql://$ID-pg:5432/asr" --username=postgres --password=pw \
  update --contexts=prod >"$OUT/liquibase.log" 2>&1 \
  || { cat "$OUT/liquibase.log" >&2; exit 1; }

q() { docker exec "$ID-pg" psql -U postgres -d asr -At -F'|' -c "$1"; }
q "select c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable,
     coalesce((select string_agg(tc.constraint_type, ',' order by tc.constraint_type)
               from information_schema.key_column_usage k
               join information_schema.table_constraints tc using (constraint_schema, constraint_name)
               where k.table_name = c.table_name and k.column_name = c.column_name
                 and tc.constraint_type in ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')), '')
   from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
   where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name not like 'databasechangelog%'
   order by c.table_name, c.ordinal_position" >"$OUT/cols.txt"
q "select con.conrelid::regclass, a.attname, con.confrelid::regclass, af.attname, a.attnotnull, con.confdeltype, false
   from pg_constraint con
   join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
   join pg_attribute af on af.attrelid = con.confrelid and af.attnum = con.confkey[1]
   where con.contype = 'f' order by 1, 2" >"$OUT/fks.txt"
q "select tablename || ': ' || indexname || ' ' || regexp_replace(indexdef, '.*USING btree ', '')
   from pg_indexes where schemaname = 'public' and indexdef like '%UNIQUE%' and indexname not like '%pkey'
   order by 1" >"$OUT/uniq.txt"

python3 "$HERE/build.py" "$REPO" "$OUT" "$@"
