#!/usr/bin/env python3
"""Render the as-built ASR ERD from a catalog extract (see generate.sh).

Inputs (in the extract dir): cols.txt, fks.txt, uniq.txt — pipe-separated psql output.
Outputs: the generated sections of the ERD Markdown doc (between `<!-- erd:<name>:begin -->` /
`<!-- erd:<name>:end -->` markers) and the standalone interactive HTML.

Groups are derived from the Java package of the JPA entity mapped to each table, so a new table lands in the
module that owns it without touching this file. What CANNOT be derived — which uuid columns are Keycloak ids or
plain-id self references — lives in the config below; an unclassified uuid column without an FK is reported so
it gets classified instead of silently drawn as an ordinary column.

Usage: build.py <repo-root> <extract-dir> [--check]
  --check  write nothing; exit 1 when either output is stale.
"""
import collections
import hashlib
import json
import pathlib
import re
import sys

DOC = 'inlandbase/docs/arc42/05-building-blocks/asr-data-model-erd-as-built.md'
HTML = 'inlandbase/docs/arc42/05-building-blocks/asr-data-model-erd-as-built.html'
JAVA_ROOTS = ['asr-service/src/main/java', 'bdi-core/bdi-core-runtime/src/main/java', 'bdi-core/bdi-core-spi/src/main/java']
TEMPLATE = pathlib.Path(__file__).with_name('template.html')

META = ['created_at', 'updated_at', 'created_by', 'updated_by', 'is_deleted']

# ---- config: facts the catalog cannot tell us ----
KEYCLOAK_REFS = {
    ('participant', 'keycloak_organization_id'): 'Keycloak organization',
    ('participant', 'owner_user_id'): 'Keycloak user',
    ('contact', 'keycloak_user_id'): 'Keycloak user',
    ('system', 'keycloak_client_id'): 'Keycloak client',
    ('onboarding_request', 'applicant_user_id'): 'Keycloak user',
    ('onboarding_request', 'reviewed_by'): 'Keycloak user',
    ('onboarding_request', 'flagged_by'): 'Keycloak user',
    ('onboarding_request', 'last_reminder_by'): 'Keycloak user',
    ('terms_and_conditions_signature', 'signer_user_id'): 'Keycloak user',
    ('background_task', 'owner_sub'): 'Keycloak user',
}
# (table, column) -> referenced table, for plain-id references that have no FK constraint.
LOGICAL_REFS = {
    ('evidence', 'superseded_by_evidence_id'): 'evidence',
    ('evidence', 'examined_evidence_id'): 'evidence',
}
NOTES = {('audit_record', 'entity_key'): 'id of any audited row (polymorphic)'}
# Initial left-to-right arrangement, roughly following the FK flow. Unlisted groups get an extra column.
COLUMNS = [['participant', 'system'], ['onboarding', 'audit'], ['attribute', 'marketplace-eherkenning'],
           ['governance', 'document', 'backgroundtask']]
LABELS = {'attribute': 'attribute / evidence', 'governance': 'governance (T&C)', 'backgroundtask': 'background task'}
HUES = {'participant': 212, 'system': 190, 'onboarding': 28, 'audit': 0, 'attribute': 265,
        'marketplace-eherkenning': 300, 'governance': 145, 'document': 48,
        'backgroundtask': 90}


def read_extract(d):
    tables = collections.OrderedDict()
    for line in (d / 'cols.txt').read_text().splitlines():
        t, c, _dt, udt, nullable, keys = line.split('|')
        k = [short for short, full in (('PK', 'PRIMARY KEY'), ('FK', 'FOREIGN KEY'), ('UK', 'UNIQUE')) if full in keys]
        tables.setdefault(t, {'name': t, 'entity': '', 'cols': []})['cols'].append({
            'n': c, 't': udt, 'null': nullable == 'YES', 'k': k, 'meta': c in META,
            'kc': KEYCLOAK_REFS.get((t, c)), 'note': NOTES.get((t, c))})
    fks = [line.split('|') for line in (d / 'fks.txt').read_text().splitlines()]
    uniq = [line for line in (d / 'uniq.txt').read_text().splitlines() if ' WHERE ' in line]
    return tables, fks, uniq


