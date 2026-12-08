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

export type BusinessOperationalStatus = 'active' | 'inactive'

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

export interface OwnerBusinessDetailBranch {
  id: string
  name: string
  city: string | null
  isActive: boolean
  assignedServicesCount: number
}

export interface OwnerBusinessDetail extends OwnerBusiness {
  branches: OwnerBusinessDetailBranch[]
}

export interface BusinessVerificationSummary {
  businessId: string
  verificationStatus: BusinessVerificationStatus
  operationalStatus: string
  isVerified: boolean
  isPubliclyDiscoverable: boolean
  submittedForReviewAt: string | null
  reviewedAt: string | null
  rejectionReason: string | null
  suspensionReason: string | null
  profileCompletion: BusinessProfileCompletion
  allowedOwnerTransitions: BusinessVerificationStatus[]
  adminApprovalDeferred: boolean
}

export interface ManagedBranch {
  id: string
  businessId: string
  name: string
  address: string
  city: string | null
  latitude: number
  longitude: number
  phone: string | null
  isActive: boolean
  queueConfiguration: {
    operatingModel: string
    timezone: string | null
  } | null
  appointmentConfiguration: {
    acceptsAppointments: boolean
    timezone: string
  } | null
  createdAt: string
  updatedAt: string
}

export interface BusinessCatalogService {
  id: string
  serviceId: string
  businessId: string
  name: string
  description: string | null
  assignedBranchCount?: number
  createdAt: string
  updatedAt: string
}

export interface ManagedBranchService {
  id: string
  branchServiceId: string
  serviceId: string
  branchId: string
  name: string
  description: string | null
  price: number
  durationMinutes: number
  queueEnabled: boolean
  appointmentEnabled: boolean
  isActive: boolean
}

export interface RegisterBusinessPayload {
  name: string
  description?: string | null
  logo?: string | null
  categoryIds?: string[]
  idempotencyKey?: string
}

export interface UpdateBusinessProfilePayload {
  name?: string
  description?: string | null
  logo?: string | null
}

export interface UpdateBusinessCategoriesPayload {
  categoryIds: string[]
}

export interface UpdateBusinessStatusPayload {
  status: BusinessOperationalStatus
  reason?: string | null
}

export interface CreateBranchPayload {
  name: string
  address: string
  city?: string | null
  latitude: number
  longitude: number
  phone?: string | null
}

export interface UpdateBranchPayload {
  name?: string
  address?: string
  city?: string | null
  latitude?: number
  longitude?: number
  phone?: string | null
}

export interface UpdateBranchStatusPayload {
  isActive: boolean
  reason?: string | null
}

export interface CreateServicePayload {
  name: string
  description?: string | null
}

export interface UpdateServicePayload {
  name?: string
  description?: string | null
}

export interface AssignBranchServicePayload {
  serviceId: string
  price: number
  durationMinutes: number
  queueEnabled: boolean
  appointmentEnabled: boolean
  isActive: boolean
}

export interface UpdateBranchServicePayload {
  price?: number
  durationMinutes?: number
  queueEnabled?: boolean
  appointmentEnabled?: boolean
  isActive?: boolean
  reason?: string | null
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
