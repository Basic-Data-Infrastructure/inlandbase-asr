import type { SortValue } from '../../lib/listSort'

export type UserChipStatus = 'Active' | 'Invited' | 'Expired' | 'Revoked' | 'Inactive' | 'NoAccess'
export type ColumnKey = 'user' | 'signals' | 'role' | 'status' | 'joined' | 'lastSignIn'

export interface UsersTableRow {
  id: string
  name: string
  email?: string | null
  roles: string
  status?: UserChipStatus
  isSelf?: boolean
  deactivated?: string | null
  /** A forced password reset the user has not finished yet. */
  resetPending?: boolean
  joined?: string
  lastSignIn?: string
}

export interface UsersTableColumn<Row extends UsersTableRow = UsersTableRow> {
  key: ColumnKey
  label: string
  sortValue?: (row: Row) => SortValue
}