def scan_entities(repo):
    """table name -> (group, short entity class) from @Entity classes."""
    found = {}
    roots = [repo / root for root in JAVA_ROOTS] + sorted((repo / 'bdi-marketplace').glob('*/src/main/java'))
    for f in (source for root in roots for source in root.rglob('*.java')):
        src = f.read_text(errors='replace')
        if not re.search(r'^@Entity\b', src, re.M):
            continue
        m = re.search(r'@Table\(\s*name\s*=\s*"([^"]+)"', src)
        cls = f.stem
        table = m.group(1) if m else re.sub(r'(?<!^)(?=[A-Z])', '_', cls).lower()
        pkg = re.search(r'^package\s+([\w.]+);', src, re.M).group(1)
        if pkg.startswith('org.bdinetwork.asr.'):
            rest = pkg[len('org.bdinetwork.asr.'):]
            group = rest.split('.')[0]
        elif pkg.startswith('org.bdinetwork.marketplace.asr.'):
            rest = pkg[len('org.bdinetwork.'):]
            group = 'marketplace-' + pkg[len('org.bdinetwork.marketplace.asr.'):].split('.')[0]
        else:
            rest = pkg
            group = pkg.split('.')[-1]
        found[table] = (group, f'{rest}.{cls}', str(f.relative_to(repo)))
    return found


def build(repo, extract):
    tables, fks, uniq = read_extract(extract)
    entities = scan_entities(repo)
    warnings, groups = [], collections.OrderedDict()
    for t in tables.values():
        g, ent, _ = entities.get(t['name'], ('unmapped', '', ''))
        t['entity'] = ent
        groups.setdefault(g, []).append(t['name'])

    rels = []
    fk_cols = set()
    for t, c, pt, pc, notnull, deltype, _ in fks:
        col = next(x for x in tables[t]['cols'] if x['n'] == c)
        fk_cols.add((t, c))
        rels.append({'from': t, 'col': c, 'to': pt, 'toCol': pc, 'nullable': notnull != 't',
                     'one': 'UK' in col['k'] or 'PK' in col['k'], 'cascade': deltype == 'c', 'logical': False})
    for (t, c), pt in LOGICAL_REFS.items():
        if t in tables and any(x['n'] == c for x in tables[t]['cols']):
            pk = next(x['n'] for x in tables[pt]['cols'] if 'PK' in x['k'])
            rels.append({'from': t, 'col': c, 'to': pt, 'toCol': pk, 'nullable': True, 'one': False,
                         'cascade': False, 'logical': True})
        else:
            warnings.append(f'LOGICAL_REFS names {t}.{c}, which no longer exists')
    for (t, c) in list(KEYCLOAK_REFS) + list(NOTES):
        if not (t in tables and any(x['n'] == c for x in tables[t]['cols'])):
            warnings.append(f'config names {t}.{c}, which no longer exists')
    for t in tables.values():
        for c in t['cols']:
            key = (t['name'], c['n'])
            if (c['t'] == 'uuid' and not c['meta'] and not c['k'] and key not in fk_cols
                    and key not in KEYCLOAK_REFS and key not in LOGICAL_REFS and key not in NOTES):
                warnings.append(f'unclassified uuid column without FK: {t["name"]}.{c["n"]} '
                                '(add it to KEYCLOAK_REFS, LOGICAL_REFS or NOTES in build.py)')

    drift = sorted((table, path) for table, (_, _, path) in entities.items() if table not in tables)
    unmapped = sorted(groups.get('unmapped', []))

    data = {'tables': list(tables.values()), 'rels': rels, 'groups': groups, 'partialUnique': uniq,
            'layout': {'columns': COLUMNS, 'labels': LABELS, 'hues': HUES}}
    fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:8]
    data['stamp'] = f'schema {fingerprint}'
    html = TEMPLATE.read_text().replace('/*DATA*/null', json.dumps(data, separators=(',', ':')))
    sections = {
        'mermaid': '```mermaid\n' + mermaid(tables, rels) + '\n```',
        'unique': unique_table(uniq),
        'drift': drift_list(drift, unmapped),
    }
    return sections, html, fingerprint, warnings


