import type { Evidence } from '@/data'

/**
 * The file name stored with an uploaded document, or undefined when none was
 * stored. The rejected-items callout and the Step 2 document row both start
 * here, and each applies the one generic "unnamed" copy when this returns
 * undefined, so a rejected document carries the same name in both.
 */
export function documentFileName(evidence: Evidence): string | undefined {
  return (evidence.details as { fileName?: string } | undefined)?.fileName
}
