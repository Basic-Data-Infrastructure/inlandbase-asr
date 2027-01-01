/**
 * Who reads the system audit trail. The API names the actor of each record for an association admin and none for a
 * requestor, so the participant portal sets `'requestor'` once at startup and in its test setup; a mock reset keeps it.
 *
 * @implNote its own module, with no imports, so a test setup file can set it without loading the whole mock.
 */
let caller: 'admin' | 'requestor' = 'admin'

export function setMockAuditCaller(next: 'admin' | 'requestor'): void {
  caller = next
}

export function mockAuditCaller(): 'admin' | 'requestor' {
  return caller
}
