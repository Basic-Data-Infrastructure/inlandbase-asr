import { describe, expect, it } from 'vitest'

import {
  citationsIn,
  collectCitations,
  numberingViolations,
  parseItems,
  readRegister,
  REGISTER_SIZE,
  resolvesToItem,
  scanWhereBlocks,
  registerSizeViolations,
  symbolIsNamed,
  wherePathExists,
  type RegisterItem,
  type WhereToken,
} from './designFeedback'

/**
 * The three invariants, proven against synthetic registers.
 *
 * @apiNote the repo-level suite below can only assert what this checkout
 * happens to contain today, so on its own it could not tell a working check
 * from one that never rejects anything — the failure mode `e2eTestIds.spec.ts`
 * was written to close, and the reason no deliberately broken register is
 * committed anywhere. These fixtures fix the inputs instead, so each rule is
 * shown able to fail.
 */
describe('register invariants', () => {
  const register = (...items: string[]) => parseItems(items.join('\n'))

  it('accepts item numbers that are unique and contiguous', () => {
    expect(
      numberingViolations(register('1. **One.**', '2. **Two.**', '3. **Three.**')),
      '1, 2, 3 is the shape every entry in the register has',
    ).toEqual([])
  })

  it('rejects a duplicated item number', () => {
    expect(
      numberingViolations(register('1. **One.**', '2. **Two.**', '2. **Two again.**')),
      'two entries answering to the same number make every citation of it ambiguous',
    ).not.toEqual([])
  })

  it('rejects a gap left by a deleted item', () => {
    expect(
      numberingViolations(register('1. **One.**', '3. **Three.**')),
      'a gap means a code comment can cite an item that is no longer there',
    ).not.toEqual([])
  })

  it('rejects an item sitting at the wrong position', () => {
    // Named for what the fixture actually is: 1, 2, 4 has a hole in it, so the
    // last entry sits one position off. That is a gap, not a renumbering — the
    // renumbering this register really fears is the case below.
    expect(
      numberingViolations(register('1. **One.**', '2. **Two.**', '4. **Four.**')),
      'an entry whose number and position disagree makes every citation above it ambiguous',
    ).not.toEqual([])
  })

  it('rejects a gap-closing renumber, which numbering alone cannot see', () => {
    // Delete item 2 of a three-item register and shift the tail down. What is
    // left is unique AND contiguous, so the position rule has nothing to say
    // while every `#3` citation in the repo now dangles and `#2` quietly points
    // at the entry that used to be 3.
    //
    // This case names the DIVISION OF LABOUR, not a limitation to preserve: the
    // size pin catches the renumber, and the citation side witnesses the same
    // damage independently. It deliberately asserts nothing about what
    // `numberingViolations` returns, so sharpening that rule later cannot red
    // this case for improving.
    const shifted = register('1. **One.**', '2. **Three, shifted down.**')

    expect(
      registerSizeViolations(shifted, 3),
      'the register only ever grows, so holding fewer than its pinned size is a renumber',
    ).not.toEqual([])
    expect(
      resolvesToItem(3, shifted),
      'the citation half of the same damage — #3 now resolves to nothing',
    ).toBe(false)
  })

  it('still rejects a renumber after the register has grown past the pinned size', () => {
    // The case a `>=` floor cannot fail, and the reason this pin is an equality.
    // Append two entries to a register the size of the real one, then delete one
    // and shift the tail down: 43 entries, numbered 1..43, unique, contiguous —
    // and still above a floor of 42. Only "exactly REGISTER_SIZE" sees it.
    const grown = Array.from({ length: REGISTER_SIZE + 2 }, (_, at) => `${at + 1}. **Item.**`)
    const shiftedAfterGrowth = register(...grown.slice(0, REGISTER_SIZE + 1))

    expect(
      numberingViolations(shiftedAfterGrowth),
      'the shift leaves the numbering perfect, which is what makes this the hard case',
    ).toEqual([])
    expect(
      registerSizeViolations(shiftedAfterGrowth),
      'growth is not licence to lose an entry — the pinned size is updated in the commit that appends',
    ).not.toEqual([])
  })

  it('rejects a last item numbered past the count', () => {
    // Re-homed onto the rule that really owns it: an entry whose number and
    // position disagree is the position rule's business, and the size pin
    // carried a second copy of it that could never fire on its own.
    expect(
      numberingViolations(register('1. **One.**', '3. **Three.**')),
      'two entries whose last is numbered 3 means an item was dropped, not appended',
    ).not.toEqual([])
  })

  it('accepts a register holding exactly its pinned size', () => {
    expect(
      registerSizeViolations(register('1. **One.**', '2. **Two.**', '3. **Three.**'), 3),
      'the pin is the register as it stands — matching it exactly must not be rejected',
    ).toEqual([])
  })

  it('rejects a citation of an item that does not exist', () => {
    const items = register('1. **One.**', '2. **Two.**')

    expect(
      resolvesToItem(99, items),
      'DESIGN-FEEDBACK #99 names nothing — the citation is drift, not a reference',
    ).toBe(false)
    expect(resolvesToItem(2, items), 'DESIGN-FEEDBACK #2 names a real entry').toBe(true)
  })

  it('reads a citation the formatter wrapped onto the next comment line', () => {
    // The shape `src/router/index.ts` has: the file name ends one line and the
    // `#4` opens the next. A per-line rule saw no `DESIGN-FEEDBACK` on the line
    // carrying the number, and let that citation rot unchecked.
    const wrapped = [
      '    // Users live in Keycloak (DESIGN-FEEDBACK.md',
      '    // #4) - there is no backing API.',
    ].join('\n')

    expect(
      citationsIn(wrapped).map(({ item, line }) => `#${item}@${line}`),
      'a wrapped citation is one citation, on the line the number is written on',
    ).toEqual(['#4@2'])
  })

  it('stops carrying the mention past the comment block it opened in', () => {
    const past = [
      '// Users live in Keycloak (DESIGN-FEEDBACK.md',
      '// #4).',
      'const issue = 1234 // #99 - a tracker number, not a register item',
    ].join('\n')

    expect(
      citationsIn(past).map(({ item }) => item),
      'code below the block cites its own numbers, and none of them are items',
    ).toEqual([4])
  })

  it('reads no citation from a line that names the register nowhere near it', () => {
    expect(
      citationsIn('const answer = 42 // see #7'),
      'a bare number is any number at all - only a named register makes it a citation',
    ).toEqual([])
  })

  it('rejects a _Where:_ path that names no file', () => {
    const items = register('1. **One.** _Where: `src/views/admin/GoneView.vue` (COMP-1)._')
    const [path] = scanWhereBlocks(items).paths

    expect(path.token, 'the block names exactly one path').toBe('src/views/admin/GoneView.vue')
    expect(
      wherePathExists(path, items),
      'a _Where:_ line pointing at a deleted file sends the next reader nowhere',
    ).toBe(false)
  })

  it('rejects a _Where:_ symbol the files that same line names do not contain', () => {
    const items = register(
      '1. **One.** _Where: `src/router/index.ts` — `noSuchSymbolAnywhere` (COMP-1)._',
    )
    const [symbol] = scanWhereBlocks(items).symbols

    expect(symbol.token, 'the block names exactly one symbol').toBe('noSuchSymbolAnywhere')
    expect(
      symbolIsNamed(symbol, items),
      'a symbol no cited file contains is a citation of code that is not there',
    ).toBe(false)
  })

  it('accepts a _Where:_ symbol the cited file really contains', () => {
    const items = register('1. **One.** _Where: `src/router/index.ts` — `createRouter` (COMP-1)._')

    expect(
      symbolIsNamed(scanWhereBlocks(items).symbols[0], items),
      'createRouter is in the router — the invariant must not reject correct content',
    ).toBe(true)
  })

  it('checks a symbol only against the files its own block names', () => {
    // Repo-wide resolution would make the invariant vacuous: createRouter
    // exists somewhere, so every citation of it anywhere would pass.
    const items = register('1. **One.** _Where: `src/lib/format.ts` — `createRouter` (COMP-1)._')

    expect(
      symbolIsNamed(scanWhereBlocks(items).symbols[0], items),
      'format.ts does not name createRouter, so this citation must fail',
    ).toBe(false)
  })

  it('exempts the symbols of a block marked [unlanded: COMP-N], but not its paths', () => {
    const items = register(
      '1. **One.** _Where: [unlanded: COMP-801] `src/components/AppNav.vue` (`railClass`) (COMP-1)._',
    )
    const scan = scanWhereBlocks(items)

    expect(
      scan.unlanded.map(({ token }) => token),
      'a marked block reports its symbols instead of checking them',
    ).toEqual(['railClass'])
    expect(scan.symbols, 'nothing from a marked block is checked as a symbol').toEqual([])
    expect(
      scan.paths.map(({ token }) => token),
      'the marker exempts symbols only — the file itself must still exist',
    ).toEqual(['src/components/AppNav.vue'])
  })

  it('reads a _Where:_ path through the register path rule, not as a repo path', () => {
    const items = register('1. **One.** _Where: `src/lib/format.ts` (COMP-1)._')

    expect(
      wherePathExists(scanWhereBlocks(items).paths[0], items),
      'a src/… path is relative to src/main/webui, where format.ts really is',
    ).toBe(true)
  })

  it('tolerates a glob, a :line suffix and a historical "was" path', () => {
    const items = register(
      '1. **One.** _Where: `src/i18n/locales/*.json`, `src/lib/format.ts` and',
      '   `format.ts:3`; was `src/components/CountryTag.vue` (COMP-1)._',
    )
    const { paths } = scanWhereBlocks(items)

    expect(
      paths.map(({ token }) => token),
      'a deliberately deleted "was …" file is history, not a live citation',
    ).toEqual(['src/i18n/locales/*.json', 'src/lib/format.ts', 'format.ts:3'])
    expect(
      paths.filter((path) => !wherePathExists(path, items)),
      'a glob is satisfied by any match, and a back-reference by the path the block spells out',
    ).toEqual([])
  })
})

