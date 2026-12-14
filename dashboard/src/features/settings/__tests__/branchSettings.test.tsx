import { useEffect, useRef } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { authApi } from '@/features/auth/api/authApi'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { settingsApi } from '@/features/settings/api/settingsApi'
import {
  convertZonedDateTimeLocalToUtcIso,
  utcIsoToZonedDateTimeLocal,
  zonedDateTimeLocalToUtcIso,
} from '@/features/settings/utils/settingsUtils'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import { apiClient } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser, QueuePermission } from '@/types/auth'
import type {
  ManagedBranch,
  ManagedBranchService,
  OwnerBusiness,
} from '@/types/business'
import type {
  BranchAppointmentConfiguration,
  BranchClosureItem,
  BranchOperatingHoursItem,
  BranchStaffAvailabilitySummary,
} from '@/types/settings'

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

const branchServicesList: ManagedBranchService[] = [
  {
    id: 'bs-1',
    branchServiceId: 'bs-1',
    serviceId: 'svc-1',
    branchId: branchOne.id,
    name: 'General Consultation',
    description: null,
    price: 500,
    durationMinutes: 30,
    queueEnabled: true,
    appointmentEnabled: true,
    isActive: true,
  },
  {
    id: 'bs-2',
    branchServiceId: 'bs-2',
    serviceId: 'svc-2',
    branchId: branchOne.id,
    name: 'Follow-up Review',
    description: null,
    price: 250,
    durationMinutes: 15,
    queueEnabled: true,
    appointmentEnabled: true,
    isActive: true,
  },
]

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

const sampleConfig: BranchAppointmentConfiguration = {
  id: 'cfg-appt-1',
  branchId: branchOne.id,
  acceptsAppointments: true,
  slotIntervalMinutes: 15,
  bufferMinutes: 5,
  bookingCutoffMinutes: 30,
  cancellationCutoffMinutes: 60,
  reschedulingCutoffMinutes: 60,
  maxAdvanceBookingDays: 30,
  timezone: 'Asia/Kolkata',
}

const sampleOperatingHours: BranchOperatingHoursItem[] = [
  {
    id: 'oh-1',
    branchId: branchOne.id,
    dayOfWeek: 1,
    startTime: '09:00:00',
    endTime: '17:00:00',
    isClosed: false,
  },
  {
    id: 'oh-0',
    branchId: branchOne.id,
    dayOfWeek: 0,
    startTime: '00:00:00',
    endTime: '00:00:00',
    isClosed: true,
  },
]

const sampleStaffAvailability: BranchStaffAvailabilitySummary = {
  id: '33333333-3333-4333-8333-333333333333',
  branchId: branchOne.id,
  status: 'active',
  businessRole: 'staff',
  user: {
    id: 'u-staff-1',
    fullName: 'Dr. Arjun Rao',
    status: 'active',
  },
  queueRoles: ['SERVICE_STAFF'],
  services: [
    {
      branchServiceId: 'bs-1',
      serviceId: 'svc-1',
      name: 'General Consultation',
      price: 500,
      durationMinutes: 30,
      appointmentEnabled: true,
      isActive: true,
    },
  ],
  schedules: [
    {
      id: 'sched-1',
      branchStaffId: '33333333-3333-4333-8333-333333333333',
      dayOfWeek: 1,
      startTime: '09:00:00',
      endTime: '13:00:00',
      isAvailable: true,
    },
  ],
}

