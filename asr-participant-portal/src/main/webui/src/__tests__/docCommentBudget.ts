/**
 * A mechanical reading of the doc-comment budgets in coding standards §6.4 and
 * §6.5, over TypeScript source held as text.
 *
 * @apiNote three passes had been judged by eye against a word count and each
 * left sites behind. The rules a machine can read live here, and the sweep in
 * `docCommentBudget.spec.ts` runs them over every file in this directory.
 * Three rules are counted: the sentence budget of a main description, the
 * word budget of each of its sentences, and emphasis. The word budget stands
 * in for §6.5's one-fact-per-sentence rule and counts words rather than
 * facts, so a short sentence chaining three clauses still passes — and
 * because the budget is per sentence, not per description, splitting an
 * over-budget sentence into two within-budget ones is a silent way past it:
 * nothing here counts facts, so the split loses no violation even though it
 * loses no fact either. Concrete subject and describe-rather-than-argue are
 * not read at all, and neither is anything under a block tag except
 * emphasis. Those stay a reviewer's job.
 */

/** Which budget a doc comment is held to, taken from what it documents. */
export type DocumentedKind = 'method' | 'type'

/** The sentence budget for a method's main description. */
export const METHOD_SENTENCE_BUDGET = 2

/** The sentence budget for a type's main description. */
export const TYPE_SENTENCE_BUDGET = 3

/** The word budget every sentence of a main description is held to. */
export const SENTENCE_WORD_BUDGET = 25

/** What a violation objected to, as a stable name a report can group by. */
export type DocCommentRule = 'sentence-budget' | 'sentence-words' | 'emphasis'

/** One budget or emphasis breach, located well enough to fix without searching. */
export interface DocCommentViolation {
  readonly file: string
  readonly line: number
  readonly rule: DocCommentRule
  readonly detail: string
}

/**
 * The all-caps words that name a thing rather than raise a voice.
 *
 * @apiNote a word carrying a digit or an underscore (`TDR-CORE-0048`,
 * `LEGITIMATE_CANDIDATES`) is admitted by shape, so only bare initialisms need
 * listing. A missing one reds a legitimate comment and the red names the word
 * to add, which is the safe direction to fail in.
 */
const ACRONYMS = [
  'ADR',
  'API',
  'ASCII',
  'BFF',
  'CI',
  'COMP',
  'CSS',
  'CTA',
  'DOM',
  'GB',
  'HTML',
  'HTTP',
  'ID',
  'JDK',
  'JSON',
  'README',
  'REST',
  'SPA',
  'SPI',
  'SVG',
  'TDR',
  'URL',
  'UTF',
]

/** A doc comment as it appears in source, with the offset it starts at. */
interface DocComment {
  readonly text: string
  readonly index: number
}

