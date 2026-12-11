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
  OperationalQueueEntry,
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

function makeOperationalEntry(
  overrides: Partial<OperationalQueueEntry> = {},
): OperationalQueueEntry {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    branchId: branchOne.id,
    entryType: 'CUSTOMER_VISIT',
    status: 'WAITING',
    capacityReserved: true,
    skipCount: 0,
    waitingSequence: 1,
    queuePosition: 1,
    customer: { fullName: 'Karan Verma' },
    lane: { id: 'lane-visit-1', name: 'Main Visit Queue', kind: 'VISIT' },
    session: { id: 'sess-1', status: 'open', openedAt: '2026-06-01T09:00:00.000Z' },
    token: null,
    services: [
      {
        branchServiceId: 'bs-1',
        name: 'General Consultation',
        price: 500,
        durationMinutes: 20,
        order: 1,
      },
    ],
    assignedStaff: null,
    appointment: null,
    timestamps: {
      createdAt: '2026-06-01T09:30:00.000Z',
      approvedAt: '2026-06-01T09:31:00.000Z',
      calledAt: null,
      responseDeadline: null,
      presenceConfirmedAt: null,
      assignedAt: null,
      serviceStartedAt: null,
      completedAt: null,
      cancelledAt: null,
      declinedAt: null,
      noShowAt: null,
    },
    reasons: { declineReason: null, cancellationReason: null },
    ...overrides,
  }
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