/**
 * Guards the register itself, and every citation of it in this repo.
 *
 * @apiNote this lives in the webui suite because the ordinary `mvn package` of
 * asr-participant-portal runs that suite through Quinoa: a renumbering, a dead citation
 * or a stale `_Where:_` line fails a normal build instead of surviving until
 * someone reads the file by eye — which is how all four defects COMP-876 fixed
 * got in.
 */
describe('DESIGN-FEEDBACK register', () => {
  const items = readRegister()
  const scan = scanWhereBlocks(items)
  const describeToken = ({ item, token }: WhereToken) => `item ${item}: ${token}`

  it('finds the register and its citations', () => {
    // Guard the guard: a moved file or a wrong root would make every assertion
    // below pass vacuously.
    expect(
      items.length,
      'no register entries found — has DESIGN-FEEDBACK.md moved?',
    ).toBe(REGISTER_SIZE)
    expect(scan.paths.length, 'no _Where:_ paths found — has the block format changed?').toBeGreaterThan(50)
    expect(scan.symbols.length, 'no _Where:_ symbols found — has the block format changed?').toBeGreaterThan(30)
    expect(
      collectCitations().length,
      'no citations found — has the citation spelling changed?',
    ).toBeGreaterThan(20)
  })

  it('numbers its items uniquely and contiguously', () => {
    expect(
      numberingViolations(items),
      'item numbers are stable and code comments cite them — never renumber; new items append at the end',
    ).toEqual([])
  })

  it('holds exactly the number of entries its pin records', () => {
    expect(
      registerSizeViolations(items),
      'the register is append-only — removing an item and shifting the tail down repoints every citation above it',
    ).toEqual([])
  })

  it('is cited only by numbers that resolve to a real item', () => {
    const dangling = collectCitations()
      .filter(({ item }) => !resolvesToItem(item, items))
      .map(({ item, file, line }) => `#${item} (${file}:${line})`)

    expect(
      dangling,
      'these citations name items the register does not define — fix the citation, or restore the item',
    ).toEqual([])
  })

  it('reaches the citations outside the SPA', () => {
    // The keycloak login theme cites #1 from two files, and a scan confined to
    // the SPA left both outside the contract. Naming them, not just counting
    // them, means widening the scan cannot silently narrow again. `docs/` is
    // scanned too but cites no item number today — it links the register
    // whole — so it is absent here by fact, not by omission. The admin portal
    // and the portal libraries (read as installed under this portal's
    // node_modules) are SPA source too (ADR-00033), so they count as inside.
    const outside = [
      ...new Set(
        collectCitations()
          .map(({ file }) => file)
          .filter((file) =>
            ![
              'asr-participant-portal/',
              'asr-admin-portal/',
            ].some((spa) => file.startsWith(spa)),
          ),
      ),
    ].sort()

    expect(outside, 'the citation scan no longer reaches the keycloak theme').toEqual([
      'keycloak-theme/src/login/Template.tsx',
      'keycloak-theme/src/login/main.css',
    ])
  })

  it('names only paths that exist in this checkout', () => {
    const missing = scan.paths.filter((path) => !wherePathExists(path, items)).map(describeToken)

    expect(
      missing,
      'these _Where:_ paths name nothing on disk — repoint them, or record the file as deliberately deleted',
    ).toEqual([])
  })

  it('names only code symbols the files it cites still contain', () => {
    const missing = scan.symbols.filter((symbol) => !symbolIsNamed(symbol, items)).map(describeToken)

    expect(
      missing,
      'these _Where:_ symbols are not in the files the same line names — correct them, or mark the block [unlanded: COMP-N]',
    ).toEqual([])
  })

  it('keeps the unlanded exemption to the one block that earned it', () => {
    // Item 37 describes AppNav.vue as COMP-801 leaves it, and COMP-801 is not
    // on this ref. The marker is the honest record of that; asserting the set
    // stops it becoming a way to silence the check.
    expect(
      [...new Set(scan.unlanded.map(({ item }) => item))],
      'a new [unlanded: COMP-N] block belongs in a ticket, not in a standing exemption',
    ).toEqual([37])
    expect(
      scan.unlanded.map(({ token }) => token),
      'the post-COMP-801 rail-tone names, exempted until that merge lands here',
    ).toEqual(['railClass', 'activeRowClass', 'idleRowClass', '--color-sidebar*'])
  })

  it('reports the tokens it cannot check, and how many there are', () => {
    // Not a failure: a database column, a backend class and a nested i18n key
    // are outside this module, so no file the block names could confirm them.
    // Items 44 and 46 name utility classes and a prototype-frame token whose
    // _Where:_ blocks cite a region rather than a file, so there is likewise no
    // cited file to confirm them against.
    // Asserting the set keeps the blind spot small and visible.
    expect(
      scan.unverifiable.map(describeToken),
      'a _Where:_ token no cited frontend file can confirm — cite the file that defines it, or accept the entry here',
    ).toEqual([
      'item 11: onboarding_request.representativeRole',
      'item 11: representativePhone',
      'item 12: OnboardingTransitionsImpl.applyIdentifierEdit',
      'item 40: DE.idFields',
      'item 40: newRequest.fields.registerCourtPlaceholder',
      'item 44: py-12',
      'item 44: py-10',
      'item 46: --half',
      'item 76: applicant.holderConfirmation.hint',
    ])
  })

  it('states the 409 boundary in the entry that owns the evidence edge table', () => {
    // Item 35 deferred the edge table to item 32 (COMP-870) and the 409
    // boundary went missing in the move — a fact about the backend that the
    // de-duplication was never meant to drop.
    const owner = items.find(({ number }) => number === 32) as RegisterItem

    expect(owner.body, 'item 32 owns the edge table, so it owns its 409 boundary too').toContain('409')
    expect(
      owner.body,
      'the point of the boundary is that the greyed-out affordance is not the guard',
    ).toContain('EvidenceLifecycle')
  })

  it('gives item 38 open question a tracker home', () => {
    const item = items.find(({ number }) => number === 38) as RegisterItem

    expect(
      item.body,
      'answering "do the drops draw a sign-out control" needs the design-system module — that ask is COMP-883',
    ).toContain('COMP-883')
  })
})