function mockOwnerContext(branches = [branchOne], operationalStatus: 'active' | 'suspended' = 'active') {
  vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
    user: { ...ownerUser, status: 'active' },
    platformAdmin: null,
    ownedBusinesses: [
      {
        businessId: ownerBiz.id,
        name: ownerBiz.name,
        operationalStatus,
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
    items: [{ ...ownerBiz, operationalStatus }],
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
  vi.spyOn(businessApi, 'listBranchServices').mockResolvedValue({
    items: branchServicesList,
    pagination: {
      page: 1,
      limit: 50,
      total: branchServicesList.length,
      totalPages: 1,
      hasNext: false,
    },
  })
}

function renderSettingsApp(
  user: AuthUser = ownerUser,
  initialPath = '/settings',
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

describe('Branch Settings & Configuration (Part 17)', () => {
  it('loads absent appointment config, validates boundaries, saves updates, and handles conflict errors', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const queryClient = createAppQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    let savedConfig: BranchAppointmentConfiguration | null = null
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockImplementation(
      async () => ({
        branchId: branchOne.id,
        configuration: savedConfig,
      }),
    )

    const upsertSpy = vi
      .spyOn(settingsApi, 'upsertAppointmentConfiguration')
      .mockImplementationOnce(async () => {
        savedConfig = {
          ...sampleConfig,
          acceptsAppointments: true,
          slotIntervalMinutes: 20,
          bufferMinutes: 10,
          timezone: 'Asia/Kolkata',
        }
        return { branchId: branchOne.id, configuration: savedConfig }
      })
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS',
          message:
            'Existing future confirmed appointments fall outside this updated configuration or timezone.',
        }),
      )

    renderSettingsApp(ownerUser, '/settings', queryClient)

    expect(
      await screen.findByText(/No appointment configuration exists yet/i),
    ).toBeInTheDocument()

    // Invalid boundaries blocked client-side before API call
    const slotInput = screen.getByLabelText(/Slot interval \(minutes\)/i)
    await user.clear(slotInput)
    await user.type(slotInput, '0')
    const maxDaysInput = screen.getByLabelText(/Max advance window \(days\)/i)
    await user.clear(maxDaysInput)
    await user.type(maxDaysInput, '366')

    await user.click(screen.getByRole('button', { name: /Create configuration/i }))

    expect(
      await screen.findByText(/Slot interval must be a whole number between 1 and 240/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Max advance booking window must be a whole number between 0 and 365/i),
    ).toBeInTheDocument()
    expect(upsertSpy).not.toHaveBeenCalled()

    // Valid values succeed and invalidate configuration + appointment queries
    await user.clear(slotInput)
    await user.type(slotInput, '20')
    await user.clear(maxDaysInput)
    await user.type(maxDaysInput, '30')
    const bufferInput = screen.getByLabelText(/Booking buffer \(minutes\)/i)
    await user.clear(bufferInput)
    await user.type(bufferInput, '10')
    await user.click(
      screen.getByRole('checkbox', { name: /Accept online customer appointments/i }),
    )
    await user.click(screen.getByRole('button', { name: /Create configuration/i }))

    await waitFor(() => {
      expect(upsertSpy).toHaveBeenCalledWith(branchOne.id, {
        acceptsAppointments: true,
        slotIntervalMinutes: 20,
        bufferMinutes: 10,
        bookingCutoffMinutes: 15,
        cancellationCutoffMinutes: 60,
        reschedulingCutoffMinutes: 60,
        maxAdvanceBookingDays: 30,
        timezone: 'Asia/Kolkata',
      })
      expect(screen.getByText('Saved')).toBeInTheDocument()
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: workspaceKeys.branchAppointmentConfiguration(branchOne.id),
    })

    // Unsaved changes indicator + backend conflict error on timezone change
    const tzInput = screen.getByLabelText(/Appointment timezone/i)
    await user.clear(tzInput)
    await user.type(tzInput, 'UTC')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Save configuration/i }))
    expect(
      await screen.findByText(/Existing future confirmed appointments fall outside/i),
    ).toBeInTheDocument()
  }, 15_000)

  it('manages weekly operating hours with closed days, split shifts, overlap validation, and appointment conflicts', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    let currentHours = [...sampleOperatingHours]
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branchOne.id,
      configuration: sampleConfig,
    })
    vi.spyOn(settingsApi, 'listOperatingHours').mockImplementation(async () => ({
      branchId: branchOne.id,
      items: currentHours,
    }))
    const replaceSpy = vi
      .spyOn(settingsApi, 'replaceWeekdayOperatingHours')
      .mockImplementationOnce(async (_branchId, dayOfWeek, payload) => {
        currentHours = [
          ...currentHours.filter((item) => item.dayOfWeek !== dayOfWeek),
          ...(payload.ranges ?? []).map((r, idx) => ({
            id: `oh-new-${idx}`,
            branchId: branchOne.id,
            dayOfWeek,
            startTime: `${r.startTime}:00`,
            endTime: `${r.endTime}:00`,
            isClosed: false,
          })),
        ]
        return {
          branchId: branchOne.id,
          dayOfWeek,
          items: currentHours.filter((item) => item.dayOfWeek === dayOfWeek),
        }
      })
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS',
          message:
            'Existing future confirmed appointments fall outside these proposed operating hours.',
        }),
      )

    renderSettingsApp()
    await user.click(await screen.findByRole('tab', { name: /Operating hours/i }))

    const monRow = await screen.findByTestId('operating-hours-day-1')
    expect(within(monRow).getByText(/Saved: 09:00–17:00/i)).toBeInTheDocument()

    // Add second overlapping shift -> blocked client-side
    await user.click(within(monRow).getByRole('button', { name: /Add interval/i }))
    const monEnd1 = within(monRow).getByLabelText(/Monday range 1 end time/i)
    await user.clear(monEnd1)
    await user.type(monEnd1, '13:00')
    expect(within(monRow).getByText('Unsaved changes')).toBeInTheDocument()

    // Change second range start to overlap (12:00 - 18:00 overlaps 09:00 - 13:00)
    const monStart2 = within(monRow).getByLabelText(/Monday range 2 start time/i)
    await user.clear(monStart2)
    await user.type(monStart2, '12:00')
    await user.click(within(monRow).getByRole('button', { name: /Save Monday hours/i }))
    expect(
      await within(monRow).findByText(/must not overlap/i),
    ).toBeInTheDocument()
    expect(replaceSpy).not.toHaveBeenCalled()

    // Fix second range to non-overlapping 14:00 - 18:00 -> succeeds
    await user.clear(monStart2)
    await user.type(monStart2, '14:00')
    await user.click(within(monRow).getByRole('button', { name: /Save Monday hours/i }))

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledWith(branchOne.id, 1, {
        isClosed: false,
        ranges: [
          { startTime: '09:00', endTime: '13:00' },
          { startTime: '14:00', endTime: '18:00' },
        ],
      })
      expect(
        within(screen.getByTestId('operating-hours-day-1')).getByText(
          /Saved: 09:00–13:00, 14:00–18:00/i,
        ),
      ).toBeInTheDocument()
    })

    // Marking Monday closed hits backend conflict error
    await user.click(
      within(screen.getByTestId('operating-hours-day-1')).getByLabelText(
        /Monday closed/i,
      ),
    )
    await user.click(
      within(screen.getByTestId('operating-hours-day-1')).getByRole('button', {
        name: /Save Monday hours/i,
      }),
    )
    expect(
      await within(screen.getByTestId('operating-hours-day-1')).findByText(
        /Existing future confirmed appointments/i,
      ),
    ).toBeInTheDocument()
  }, 15_000)

  it('creates, edits, validates, and deletes branch closures while preventing mixed date/range payloads', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const axiosPostSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        data: {
          id: 'clo-api-1',
          branchId: branchOne.id,
          closureDate: '2026-08-15',
          startsAt: null,
          endsAt: null,
          reason: 'Independence Day',
          createdAt: '2026-06-01T00:00:00.000Z',
        },
      },
    })
    await settingsApi.createClosure(branchOne.id, {
      closureDate: '2026-08-15',
      reason: '  Independence Day  ',
    })
    expect(axiosPostSpy).toHaveBeenCalledWith(
      `/staff/branches/${branchOne.id}/appointments/closures`,
      { closureDate: '2026-08-15', reason: 'Independence Day' },
    )
    axiosPostSpy.mockRestore()

    let closures: BranchClosureItem[] = []
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branchOne.id,
      configuration: sampleConfig,
    })
    vi.spyOn(settingsApi, 'listClosures').mockImplementation(async () => ({
      items: closures,
      pagination: {
        page: 1,
        limit: 20,
        total: closures.length,
        totalPages: closures.length > 0 ? 1 : 0,
        hasNext: false,
      },
    }))
    const createSpy = vi
      .spyOn(settingsApi, 'createClosure')
      .mockImplementation(async (bId, payload) => {
        const created: BranchClosureItem = {
          id: 'clo-1',
          branchId: bId,
          closureDate: payload.closureDate ?? null,
          startsAt: payload.startsAt ?? null,
          endsAt: payload.endsAt ?? null,
          reason: payload.reason ?? null,
          createdAt: '2026-06-01T00:00:00.000Z',
        }
        closures = [created]
        return created
      })
    const updateSpy = vi
      .spyOn(settingsApi, 'updateClosure')
      .mockImplementation(async (_bId, id, payload) => {
        closures = closures.map((c) =>
          c.id === id
            ? {
                ...c,
                closureDate: payload.closureDate ?? null,
                startsAt: payload.startsAt ?? null,
                endsAt: payload.endsAt ?? null,
                reason: payload.reason ?? c.reason,
              }
            : c,
        )
        return closures[0]
      })
    const deleteSpy = vi
      .spyOn(settingsApi, 'deleteClosure')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'CLOSURE_CONFLICTS_WITH_APPOINTMENTS',
          message:
            'Future confirmed appointments already fall within this closure period.',
        }),
      )
      .mockImplementationOnce(async () => {
        closures = []
        return { deletedId: 'clo-1' }
      })

    renderSettingsApp()
    await user.click(
      await screen.findByRole('tab', { name: /Closures & holidays/i }),
    )

    expect(
      await screen.findByText(/No closures scheduled/i),
    ).toBeInTheDocument()

    // Invalid time-range rejected client-side
    await user.click(screen.getByRole('button', { name: /Add closure/i }))
    await user.click(screen.getByRole('button', { name: /Time range/i }))
    await user.type(screen.getByLabelText(/Starts at/i), '2026-07-10T15:00')
    await user.type(screen.getByLabelText(/Ends at/i), '2026-07-10T13:00')
    await user.click(screen.getByRole('button', { name: /Create closure/i }))
    expect(
      await screen.findByText(/Closure start time must be earlier than end time/i),
    ).toBeInTheDocument()
    expect(createSpy).not.toHaveBeenCalled()

    // Switch back to full-day date and create
    await user.click(screen.getByRole('button', { name: /Full-day date/i }))
    await user.type(screen.getByLabelText(/Closure date/i), '2026-08-15')
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), 'National holiday')
    await user.click(screen.getByRole('button', { name: /Create closure/i }))

    expect(await screen.findByText('2026-08-15')).toBeInTheDocument()
    expect(screen.getByText('National holiday')).toBeInTheDocument()

    // Edit closure reason
    await user.click(screen.getByRole('button', { name: /Edit closure 2026-08-15/i }))
    const reasonInput = screen.getByLabelText(/Reason \(optional\)/i)
    await user.clear(reasonInput)
    await user.type(reasonInput, 'Updated holiday notice')
    await user.click(screen.getByRole('button', { name: /Save closure/i }))
    expect(updateSpy).toHaveBeenCalledWith(branchOne.id, 'clo-1', {
      closureDate: '2026-08-15',
      reason: 'Updated holiday notice',
    })
    expect(
      await screen.findByText('Updated holiday notice'),
    ).toBeInTheDocument()

    // Remove closure -> error first, then succeeds cleanly
    await user.click(screen.getByRole('button', { name: /Remove closure 2026-08-15/i }))
    await user.click(screen.getByRole('button', { name: /Confirm remove/i }))
    expect(
      await screen.findByText(/Future confirmed appointments already fall/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Confirm remove/i }))
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(2)
      expect(screen.getByText(/No closures scheduled/i)).toBeInTheDocument()
    })
  }, 15_000)

  it('manages staff schedules, break availability flags, service qualifications, and status deactivation guards', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    let currentStaff = {
      ...sampleStaffAvailability,
      services: [...sampleStaffAvailability.services],
      schedules: [...sampleStaffAvailability.schedules],
    }

    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branchOne.id,
      configuration: sampleConfig,
    })
    vi.spyOn(settingsApi, 'listStaffAvailability').mockImplementation(
      async () => ({
        items: [currentStaff],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }),
    )
    vi.spyOn(settingsApi, 'getStaffAvailability').mockImplementation(
      async () => currentStaff,
    )

    const assignSpy = vi
      .spyOn(settingsApi, 'assignStaffServiceQualification')
      .mockImplementation(async (_bId, sId, payload) => {
        const added = {
          branchServiceId: payload.branchServiceId,
          serviceId: 'svc-2',
          name: 'Follow-up Review',
          price: 250,
          durationMinutes: 15,
          appointmentEnabled: true,
          isActive: true,
        }
        currentStaff = {
          ...currentStaff,
          services: [...currentStaff.services, added],
        }
        return { branchStaffId: sId, service: added }
      })
    const removeQualSpy = vi
      .spyOn(settingsApi, 'removeStaffServiceQualification')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS',
          message:
            'Future confirmed appointments assigned to this staff member require this service qualification.',
        }),
      )

    const schedSpy = vi
      .spyOn(settingsApi, 'replaceStaffWeekdaySchedules')
      .mockImplementation(async (_bId, sId, dayOfWeek, payload) => {
        const newItems = payload.ranges.map((r, idx) => ({
          id: `sched-new-${idx}`,
          branchStaffId: sId,
          dayOfWeek,
          startTime: `${r.startTime}:00`,
          endTime: `${r.endTime}:00`,
          isAvailable: r.isAvailable ?? true,
        }))
        currentStaff = {
          ...currentStaff,
          schedules: [
            ...currentStaff.schedules.filter((s) => s.dayOfWeek !== dayOfWeek),
            ...newItems,
          ],
        }
        return { branchStaffId: sId, dayOfWeek, items: newItems }
      })

    const statusSpy = vi
      .spyOn(settingsApi, 'updateStaffAvailabilityStatus')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS',
          message:
            'Reassign or complete upcoming confirmed appointments before deactivating or removing this staff member.',
        }),
      )

    renderSettingsApp()
    await user.click(
      await screen.findByRole('tab', { name: /Staff availability/i }),
    )

    expect(
      (await screen.findAllByText('Dr. Arjun Rao')).length,
    ).toBeGreaterThanOrEqual(1)

    // Assign bs-2 Follow-up Review
    await user.selectOptions(
      screen.getByLabelText(/Assign branch service/i),
      'bs-2',
    )
    await user.click(screen.getByRole('button', { name: /Assign service/i }))
    expect(assignSpy).toHaveBeenCalledWith(branchOne.id, currentStaff.id, {
      branchServiceId: 'bs-2',
    })
    expect(await screen.findByText('Follow-up Review')).toBeInTheDocument()

    // Remove bs-1 hits backend appointment conflict guard
    await user.click(
      screen.getByRole('button', { name: /Remove General Consultation qualification/i }),
    )
    expect(removeQualSpy).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByText(/require this service qualification/i),
    ).toBeInTheDocument()

    // Add unavailable break block on Tuesday and save
    const tueRow = screen.getByTestId('staff-schedule-day-2')
    await user.click(within(tueRow).getByRole('button', { name: /Add shift/i }))
    await user.click(within(tueRow).getByLabelText(/Tuesday shift 1 available/i))
    await user.click(within(tueRow).getByRole('button', { name: /Save Tuesday schedule/i }))

    await waitFor(() => {
      expect(schedSpy).toHaveBeenCalledWith(branchOne.id, currentStaff.id, 2, {
        ranges: [{ startTime: '09:00', endTime: '17:00', isAvailable: false }],
      })
      expect(
        within(screen.getByTestId('staff-schedule-day-2')).getByText(
          /\(Unavail\)/i,
        ),
      ).toBeInTheDocument()
    })

    // Deactivate staff shows conflict error inside confirm dialog
    await user.click(screen.getByRole('button', { name: /Deactivate staff/i }))
    await user.click(screen.getByRole('button', { name: /Confirm deactivate/i }))
    expect(statusSpy).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByText(/upcoming confirmed appointments before deactivating/i),
    ).toBeInTheDocument()
  }, 15_000)

  it('enforces MANAGE_APPOINTMENTS guard, isolates branches on switch, disables edits when suspended, and clears cache on logout', async () => {
    const user = userEvent.setup()

    // 1. Staff without MANAGE_APPOINTMENTS blocked from /settings & nav hidden
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: sampleStaffAvailability.id,
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          businessRole: 'operator',
          roles: ['QUEUE_OPERATOR'],
          effectivePermissions: ['MANAGE_SESSIONS', 'CALL_TOKENS'],
        },
      ],
    })
    const forbiddenConfigSpy = vi.spyOn(
      settingsApi,
      'getAppointmentConfiguration',
    )
    const view1 = renderSettingsApp(staffUser, '/settings')
    expect(
      await screen.findByRole('heading', { name: /Access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    expect(forbiddenConfigSpy).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('link', { name: /Branch Settings/i }),
    ).not.toBeInTheDocument()
    view1.unmount()
    tokenStore.clearTokens()

    // 2. Owner branch switch reloads branch-scoped config + suspended guard + logout clears cache
    mockOwnerContext([branchOne, branchTwo], 'suspended')
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockImplementation(
      async (bId) => ({
        branchId: bId,
        configuration:
          bId === branchTwo.id
            ? { ...sampleConfig, branchId: branchTwo.id, timezone: 'America/New_York' }
            : sampleConfig,
      }),
    )
    vi.spyOn(authApi, 'logout').mockResolvedValue({ status: 'SESSION_REVOKED' })

    const qc = createAppQueryClient()
    renderSettingsApp(ownerUser, '/settings', qc)

    expect(
      await screen.findByText(/This business is suspended/i),
    ).toBeInTheDocument()
    expect(
      await screen.findByLabelText(/Appointment timezone/i),
    ).toHaveValue('Asia/Kolkata')
    expect(
      screen.getByRole('button', { name: /Save configuration/i }),
    ).toBeDisabled()

    await user.selectOptions(screen.getByLabelText(/^Branch$/i), branchTwo.id)
    await waitFor(() => {
      expect(screen.getByLabelText(/Appointment timezone/i)).toHaveValue(
        'America/New_York',
      )
    })

    await user.click(screen.getByRole('button', { name: /log out|sign out/i }))
    await waitFor(() => {
      expect(
        qc.getQueryCache().findAll({
          queryKey: workspaceKeys.branchAppointmentConfiguration(branchTwo.id),
        }),
      ).toHaveLength(0)
    })
  }, 15_000)

  it('converts closure time ranges in branch timezone, rejects nonexistent spring-forward DST times, handles fall-back deterministically, and preserves Asia/Kolkata and full-day dates', async () => {
    // Valid time before DST transition (America/New_York EST = UTC-5)
    expect(
      zonedDateTimeLocalToUtcIso('2026-03-08T01:30', 'America/New_York'),
    ).toBe('2026-03-08T06:30:00.000Z')
    // Valid time after DST transition (America/New_York EDT = UTC-4)
    expect(
      zonedDateTimeLocalToUtcIso('2026-03-08T03:30', 'America/New_York'),
    ).toBe('2026-03-08T07:30:00.000Z')
    // Nonexistent local time during spring-forward (02:00..02:59 skipped in NY)
    expect(
      zonedDateTimeLocalToUtcIso('2026-03-08T02:30', 'America/New_York'),
    ).toBeNull()
    expect(
      convertZonedDateTimeLocalToUtcIso('2026-03-08T02:00', 'America/New_York'),
    ).toEqual({
      ok: false,
      reason: 'NONEXISTENT_LOCAL_TIME',
      message:
        'Selected time (2026-03-08T02:00) does not exist in America/New_York due to a daylight-saving transition.',
    })
    // Ambiguous fall-back time (2026-11-01T01:30 occurs twice: 05:30Z EDT and 06:30Z EST)
    // Deterministic two-pass lookup selects first (EDT) occurrence 05:30Z
    expect(
      zonedDateTimeLocalToUtcIso('2026-11-01T01:30', 'America/New_York'),
    ).toBe('2026-11-01T05:30:00.000Z')
    // Asia/Kolkata does not observe DST (always +05:30)
    expect(
      zonedDateTimeLocalToUtcIso('2026-03-08T02:30', 'Asia/Kolkata'),
    ).toBe('2026-03-07T21:00:00.000Z')
    expect(
      zonedDateTimeLocalToUtcIso('2026-07-10T10:00', 'Asia/Kolkata'),
    ).toBe('2026-07-10T04:30:00.000Z')
    expect(
      utcIsoToZonedDateTimeLocal('2026-07-10T14:00:00.000Z', 'America/New_York'),
    ).toBe('2026-07-10T10:00')

    const user = userEvent.setup()
    mockOwnerContext()
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branchOne.id,
      configuration: { ...sampleConfig, timezone: 'America/New_York' },
    })

    let closures: BranchClosureItem[] = []
    vi.spyOn(settingsApi, 'listClosures').mockImplementation(async () => ({
      items: closures,
      pagination: {
        page: 1,
        limit: 20,
        total: closures.length,
        totalPages: closures.length > 0 ? 1 : 0,
        hasNext: false,
      },
    }))
    const createSpy = vi
      .spyOn(settingsApi, 'createClosure')
      .mockImplementation(async (bId, payload) => {
        const created: BranchClosureItem = {
          id: payload.closureDate ? 'clo-ny-fullday' : 'clo-ny-1',
          branchId: bId,
          closureDate: payload.closureDate ?? null,
          startsAt: payload.startsAt ?? null,
          endsAt: payload.endsAt ?? null,
          reason: payload.reason ?? null,
          createdAt: '2026-06-01T00:00:00.000Z',
        }
        closures = [...closures, created]
        return created
      })

    renderSettingsApp()
    await user.click(
      await screen.findByRole('tab', { name: /Closures & holidays/i }),
    )

    await user.click(await screen.findByRole('button', { name: /Add closure/i }))
    await user.click(screen.getByRole('button', { name: /Time range/i }))
    expect(screen.getByText('America/New_York')).toBeInTheDocument()

    // Nonexistent spring-forward time rejected in UI with clear message and no API call
    await user.type(screen.getByLabelText(/Starts at/i), '2026-03-08T02:30')
    await user.type(screen.getByLabelText(/Ends at/i), '2026-03-08T04:00')
    await user.click(screen.getByRole('button', { name: /Create closure/i }))
    expect(
      await screen.findByText(
        /Selected time \(2026-03-08T02:30\) does not exist in America\/New_York due to a daylight-saving transition\./i,
      ),
    ).toBeInTheDocument()
    expect(createSpy).not.toHaveBeenCalled()

    // Replacing with valid EDT range succeeds and editing preserves NY wall-clock times
    await user.clear(screen.getByLabelText(/Starts at/i))
    await user.type(screen.getByLabelText(/Starts at/i), '2026-07-10T10:00')
    await user.clear(screen.getByLabelText(/Ends at/i))
    await user.type(screen.getByLabelText(/Ends at/i), '2026-07-10T12:00')
    await user.type(screen.getByLabelText(/Reason \(optional\)/i), 'EDT window')
    await user.click(screen.getByRole('button', { name: /Create closure/i }))

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(branchOne.id, {
        startsAt: '2026-07-10T14:00:00.000Z',
        endsAt: '2026-07-10T16:00:00.000Z',
        reason: 'EDT window',
      })
    })

    // Full-day closureDate remains unchanged on DST transition date
    await user.click(await screen.findByRole('button', { name: /Add closure/i }))
    await user.type(screen.getByLabelText(/Closure date/i), '2026-03-08')
    await user.click(screen.getByRole('button', { name: /Create closure/i }))
    await waitFor(() => {
      expect(createSpy).toHaveBeenLastCalledWith(branchOne.id, {
        closureDate: '2026-03-08',
      })
    })

    await user.click(
      await screen.findByRole('button', { name: /Edit closure clo-ny-1/i }),
    )
    expect(screen.getByLabelText(/Starts at/i)).toHaveValue('2026-07-10T10:00')
    expect(screen.getByLabelText(/Ends at/i)).toHaveValue('2026-07-10T12:00')
  }, 15_000)

  it('paginates closures and staff completely and resets page back to 1 when switching branches', async () => {
    const user = userEvent.setup()
    mockOwnerContext([branchOne, branchTwo])

    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockImplementation(
      async (bId) => ({
        branchId: bId,
        configuration: { ...sampleConfig, branchId: bId },
      }),
    )

    const closuresSpy = vi
      .spyOn(settingsApi, 'listClosures')
      .mockImplementation(async (bId, params) => {
        const page = params?.page ?? 1
        return {
          items: [
            {
              id: `clo-${bId}-${page}`,
              branchId: bId,
              closureDate: page === 1 ? '2026-08-01' : '2026-09-01',
              startsAt: null,
              endsAt: null,
              reason: bId === branchOne.id ? `Main P${page}` : `East P${page}`,
              createdAt: '2026-06-01T00:00:00.000Z',
            },
          ],
          pagination: {
            page,
            limit: 20,
            total: 22,
            totalPages: 2,
            hasNext: page === 1,
          },
        }
      })

    const staffListSpy = vi
      .spyOn(settingsApi, 'listStaffAvailability')
      .mockImplementation(async (bId, params) => {
        const page = params?.page ?? 1
        return {
          items: [
            {
              ...sampleStaffAvailability,
              id: `st-${bId}-${page}`,
              branchId: bId,
              user: {
                id: `u-${page}`,
                fullName:
                  bId === branchOne.id
                    ? `Main Staff P${page}`
                    : `East Staff P${page}`,
                status: 'active',
              },
            },
          ],
          pagination: {
            page,
            limit: 20,
            total: 25,
            totalPages: 2,
            hasNext: page === 1,
          },
        }
      })
    vi.spyOn(settingsApi, 'getStaffAvailability').mockImplementation(
      async (bId, sId) => ({
        ...sampleStaffAvailability,
        id: sId,
        branchId: bId,
        user: {
          id: 'u-detail',
          fullName: sId.includes(branchOne.id)
            ? `Detail ${sId}`
            : `Detail ${sId}`,
          status: 'active',
        },
      }),
    )

    renderSettingsApp()

    // 1. Closures pagination page 1 -> page 2
    await user.click(
      await screen.findByRole('tab', { name: /Closures & holidays/i }),
    )
    expect(await screen.findByText('Main P1')).toBeInTheDocument()
    expect(
      screen.getByText(/Page 1 of 2 • 22 total closure\(s\)/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Next/i }))
    expect(await screen.findByText('Main P2')).toBeInTheDocument()
    expect(closuresSpy).toHaveBeenLastCalledWith(branchOne.id, {
      page: 2,
      limit: 20,
    })

    // Switch branch -> resets pagination cleanly to page 1 on East Branch
    await user.selectOptions(screen.getByLabelText(/^Branch$/i), branchTwo.id)
    await user.click(
      await screen.findByRole('tab', { name: /Closures & holidays/i }),
    )
    expect(await screen.findByText('East P1')).toBeInTheDocument()
    expect(closuresSpy).toHaveBeenLastCalledWith(branchTwo.id, {
      page: 1,
      limit: 20,
    })

    // 2. Staff availability pagination page 1 -> page 2 -> branch switch resets to page 1
    await user.click(screen.getByRole('tab', { name: /Staff availability/i }))
    expect(await screen.findByText('East Staff P1')).toBeInTheDocument()
    expect(screen.getByText(/Page 1 of 2 • 25 staff/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Next/i }))
    expect(await screen.findByText('East Staff P2')).toBeInTheDocument()
    expect(staffListSpy).toHaveBeenLastCalledWith(branchTwo.id, {
      page: 2,
      limit: 20,
    })

    await user.selectOptions(screen.getByLabelText(/^Branch$/i), branchOne.id)
    await user.click(
      await screen.findByRole('tab', { name: /Staff availability/i }),
    )
    expect(await screen.findByText('Main Staff P1')).toBeInTheDocument()
    expect(staffListSpy).toHaveBeenLastCalledWith(branchOne.id, {
      page: 1,
      limit: 20,
    })
  }, 15_000)

  it('fetches all pages of branch services for selection without manual UUID entry and hides dropdown when permission is restricted', async () => {
    const user = userEvent.setup()
    mockOwnerContext()

    const page1Services = [branchServicesList[0]]
    const page2Service: ManagedBranchService = {
      ...branchServicesList[1],
      id: 'bs-page2',
      branchServiceId: 'bs-page2',
      name: 'Extended Diagnostic',
    }

    const svcSpy = vi
      .spyOn(businessApi, 'listBranchServices')
      .mockImplementation(async (_bizId, _bId, params) => {
        const p = params?.page ?? 1
        return {
          items: p === 1 ? page1Services : [page2Service],
          pagination: {
            page: p,
            limit: 50,
            total: 2,
            totalPages: 2,
            hasNext: p === 1,
          },
        }
      })

    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branchOne.id,
      configuration: sampleConfig,
    })
    vi.spyOn(settingsApi, 'listStaffAvailability').mockResolvedValue({
      items: [sampleStaffAvailability],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(settingsApi, 'getStaffAvailability').mockResolvedValue(
      sampleStaffAvailability,
    )

    const viewOwner = renderSettingsApp()
    await user.click(
      await screen.findByRole('tab', { name: /Staff availability/i }),
    )

    expect(
      await screen.findByRole('option', { name: /Extended Diagnostic/i }),
    ).toBeInTheDocument()
    expect(svcSpy).toHaveBeenCalledTimes(2)
    expect(
      screen.queryByLabelText(/Branch service UUID/i),
    ).not.toBeInTheDocument()

    viewOwner.unmount()
    tokenStore.clearTokens()

    // Staff with MANAGE_APPOINTMENTS override ONLY (not BRANCH_MANAGER / OWNER)
    // cannot retrieve /business/.../services and does NOT see manual UUID entry
    const svcSpyRestricted = vi.spyOn(businessApi, 'listBranchServices')
    svcSpyRestricted.mockClear()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: sampleStaffAvailability.id,
          branchId: branchOne.id,
          branchName: branchOne.name,
          branchCity: branchOne.city,
          branchIsActive: true,
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          businessRole: 'operator',
          roles: ['QUEUE_OPERATOR'],
          effectivePermissions: ['MANAGE_APPOINTMENTS'],
        },
      ],
    })

    renderSettingsApp(staffUser, '/settings')
    await user.click(
      await screen.findByRole('tab', { name: /Staff availability/i }),
    )

    expect(
      await screen.findByText(
        /requires Business Owner or Branch Manager access to list branch services/i,
      ),
    ).toBeInTheDocument()
    expect(svcSpyRestricted).not.toHaveBeenCalled()
    expect(
      screen.queryByLabelText(/Branch service UUID/i),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText(/Assign branch service/i),
    ).not.toBeInTheDocument()
  }, 15_000)
})
