export const workspaceKeys = {
  all: ['workspace'] as const,
  accessContext: (userId?: string) =>
    ['workspace', 'access-context', userId ?? 'anonymous'] as const,
  ownedBusinesses: (userId?: string) =>
    ['workspace', 'owned-businesses', userId ?? 'anonymous'] as const,
  businessDetail: (businessId: string) =>
    ['workspace', 'business-detail', businessId] as const,
  businessVerification: (businessId: string) =>
    ['workspace', 'business-verification', businessId] as const,
  branches: (businessId: string) =>
    ['workspace', 'branches', businessId] as const,
  branchDetail: (businessId: string, branchId: string) =>
    ['workspace', 'branch-detail', businessId, branchId] as const,
  services: (businessId: string) =>
    ['workspace', 'services', businessId] as const,
  branchServices: (businessId: string, branchId: string) =>
    ['workspace', 'branch-services', businessId, branchId] as const,
  branchStaff: (businessId: string, branchId: string, page = 1) =>
    ['workspace', 'branch-staff', businessId, branchId, page] as const,
  branchStaffPrefix: (businessId: string, branchId: string) =>
    ['workspace', 'branch-staff', businessId, branchId] as const,
  branchInvitations: (businessId: string, branchId: string, page = 1) =>
    ['workspace', 'branch-invitations', businessId, branchId, page] as const,
  branchInvitationsPrefix: (businessId: string, branchId: string) =>
    ['workspace', 'branch-invitations', businessId, branchId] as const,
  categories: ['workspace', 'active-categories'] as const,
} as const
