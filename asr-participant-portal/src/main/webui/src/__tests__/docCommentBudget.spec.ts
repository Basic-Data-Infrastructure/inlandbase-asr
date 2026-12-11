import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { docCommentViolations } from './docCommentBudget'

/**
 * This directory, swept whole rather than as a list of names.
 *
 * A list is what let three eye-judged passes each stop short of a sibling, so
 * the sweep below reads whatever is on disk.
 */
const TESTS = resolve(process.cwd(), 'src/__tests__')

const testFiles = readdirSync(TESTS).filter((file) => file.endsWith('.ts'))

/**
 * The doc-comment delimiters, assembled rather than written.
 *
 * @implNote a fixture holding the literal delimiters would be read as a doc
 * comment by the directory sweep below, so every deliberately over-budget
 * fixture here would red the sweep it is meant to demonstrate.
 */
const OPEN = `/${'**'}`
const CLOSE = `${'*'}/`

function docComment(lines: string[], declaration: string): string {
  return [OPEN, ...lines.map((line) => ` * ${line}`), ` ${CLOSE}`, declaration].join('\n')
}

describe('the doc-comment budget analyser', () => {
  it('reports a method main description past its two-sentence budget', () => {
    const source = docComment(
      ['Returns the width.', 'The width is read once.', 'It is cached afterwards.'],
      'export function width(): number { return 0 }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations.map((violation) => violation.rule)).toEqual(['sentence-budget'])
    expect(violations[0].detail).toContain('3 sentences')
  })

  it('allows a type main description its third sentence', () => {
    const source = docComment(
      ['A width.', 'The width is read once.', 'It is cached afterwards.'],
      'export interface Width { readonly px: number }',
    )

    expect(docCommentViolations(source, 'fixture.ts')).toEqual([])
  })

  it('reports a first sentence past its word budget', () => {
    const source = docComment(
      [
        'Returns the width of the column that the layout gives the request list',
        'when the viewport is wider than the single breakpoint the policy leaves',
        'standing today.',
      ],
      'export function width(): number { return 0 }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations.map((violation) => violation.rule)).toEqual(['sentence-words'])
  })

  it('reports a second sentence past its word budget', () => {
    const source = docComment(
      [
        'Returns the width.',
        'The width is the number of pixels the layout gives the request list when',
        'the viewport is wider than the single breakpoint the policy leaves standing',
        'today, and it is cached.',
      ],
      'export function width(): number { return 0 }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations.map((violation) => violation.rule)).toEqual(['sentence-words'])
    expect(violations[0].detail).toContain('sentence 2 runs to 31 words')
  })

  it('allows a main description whose every sentence is inside the budget', () => {
    const source = docComment(
      [
        'Returns the width the layout gives the request list on a wide viewport.',
        'The width is read once when the breakpoint the policy leaves standing is',
        'crossed, and cached.',
      ],
      'export function width(): number { return 0 }',
    )

    expect(docCommentViolations(source, 'fixture.ts')).toEqual([])
  })

  it('allows a sentence at exactly the word budget', () => {
    // Pinned at exactly 25 words by construction, not by coincidence: this is
    // the boundary itself, not a sentence that merely happens to be under it.
    const source = docComment(
      [
        'Returns the width the layout gives the request list when the viewport is',
        'wider than the single breakpoint the policy leaves standing today for it.',
      ],
      'export function width(): number { return 0 }',
    )

    expect(docCommentViolations(source, 'fixture.ts')).toEqual([])
  })

  it('reports each over-budget sentence of a main description separately', () => {
    const source = docComment(
      [
        'A width of the column that the layout gives the request list when the',
        'viewport is wider than the single breakpoint the policy leaves standing',
        'today.',
        'The width is read once when that same breakpoint is crossed, is cached for',
        'the rest of the session, and is recomputed only when a token changes.',
      ],
      'export interface Width { readonly px: number }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations.map((violation) => violation.rule)).toEqual(['sentence-words', 'sentence-words'])
    expect(violations.map((violation) => violation.detail)).toEqual([
      'sentence 1 runs to 26 words, over 25',
      'sentence 2 runs to 27 words, over 25',
    ])
  })

  it('reports a word shouted in capitals', () => {
    const source = docComment(
      ['A width that is read ONCE.'],
      'export function width(): number { return 0 }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations).toEqual([
      { file: 'fixture.ts', line: 1, rule: 'emphasis', detail: '`ONCE` shouted in capitals' },
    ])
  })

  it('reports a bold run', () => {
    const source = docComment(
      [`A width read ${'**'}once${'**'}.`],
      'export function width(): number { return 0 }',
    )

    const violations = docCommentViolations(source, 'fixture.ts')

    expect(violations.map((violation) => violation.detail)).toEqual(['bold run in a doc comment'])
  })

  it('reads an all-caps identifier, an initialism and a code span as names, not shouting', () => {
    const source = docComment(
      [
        'The CSS the SPA compiles for `LEGITIMATE_CANDIDATES`, per TDR-CORE-0048 and TDR-INLANDBASE-0008.',
        'Its `main.css` source is read afresh, e.g. after a token changes.',
      ],
      'export const COMPILED = 1',
    )

    expect(docCommentViolations(source, 'fixture.ts')).toEqual([])
  })

  it('still reports incomplete owner-prefixed identifiers and uppercase emphasis', () => {
    const source = docComment(
      ['The unfinished TDR-CORE- reference is not a complete decision identifier.', 'A width read ONCE.'],
      'export function width(): number { return 0 }',
    )

    expect(docCommentViolations(source, 'fixture.ts').map((violation) => violation.detail)).toEqual([
      '`TDR-CORE` shouted in capitals',
      '`ONCE` shouted in capitals',
    ])
  })

  it('does not count a block tag against the main description', () => {
    const source = docComment(
      [
        'Returns the width.',
        'The width is read once.',
        '',
        '@apiNote a third sentence here. And a fourth. And a fifth.',
      ],
      'export function width(): number { return 0 }',
    )

    expect(docCommentViolations(source, 'fixture.ts')).toEqual([])
  })

  it('locates a violation by the line the comment opens on', () => {
    const source = `const first = 1\n\n${docComment(['A width read ONCE.'], 'export const W = 1')}`

    expect(docCommentViolations(source, 'fixture.ts')[0].line).toBe(3)
  })
})

describe('every doc comment in this directory', () => {
  it('finds files to sweep at all', () => {
    // A filter that silently matched nothing would make the sweep below vacuous.
    expect(testFiles.length).toBeGreaterThanOrEqual(10)
  })

  it('stays inside the budget in every file at once', () => {
    // One assertion over the whole directory rather than one per file: a
    // per-file case reports its own violations, and the reporter collapses
    // several identically shaped failures into the first one it printed.
    const violations = testFiles.flatMap((file) =>
      docCommentViolations(readFileSync(join(TESTS, file), 'utf8'), file),
    )

    expect(
      violations.map((violation) => `${violation.file}:${violation.line} ${violation.detail}`),
    ).toEqual([])
  })
})
