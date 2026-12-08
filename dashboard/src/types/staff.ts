import type { QueuePermission, QueueStaffRole } from '@/types/auth'

export type BusinessStaffRoleName = 'manager' | 'operator' | 'staff'
export type BranchStaffStatus = 'active' | 'inactive'
export type StaffInvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED'

export interface StaffPermissionOverride {
  permission: QueuePermission
  granted: boolean
}

export interface ManagedBranchStaff {
  id: string
  branchStaffId: string
  memberId: string
  branchId: string
  businessId: string
  status: BranchStaffStatus
  businessRole: string
  user: {
    id: string
    fullName: string
    phone: string
    status: string
  }
  roles: QueueStaffRole[]
  permissionOverrides: StaffPermissionOverride[]
}

export interface AddBranchStaffPayload {
  userId?: string
  phone?: string
  businessRole?: BusinessStaffRoleName
  roles: QueueStaffRole[]
  permissionOverrides: StaffPermissionOverride[]
  reason?: string | null
}

export interface UpdateBranchStaffPayload {
  businessRole?: BusinessStaffRoleName
  roles?: QueueStaffRole[]
  permissionOverrides?: StaffPermissionOverride[]
  status?: BranchStaffStatus
  reason?: string | null
}

export interface RemoveBranchStaffResult {
  branchStaffId: string
  removalMode: 'REMOVED' | 'REVOKED'
}

export interface BranchStaffInvitation {
  id: string
  businessId: string
  branchId: string
  invitedPhone: string
  invitedUserId: string | null
  businessRole: string
  roles: QueueStaffRole[]
  permissionOverrides: StaffPermissionOverride[]
  status: StaffInvitationStatus
  expiresAt: string
  acceptedAt: string | null
  acceptedByUserId: string | null
  revokedAt: string | null
  createdByUserId: string
  createdAt: string
}

export interface CreateStaffInvitationPayload {
  invitedPhone: string
  businessRole: BusinessStaffRoleName
  roles: QueueStaffRole[]
  permissionOverrides: StaffPermissionOverride[]
  expiresInHours: number
  reason?: string | null
}

export interface CreateStaffInvitationResult {
  invitation: BranchStaffInvitation
  deliveryStatus: 'NOT_SENT'
}
