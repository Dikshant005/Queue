import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { appointmentsApi } from '@/features/appointments/api/appointmentsApi'
import { authApi } from '@/features/auth/api/authApi'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { queueApi } from '@/features/queue/api/queueApi'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import { apiClient } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type {
  AppointmentFilterStaffItem,
  BranchAppointmentDetail,
  BranchAppointmentSummary,
} from '@/types/appointments'
import type { AuthUser, QueuePermission } from '@/types/auth'
import type { ManagedBranch, OwnerBusiness } from '@/types/business'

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
  fullName: 'Kavya Nair',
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
    hasDescription: true,
    hasCategories: true,
    hasActiveBranch: true,
    hasCatalogServices: true,
    hasAssignedBranchService: true,
    isComplete: true,
  },
  counts: { branches: 2, activeBranches: 2, services: 2 },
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

const branchTwo: ManagedBranch = {
  ...branchOne,
  id: '99999999-9999-4999-8999-999999999999',
  name: 'East Branch',
}

const staffFilterItem: AppointmentFilterStaffItem = {
  id: '33333333-3333-4333-8333-333333333333',
  branchId: branchOne.id,
  status: 'active',
  businessRole: 'staff',
  user: { id: 'u-doc-1', fullName: 'Dr. Arjun Rao', status: 'active' },
  queueRoles: ['SERVICE_STAFF'],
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

function makeAppointment(
  overrides: Partial<BranchAppointmentSummary> = {},
): BranchAppointmentSummary {
  return {
    id: 'aaaa1111-1111-4111-8111-111111111111',
    branchId: branchOne.id,
    bookingNumber: 'APT-2026-101',
    status: 'confirmed',
    scheduledStart: '2026-06-01T10:30:00.000Z',
    scheduledEnd: '2026-06-01T11:15:00.000Z',
    totalPrice: 850,
    totalDurationMinutes: 45,
    cancellationReason: null,
    cancellationNotes: null,
    cancelledAt: null,
    checkedInAt: null,
    timezone: 'Asia/Kolkata',
    createdAt: '2026-05-30T09:00:00.000Z',
    updatedAt: '2026-05-30T09:00:00.000Z',
    customer: {
      id: 'u-cust-1',
      fullName: 'Meera Iyer',
    },
    services: [
      {
        id: 'asvc-1',
        branchServiceId: 'bs-1',
        serviceId: 'svc-1',
        name: 'General Consultation',
        price: 550,
        durationMinutes: 30,
        serviceOrder: 1,
        scheduledStart: '2026-06-01T10:30:00.000Z',
        scheduledEnd: '2026-06-01T11:00:00.000Z',
        isActiveSlot: true,
        assignedStaff: {
          id: staffFilterItem.id,
          fullName: 'Dr. Arjun Rao',
        },
        checkedIn: false,
        checkIn: null,
      },
      {
        id: 'asvc-2',
        branchServiceId: 'bs-2',
        serviceId: 'svc-2',
        name: 'Vitals Check',
        price: 300,
        durationMinutes: 15,
        serviceOrder: 2,
        scheduledStart: '2026-06-01T11:00:00.000Z',
        scheduledEnd: '2026-06-01T11:15:00.000Z',
        isActiveSlot: true,
        assignedStaff: null,
        checkedIn: false,
        checkIn: null,
      },
    ],
    ...overrides,
  }
}

function makeDetail(
  overrides: Partial<BranchAppointmentDetail> = {},
): BranchAppointmentDetail {
  return {
    ...makeAppointment(overrides),
    events: [
      {
        id: 'evt-1',
        eventType: 'BOOKED',
        previousStatus: null,
        newStatus: 'confirmed',
        actorType: 'CUSTOMER',
        actorUserId: 'u-cust-1',
        reason: null,
        metadata: null,
        createdAt: '2026-05-30T09:00:00.000Z',
      },
    ],
    ...overrides,
  }
}

function mockOwnerContext(branches = [branchOne]) {
  vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
    user: { ...ownerUser, status: 'active' },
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
        branches: branches.map((b) => ({
          branchId: b.id,
          name: b.name,
          city: b.city,
          isActive: b.isActive,
        })),
      },
    ],
    staffMemberships: [],
  })
  vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
    items: [ownerBiz],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
    items: branches,
    pagination: {
      page: 1,
      limit: 20,
      total: branches.length,
      totalPages: 1,
      hasNext: false,
    },
  })
  vi.spyOn(appointmentsApi, 'listAppointmentFilterStaff').mockResolvedValue({
    items: [staffFilterItem],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
  })
}

