import type {
  BusinessCategorySummary,
  BusinessVerificationStatus,
  PaginatedResponse,
} from '@/types/business'

export type PlatformAdminAuditAction =
  | 'ADMIN_PROVISIONED'
  | 'ADMIN_REVOKED'
  | 'VERIFICATION_APPROVED'
  | 'VERIFICATION_REJECTED'
  | 'BUSINESS_SUSPENDED'
  | 'BUSINESS_REINSTATED'

export interface AdminBusinessOwnerSummary {
  userId: string
  fullName: string
  assignedAt: string
}

export interface AdminProfileCompletion {
  hasName: boolean
  hasDescription: boolean
  hasCategories: boolean
  hasActiveBranch: boolean
  hasCatalogServices: boolean
  hasAssignedBranchService: boolean
  isComplete: boolean
  missingRequirements: string[]
}

export interface AdminBusinessSummary {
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
  reviewedByAdminId: string | null
  rejectionReason: string | null
  suspensionReason: string | null
  suspendedAt: string | null
  suspendedByAdminId: string | null
  reinstatedAt: string | null
  reinstatedByAdminId: string | null
  categories: BusinessCategorySummary[]
  owners: AdminBusinessOwnerSummary[]
  profileCompletion: AdminProfileCompletion
  counts: {
    branches: number
    activeBranches: number
    services: number
  }
  createdAt: string
  updatedAt: string
}

export interface AdminBranchSummary {
  id: string
  name: string
  address: string
  city: string | null
  latitude: number
  longitude: number
  isActive: boolean
  queueConfigured: boolean
  appointmentsConfigured: boolean
  assignedServicesCount: number
}

export interface AdminServiceBranchAssignment {
  branchServiceId: string
  branchId: string
  price: number
  durationMinutes: number
  queueEnabled: boolean
  appointmentEnabled: boolean
  isActive: boolean
}

export interface AdminServiceSummary {
  id: string
  serviceId: string
  name: string
  description: string | null
  branchAssignments: AdminServiceBranchAssignment[]
}

export interface AdminOwnerSubmissionEvent {
  id: string
  action: string
  actorUserId: string | null
  previousState: unknown
  newState: unknown
  createdAt: string
}

export interface AdminReviewHistoryEvent {
  id: string
  action: PlatformAdminAuditAction
  actorAdminId: string | null
  actorUserId: string | null
  previousVerificationStatus: BusinessVerificationStatus | null
  newVerificationStatus: BusinessVerificationStatus | null
  previousOperationalStatus: string | null
  newOperationalStatus: string | null
  reason: string | null
  correlationId: string | null
  createdAt: string
}

export interface AdminBusinessDetail extends AdminBusinessSummary {
  branches: AdminBranchSummary[]
  services: AdminServiceSummary[]
  submissionHistory: {
    ownerSubmissions: AdminOwnerSubmissionEvent[]
    adminReviews: AdminReviewHistoryEvent[]
  }
}

export interface AdminVerificationQueueParams {
  status?: BusinessVerificationStatus
  categoryId?: string
  submittedFrom?: string
  submittedTo?: string
  page?: number
  limit?: number
}

export interface ApproveVerificationPayload {
  note?: string
  activateBusiness?: boolean
}

export interface RejectVerificationPayload {
  reason: string
}

export interface SuspendBusinessPayload {
  reason: string
}

export interface ReinstateBusinessPayload {
  note?: string
}

export interface PlatformAdminAuditEventItem {
  id: string
  actorAdminId: string | null
  actorUserId: string | null
  targetUserId: string | null
  businessId: string | null
  action: PlatformAdminAuditAction
  previousVerificationStatus: BusinessVerificationStatus | null
  newVerificationStatus: BusinessVerificationStatus | null
  previousOperationalStatus: string | null
  newOperationalStatus: string | null
  reason: string | null
  correlationId: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface AdminAuditEventsParams {
  businessId?: string
  actorAdminId?: string
  action?: PlatformAdminAuditAction
  page?: number
  limit?: number
}

export type AdminVerificationQueueResponse = PaginatedResponse<AdminBusinessSummary>
export type AdminAuditEventsResponse = PaginatedResponse<PlatformAdminAuditEventItem>
