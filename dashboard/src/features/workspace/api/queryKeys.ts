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
  branchAssignableServices: (businessId: string, branchId: string) =>
    ['workspace', 'branch-services', businessId, branchId, 'all'] as const,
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
  branchAppointmentConfiguration: (branchId: string) =>
    ['workspace', 'branch-appointment-configuration', branchId] as const,
  branchOperatingHours: (branchId: string) =>
    ['workspace', 'branch-operating-hours', branchId] as const,
  branchClosures: (branchId: string, page = 1) =>
    ['workspace', 'branch-closures', branchId, page] as const,
  branchClosuresPrefix: (branchId: string) =>
    ['workspace', 'branch-closures', branchId] as const,
  branchStaffAvailabilityList: (branchId: string, page = 1) =>
    ['workspace', 'branch-staff-availability-list', branchId, page] as const,
  branchStaffAvailabilityPrefix: (branchId: string) =>
    ['workspace', 'branch-staff-availability-list', branchId] as const,
  branchStaffAvailabilityDetail: (branchId: string, staffId: string) =>
    ['workspace', 'branch-staff-availability-detail', branchId, staffId] as const,
  categories: ['workspace', 'active-categories'] as const,
} as const

export const adminKeys = {
  all: ['platform-admin'] as const,
  verificationQueueAll: ['platform-admin', 'verification-queue'] as const,
  verificationQueue: (filters: {
    status: string
    categoryId?: string
    submittedFrom?: string
    submittedTo?: string
    page: number
    limit: number
  }) =>
    [
      'platform-admin',
      'verification-queue',
      filters.status,
      filters.categoryId ?? 'all-categories',
      filters.submittedFrom ?? 'no-from',
      filters.submittedTo ?? 'no-to',
      filters.page,
      filters.limit,
    ] as const,
  businessDetail: (businessId: string) =>
    ['platform-admin', 'business-detail', businessId] as const,
  auditEventsAll: ['platform-admin', 'audit-events'] as const,
  auditEvents: (filters: {
    businessId?: string
    actorAdminId?: string
    action?: string
    page: number
    limit: number
  }) =>
    [
      'platform-admin',
      'audit-events',
      filters.businessId ?? 'all-businesses',
      filters.actorAdminId ?? 'all-actors',
      filters.action ?? 'all-actions',
      filters.page,
      filters.limit,
    ] as const,
} as const