const DOC_COMMENT = /\/\*\*[\s\S]*?\*\//g
const BACKTICK_SPAN = /`[^`]*`/g
const SENTENCE_ABBREVIATION = /\b(?:e\.g\.|i\.e\.|etc\.|cf\.|vs\.)/g
const SENTENCE_END = /[.!?](?=\s|$)/g
const SHOUTED_WORD = /\b[A-Z][A-Z0-9_-]*[A-Z0-9]\b/g
const BOLD_RUN = /\*\*[^*]+\*\*/
const FUNCTION_DECLARATION = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/
const ARROW_BINDING = /^\s*(?:export\s+)?(?:const|let)\s+\w+\s*(?::[^=]*)?=\s*(?:async\s*)?\(/
const METHOD_MEMBER = /^\s*(?:public|private|protected|static|readonly|async|get|set|\*)?\s*\w+\s*(?:<[^>]*>)?\s*\(/

/**
 * Every §6.4/§6.5 breach `source` carries, in the order the comments appear.
 *
 * @apiNote `file` is carried through onto each violation as its label, so a
 * caller sweeping a directory reports a path rather than an offset into a
 * string.
 */
export function docCommentViolations(source: string, file: string): DocCommentViolation[] {
  return docCommentsIn(source).flatMap((comment) => violationsOf(comment, source, file))
}

function docCommentsIn(source: string): DocComment[] {
  return [...source.matchAll(DOC_COMMENT)].map((match) => ({
    text: match[0],
    index: match.index,
  }))
}

function violationsOf(comment: DocComment, source: string, file: string): DocCommentViolation[] {
  const line = lineOf(source, comment.index)
  const body = strippedBody(comment.text)
  const description = mainDescription(body)
  const violations: DocCommentViolation[] = []

  const sentences = sentencesOf(description)
  const budget = budgetFor(kindOf(source, comment))
  if (sentences.length > budget) {
    violations.push({
      file,
      line,
      rule: 'sentence-budget',
      detail: `${sentences.length} sentences in a main description budgeted at ${budget}`,
    })
  }

  violations.push(...wordBudgetViolations(sentences, line, file))

  violations.push(...emphasisViolations(body, line, file))
  return violations
}

/**
 * The word-budget breach each sentence of `sentences` carries, in reading order.
 *
 * @implNote the budget is per sentence, not per description: a first-only
 * reading would miss a violation in a later sentence. Sentence numbers count
 * from 1, as a reader counts.
 */
function wordBudgetViolations(
  sentences: readonly string[],
  line: number,
  file: string,
): DocCommentViolation[] {
  return sentences.flatMap((sentence, position) => {
    const words = wordCount(sentence)
    if (words <= SENTENCE_WORD_BUDGET) return []
    return [
      {
        file,
        line,
        rule: 'sentence-words' as const,
        detail: `sentence ${position + 1} runs to ${words} words, over ${SENTENCE_WORD_BUDGET}`,
      },
    ]
  })
}

/**
 * `comment` without its delimiters and its leading continuation asterisks, so
 * every later reader sees the prose alone.
 */
function strippedBody(comment: string): string {
  return comment
    .slice('/**'.length, -'*/'.length)
    .split('\n')
    .map((commentLine) => commentLine.replace(/^\s*\*+/, '').trim())
    .join('\n')
    .trim()
}

/**
 * The main description of `body`: everything before its first block tag.
 *
 * @apiNote §6.4 budgets the main description alone — `@apiNote`, `@implSpec`
 * and `@implNote` are deliberately unbudgeted, because stratification relocates
 * text below the fold rather than deleting it.
 */
function mainDescription(body: string): string {
  const lines = body.split('\n')
  const firstTag = lines.findIndex((line) => /^@\w+/.test(line))
  return (firstTag === -1 ? lines : lines.slice(0, firstTag)).join('\n').trim()
}

/**
 * `description` split into sentences, each returned as it was written.
 *
 * @implNote splitting runs over a masked copy in which backticked spans and the
 * abbreviations that carry an internal period are blanked to `x`, so
 * `` `main.css` `` and `e.g.` do not end a sentence. The mask is
 * length-preserving, which lets every offset it yields slice the original text.
 */
function sentencesOf(description: string): string[] {
  const masked = maskInternalPeriods(description)
  const sentences: string[] = []
  let start = 0

  for (const end of [...masked.matchAll(SENTENCE_END)].map((match) => match.index)) {
    sentences.push(description.slice(start, end + 1).trim())
    start = end + 1
  }
  const tail = description.slice(start).trim()
  if (tail !== '') sentences.push(tail)
  return sentences.filter((sentence) => sentence !== '')
}

function maskInternalPeriods(text: string): string {
  return text
    .replace(BACKTICK_SPAN, (span) => 'x'.repeat(span.length))
    .replace(SENTENCE_ABBREVIATION, (word) => 'x'.repeat(word.length))
}

function wordCount(sentence: string): number {
  return sentence.split(/\s+/).filter((word) => word !== '').length
}

function budgetFor(kind: DocumentedKind): number {
  return kind === 'method' ? METHOD_SENTENCE_BUDGET : TYPE_SENTENCE_BUDGET
}

/**
 * What `comment` documents, read from the first line of code below it.
 *
 * @implNote a comment followed by another comment, by a blank run, or by
 * anything that is not a callable declaration falls to `type`, the looser of
 * the two budgets. Guessing `method` on an unrecognised shape would red a file
 * lead for a third sentence the standard allows it.
 */
function kindOf(source: string, comment: DocComment): DocumentedKind {
  const after = source.slice(comment.index + comment.text.length)
  const declaration = after
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '')
  if (declaration === undefined || declaration.startsWith('/')) return 'type'
  if (/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum)\b/.test(declaration)) {
    return 'type'
  }
  if (FUNCTION_DECLARATION.test(declaration) || ARROW_BINDING.test(declaration)) return 'method'
  if (/^(?:export\s+)?(?:const|let|var)\b/.test(declaration)) return 'type'
  return METHOD_MEMBER.test(declaration) ? 'method' : 'type'
}

/**
 * The §6.5 emphasis breaches in `body`: a bold run, and any word shouted in
 * capitals outside a code span.
 *
 * @implNote the whole comment is read, tags included. §6.5 bans persuasion in a
 * doc comment rather than in a budgeted region of one, and `@apiNote` is where
 * a writer reaching for emphasis tends to put it.
 */
function emphasisViolations(body: string, line: number, file: string): DocCommentViolation[] {
  const violations: DocCommentViolation[] = []
  if (BOLD_RUN.test(body)) {
    violations.push({ file, line, rule: 'emphasis', detail: 'bold run in a doc comment' })
  }

  const outsideCode = body.replace(BACKTICK_SPAN, (span) => ' '.repeat(span.length))
  for (const word of outsideCode.match(SHOUTED_WORD) ?? []) {
    if (ACRONYMS.includes(word) || /[\d_]/.test(word)) continue
    violations.push({ file, line, rule: 'emphasis', detail: `\`${word}\` shouted in capitals` })
  }
  return violations
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length
}
