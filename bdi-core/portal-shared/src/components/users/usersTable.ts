import type { SortValue } from '../../lib/listSort'

export type UserChipStatus = 'Active' | 'Invited' | 'Inactive' | 'Removed'
export type ColumnKey = 'user' | 'signals' | 'role' | 'status' | 'joined' | 'lastSignIn'

export interface UsersTableRow {
  id: string
  name: string
  email?: string | null
  roles: string
  status?: UserChipStatus
  isSelf?: boolean
  deactivated?: string | null
  expiredInvitation?: string | null
  joined?: string
  lastSignIn?: string
}

export interface UsersTableColumn<Row extends UsersTableRow = UsersTableRow> {
  key: ColumnKey
  label: string
  sortValue?: (row: Row) => SortValue
}