function renderAppointmentsApp(
  user: AuthUser = ownerUser,
  initialPath = '/appointments',
  queryClient = createAppQueryClient(),
) {
  return {
    queryClient,
    ...render(
      <MemoryRouter initialEntries={[initialPath]}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={user} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    ),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Appointment Management Dashboard (Part 16)', () => {
  it('lists appointments, strips date/fromDate conflicts at API layer, renders snapshot details without phone numbers, and recovers from errors', async () => {
    const user = userEvent.setup()

    const axiosGetSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: {
          branchId: branchOne.id,
          timezone: 'Asia/Kolkata',
          items: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
        },
      },
    })
    await appointmentsApi.listBranchAppointments(branchOne.id, {
      date: '2026-06-01',
      fromDate: '2026-05-01',
      status: 'confirmed',
      staffId: staffFilterItem.id,
      page: 2,
      limit: 10,
    })
    expect(axiosGetSpy).toHaveBeenCalledWith(
      `/staff/branches/${branchOne.id}/appointments`,
      {
        params: {
          page: 2,
          limit: 10,
          date: '2026-06-01',
          status: 'confirmed',
          staffId: staffFilterItem.id,
        },
      },
    )
    axiosGetSpy.mockRestore()

    mockOwnerContext()
    const rawAppointment = {
      ...makeAppointment(),
      customer: {
        id: 'u-cust-1',
        fullName: 'Meera Iyer',
        phone: '9988776655',
      },
    } as unknown as BranchAppointmentSummary
    const rawDetail = {
      ...makeDetail(),
      customer: {
        id: 'u-cust-1',
        fullName: 'Meera Iyer',
        phone: '9988776655',
      },
    } as unknown as BranchAppointmentDetail

    const apiError = new ApiError({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Appointment store unavailable.',
    })
    const listSpy = vi
      .spyOn(appointmentsApi, 'listBranchAppointments')
      .mockRejectedValueOnce(apiError)
      .mockRejectedValueOnce(apiError)
      .mockResolvedValue({
        branchId: branchOne.id,
        timezone: 'Asia/Kolkata',
        items: [rawAppointment],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      })
    const detailSpy = vi
      .spyOn(appointmentsApi, 'getBranchAppointmentDetail')
      .mockResolvedValue(rawDetail)

    renderAppointmentsApp()

    expect(
      await screen.findByText(/Appointment store unavailable/i, {}, { timeout: 4000 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Retry/i }))

    await waitFor(() => {
      expect(screen.getAllByText('APT-2026-101').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText('550.00')).toBeInTheDocument()
      expect(screen.getByText(/Total: 850.00/i)).toBeInTheDocument()
      expect(screen.getByText('BOOKED')).toBeInTheDocument()
    })

    expect(listSpy).toHaveBeenCalledWith(branchOne.id, {
      page: 1,
      limit: 20,
    })
    expect(detailSpy).toHaveBeenCalledWith(branchOne.id, rawAppointment.id)
    expect(document.body.textContent).not.toContain('9988776655')
  })

  it('supports date, status, staff filters, date-range guard, pagination, and empty state', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const listSpy = vi
      .spyOn(appointmentsApi, 'listBranchAppointments')
      .mockImplementation(async (_branchId, params) => {
        const page = params?.page ?? 1
        if (params?.status === 'no_show') {
          return {
            branchId: branchOne.id,
            timezone: 'Asia/Kolkata',
            items: [],
            pagination: {
              page: 1,
              limit: 20,
              total: 0,
              totalPages: 0,
              hasNext: false,
            },
          }
        }
        return {
          branchId: branchOne.id,
          timezone: 'Asia/Kolkata',
          items: [
            makeAppointment({
              id: `appt-p${page}`,
              bookingNumber: `APT-P${page}`,
            }),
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
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockResolvedValue(
      makeDetail({ id: 'appt-p1', bookingNumber: 'APT-P1' }),
    )

    renderAppointmentsApp()
    expect(await screen.findByText('APT-P1')).toBeInTheDocument()

    await user.selectOptions(
      screen.getByLabelText(/Filter by status/i),
      'confirmed',
    )
    await user.selectOptions(
      screen.getByLabelText(/Filter by staff/i),
      staffFilterItem.id,
    )
    await user.type(screen.getByLabelText(/From date/i), '2026-06-01')
    await user.type(screen.getByLabelText(/To date/i), '2026-06-15')

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        page: 1,
        limit: 20,
        fromDate: '2026-06-01',
        toDate: '2026-06-15',
        status: 'confirmed',
        staffId: staffFilterItem.id,
      })
    })

    await user.click(screen.getByRole('button', { name: /Next/i }))
    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(branchOne.id, {
        page: 2,
        limit: 20,
        fromDate: '2026-06-01',
        toDate: '2026-06-15',
        status: 'confirmed',
        staffId: staffFilterItem.id,
      })
      expect(screen.getByText('APT-P2')).toBeInTheDocument()
    })

    await user.selectOptions(
      screen.getByLabelText(/Filter by status/i),
      'no_show',
    )
    expect(
      await screen.findByText(/No appointments found/i),
    ).toBeInTheDocument()
  }, 15_000)

  it('handles cancel confirmation, completion, no-show errors, and hides actions on terminal states', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    let currentAppt = makeDetail()
    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockImplementation(
      async () => ({
        branchId: branchOne.id,
        timezone: 'Asia/Kolkata',
        items: [currentAppt],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }),
    )
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockImplementation(
      async () => currentAppt,
    )

    const noShowSpy = vi
      .spyOn(appointmentsApi, 'markNoShowAppointment')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'APPOINTMENT_NO_SHOW_TOO_EARLY',
          message: 'The branch late check-in grace window has not elapsed yet.',
        }),
      )

    const cancelSpy = vi
      .spyOn(appointmentsApi, 'cancelAppointment')
      .mockImplementation(async (_branchId, _id, payload) => {
        currentAppt = makeDetail({
          status: 'cancelled',
          cancelledAt: '2026-06-01T10:35:00.000Z',
          cancellationReason: payload.reason,
          cancellationNotes: payload.notes ?? null,
        })
        return currentAppt
      })

    const completeSpy = vi
      .spyOn(appointmentsApi, 'completeAppointment')
      .mockResolvedValueOnce(
        makeDetail({
          status: 'completed',
        }),
      )

    renderAppointmentsApp()
    expect(
      await screen.findByRole('button', { name: /Cancel appointment/i }),
    ).toBeInTheDocument()

    // Complete confirmation submits payload
    await user.click(screen.getByRole('button', { name: /Complete appointment/i }))
    await user.click(screen.getByRole('button', { name: /Confirm complete/i }))
    await waitFor(() => {
      expect(completeSpy).toHaveBeenCalledWith(branchOne.id, currentAppt.id, {})
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    // No-show too early error surfaced inside confirmation dialog
    await user.click(screen.getByRole('button', { name: /Mark no-show/i }))
    await user.click(screen.getByRole('button', { name: /Confirm no-show/i }))
    expect(noShowSpy).toHaveBeenCalledTimes(1)
    expect(
      (
        await screen.findAllByText(
          /late check-in grace window has not elapsed yet/i,
        )
      ).length,
    ).toBeGreaterThanOrEqual(1)
    await user.click(screen.getByRole('button', { name: /^Close$/i }))

    // Cancel requires non-empty reason and transitions to terminal state
    await user.click(screen.getByRole('button', { name: /Cancel appointment/i }))
    await user.click(screen.getByRole('button', { name: /Confirm cancel/i }))
    expect(
      await screen.findByText(/A cancellation reason is required/i),
    ).toBeInTheDocument()
    expect(cancelSpy).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText(/Reason \(required\)/i), 'Patient called ahead')
    await user.type(screen.getByLabelText(/Notes \(optional\)/i), 'Reschedule requested')
    await user.click(screen.getByRole('button', { name: /Confirm cancel/i }))

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith(branchOne.id, currentAppt.id, {
        reason: 'Patient called ahead',
        notes: 'Reschedule requested',
      })
      expect(
        screen.getByText(/terminal state \(cancelled\)/i),
      ).toBeInTheDocument()
    })

    expect(
      screen.queryByRole('button', { name: /Cancel appointment/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Complete appointment/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Mark no-show/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Check in$/i }),
    ).not.toBeInTheDocument()
  }, 15_000)

  it('checks in service via backend endpoint, updates detail/queue state, and invalidates operational queue queries', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const queryClient = createAppQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    let currentAppt = makeDetail()
    const listSpy = vi
      .spyOn(appointmentsApi, 'listBranchAppointments')
      .mockImplementation(async () => ({
        branchId: branchOne.id,
        timezone: 'Asia/Kolkata',
        items: [currentAppt],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }))
    const detailSpy = vi
      .spyOn(appointmentsApi, 'getBranchAppointmentDetail')
      .mockImplementation(async () => currentAppt)

    const checkInSpy = vi
      .spyOn(queueApi, 'checkInAppointmentService')
      .mockImplementation(async () => {
        const updatedServices = currentAppt.services.map((svc, idx) =>
          idx === 0
            ? {
                ...svc,
                checkedIn: true,
                checkIn: {
                  queueEntryId: 'qe-10101010-1111-4111-8111-111111111111',
                  entryType: 'APPOINTMENT_SERVICE' as const,
                  status: 'WAITING' as const,
                  queueLaneId: 'lane-visit-1',
                  sessionLaneId: 'sl-1',
                  assignedStaffId: staffFilterItem.id,
                  checkedInAt: '2026-06-01T10:20:00.000Z',
                  serviceStartedAt: null,
                  completedAt: null,
                  cancelledAt: null,
                  noShowAt: null,
                  token: {
                    id: 'tok-12',
                    number: 12,
                    prefix: 'A',
                    display: 'A-012',
                    status: 'waiting',
                  },
                },
              }
            : svc,
        )
        currentAppt = makeDetail({
          checkedInAt: '2026-06-01T10:20:00.000Z',
          services: updatedServices,
        })
        return {
          appointment: {
            id: currentAppt.id,
            bookingNumber: currentAppt.bookingNumber,
            status: 'confirmed',
            scheduledStart: currentAppt.scheduledStart,
            scheduledEnd: currentAppt.scheduledEnd,
          },
          appointmentService: {
            id: 'asvc-1',
            branchServiceId: 'bs-1',
            checkedInAt: '2026-06-01T10:20:00.000Z',
          },
          entry: {
            id: 'qe-10101010-1111-4111-8111-111111111111',
            entryType: 'APPOINTMENT_SERVICE',
            status: 'WAITING',
            capacityReserved: true,
            waitingSequence: 2,
            queuePosition: 2,
            approvedAt: '2026-06-01T10:20:00.000Z',
            service: {
              branchServiceId: 'bs-1',
              name: 'General Consultation',
              price: 550,
              durationMinutes: 30,
            },
          },
          token: {
            id: 'tok-12',
            number: 12,
            prefix: 'A',
            display: 'A-012',
            status: 'waiting',
          },
          lane: {
            id: 'lane-visit-1',
            kind: 'VISIT',
            name: 'Main Visit Queue',
            reservedCount: 2,
            capacity: 12,
          },
          session: { id: 'sess-1', status: 'open' },
        }
      })

    renderAppointmentsApp(ownerUser, '/appointments', queryClient)
    const checkInButtons = await screen.findAllByRole('button', {
      name: /^Check in$/i,
    })
    expect(checkInButtons).toHaveLength(2)

    const listCallsBefore = listSpy.mock.calls.length
    const detailCallsBefore = detailSpy.mock.calls.length

    await user.click(checkInButtons[0])

    await waitFor(() => {
      expect(checkInSpy).toHaveBeenCalledWith(
        branchOne.id,
        currentAppt.id,
        'asvc-1',
      )
      expect(screen.getByText(/A-012 \(WAITING\)/)).toBeInTheDocument()
      expect(listSpy.mock.calls.length).toBeGreaterThan(listCallsBefore)
      expect(detailSpy.mock.calls.length).toBeGreaterThan(detailCallsBefore)
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.queueOperationalEntriesPrefix(branchOne.id),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.branchAppointmentsPrefix(branchOne.id),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.branchAppointmentDetailPrefix(branchOne.id),
    })

    // Once checked in, Cancel & No-show become disabled while Complete remains enabled
    expect(
      screen.getByRole('button', { name: /Cancel appointment/i }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: /Mark no-show/i }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: /Complete appointment/i }),
    ).toBeEnabled()
  }, 15_000)

  it('enforces permission gating, isolates branches on switch, and clears appointment cache on logout', async () => {
    const user = userEvent.setup()

    // 1. Staff with MANAGE_APPOINTMENTS but WITHOUT CHECK_IN_APPOINTMENTS
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: staffFilterItem.id,
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['MANAGE_APPOINTMENTS'],
        },
      ],
    })
    vi.spyOn(appointmentsApi, 'listAppointmentFilterStaff').mockResolvedValue({
      items: [staffFilterItem],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockResolvedValue({
      branchId: branchOne.id,
      timezone: 'Asia/Kolkata',
      items: [makeAppointment()],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockResolvedValue(
      makeDetail(),
    )

    const view1 = renderAppointmentsApp(staffUser, '/appointments')
    expect(
      await screen.findByRole('button', { name: /Complete appointment/i }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Check in$/i }),
    ).not.toBeInTheDocument()

    view1.unmount()
    tokenStore.clearTokens()

    // 2. Staff without MANAGE_APPOINTMENTS -> blocked from /appointments & no nav link
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: staffFilterItem.id,
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['EXECUTE_SERVICE'],
        },
      ],
    })
    const forbiddenListSpy = vi.spyOn(appointmentsApi, 'listBranchAppointments')
    forbiddenListSpy.mockClear()
    const view2 = renderAppointmentsApp(staffUser, '/appointments')
    expect(
      await screen.findByRole('heading', { name: /Access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    expect(forbiddenListSpy).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('link', { name: /^Appointments$/i }),
    ).not.toBeInTheDocument()

    view2.unmount()
    tokenStore.clearTokens()

    // 3. Owner branch switching resets branch data without stale leakage + logout clears queries
    mockOwnerContext([branchOne, branchTwo])
    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockImplementation(
      async (targetBranchId) =>
        targetBranchId === branchTwo.id
          ? {
              branchId: branchTwo.id,
              timezone: 'Asia/Kolkata',
              items: [
                makeAppointment({
                  id: 'bbbb2222-2222-4222-8222-222222222222',
                  branchId: branchTwo.id,
                  bookingNumber: 'APT-EAST-202',
                }),
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
            }
          : {
              branchId: branchOne.id,
              timezone: 'Asia/Kolkata',
              items: [makeAppointment({ bookingNumber: 'APT-MAIN-101' })],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
            },
    )
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockImplementation(
      async (targetBranchId, apptId) =>
        targetBranchId === branchTwo.id
          ? makeDetail({
              id: apptId,
              branchId: branchTwo.id,
              bookingNumber: 'APT-EAST-202',
            })
          : makeDetail({
              id: apptId,
              branchId: branchOne.id,
              bookingNumber: 'APT-MAIN-101',
            }),
    )
    vi.spyOn(authApi, 'logout').mockResolvedValue({ status: 'SESSION_REVOKED' })

    const qc3 = createAppQueryClient()
    renderAppointmentsApp(ownerUser, '/appointments', qc3)
    expect(
      (await screen.findAllByText('APT-MAIN-101')).length,
    ).toBeGreaterThanOrEqual(1)

    await user.selectOptions(screen.getByLabelText(/^Branch$/i), branchTwo.id)
    expect(
      (await screen.findAllByText('APT-EAST-202')).length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('APT-MAIN-101')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /log out|sign out/i }))
    await waitFor(() => {
      expect(
        qc3.getQueryCache().findAll({
          queryKey: workspaceKeys.branchAppointmentsPrefix(branchTwo.id),
        }),
      ).toHaveLength(0)
    })
  }, 15_000)

  it('handles 409 ALREADY_CHECKED_IN gracefully with informational notice, single request, and query invalidation', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const queryClient = createAppQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    const initialAppt = makeDetail()
    const refreshedAppt = makeDetail({
      checkedInAt: '2026-06-01T10:22:00.000Z',
      services: initialAppt.services.map((svc, idx) =>
        idx === 0
          ? {
              ...svc,
              checkedIn: true,
              checkIn: {
                queueEntryId: 'qe-conc-1111-4111-8111-111111111111',
                entryType: 'APPOINTMENT_SERVICE',
                status: 'WAITING',
                queueLaneId: 'lane-visit-1',
                sessionLaneId: 'sl-1',
                assignedStaffId: staffFilterItem.id,
                checkedInAt: '2026-06-01T10:22:00.000Z',
                serviceStartedAt: null,
                completedAt: null,
                cancelledAt: null,
                noShowAt: null,
                token: {
                  id: 'tok-conc-4',
                  number: 4,
                  prefix: 'B',
                  display: 'B-004',
                  status: 'waiting',
                },
              },
            }
          : svc,
      ),
    })

    let alreadyCheckedInHit = false
    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockImplementation(
      async () => ({
        branchId: branchOne.id,
        timezone: 'Asia/Kolkata',
        items: [alreadyCheckedInHit ? refreshedAppt : initialAppt],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }),
    )
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockImplementation(
      async () => (alreadyCheckedInHit ? refreshedAppt : initialAppt),
    )

    const checkInSpy = vi
      .spyOn(queueApi, 'checkInAppointmentService')
      .mockImplementation(async () => {
        alreadyCheckedInHit = true
        throw new ApiError({
          statusCode: 409,
          code: 'ALREADY_CHECKED_IN',
          message: 'This appointment service has already been checked into the queue.',
        })
      })

    renderAppointmentsApp(ownerUser, '/appointments', queryClient)
    const checkInButtons = await screen.findAllByRole('button', {
      name: /^Check in$/i,
    })

    await user.click(checkInButtons[0])

    await waitFor(() => {
      expect(checkInSpy).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Service already checked in')).toBeInTheDocument()
      expect(
        screen.getByText(/Refreshing appointment and queue data/i),
      ).toBeInTheDocument()
      expect(screen.getByText(/B-004 \(WAITING\)/)).toBeInTheDocument()
    })

    expect(screen.queryByText('Check-in failed')).not.toBeInTheDocument()
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.branchAppointmentsPrefix(branchOne.id),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.branchAppointmentDetail(branchOne.id, initialAppt.id),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.queueOperationalEntriesPrefix(branchOne.id),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.queuePublicInfo(branchOne.id),
    })
    expect(
      screen.getByRole('button', { name: /Cancel appointment/i }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: /Mark no-show/i }),
    ).toBeDisabled()
  }, 15_000)

  it('preserves ordinary error feedback for CHECK_IN_TOO_EARLY and LANE_FULL and guards in-flight duplicate clicks', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const queryClient = createAppQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const appt = makeDetail()

    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockResolvedValue({
      branchId: branchOne.id,
      timezone: 'Asia/Kolkata',
      items: [appt],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(appointmentsApi, 'getBranchAppointmentDetail').mockResolvedValue(appt)

    let releaseFirstCall: ((value: unknown) => void) | undefined
    const checkInSpy = vi
      .spyOn(queueApi, 'checkInAppointmentService')
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            releaseFirstCall = () =>
              reject(
                new ApiError({
                  statusCode: 409,
                  code: 'CHECK_IN_TOO_EARLY',
                  message:
                    'Appointment is outside the early check-in window configured for this branch.',
                }),
              )
          }),
      )
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'LANE_FULL',
          message:
            'Lane capacity is full. Increase lane capacity or complete current entries first.',
        }),
      )

    renderAppointmentsApp(ownerUser, '/appointments', queryClient)
    const checkInButtons = await screen.findAllByRole('button', {
      name: /^Check in$/i,
    })

    // Rapid duplicate click while in-flight submits only once
    await user.click(checkInButtons[0])
    await user.click(checkInButtons[0])
    expect(checkInSpy).toHaveBeenCalledTimes(1)

    releaseFirstCall?.(undefined)

    await waitFor(() => {
      expect(screen.getByText('Check-in failed')).toBeInTheDocument()
      expect(
        screen.getByText(/outside the early check-in window/i),
      ).toBeInTheDocument()
    })
    expect(invalidateSpy).not.toHaveBeenCalled()

    await user.click(checkInButtons[1])
    await waitFor(() => {
      expect(screen.getByText(/Lane capacity is full/i)).toBeInTheDocument()
    })
    expect(checkInSpy).toHaveBeenCalledTimes(2)
    expect(invalidateSpy).not.toHaveBeenCalled()
  }, 15_000)
})
