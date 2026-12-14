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
  queuePublicInfo: (branchId: string) =>
    ['workspace', 'queue-public-info', branchId] as const,
  queueConfiguration: (branchId: string) =>
    ['workspace', 'queue-configuration', branchId] as const,
  queuePendingEntries: (branchId: string, page = 1) =>
    ['workspace', 'queue-pending-entries', branchId, page] as const,
  queuePendingEntriesPrefix: (branchId: string) =>
    ['workspace', 'queue-pending-entries', branchId] as const,
  queueOperationalEntries: (
    branchId: string,
    filters: { statusKey: string; laneId?: string; page: number; limit: number },
  ) =>
    [
      'workspace',
      'queue-operational-entries',
      branchId,
      filters.statusKey,
      filters.laneId ?? 'all-lanes',
      filters.page,
      filters.limit,
    ] as const,
  queueOperationalEntriesPrefix: (branchId: string) =>
    ['workspace', 'queue-operational-entries', branchId] as const,
  branchAppointments: (branchId: string, page = 1) =>
    ['workspace', 'branch-appointments', branchId, page] as const,
  branchAppointmentsList: (
    branchId: string,
    filters: {
      date?: string
      fromDate?: string
      toDate?: string
      status?: string
      staffId?: string
      page: number
      limit: number
    },
  ) =>
    [
      'workspace',
      'branch-appointments',
      branchId,
      'list',
      filters.date ?? 'any-date',
      filters.fromDate ?? 'no-from',
      filters.toDate ?? 'no-to',
      filters.status ?? 'all-statuses',
      filters.staffId ?? 'all-staff',
      filters.page,
      filters.limit,
    ] as const,
  branchAppointmentsPrefix: (branchId: string) =>
    ['workspace', 'branch-appointments', branchId] as const,
  branchAppointmentDetail: (branchId: string, appointmentId: string) =>
    ['workspace', 'branch-appointment-detail', branchId, appointmentId] as const,
  branchAppointmentDetailPrefix: (branchId: string) =>
    ['workspace', 'branch-appointment-detail', branchId] as const,
  branchAppointmentStaff: (branchId: string) =>
    ['workspace', 'branch-appointment-staff', branchId] as const,
  categories: ['workspace', 'active-categories'] as const,
} as const
