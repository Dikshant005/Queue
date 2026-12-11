import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { queueApi } from '@/features/queue/api/queueApi'
import { staffApi } from '@/features/staff/api/staffApi'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser, QueuePermission } from '@/types/auth'
import type { ManagedBranch, OwnerBusiness } from '@/types/business'
import type {
  BranchQueueConfigurationResponse,
  BranchQueueInformation,
  PendingQueueEntry,
  StaffAppointmentSummary,
} from '@/types/queue'
import type { ManagedBranchStaff } from '@/types/staff'

function SessionSeeder({ user }: { user: AuthUser }) {
  const { completeLogin } = useAuth()
  const seededRef = useRef(false)
  useEffect(() => {
    if (!seededRef.current) {
      seededRef.current = true
      tokenStore.setTokens({
        accessToken: 'seed-access',
        refreshToken: 'seed-refresh',
      })
      completeLogin(user)
    }
  }, [completeLogin, user])
  return null
}

const ownerUser: AuthUser = {
  id: 'u-owner',
  fullName: 'Rohan Mehta',
  phone: '9876543210',
}

const staffUser: AuthUser = {
  id: 'u-staff-1',
  fullName: 'Anita Nair',
  phone: '9123456789',
}

const ownerBiz: OwnerBusiness = {
  id: 'biz-1',
  name: 'Apex Clinic',
  description: null,
  logo: null,
  operationalStatus: 'active',
  verificationStatus: 'APPROVED',
  isVerified: true,
  isPubliclyDiscoverable: true,
  submittedForReviewAt: null,
  reviewedAt: null,
  rejectionReason: null,
  suspensionReason: null,
  categories: [],
  profileCompletion: {
    hasName: true,
    hasDescription: false,
    hasCategories: true,
    hasActiveBranch: true,
    hasCatalogServices: true,
    hasAssignedBranchService: true,
    isComplete: true,
  },
  counts: { branches: 1, activeBranches: 1, services: 1 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const branchOne: ManagedBranch = {
  id: '11111111-1111-4111-8111-111111111111',
  businessId: 'biz-1',
  name: 'Main Branch',
  address: '10 MG Road',
  city: 'Bengaluru',
  latitude: 12.9716,
  longitude: 77.5946,
  phone: null,
  isActive: true,
  queueConfiguration: null,
  appointmentConfiguration: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const allOwnerPermissions: QueuePermission[] = [
  'MANAGE_SESSIONS',
  'MANAGE_LANES',
  'MANAGE_CAPACITY',
  'REVIEW_REQUESTS',
  'APPROVE_REQUESTS',
  'DECLINE_REQUESTS',
  'CALL_TOKENS',
  'ISSUE_TOKENS',
  'SKIP_TOKENS',
  'CONFIRM_PRESENCE',
  'ASSIGN_STAFF',
  'REASSIGN_STAFF',
  'EXECUTE_SERVICE',
  'CANCEL_ENTRIES',
  'CHECK_IN_APPOINTMENTS',
  'MANAGE_APPOINTMENTS',
  'MANAGE_REVIEWS',
]

const sampleConfigOpen: BranchQueueConfigurationResponse = {
  branchId: branchOne.id,
  configuration: {
    id: 'cfg-1',
    operatingModel: 'VISIT',
    timezone: 'Asia/Kolkata',
    closingTime: '20:00:00',
    appointmentEarlyCheckInMinutes: 15,
    appointmentLateGraceMinutes: 15,
  },
  lanes: [
    {
      id: 'lane-visit-1',
      kind: 'VISIT',
      branchServiceId: null,
      name: 'Main Visit Queue',
      tokenPrefix: 'A',
      capacity: 12,
      isActive: true,
    },
  ],
  services: [
    {
      id: 'bs-1',
      isActive: true,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  ],
  activeSession: {
    id: 'sess-1',
    status: 'open',
    sessionLanes: [
      {
        id: 'sl-1',
        laneId: 'lane-visit-1',
        capacity: 12,
        reservedCount: 3,
        tokenPrefix: 'A',
        isPaused: false,
      },
    ],
  },
}

const samplePublicQueue: BranchQueueInformation = {
  branch: {
    id: branchOne.id,
    name: 'Main Branch',
    businessName: 'Apex Clinic',
    operatingModel: 'VISIT',
  },
  configurationStatus: 'CONFIGURED',
  availability: 'OPEN',
  session: {
    status: 'open',
    openedAt: '2026-06-01T09:00:00.000Z',
    acceptsIncoming: true,
  },
  lanes: [
    {
      name: 'Main Visit Queue',
      type: 'VISIT',
      active: true,
      service: null,
      paused: false,
      capacity: 12,
      availableCapacity: 9,
      waitingCount: 2,
      calledCount: 1,
      currentlyServing: ['A-002'],
      acceptsNewRequests: true,
    },
  ],
  services: [
    {
      id: 'svc-1',
      branchServiceId: 'bs-1',
      name: 'General Consultation',
      active: true,
      queueEnabled: true,
      acceptsNewRequests: true,
    },
  ],
}

const pendingEntryOne: PendingQueueEntry = {
  id: '22222222-2222-4222-8222-222222222222',
  entryType: 'CUSTOMER_VISIT',
  status: 'PENDING_APPROVAL',
  submittedAt: '2026-06-01T09:30:00.000Z',
  customer: {
    fullName: 'Karan Verma',
    phone: '9988776655',
  },
  services: [
    {
      branchServiceId: 'bs-1',
      name: 'General Consultation',
      price: 500,
      durationMinutes: 20,
      order: 1,
    },
  ],
  lane: {
    id: 'lane-visit-1',
    name: 'Main Visit Queue',
    kind: 'VISIT',
  },
  session: {
    id: 'sess-1',
    status: 'open',
    openedAt: '2026-06-01T09:00:00.000Z',
  },
}

const activeServiceStaff: ManagedBranchStaff = {
  id: 'staff-1',
  branchStaffId: '33333333-3333-4333-8333-333333333333',
  memberId: 'mem-1',
  branchId: branchOne.id,
  businessId: 'biz-1',
  status: 'active',
  businessRole: 'staff',
  user: {
    id: 'u-staff-1',
    fullName: 'Anita Nair',
    phone: '9123456789',
    status: 'active',
  },
  roles: ['SERVICE_STAFF'],
  permissionOverrides: [],
}

const confirmedAppointment: StaffAppointmentSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  branchId: branchOne.id,
  bookingNumber: 'APT-2026-101',
  status: 'confirmed',
  scheduledStart: '2026-06-01T10:30:00.000Z',
  scheduledEnd: '2026-06-01T11:00:00.000Z',
  totalPrice: 500,
  totalDurationMinutes: 30,
  checkedInAt: null,
  timezone: 'Asia/Kolkata',
  customer: {
    id: 'u-cust-2',
    fullName: 'Meera Iyer',
    phone: '9000111222',
  },
  services: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      branchServiceId: 'bs-1',
      serviceId: 'svc-1',
      name: 'General Consultation',
      price: 500,
      durationMinutes: 30,
      serviceOrder: 1,
      scheduledStart: '2026-06-01T10:30:00.000Z',
      scheduledEnd: '2026-06-01T11:00:00.000Z',
      isActiveSlot: true,
      assignedStaff: null,
      checkedIn: false,
      checkIn: null,
    },
  ],
}

function renderQueueApp(user: AuthUser = ownerUser, initialRoute = '/queue') {
  const queryClient = createAppQueryClient()
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppProviders client={queryClient}>
        <SessionSeeder user={user} />
        <AppRoutes />
      </AppProviders>
    </MemoryRouter>,
  )
}