def mermaid(tables, rels):
    out = ['erDiagram']
    for r in rels:
        if r['logical']:
            out.append(f'    {r["to"]} |o..o{{ {r["from"]} : "{r["col"]} (id ref, no FK)"')
            continue
        left = '|o' if r['nullable'] else '||'
        right = '|' if r['one'] else '{'
        out.append(f'    {r["to"]} {left}--o{right} {r["from"]} : "{r["col"]}{" (cascade)" if r["cascade"] else ""}"')
    out.append('')
    for t in tables.values():
        names = {c['n'] for c in t['cols']}
        fold = set(META) <= names
        out.append(f'    {t["name"]} {{')
        for c in t['cols']:
            if c['meta'] and fold:
                continue
            comment = (['nullable'] if c['null'] else []) + ([c['kc'] + ' id, no FK'] if c['kc'] else []) \
                + ([c['note']] if c['note'] else []) \
                + (['id ref, no FK'] if (t['name'], c['n']) in LOGICAL_REFS else [])
            line = f'        {c["t"]} {c["n"]}' + (' ' + ','.join(c['k']) if c['k'] else '')
            out.append(line + (f' "{"; ".join(comment)}"' if comment else ''))
        if fold:
            out.append('        meta audit "created/updated at+by, is_deleted"')
        out.append('    }')
    return '\n'.join(out)


def unique_table(uniq):
    rows = ['| Table | Index | Unique on | Where |', '|---|---|---|---|']
    for u in uniq:
        m = re.match(r'(\w+): (\w+) \((.*?)\) WHERE \((.*)\)$', u)
        table, name, cols, where = m.groups()
        where = re.sub(r"::text", '', where).replace('|', '\\|')
        rows.append(f'| `{table}` | `{name}` | `{cols}` | `{where}` |')
    return '\n'.join(rows)


def drift_list(drift, unmapped):
    lines = []
    for table, path in drift:
        lines.append(f'- `{table}` is mapped by [`{pathlib.Path(path).stem}`](../../../{path}) but has **no table** '
                     'in the schema; any query against it fails at runtime.')
    for table in unmapped:
        lines.append(f'- `{table}` exists in the schema but **no JPA entity** maps it.')
    return '\n'.join(lines) if lines else '- None: every JPA entity has a table and every table has an entity.'


def splice(doc, sections):
    for name, body in sections.items():
        pat = re.compile(rf'(<!-- erd:{name}:begin -->\n)(?:.*?\n)?(<!-- erd:{name}:end -->)', re.S)
        if not pat.search(doc):
            sys.exit(f'build.py: marker erd:{name} missing from {DOC}')
        doc = pat.sub(lambda m: m.group(1) + body + '\n' + m.group(2), doc)
    return doc


def main():
    repo, extract = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    check = '--check' in sys.argv[3:]
    sections, html, fingerprint, warnings = build(repo, extract)
    for w in warnings:
        print('WARN', w, file=sys.stderr)
    doc_path, html_path = repo / DOC, repo / HTML
    old_doc = doc_path.read_text()
    new_doc = splice(old_doc, sections)
    old_html = html_path.read_text() if html_path.exists() else ''
    stale = [p for p, old, new in ((DOC, old_doc, new_doc), (HTML, old_html, html)) if old != new]
    if check:
        if stale:
            print('STALE: ' + ', '.join(stale) + ' — run generate.sh and commit the result', file=sys.stderr)
            sys.exit(1)
        print(f'up to date (schema {fingerprint})')
        return
    if stale:
        import datetime
        import subprocess
        sha = subprocess.run(['git', '-C', str(repo), 'rev-parse', '--short', 'HEAD'],
                             capture_output=True, text=True).stdout.strip()
        new_doc = re.sub(r'^lastUpdate: .*$', f'lastUpdate: {datetime.date.today()}', new_doc, count=1, flags=re.M)
        new_doc = re.sub(r'^derived-at: .*$', f'derived-at: {sha}', new_doc, count=1, flags=re.M)
        doc_path.write_text(new_doc)
        html_path.write_text(html)
    print(('updated: ' + ', '.join(stale)) if stale else 'already up to date', f'(schema {fingerprint})')


if __name__ == '__main__':
    main()