function mockOwnerApis(
  options: {
    config?: BranchQueueConfigurationResponse
    operationalItems?: OperationalQueueEntry[]
  } = {},
) {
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
  vi.spyOn(queueApi, 'listOperationalEntries').mockResolvedValue({
    items: options.operationalItems ?? [makeOperationalEntry()],
    lanes: (options.config ?? sampleConfigOpen).lanes.map((lane) => ({
      id: lane.id,
      name: lane.name,
      kind: lane.kind,
    })),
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

describe('Queue operations & operational entry discovery (Part 15.1)', () => {
  it('fetches operational entries without manual UUID pinning and preserves visibility after remount/reload', async () => {
    const user = userEvent.setup()
    mockOwnerApis({
      operationalItems: [
        makeOperationalEntry({
          id: 'aaa11111-1111-4111-8111-111111111111',
          entryType: 'CUSTOMER_TASK',
          status: 'CALLED',
          customer: { fullName: 'Persisted Task Guest' },
          token: {
            id: 'tok-p1',
            number: 11,
            prefix: 'T',
            display: 'T-011',
            status: 'called',
          },
          timestamps: {
            ...makeOperationalEntry().timestamps,
            calledAt: '2026-06-01T10:00:00.000Z',
            responseDeadline: new Date(Date.now() + 180_000).toISOString(),
          },
        }),
        makeOperationalEntry({
          id: 'bbb22222-2222-4222-8222-222222222222',
          entryType: 'APPOINTMENT_SERVICE',
          status: 'READY_FOR_SERVICE',
          customer: { fullName: 'Persisted Apt Guest' },
          appointment: {
            id: confirmedAppointment.id,
            bookingNumber: 'APT-2026-101',
            appointmentServiceId: confirmedAppointment.services[0].id,
          },
          token: {
            id: 'tok-p2',
            number: 12,
            prefix: 'A',
            display: 'A-012',
            status: 'ready_for_service',
          },
        }),
      ],
    })

    const { unmount } = renderQueueApp()

    await waitFor(
      () => {
        expect(screen.getByText('Main Branch Queue Session')).toBeInTheDocument()
        expect(screen.getByText('OPEN')).toBeInTheDocument()
        expect(screen.getByText('Persisted Task Guest')).toBeInTheDocument()
        expect(screen.getByText('Persisted Apt Guest')).toBeInTheDocument()
      },
      { timeout: 3000 },
    )

    expect(screen.getByText('T-011')).toBeInTheDocument()
    expect(screen.getByText('A-012')).toBeInTheDocument()
    expect(screen.getByText('CUSTOMER_TASK')).toBeInTheDocument()
    expect(screen.getByText('APPOINTMENT_SERVICE')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Pin queue entry by ID/i)).not.toBeInTheDocument()

    // Simulate browser reload (unmount + clear tokens + remount with fresh QueryClient)
    unmount()
    tokenStore.clearTokens()
    renderQueueApp()

    await waitFor(
      () => {
        expect(screen.getByText('Persisted Task Guest')).toBeInTheDocument()
        expect(screen.getByText('T-011')).toBeInTheDocument()
      },
      { timeout: 3000 },
    )

    // Session stop & close failure handling
    const stopSpy = vi.spyOn(queueApi, 'stopIncomingRequests').mockResolvedValue({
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
    const closeSpy = vi.spyOn(queueApi, 'closeSession').mockRejectedValue(
      new ApiError({
        statusCode: 409,
        code: 'SESSION_HAS_UNRESOLVED_ENTRIES',
        message: 'Resolve all unresolved entries before closing.',
      }),
    )

    await user.click(screen.getByRole('button', { name: /Stop incoming/i }))
    await user.click(screen.getAllByRole('button', { name: 'Stop incoming' })[1])
    await waitFor(() => {
      expect(stopSpy).toHaveBeenCalledWith(branchOne.id, undefined)
    })

    await user.click(screen.getByRole('button', { name: /Close session/i }))
    await user.click(screen.getAllByRole('button', { name: 'Close session' })[1])
    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledWith(branchOne.id, undefined)
      expect(screen.getByText('Session action failed')).toBeInTheDocument()
    })
  }, 15_000)

  it('supports status filter, TASK lane filter, and pagination preserving active filters', async () => {
    const user = userEvent.setup()
    const taskConfig: BranchQueueConfigurationResponse = {
      ...sampleConfigOpen,
      configuration: {
        ...sampleConfigOpen.configuration!,
        operatingModel: 'TASK',
      },
      lanes: [
        {
          id: 'lane-a',
          kind: 'TASK',
          branchServiceId: 'bs-1',
          name: 'Consultation Lane',
          tokenPrefix: 'C',
          capacity: 10,
          isActive: true,
        },
        {
          id: 'lane-b',
          kind: 'TASK',
          branchServiceId: 'bs-2',
          name: 'Lab Lane',
          tokenPrefix: 'L',
          capacity: 10,
          isActive: true,
        },
      ],
    }
    mockOwnerApis({ config: taskConfig })

    const listSpy = vi
      .spyOn(queueApi, 'listOperationalEntries')
      .mockImplementation(async (_branchId, params) => {
        const page = params?.page ?? 1
        return {
          items: [
            makeOperationalEntry({
              id: `entry-p${page}`,
              entryType: 'CUSTOMER_TASK',
              status: params?.status?.[0] ?? 'WAITING',
              customer: { fullName: `Page ${page} Guest` },
              lane: {
                id: params?.laneId || 'lane-b',
                name: params?.laneId ? 'Lab Lane' : 'Consultation Lane',
                kind: 'TASK',
              },
            }),
          ],
          lanes: [
            { id: 'lane-a', name: 'Consultation Lane', kind: 'TASK' },
            { id: 'lane-b', name: 'Lab Lane', kind: 'TASK' },
          ],
          pagination: {
            page,
            limit: 20,
            total: 40,
            totalPages: 2,
            hasNext: page === 1,
          },
        }
      })

    renderQueueApp()
    await waitFor(() => {
      expect(screen.getByText('Page 1 Guest')).toBeInTheDocument()
    })

    await user.selectOptions(
      screen.getByLabelText(/Filter by status/i),
      'CALLED',
    )
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        status: ['CALLED'],
        laneId: undefined,
        page: 1,
        limit: 20,
      })
    })

    await user.selectOptions(
      screen.getByLabelText(/Filter by lane/i),
      'lane-b',
    )
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        status: ['CALLED'],
        laneId: 'lane-b',
        page: 1,
        limit: 20,
      })
    })

    // Pagination preserves status & laneId filters
    const nextButtons = screen.getAllByRole('button', { name: /Next/i })
    await user.click(nextButtons[nextButtons.length - 1])
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        status: ['CALLED'],
        laneId: 'lane-b',
        page: 2,
        limit: 20,
      })
      expect(screen.getByText('Page 2 Guest')).toBeInTheDocument()
    })
  }, 15_000)

  it('performs full lifecycle mutations on server-discovered entries and invalidates operational entries query', async () => {
    const user = userEvent.setup()
    let currentEntry = makeOperationalEntry({ status: 'WAITING', token: null })
    mockOwnerApis()
    const listSpy = vi
      .spyOn(queueApi, 'listOperationalEntries')
      .mockImplementation(async () => ({
        items: [currentEntry],
        lanes: [{ id: 'lane-visit-1', name: 'Main Visit Queue', kind: 'VISIT' }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }))

    vi.spyOn(queueApi, 'issueToken').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'waiting',
      }
      currentEntry = makeOperationalEntry({ status: 'WAITING', token: tok })
      return {
        token: tok,
        entry: { id: currentEntry.id, status: 'WAITING' },
        lane: { id: 'lane-visit-1', name: 'Main Visit Queue' },
        session: { id: 'sess-1', status: 'open' },
      }
    })

    vi.spyOn(queueApi, 'callNextEntry').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'called',
      }
      currentEntry = makeOperationalEntry({
        status: 'CALLED',
        token: tok,
        timestamps: {
          ...currentEntry.timestamps,
          calledAt: '2026-06-01T10:05:00.000Z',
          responseDeadline: new Date(Date.now() + 240_000).toISOString(),
        },
      })
      return {
        token: tok,
        entry: { id: currentEntry.id, status: 'CALLED' },
        lane: { id: 'lane-visit-1', name: 'Main Visit Queue' },
        session: { id: 'sess-1', status: 'open' },
        calledAt: currentEntry.timestamps.calledAt!,
        responseDeadline: currentEntry.timestamps.responseDeadline!,
      }
    })

    vi.spyOn(queueApi, 'confirmPresence').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'ready_for_service',
      }
      currentEntry = makeOperationalEntry({
        status: 'READY_FOR_SERVICE',
        token: tok,
      })
      return {
        token: tok,
        entry: { id: currentEntry.id, status: 'READY_FOR_SERVICE' },
        confirmedAt: '2026-06-01T10:06:00.000Z',
      }
    })

    vi.spyOn(queueApi, 'assignStaff').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'ready_for_service',
      }
      currentEntry = makeOperationalEntry({
        status: 'READY_FOR_SERVICE',
        token: tok,
        assignedStaff: {
          id: activeServiceStaff.branchStaffId,
          fullName: 'Anita Nair',
        },
      })
      return {
        entry: {
          id: currentEntry.id,
          status: 'READY_FOR_SERVICE',
          assignedStaffId: activeServiceStaff.branchStaffId,
          assignedAt: '2026-06-01T10:07:00.000Z',
        },
        token: tok,
      }
    })

    vi.spyOn(queueApi, 'startService').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'in_service',
      }
      currentEntry = makeOperationalEntry({
        status: 'IN_SERVICE',
        token: tok,
        assignedStaff: {
          id: activeServiceStaff.branchStaffId,
          fullName: 'Anita Nair',
        },
      })
      return {
        entry: {
          id: currentEntry.id,
          status: 'IN_SERVICE',
          assignedStaffId: activeServiceStaff.branchStaffId,
          serviceStartedAt: '2026-06-01T10:08:00.000Z',
        },
        token: tok,
      }
    })

    vi.spyOn(queueApi, 'completeService').mockImplementation(async () => {
      const tok = {
        id: 'tok-1',
        number: 5,
        prefix: 'A',
        display: 'A-005',
        status: 'completed',
      }
      currentEntry = makeOperationalEntry({
        status: 'COMPLETED',
        token: tok,
        assignedStaff: {
          id: activeServiceStaff.branchStaffId,
          fullName: 'Anita Nair',
        },
      })
      return {
        entry: {
          id: currentEntry.id,
          status: 'COMPLETED',
          assignedStaffId: activeServiceStaff.branchStaffId,
          capacityReserved: false,
          completedAt: '2026-06-01T10:25:00.000Z',
          capacityReleasedAt: '2026-06-01T10:25:00.000Z',
        },
        token: tok,
        reservedCount: 2,
      }
    })

    renderQueueApp()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Issue token/i })).toBeInTheDocument()
    })
    const callsBefore = listSpy.mock.calls.length

    await user.click(screen.getByRole('button', { name: /Issue token/i }))
    await waitFor(() => {
      expect(screen.getByText('A-005')).toBeInTheDocument()
      expect(listSpy.mock.calls.length).toBeGreaterThan(callsBefore)
    })

    await user.click(screen.getByRole('button', { name: /Call next/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm presence/i })).toBeInTheDocument()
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
      expect(screen.getByRole('button', { name: /Complete service/i })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Complete service/i }))
    await waitFor(() => {
      expect(screen.getByText('COMPLETED')).toBeInTheDocument()
    })
  }, 15_000)

  it('checks in confirmed appointment service and handles operational list errors cleanly', async () => {
    const user = userEvent.setup()
    mockOwnerApis()
    const listSpy = vi
      .spyOn(queueApi, 'listOperationalEntries')
      .mockRejectedValue(
        new ApiError({
          statusCode: 500,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Unable to fetch operational queue entries right now.',
        }),
      )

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
    await waitFor(
      () => {
        expect(
          screen.getByText(/Unable to fetch operational queue entries right now/i),
        ).toBeInTheDocument()
        expect(screen.getAllByText('APT-2026-101').length).toBeGreaterThanOrEqual(
          1,
        )
      },
      { timeout: 3000 },
    )

    listSpy.mockResolvedValue({
      items: [
        makeOperationalEntry({
          id: '66666666-6666-4666-8666-666666666666',
          entryType: 'APPOINTMENT_SERVICE',
          status: 'WAITING',
          customer: { fullName: 'Meera Iyer' },
          token: {
            id: 'tok-apt-1',
            number: 7,
            prefix: 'A',
            display: 'A-007',
            status: 'waiting',
          },
        }),
      ],
      lanes: [{ id: 'lane-visit-1', name: 'Main Visit Queue', kind: 'VISIT' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    await user.click(screen.getAllByRole('button', { name: /^Check in$/i })[0])
    await waitFor(() => {
      expect(checkInSpy).toHaveBeenCalledWith(
        branchOne.id,
        confirmedAppointment.id,
        confirmedAppointment.services[0].id,
      )
      expect(screen.getByText('A-007')).toBeInTheDocument()
    })
  })

  it('enforces SERVICE_STAFF assignment execution scope, allows branch-scoped lane filtering, and blocks config mutations', async () => {
    const user = userEvent.setup()
    const configSpy = vi.spyOn(queueApi, 'getBranchQueueConfiguration')
    vi.spyOn(queueApi, 'getPublicBranchQueue').mockResolvedValue(samplePublicQueue)
    const staffEntries = [
      makeOperationalEntry({
        id: 'ent-own',
        status: 'READY_FOR_SERVICE',
        customer: { fullName: 'Own Assigned Guest' },
        lane: { id: 'lane-b', name: 'Lab Lane', kind: 'TASK' },
        assignedStaff: {
          id: activeServiceStaff.branchStaffId,
          fullName: 'Anita Nair',
        },
        token: {
          id: 'tok-own',
          number: 1,
          prefix: 'A',
          display: 'A-001',
          status: 'ready_for_service',
        },
      }),
      makeOperationalEntry({
        id: 'ent-other',
        status: 'READY_FOR_SERVICE',
        customer: { fullName: 'Other Staff Guest' },
        lane: { id: 'lane-a', name: 'Consultation Lane', kind: 'TASK' },
        assignedStaff: {
          id: 'other-staff-id',
          fullName: 'Vikram Singh',
        },
        token: {
          id: 'tok-other',
          number: 2,
          prefix: 'A',
          display: 'A-002',
          status: 'ready_for_service',
        },
      }),
    ]
    const listSpy = vi
      .spyOn(queueApi, 'listOperationalEntries')
      .mockImplementation(async (_branchId, params) => {
        const filtered = params?.laneId
          ? staffEntries.filter((entry) => entry.lane.id === params.laneId)
          : staffEntries
        return {
          items: filtered,
          lanes: [
            { id: 'lane-a', name: 'Consultation Lane', kind: 'TASK' },
            { id: 'lane-b', name: 'Lab Lane', kind: 'TASK' },
          ],
          pagination: {
            page: 1,
            limit: 20,
            total: filtered.length,
            totalPages: 1,
            hasNext: false,
          },
        }
      })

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

    await waitFor(() => {
      expect(screen.getByText('Own Assigned Guest')).toBeInTheDocument()
      expect(screen.getByText('Other Staff Guest')).toBeInTheDocument()
    })

    const laneFilter = screen.getByLabelText(/Filter by lane/i)
    expect(laneFilter).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Consultation Lane/i })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Lab Lane/i })).toBeInTheDocument()

    const startButtons = screen.getAllByRole('button', { name: /Start service/i })
    expect(startButtons[0]).toBeEnabled()
    expect(startButtons[1]).toBeDisabled()
    expect(configSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Configure queue/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Open queue configuration/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Stop incoming/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancel/i })).not.toBeInTheDocument()

    await user.selectOptions(laneFilter, 'lane-b')
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        status: ['WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE'],
        laneId: 'lane-b',
        page: 1,
        limit: 20,
      })
      expect(screen.getByText('Own Assigned Guest')).toBeInTheDocument()
      expect(screen.queryByText('Other Staff Guest')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Start service/i })).toBeEnabled()
    expect(configSpy).not.toHaveBeenCalled()

    // Zero queue permissions -> /unauthorized and no nav item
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

  it('isolates branches when switching and renders empty state without stale entries', async () => {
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
    vi.spyOn(queueApi, 'listOperationalEntries').mockImplementation(
      async (targetBranchId) =>
        targetBranchId === branchTwo.id
          ? {
              items: [],
              lanes: [],
              pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
            }
          : {
              items: [
                makeOperationalEntry({
                  customer: { fullName: 'Branch One Guest' },
                }),
              ],
              lanes: [{ id: 'lane-visit-1', name: 'Main Visit Queue', kind: 'VISIT' }],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
            },
    )

    renderQueueApp()
    await waitFor(() => {
      expect(screen.getByText('Branch One Guest')).toBeInTheDocument()
    })

    await user.selectOptions(screen.getByLabelText(/^Branch$/i), branchTwo.id)

    await waitFor(() => {
      expect(screen.getByText('East Branch Queue Session')).toBeInTheDocument()
      expect(screen.getByText('No queue lanes configured')).toBeInTheDocument()
      expect(
        screen.getByText('No queue entries match the current filters'),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('Branch One Guest')).not.toBeInTheDocument()
  })
})