function mockOwnerApis(options: { config?: BranchQueueConfigurationResponse } = {}) {
  vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
    user: {
      id: ownerUser.id,
      phone: ownerUser.phone,
      fullName: ownerUser.fullName,
      status: 'active',
    },
    platformAdmin: null,
    ownedBusinesses: [
      {
        businessId: ownerBiz.id,
        name: ownerBiz.name,
        operationalStatus: 'active',
        verificationStatus: 'APPROVED',
        isVerified: true,
        isPubliclyDiscoverable: true,
        effectivePermissions: allOwnerPermissions,
        branches: [
          {
            branchId: branchOne.id,
            name: branchOne.name,
            city: branchOne.city,
            isActive: true,
          },
        ],
      },
    ],
    staffMemberships: [],
  })

  vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
    items: [ownerBiz],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
    items: [branchOne],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(businessApi, 'listBranchServices').mockResolvedValue({
    items: [
      {
        id: 'bs-1',
        branchServiceId: 'bs-1',
        serviceId: 'svc-1',
        branchId: branchOne.id,
        name: 'General Consultation',
        description: null,
        price: 500,
        durationMinutes: 20,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
      },
    ],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(staffApi, 'listBranchStaff').mockResolvedValue({
    items: [activeServiceStaff],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(queueApi, 'getBranchQueueConfiguration').mockResolvedValue(
    options.config ?? sampleConfigOpen,
  )
  vi.spyOn(queueApi, 'getPublicBranchQueue').mockResolvedValue(samplePublicQueue)
  vi.spyOn(queueApi, 'listPendingEntries').mockResolvedValue({
    items: [pendingEntryOne],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(queueApi, 'listConfirmedAppointments').mockResolvedValue({
    items: [confirmedAppointment],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Queue operations dashboard (Part 15)', () => {
  it('displays session overview, lanes, and stops incoming / handles close failure cleanly', async () => {
    const user = userEvent.setup()
    mockOwnerApis()

    const stopSpy = vi
      .spyOn(queueApi, 'stopIncomingRequests')
      .mockResolvedValue({
        id: 'sess-1',
        branchId: branchOne.id,
        status: 'stopping_incoming',
        sessionDate: '2026-06-01',
        startsAt: '2026-06-01T09:00:00.000Z',
        endsAt: '2026-06-01T20:00:00.000Z',
        openedAt: '2026-06-01T09:00:00.000Z',
        stoppedIncomingAt: '2026-06-01T10:00:00.000Z',
        closedAt: null,
        branchCloseAt: '2026-06-01T20:00:00.000Z',
        lanes: [],
      })

    const closeSpy = vi
      .spyOn(queueApi, 'closeSession')
      .mockRejectedValue(
        new ApiError({
          statusCode: 409,
          code: 'SESSION_HAS_UNRESOLVED_ENTRIES',
          message:
            'Resolve all pending, waiting, called, ready, and in-service entries before closing the session.',
        }),
      )

    renderQueueApp()

    await waitFor(
      () => {
        expect(screen.getByText('Main Branch Queue Session')).toBeInTheDocument()
        expect(screen.getByText('OPEN')).toBeInTheDocument()
      },
      { timeout: 3000 },
    )
    expect(screen.getByText('VISIT MODEL')).toBeInTheDocument()
    expect(screen.getByText('A-002')).toBeInTheDocument()
    expect(screen.getAllByText('3 / 12').length).toBeGreaterThanOrEqual(1)

    await user.click(screen.getByRole('button', { name: /Stop incoming/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(
      screen.getAllByRole('button', { name: 'Stop incoming' })[1],
    )

    await waitFor(() => {
      expect(stopSpy).toHaveBeenCalledWith(branchOne.id, undefined)
    })

    await user.click(screen.getByRole('button', { name: /Close session/i }))
    await user.click(
      screen.getAllByRole('button', { name: 'Close session' })[1],
    )

    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledWith(branchOne.id, undefined)
      expect(screen.getByText('Session action failed')).toBeInTheDocument()
    })
  })

  it('approves pending FIFO request, issues token, calls next, confirms presence, assigns staff, starts and completes service', async () => {
    const user = userEvent.setup()
    mockOwnerApis()

    vi.spyOn(queueApi, 'approveEntry').mockResolvedValue({
      id: pendingEntryOne.id,
      status: 'WAITING',
      capacityReserved: true,
      reservedCount: 4,
    })

    vi.spyOn(queueApi, 'issueToken').mockResolvedValue({
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'waiting',
      },
      entry: { id: pendingEntryOne.id, status: 'WAITING' },
      lane: { id: 'lane-visit-1', name: 'Main Visit Queue' },
      session: { id: 'sess-1', status: 'open' },
    })

    vi.spyOn(queueApi, 'callNextEntry').mockResolvedValue({
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'called',
      },
      entry: { id: pendingEntryOne.id, status: 'CALLED' },
      lane: { id: 'lane-visit-1', name: 'Main Visit Queue' },
      session: { id: 'sess-1', status: 'open' },
      calledAt: '2026-06-01T10:05:00.000Z',
      responseDeadline: new Date(Date.now() + 240_000).toISOString(),
    })

    vi.spyOn(queueApi, 'confirmPresence').mockResolvedValue({
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'ready_for_service',
      },
      entry: { id: pendingEntryOne.id, status: 'READY_FOR_SERVICE' },
      confirmedAt: '2026-06-01T10:06:00.000Z',
    })

    vi.spyOn(queueApi, 'assignStaff').mockResolvedValue({
      entry: {
        id: pendingEntryOne.id,
        status: 'READY_FOR_SERVICE',
        assignedStaffId: activeServiceStaff.branchStaffId,
        assignedAt: '2026-06-01T10:07:00.000Z',
      },
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'ready_for_service',
      },
    })

    vi.spyOn(queueApi, 'startService').mockResolvedValue({
      entry: {
        id: pendingEntryOne.id,
        status: 'IN_SERVICE',
        assignedStaffId: activeServiceStaff.branchStaffId,
        serviceStartedAt: '2026-06-01T10:08:00.000Z',
      },
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'in_service',
      },
    })

    vi.spyOn(queueApi, 'completeService').mockResolvedValue({
      entry: {
        id: pendingEntryOne.id,
        status: 'COMPLETED',
        assignedStaffId: activeServiceStaff.branchStaffId,
        capacityReserved: false,
        completedAt: '2026-06-01T10:25:00.000Z',
        capacityReleasedAt: '2026-06-01T10:25:00.000Z',
      },
      token: {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'completed',
      },
      reservedCount: 2,
    })

    renderQueueApp()

    await waitFor(
      () => {
        expect(screen.getByText('Karan Verma')).toBeInTheDocument()
        expect(screen.getByText('CUSTOMER_VISIT')).toBeInTheDocument()
        expect(
          screen.getAllByText(/General Consultation/i).length,
        ).toBeGreaterThanOrEqual(1)
        expect(screen.getByText(/20 min/i)).toBeInTheDocument()
      },
      { timeout: 3000 },
    )

    await user.click(screen.getByRole('button', { name: /Approve/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Issue token/i })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Issue token/i }))
    await waitFor(() => {
      expect(screen.getByText('A-005')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Call next/i }))
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Confirm presence/i }),
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Confirm presence/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Assign staff/i })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Assign staff/i }))
    await user.selectOptions(
      screen.getByLabelText(/Select staff member/i),
      activeServiceStaff.branchStaffId,
    )
    await user.click(screen.getAllByRole('button', { name: /Assign staff/i })[1])

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start service/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('button', { name: /Start service/i }))
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Complete service/i }),
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Complete service/i }))
    await waitFor(() => {
      expect(screen.getByText('COMPLETED')).toBeInTheDocument()
    })
  }, 15_000)

  it('supports lane pause/resume, capacity update with required reason, decline pending request, and skip called token', async () => {
    const user = userEvent.setup()
    mockOwnerApis()

    const pauseSpy = vi.spyOn(queueApi, 'pauseLane').mockResolvedValue({
      lane: {
        id: 'lane-visit-1',
        sessionLaneId: 'sl-1',
        sessionId: 'sess-1',
        name: 'Main Visit Queue',
        isPaused: true,
        reservedCount: 3,
        capacity: 12,
        acceptsNewRequests: false,
      },
    })
    const capSpy = vi
      .spyOn(queueApi, 'updateQueueLaneCapacity')
      .mockResolvedValue({
        laneId: 'lane-visit-1',
        sessionLaneId: 'sl-1',
        previousCapacity: 12,
        capacity: 18,
        reservedCount: 3,
      })
    const declineSpy = vi
      .spyOn(queueApi, 'declineEntry')
      .mockResolvedValue({
        id: pendingEntryOne.id,
        status: 'DECLINED',
        reason: 'Closing soon',
      })
    const skipSpy = vi.spyOn(queueApi, 'skipEntry').mockResolvedValue({
      token: {
        id: 'tok-9',
        number: 9,
        prefix: 'A',
        display: 'A-009',
        status: 'waiting',
      },
      entry: { id: pendingEntryOne.id, status: 'WAITING' },
      queuePosition: 6,
    })

    vi.spyOn(queueApi, 'callNextEntry').mockResolvedValue({
      token: {
        id: 'tok-9',
        number: 9,
        prefix: 'A',
        display: 'A-009',
        status: 'called',
      },
      entry: { id: pendingEntryOne.id, status: 'CALLED' },
      lane: { id: 'lane-visit-1', name: 'Main Visit Queue' },
      session: { id: 'sess-1', status: 'open' },
      calledAt: '2026-06-01T10:05:00.000Z',
      responseDeadline: new Date(Date.now() + 180_000).toISOString(),
    })

    renderQueueApp()
    await waitFor(() => {
      expect(
        screen.getAllByText('Main Visit Queue').length,
      ).toBeGreaterThanOrEqual(1)
    })

    // Pause lane
    await user.click(screen.getByRole('button', { name: /Pause lane/i }))
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), 'Tea break')
    await user.click(screen.getAllByRole('button', { name: 'Pause lane' })[1])
    await waitFor(() => {
      expect(pauseSpy).toHaveBeenCalledWith(
        branchOne.id,
        'lane-visit-1',
        'Tea break',
      )
    })

    // Capacity validation then submit
    await user.click(screen.getByRole('button', { name: /Capacity/i }))
    await user.clear(screen.getByLabelText(/New capacity/i))
    await user.type(screen.getByLabelText(/New capacity/i), '18')
    await user.click(screen.getByRole('button', { name: 'Save capacity' }))
    expect(
      screen.getByText(/Audit reason is required/i),
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Reason \(required\)/i), 'Extra counter')
    await user.click(screen.getByRole('button', { name: 'Save capacity' }))
    await waitFor(() => {
      expect(capSpy).toHaveBeenCalledWith(branchOne.id, 'lane-visit-1', {
        capacity: 18,
        reason: 'Extra counter',
      })
    })

    // Decline pending
    await user.click(screen.getByRole('button', { name: /Decline/i }))
    await user.type(screen.getByLabelText(/Decline reason/i), 'Closing soon')
    await user.click(screen.getByRole('button', { name: 'Decline request' }))
    await waitFor(() => {
      expect(declineSpy).toHaveBeenCalledWith(
        branchOne.id,
        pendingEntryOne.id,
        'Closing soon',
      )
    })

    // Call next then skip
    await user.click(screen.getByRole('button', { name: /Call next/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Skip token/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /Skip token/i }))
    await user.click(screen.getAllByRole('button', { name: /Skip token/i })[1])
    await waitFor(() => {
      expect(skipSpy).toHaveBeenCalledWith(
        branchOne.id,
        pendingEntryOne.id,
        undefined,
      )
      expect(screen.getByText('Pos #6')).toBeInTheDocument()
    })
  }, 15_000)

  it('checks in confirmed appointment service and tracks returned queue entry', async () => {
    const user = userEvent.setup()
    mockOwnerApis()

    const checkInSpy = vi
      .spyOn(queueApi, 'checkInAppointmentService')
      .mockResolvedValue({
        appointment: {
          id: confirmedAppointment.id,
          bookingNumber: 'APT-2026-101',
          status: 'confirmed',
          scheduledStart: confirmedAppointment.scheduledStart,
          scheduledEnd: confirmedAppointment.scheduledEnd,
        },
        appointmentService: {
          id: confirmedAppointment.services[0].id,
          branchServiceId: 'bs-1',
          checkedInAt: '2026-06-01T10:20:00.000Z',
        },
        entry: {
          id: '66666666-6666-4666-8666-666666666666',
          entryType: 'APPOINTMENT_SERVICE',
          status: 'WAITING',
          capacityReserved: true,
          waitingSequence: 4,
          queuePosition: 4,
          approvedAt: '2026-06-01T10:20:00.000Z',
          service: {
            branchServiceId: 'bs-1',
            name: 'General Consultation',
            price: 500,
            durationMinutes: 30,
          },
        },
        token: {
          id: 'tok-apt-1',
          number: 7,
          prefix: 'A',
          display: 'A-007',
          status: 'waiting',
        },
        lane: {
          id: 'lane-visit-1',
          kind: 'VISIT',
          name: 'Main Visit Queue',
          reservedCount: 4,
          capacity: 12,
        },
        session: { id: 'sess-1', status: 'open' },
      })

    renderQueueApp()
    await waitFor(() => {
      expect(screen.getAllByText('APT-2026-101').length).toBeGreaterThanOrEqual(
        1,
      )
    })

    await user.click(screen.getAllByRole('button', { name: /^Check in$/i })[0])
    await waitFor(() => {
      expect(checkInSpy).toHaveBeenCalledWith(
        branchOne.id,
        confirmedAppointment.id,
        confirmedAppointment.services[0].id,
      )
      expect(screen.getAllByText('A-007').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('enforces permission-scoped access for SERVICE_STAFF and blocks users without queue permissions', async () => {
    const configSpy = vi.spyOn(queueApi, 'getBranchQueueConfiguration')
    vi.spyOn(queueApi, 'getPublicBranchQueue').mockResolvedValue(samplePublicQueue)
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: {
        id: staffUser.id,
        phone: staffUser.phone,
        fullName: staffUser.fullName,
        status: 'active',
      },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: activeServiceStaff.branchStaffId,
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessId: 'biz-1',
          businessName: 'Apex Clinic',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['EXECUTE_SERVICE'],
        },
      ],
    })

    const { unmount } = renderQueueApp(staffUser, '/queue')

    await waitFor(
      () => {
        expect(screen.getByText('Main Branch Queue Session')).toBeInTheDocument()
        expect(screen.getByText('OPEN')).toBeInTheDocument()
      },
      { timeout: 3000 },
    )
    expect(
      screen.getByRole('link', { name: /Queue Operations/i }),
    ).toBeInTheDocument()
    expect(configSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Stop incoming/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Call next/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Pending Queue Requests/i)).not.toBeInTheDocument()

    // Now simulate a staff account with zero queue operational permissions -> /unauthorized
    unmount()
    tokenStore.clearTokens()
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: {
        id: staffUser.id,
        phone: staffUser.phone,
        fullName: staffUser.fullName,
        status: 'active',
      },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: activeServiceStaff.branchStaffId,
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessId: 'biz-1',
          businessName: 'Apex Clinic',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['MANAGE_REVIEWS'],
        },
      ],
    })

    renderQueueApp(staffUser, '/queue')
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Access restricted/i }),
      ).toBeInTheDocument()
    })
    expect(
      screen.queryByRole('link', { name: /Queue Operations/i }),
    ).not.toBeInTheDocument()
  })

  it('isolates branches when switching, renders empty states, and cancels tracked entry', async () => {
    const user = userEvent.setup()
    const branchTwo: ManagedBranch = {
      ...branchOne,
      id: '99999999-9999-4999-8999-999999999999',
      name: 'East Branch',
    }
    mockOwnerApis()
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: {
        id: ownerUser.id,
        phone: ownerUser.phone,
        fullName: ownerUser.fullName,
        status: 'active',
      },
      platformAdmin: null,
      ownedBusinesses: [
        {
          businessId: ownerBiz.id,
          name: ownerBiz.name,
          operationalStatus: 'active',
          verificationStatus: 'APPROVED',
          isVerified: true,
          isPubliclyDiscoverable: true,
          effectivePermissions: allOwnerPermissions,
          branches: [
            { branchId: branchOne.id, name: branchOne.name, city: branchOne.city, isActive: true },
            { branchId: branchTwo.id, name: branchTwo.name, city: branchTwo.city, isActive: true },
          ],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
      items: [branchOne, branchTwo],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasNext: false },
    })
    vi.spyOn(queueApi, 'getBranchQueueConfiguration').mockImplementation(
      async (targetBranchId) =>
        targetBranchId === branchTwo.id
          ? {
              branchId: branchTwo.id,
              configuration: null,
              lanes: [],
              services: [],
              activeSession: null,
            }
          : sampleConfigOpen,
    )
    vi.spyOn(queueApi, 'getPublicBranchQueue').mockImplementation(
      async (targetBranchId) =>
        targetBranchId === branchTwo.id
          ? {
              ...samplePublicQueue,
              branch: {
                id: branchTwo.id,
                name: 'East Branch',
                businessName: 'Apex Clinic',
                operatingModel: null,
              },
              configurationStatus: 'NOT_CONFIGURED',
              availability: 'NOT_CONFIGURED',
              session: null,
              lanes: [],
            }
          : samplePublicQueue,
    )
    vi.spyOn(queueApi, 'listPendingEntries').mockImplementation(
      async (targetBranchId) =>
        targetBranchId === branchTwo.id
          ? {
              items: [],
              pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
            }
          : {
              items: [pendingEntryOne],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
            },
    )
    const cancelSpy = vi.spyOn(queueApi, 'cancelEntry').mockResolvedValue({
      entry: {
        id: '77777777-7777-4777-8777-777777777777',
        branchId: branchTwo.id,
        status: 'CANCELLED',
        cancelledAt: '2026-06-01T11:00:00.000Z',
        capacityReserved: false,
        capacityReleasedAt: '2026-06-01T11:00:00.000Z',
        reason: 'Customer left',
      },
      token: null,
    })

    renderQueueApp()
    await waitFor(() => {
      expect(screen.getByText('Karan Verma')).toBeInTheDocument()
    })

    await user.selectOptions(
      screen.getByLabelText(/^Branch$/i),
      branchTwo.id,
    )

    await waitFor(() => {
      expect(screen.getByText('East Branch Queue Session')).toBeInTheDocument()
      expect(screen.getByText('No queue lanes configured')).toBeInTheDocument()
      expect(screen.getByText('No pending requests')).toBeInTheDocument()
    })
    expect(screen.queryByText('Karan Verma')).not.toBeInTheDocument()

    await user.type(
      screen.getByLabelText(/Pin queue entry by ID/i),
      '77777777-7777-4777-8777-777777777777',
    )
    await user.click(screen.getByRole('button', { name: /Track entry/i }))
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }))
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), 'Customer left')
    await user.click(screen.getByRole('button', { name: /Confirm cancel/i }))

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith(
        branchTwo.id,
        '77777777-7777-4777-8777-777777777777',
        'Customer left',
      )
    })
  })
})
