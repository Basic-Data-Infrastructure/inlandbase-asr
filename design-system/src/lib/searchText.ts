/** Returns text as a search compares it: lower case and without accents, so "malaga" finds "Málaga". */
export function foldText(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/**
 * Returns whether a register number contains the typed text, dots and spaces left out on both sides: "0700004516" finds
 * 0700.004.516.
 *
 * @implNote Text without a digit never matches, so a typed "b.v." or "." does not find numbers by accident.
 */
export function matchesRegisterNumber(registerNumber: string, search: string): boolean {
  const compact = (text: string) => foldText(text).replace(/[.\s]/g, '')
  const needle = compact(search)
  return /\d/.test(needle) && compact(registerNumber).includes(needle)
}
