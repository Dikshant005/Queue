import { createContext } from 'react'
import type {
  DashboardRole,
  QueuePermission,
  QueueStaffRole,
} from '@/types/auth'
import type {
  BusinessVerificationStatus,
  OwnedBusinessAccessSummary,
  OwnedBusinessBranchAccess,
  OwnerBusiness,
  PlatformAdminIdentity,
  StaffMembershipAccessSummary,
  UserAccessContext,
} from '@/types/business'

export type WorkspaceOption =
  | {
      key: string
      kind: 'OWNER'
      businessId: string
      businessName: string
      operationalStatus: string
      verificationStatus: BusinessVerificationStatus
      branches: OwnedBusinessBranchAccess[]
      roles: ['BUSINESS_OWNER']
      effectivePermissions: QueuePermission[]
      ownedSummary: OwnedBusinessAccessSummary
    }
  | {
      key: string
      kind: 'STAFF'
      branchStaffId: string
      businessId: string
      businessName: string
      branchId: string
      branchName: string
      branchCity: string | null
      operationalStatus: string
      verificationStatus: BusinessVerificationStatus
      businessRole: string
      roles: QueueStaffRole[]
      effectivePermissions: QueuePermission[]
      staffMembership: StaffMembershipAccessSummary
    }

export interface WorkspaceContextValue {
  accessContext: UserAccessContext | null
  platformAdmin: PlatformAdminIdentity | null
  isSuperAdmin: boolean
  ownedBusinessSummaries: OwnedBusinessAccessSummary[]
  staffMemberships: StaffMembershipAccessSummary[]
  workspaces: WorkspaceOption[]
  activeWorkspace: WorkspaceOption | null
  activeBranchId: string | null
  businesses: OwnerBusiness[]
  activeBusiness: OwnerBusiness | null
  roles: DashboardRole[]
  activePermissions: ReadonlySet<QueuePermission>
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  selectWorkspace: (workspaceKey: string) => void
  selectBranch: (branchId: string) => void
  selectBusiness: (businessId: string) => void
  refetchBusinesses: () => void
  hasAnyRole: (allowedRoles?: readonly DashboardRole[]) => boolean
  hasPermission: (permission: QueuePermission) => boolean
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
