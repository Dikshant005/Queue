import type {
  PlatformAdminRole,
  QueuePermission,
  QueueStaffRole,
} from '@/types/auth'

export type BusinessVerificationStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'

export interface BusinessCategorySummary {
  id: string
  name: string
  icon: string | null
}

export interface BusinessProfileCompletion {
  hasName: boolean
  hasDescription: boolean
  hasCategories: boolean
  hasActiveBranch: boolean
  hasCatalogServices: boolean
  hasAssignedBranchService: boolean
  isComplete: boolean
}

export interface OwnerBusiness {
  id: string
  name: string
  description: string | null
  logo: string | null
  operationalStatus: string
  verificationStatus: BusinessVerificationStatus
  isVerified: boolean
  isPubliclyDiscoverable: boolean
  submittedForReviewAt: string | null
  reviewedAt: string | null
  rejectionReason: string | null
  suspensionReason: string | null
  categories: BusinessCategorySummary[]
  profileCompletion: BusinessProfileCompletion
  counts: {
    branches: number
    activeBranches: number
    services: number
  }
  createdAt: string
  updatedAt: string
}

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  totalPages: number
  hasNext: boolean
}

export interface PaginatedResponse<T> {
  items: T[]
  pagination: PaginationMeta
}

export interface OwnedBusinessBranchAccess {
  branchId: string
  name: string
  city: string | null
  isActive: boolean
}

export interface OwnedBusinessAccessSummary {
  businessId: string
  name: string
  operationalStatus: string
  verificationStatus: BusinessVerificationStatus
  isVerified: boolean
  isPubliclyDiscoverable: boolean
  branches: OwnedBusinessBranchAccess[]
  effectivePermissions: QueuePermission[]
}

export interface StaffMembershipAccessSummary {
  branchStaffId: string
  businessId: string
  businessName: string
  businessOperationalStatus: string
  businessVerificationStatus: BusinessVerificationStatus
  branchId: string
  branchName: string
  branchCity: string | null
  branchIsActive: boolean
  businessRole: string
  roles: QueueStaffRole[]
  effectivePermissions: QueuePermission[]
}

export interface PlatformAdminIdentity {
  id: string
  role: PlatformAdminRole
}

export interface UserAccessContext {
  user: {
    id: string
    fullName: string
    phone: string
    status: string
  }
  platformAdmin: PlatformAdminIdentity | null
  ownedBusinesses: OwnedBusinessAccessSummary[]
  staffMemberships: StaffMembershipAccessSummary[]
}
