/**
 * A note on one document, kept in the request's own notes list: the request is the one place an administrator reads
 * every note, and a document note carries the document's id as a tag so it can also sit next to that document. The id,
 * not its name, ties the note: two documents of one type stay apart, and a note keeps its document in every language.
 *
 * Stand-in: the notes API takes text only, so the tag travels as a `[doc:<id>] ` prefix on the text. When the API takes
 * a document reference, the tag becomes that field and these two functions are the only code that changes.
 */

const TAG = /^\[doc:([^\]\s]+)\] ?/

/** The text to store for a note on the document with id `documentId`. */
export function tagNote(documentId: string, text: string): string {
  return `[doc:${documentId}] ${text}`
}

/** A stored note split into the id of the document it is about (absent for a note on the request) and its own words. */
export function readNoteTag(text: string): { documentId?: string; body: string } {
  const match = TAG.exec(text)
  return match ? { documentId: match[1], body: text.slice(match[0].length) } : { body: text }
}
