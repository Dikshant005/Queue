import { useEffect, useRef } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AxiosAdapter } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { adminApi } from '@/features/admin/api/adminApi'
import { authApi } from '@/features/auth/api/authApi'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { adminKeys, workspaceKeys } from '@/features/workspace/api/queryKeys'
import { apiClient } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type {
  AdminBusinessDetail,
  AdminBusinessSummary,
  PlatformAdminAuditEventItem,
} from '@/types/admin'
import type { AuthUser, QueuePermission } from '@/types/auth'
import type { OwnerBusiness, UserAccessContext } from '@/types/business'

const BIZ_PENDING_ID = '11111111-1111-4111-8111-111111111111'
const BIZ_APPROVED_ID = '22222222-2222-4222-8222-222222222222'
const BIZ_SUSPENDED_ID = '33333333-3333-4333-8333-333333333333'
const BIZ_INCOMPLETE_ID = '44444444-4444-4444-8444-444444444444'
const CATEGORY_DENTAL_ID = '55555555-5555-4555-8555-555555555555'
const ADMIN_ID = '66666666-6666-4666-8666-666666666666'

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

const superAdminUser: AuthUser = {
  id: 'u-super-admin',
  fullName: 'Ananya Verma',
  phone: '9800000001',
}

const ownerUser: AuthUser = {
  id: 'u-owner',
  fullName: 'Rohan Mehta',
  phone: '9876543210',
}

const staffUser: AuthUser = {
  id: 'u-staff',
  fullName: 'Kavya Nair',
  phone: '9123456789',
}

const ownerBusiness: OwnerBusiness = {
  id: '77777777-7777-4777-8777-777777777777',
  name: 'Owner Local Clinic',
  description: 'Local branch clinic',
  logo: null,
  operationalStatus: 'active',
  verificationStatus: 'APPROVED',
  isVerified: true,
  isPubliclyDiscoverable: true,
  submittedForReviewAt: '2026-04-01T10:00:00.000Z',
  reviewedAt: '2026-04-02T10:00:00.000Z',
  rejectionReason: null,
  suspensionReason: null,
  categories: [{ id: CATEGORY_DENTAL_ID, name: 'Dental', icon: 'medical' }],
  profileCompletion: {
    hasName: true,
    hasDescription: true,
    hasCategories: true,
    hasActiveBranch: true,
    hasCatalogServices: true,
    hasAssignedBranchService: true,
    isComplete: true,
  },
  counts: { branches: 1, activeBranches: 1, services: 2 },
  createdAt: '2026-04-01T09:00:00.000Z',
  updatedAt: '2026-04-02T10:00:00.000Z',
}

function makeAccessContext(options: {
  user: AuthUser
  isSuperAdmin?: boolean
  withOwnedBusiness?: boolean
  withStaffRole?: boolean
}): UserAccessContext {
  const allPerms: QueuePermission[] = [
    'MANAGE_SESSIONS',
    'MANAGE_APPOINTMENTS',
    'CALL_TOKENS',
  ]
  return {
    user: { ...options.user, status: 'active' },
    platformAdmin: options.isSuperAdmin
      ? { id: ADMIN_ID, role: 'SUPER_ADMIN' }
      : null,
    ownedBusinesses: options.withOwnedBusiness
      ? [
          {
            businessId: ownerBusiness.id,
            name: ownerBusiness.name,
            operationalStatus: 'active',
            verificationStatus: 'APPROVED',
            isVerified: true,
            isPubliclyDiscoverable: true,
            branches: [
              {
                branchId: '88888888-8888-4888-8888-888888888888',
                name: 'Main Branch',
                city: 'Bengaluru',
                isActive: true,
              },
            ],
            effectivePermissions: allPerms,
          },
        ]
      : [],
    staffMemberships: options.withStaffRole
      ? [
          {
            branchStaffId: 'bs-1',
            businessId: ownerBusiness.id,
            businessName: ownerBusiness.name,
            businessOperationalStatus: 'active',
            businessVerificationStatus: 'APPROVED',
            branchId: '88888888-8888-4888-8888-888888888888',
            branchName: 'Main Branch',
            branchCity: 'Bengaluru',
            branchIsActive: true,
            businessRole: 'manager',
            roles: ['BRANCH_MANAGER'],
            effectivePermissions: ['MANAGE_SESSIONS', 'CALL_TOKENS'],
          },
        ]
      : [],
  }
}

function makeSummary(
  overrides: Partial<AdminBusinessSummary> = {},
): AdminBusinessSummary {
  return {
    id: BIZ_PENDING_ID,
    name: 'Sunrise Dental Care',
    description: 'Comprehensive dental care clinic',
    logo: null,
    operationalStatus: 'inactive',
    verificationStatus: 'PENDING_REVIEW',
    isVerified: false,
    isPubliclyDiscoverable: false,
    submittedForReviewAt: '2026-04-10T09:30:00.000Z',
    reviewedAt: null,
    reviewedByAdminId: null,
    rejectionReason: null,
    suspensionReason: null,
    suspendedAt: null,
    suspendedByAdminId: null,
    reinstatedAt: null,
    reinstatedByAdminId: null,
    categories: [{ id: CATEGORY_DENTAL_ID, name: 'Dental', icon: 'medical' }],
    owners: [
      {
        userId: 'u-biz-owner-1',
        fullName: 'Dr. Meera Kapoor',
        assignedAt: '2026-04-09T11:00:00.000Z',
      },
    ],
    profileCompletion: {
      hasName: true,
      hasDescription: true,
      hasCategories: true,
      hasActiveBranch: true,
      hasCatalogServices: true,
      hasAssignedBranchService: true,
      isComplete: true,
      missingRequirements: [],
    },
    counts: { branches: 1, activeBranches: 1, services: 2 },
    createdAt: '2026-04-09T11:00:00.000Z',
    updatedAt: '2026-04-10T09:30:00.000Z',
    ...overrides,
  }
}

function makeDetail(
  overrides: Partial<AdminBusinessDetail> = {},
): AdminBusinessDetail {
  return {
    ...makeSummary(overrides),
    branches: [
      {
        id: 'br-1',
        name: 'Koramangala Clinic',
        address: '42 80 Feet Rd',
        city: 'Bengaluru',
        latitude: 12.9352,
        longitude: 77.6245,
        isActive: true,
        queueConfigured: true,
        appointmentsConfigured: true,
        assignedServicesCount: 2,
      },
    ],
    services: [
      {
        id: 'svc-1',
        serviceId: 'svc-1',
        name: 'Dental Consultation',
        description: '30-minute general dental exam',
        branchAssignments: [
          {
            branchServiceId: 'brs-1',
            branchId: 'br-1',
            price: 500,
            durationMinutes: 30,
            queueEnabled: true,
            appointmentEnabled: true,
            isActive: true,
          },
        ],
      },
    ],
    submissionHistory: {
      ownerSubmissions: [
        {
          id: 'sub-ev-1',
          action: 'VERIFICATION_SUBMITTED',
          actorUserId: 'u-biz-owner-1',
          previousState: { verificationStatus: 'DRAFT' },
          newState: { verificationStatus: 'PENDING_REVIEW' },
          createdAt: '2026-04-10T09:30:00.000Z',
        },
      ],
      adminReviews: [],
    },
    ...overrides,
  }
}

function makeAuditEvent(
  overrides: Partial<PlatformAdminAuditEventItem> = {},
): PlatformAdminAuditEventItem {
  return {
    id: 'aud-1',
    actorAdminId: ADMIN_ID,
    actorUserId: superAdminUser.id,
    targetUserId: null,
    businessId: BIZ_APPROVED_ID,
    action: 'VERIFICATION_APPROVED',
    previousVerificationStatus: 'PENDING_REVIEW',
    newVerificationStatus: 'APPROVED',
    previousOperationalStatus: 'inactive',
    newOperationalStatus: 'inactive',
    reason: 'All clinic documents verified',
    correlationId: 'corr-audit-1',
    metadata: { activateBusiness: false },
    createdAt: '2026-04-11T12:00:00.000Z',
    ...overrides,
  }
}

function renderRoutes(initialEntries: string[], user: AuthUser) {
  const queryClient = createAppQueryClient()
  const rendered = render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppProviders client={queryClient}>
        <SessionSeeder user={user} />
        <AppRoutes />
      </AppProviders>
    </MemoryRouter>,
  )
  return { ...rendered, queryClient }
}

describe('Super-admin Dashboard (Part 18)', () => {
  const originalAdapter = apiClient.defaults.adapter

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter
    vi.restoreAllMocks()
    tokenStore.clearTokens()
  })

  it('verifies actual HTTP contracts and ApiError extraction in adminApi', async () => {
    const requests: Array<{ method?: string; url?: string; params?: unknown; data?: unknown }> = []
    apiClient.defaults.adapter = (async (config) => {
      requests.push({
        method: config.method,
        url: config.url,
        params: config.params,
        data: config.data ? JSON.parse(String(config.data)) : undefined,
      })

      if (config.url?.includes('/verification/approve')) {
        throw {
          isAxiosError: true,
          config,
          message: 'Conflict',
          response: {
            status: 409,
            statusText: 'Conflict',
            headers: {},
            config,
            data: {
              status: 'BUSINESS_PROFILE_INCOMPLETE',
              missingRequirements: ['ACTIVE_BRANCH', 'CATALOG_SERVICE'],
            },
          },
        }
      }

      if (config.url?.includes('/verification/reject')) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: makeSummary({ verificationStatus: 'REJECTED' }) },
        }
      }

      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          data: {
            items: [makeSummary()],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
          },
        },
      }
    }) as AxiosAdapter

    await adminApi.listVerificationQueue({
      status: 'PENDING_REVIEW',
      categoryId: CATEGORY_DENTAL_ID,
      page: 2,
      limit: 10,
    })

    expect(requests[0]).toMatchObject({
      method: 'get',
      url: '/admin/businesses/verifications',
      params: {
        status: 'PENDING_REVIEW',
        categoryId: CATEGORY_DENTAL_ID,
        page: 2,
        limit: 10,
      },
    })

    await expect(
      adminApi.approveBusinessVerification(BIZ_INCOMPLETE_ID, {}),
    ).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 409,
      code: 'BUSINESS_PROFILE_INCOMPLETE',
      missingRequirements: ['ACTIVE_BRANCH', 'CATALOG_SERVICE'],
    })

    expect(requests[1].data).toEqual({ activateBusiness: false })

    await adminApi.rejectBusinessVerification(BIZ_PENDING_ID, {
      reason: '  Add hours  ',
    })
    expect(requests[2]).toMatchObject({
      method: 'post',
      url: `/admin/businesses/${BIZ_PENDING_ID}/verification/reject`,
      data: { reason: 'Add hours' },
    })
  })

  it('blocks owner and staff from direct super-admin URLs and handles failed access-context safely', async () => {
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: ownerUser, isSuperAdmin: false, withOwnedBusiness: true }),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [ownerBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const adminListSpy = vi.spyOn(adminApi, 'listVerificationQueue')

    const ownerAttempt = renderRoutes(['/admin/verifications'], ownerUser)
    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    expect(adminListSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: /verification queue/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /admin audit logs/i })).not.toBeInTheDocument()
    ownerAttempt.unmount()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: staffUser, isSuperAdmin: false, withStaffRole: true }),
    )
    const staffAttempt = renderRoutes(['/admin/audit-logs'], staffUser)
    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    staffAttempt.unmount()

    vi.spyOn(accessContextApi, 'getAccessContext').mockRejectedValue(
      new ApiError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Access context unavailable right now.',
      }),
    )

    renderRoutes(['/admin/verifications'], superAdminUser)
    expect(
      await screen.findByRole('alert', {}, { timeout: 3000 }),
    ).toHaveTextContent(/access context unavailable right now/i)
    expect(
      screen.queryByRole('heading', { name: /business verification queue/i }),
    ).not.toBeInTheDocument()
  })

  it('renders super-admin overview, queue filters, pagination, empty, and error states cleanly', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: superAdminUser, isSuperAdmin: true }),
    )
    vi.spyOn(businessApi, 'listActiveCategories').mockResolvedValue([
      { id: CATEGORY_DENTAL_ID, name: 'Dental', icon: 'medical' },
    ])

    const queueSpy = vi
      .spyOn(adminApi, 'listVerificationQueue')
      .mockImplementation(async (params) => {
        if (params?.status === 'APPROVED') {
          return {
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
          }
        }
        if ((params?.page ?? 1) === 2) {
          return {
            items: [
              makeSummary({
                id: BIZ_INCOMPLETE_ID,
                name: 'Page Two Wellness',
                profileCompletion: {
                  hasName: true,
                  hasDescription: false,
                  hasCategories: true,
                  hasActiveBranch: false,
                  hasCatalogServices: false,
                  hasAssignedBranchService: false,
                  isComplete: false,
                  missingRequirements: ['ACTIVE_BRANCH', 'CATALOG_SERVICE'],
                },
              }),
            ],
            pagination: { page: 2, limit: 20, total: 21, totalPages: 2, hasNext: false },
          }
        }
        return {
          items: [makeSummary()],
          pagination: { page: 1, limit: 20, total: 21, totalPages: 2, hasNext: true },
        }
      })

    vi.spyOn(adminApi, 'listAuditEvents').mockResolvedValue({
      items: [makeAuditEvent()],
      pagination: { page: 1, limit: 5, total: 1, totalPages: 1, hasNext: false },
    })

    renderRoutes(['/admin'], superAdminUser)

    expect(
      await screen.findByText(/21 businesses currently in pending_review/i),
    ).toBeInTheDocument()
    expect(screen.getByText('Sunrise Dental Care')).toBeInTheDocument()
    expect(screen.getByText('VERIFICATION_APPROVED')).toBeInTheDocument()

    await actor.click(screen.getByRole('link', { name: /^verification queue$/i }))

    expect(
      await screen.findByRole('heading', { name: /business verification queue/i }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dr. Meera Kapoor')).toBeInTheDocument()
    expect(screen.getByText(/page 1 of 2 · 21 businesses/i)).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /next/i }))
    expect(await screen.findByText('Page Two Wellness')).toBeInTheDocument()
    expect(screen.getByText(/incomplete \(2 missing\)/i)).toBeInTheDocument()

    await actor.selectOptions(
      screen.getByLabelText(/verification status/i),
      'APPROVED',
    )
    expect(
      await screen.findByText(/no businesses match this filter/i),
    ).toBeInTheDocument()

    await actor.selectOptions(
      screen.getByLabelText(/category/i),
      CATEGORY_DENTAL_ID,
    )
    expect(queueSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: 'APPROVED',
        categoryId: CATEGORY_DENTAL_ID,
        page: 1,
      }),
    )

    await actor.type(screen.getByLabelText(/submitted from/i), '2026-04-12')
    await actor.type(screen.getByLabelText(/submitted to/i), '2026-04-10')
    expect(
      await screen.findByText(/submitted from date must be on or before/i),
    ).toBeInTheDocument()
  })

  it('handles verification approve (no silent activation), reject validation, in-flight lock, and 409 conflicts', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: superAdminUser, isSuperAdmin: true }),
    )

    let currentDetail = makeDetail({
      id: BIZ_PENDING_ID,
      verificationStatus: 'PENDING_REVIEW',
      operationalStatus: 'inactive',
    })

    const detailSpy = vi
      .spyOn(adminApi, 'getBusinessVerificationDetail')
      .mockImplementation(async () => currentDetail)

    let resolveApprove: ((value: AdminBusinessSummary) => void) | null = null
    const approveSpy = vi
      .spyOn(adminApi, 'approveBusinessVerification')
      .mockImplementation(
        () =>
          new Promise<AdminBusinessSummary>((resolve) => {
            resolveApprove = resolve
          }),
      )

    const rejectSpy = vi
      .spyOn(adminApi, 'rejectBusinessVerification')
      .mockRejectedValue(
        new ApiError({
          statusCode: 409,
          code: 'INVALID_VERIFICATION_TRANSITION',
          currentStatus: 'APPROVED',
          message: 'Invalid transition',
        }),
      )

    renderRoutes([`/admin/verifications/${BIZ_PENDING_ID}`], superAdminUser)

    expect(await screen.findByText('Sunrise Dental Care')).toBeInTheDocument()
    expect(screen.getByText('Verification: PENDING_REVIEW')).toBeInTheDocument()
    expect(screen.getAllByText('Operational: inactive').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Koramangala Clinic').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Dental Consultation')).toBeInTheDocument()

    const activateCheckbox = screen.getByRole('checkbox', {
      name: /activate business immediately upon approval/i,
    })
    expect(activateCheckbox).not.toBeChecked()

    await actor.click(screen.getByRole('button', { name: /reject verification/i }))
    expect(
      await screen.findByText(/meaningful rejection reason/i),
    ).toBeInTheDocument()
    expect(rejectSpy).not.toHaveBeenCalled()

    await actor.type(
      screen.getByLabelText(/approval note/i),
      'Verified registration records',
    )
    await actor.click(
      screen.getByRole('button', { name: /approve verification/i }),
    )

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/operational status will remain unchanged/i)

    const confirmBtn = within(dialog).getByRole('button', {
      name: /confirm approval/i,
    })
    await actor.click(confirmBtn)
    await actor.click(confirmBtn)

    await waitFor(() => expect(approveSpy).toHaveBeenCalledTimes(1))
    expect(approveSpy).toHaveBeenCalledWith(BIZ_PENDING_ID, {
      note: 'Verified registration records',
      activateBusiness: false,
    })
    expect(confirmBtn).toBeDisabled()

    currentDetail = makeDetail({
      id: BIZ_PENDING_ID,
      verificationStatus: 'APPROVED',
      operationalStatus: 'inactive',
      isVerified: true,
    })
    resolveApprove!(currentDetail)

    expect(
      await screen.findByText('Verification: APPROVED'),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Operational: inactive').length).toBeGreaterThanOrEqual(1)
    expect(detailSpy.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('handles business suspension conflicts, reinstatement without auto-activation, and query invalidation', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: superAdminUser, isSuperAdmin: true }),
    )

    let currentDetail = makeDetail({
      id: BIZ_APPROVED_ID,
      name: 'Live Diagnostics',
      verificationStatus: 'APPROVED',
      operationalStatus: 'active',
      isVerified: true,
      isPubliclyDiscoverable: true,
    })

    vi.spyOn(adminApi, 'getBusinessVerificationDetail').mockImplementation(
      async () => currentDetail,
    )

    const suspendSpy = vi
      .spyOn(adminApi, 'suspendBusiness')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'BUSINESS_HAS_ACTIVE_QUEUE_SESSION',
          message: 'Active queue session exists',
        }),
      )
      .mockImplementationOnce(async () => {
        currentDetail = makeDetail({
          id: BIZ_APPROVED_ID,
          name: 'Live Diagnostics',
          verificationStatus: 'SUSPENDED',
          operationalStatus: 'inactive',
          isVerified: false,
          isPubliclyDiscoverable: false,
          suspensionReason: 'Safety compliance hold',
        })
        return currentDetail
      })

    const reinstateSpy = vi
      .spyOn(adminApi, 'reinstateBusiness')
      .mockImplementationOnce(async () => {
        currentDetail = makeDetail({
          id: BIZ_APPROVED_ID,
          name: 'Live Diagnostics',
          verificationStatus: 'APPROVED',
          operationalStatus: 'inactive',
          isVerified: true,
          isPubliclyDiscoverable: false,
          suspensionReason: null,
        })
        return currentDetail
      })

    const { queryClient } = renderRoutes(
      [`/admin/verifications/${BIZ_APPROVED_ID}`],
      superAdminUser,
    )
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    expect(await screen.findByText('Live Diagnostics')).toBeInTheDocument()

    await actor.type(
      screen.getByLabelText(/suspension reason/i),
      'Safety compliance hold',
    )
    await actor.click(screen.getByRole('button', { name: /suspend business/i }))

    let dialog = await screen.findByRole('dialog')
    await actor.click(
      within(dialog).getByRole('button', { name: /confirm suspension/i }),
    )

    expect(
      await within(dialog).findByText(/open queue session/i),
    ).toBeInTheDocument()

    await actor.click(
      within(dialog).getByRole('button', { name: /confirm suspension/i }),
    )

    await waitFor(() => expect(suspendSpy).toHaveBeenCalledTimes(2))
    expect(suspendSpy).toHaveBeenLastCalledWith(BIZ_APPROVED_ID, {
      reason: 'Safety compliance hold',
    })
    expect(
      await screen.findByText('Verification: SUSPENDED'),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Operational: inactive').length).toBeGreaterThanOrEqual(1)
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: adminKeys.verificationQueueAll,
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: adminKeys.businessDetail(BIZ_APPROVED_ID),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: adminKeys.auditEventsAll,
    })

    await actor.type(
      screen.getByLabelText(/reinstatement note/i),
      'Compliance verified',
    )
    await actor.click(
      screen.getByRole('button', { name: /reinstate business/i }),
    )

    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/operational status remains inactive/i)
    await actor.click(
      within(dialog).getByRole('button', { name: /confirm reinstatement/i }),
    )

    await waitFor(() =>
      expect(reinstateSpy).toHaveBeenCalledWith(BIZ_APPROVED_ID, {
        note: 'Compliance verified',
      }),
    )
    expect(
      await screen.findByText('Verification: APPROVED'),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Operational: inactive').length).toBeGreaterThanOrEqual(1)
  })

  it('renders read-only audit logs with filters, pagination, and redacted metadata', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({ user: superAdminUser, isSuperAdmin: true }),
    )

    const auditSpy = vi
      .spyOn(adminApi, 'listAuditEvents')
      .mockImplementation(async (params) => {
        if ((params?.page ?? 1) === 2) {
          return {
            items: [
              makeAuditEvent({
                id: 'aud-2',
                action: 'BUSINESS_SUSPENDED',
                previousVerificationStatus: 'APPROVED',
                newVerificationStatus: 'SUSPENDED',
                previousOperationalStatus: 'active',
                newOperationalStatus: 'inactive',
                reason: 'Page 2 suspension audit',
                metadata: null,
              }),
            ],
            pagination: { page: 2, limit: 20, total: 21, totalPages: 2, hasNext: false },
          }
        }
        return {
          items: [
            makeAuditEvent({
              metadata: {
                activateBusiness: false,
                secretToken: 'should-never-display',
              },
            }),
          ],
          pagination: { page: 1, limit: 20, total: 21, totalPages: 2, hasNext: true },
        }
      })

    renderRoutes(['/admin/audit-logs'], superAdminUser)

    expect(
      await screen.findByText(/strictly read-only and immutable/i),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('All clinic documents verified'),
    ).toBeInTheDocument()
    expect(screen.getByText(/activateBusiness: false/i)).toBeInTheDocument()
    expect(screen.queryByText(/should-never-display/i)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /delete/i }),
    ).not.toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /next/i }))
    expect(
      await screen.findByText('Page 2 suspension audit'),
    ).toBeInTheDocument()

    await actor.selectOptions(
      screen.getByLabelText(/^action$/i),
      'BUSINESS_SUSPENDED',
    )
    expect(auditSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'BUSINESS_SUSPENDED',
        page: 1,
      }),
    )

    await actor.type(screen.getByLabelText(/business id/i), 'not-a-uuid')
    expect(
      await screen.findByText(/enter a valid business uuid/i),
    ).toBeInTheDocument()

    await actor.clear(screen.getByLabelText(/business id/i))
    await actor.type(screen.getByLabelText(/business id/i), BIZ_SUSPENDED_ID)
    await waitFor(() =>
      expect(auditSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          businessId: BIZ_SUSPENDED_ID,
          action: 'BUSINESS_SUSPENDED',
          page: 1,
        }),
      ),
    )
  })

  it('keeps business workspace queries isolated from super-admin queries and clears admin cache on logout', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeAccessContext({
        user: superAdminUser,
        isSuperAdmin: true,
        withOwnedBusiness: true,
      }),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [ownerBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(adminApi, 'listVerificationQueue').mockResolvedValue({
      items: [makeSummary()],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(adminApi, 'listAuditEvents').mockResolvedValue({
      items: [makeAuditEvent()],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(authApi, 'logout').mockResolvedValue({ status: 'SESSION_REVOKED' })

    const { queryClient } = renderRoutes(['/businesses'], superAdminUser)

    expect(await screen.findByText('Owner Local Clinic')).toBeInTheDocument()
    expect(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: adminKeys.all }),
    ).toHaveLength(0)

    await actor.click(screen.getByRole('link', { name: /^verification queue$/i }))
    expect(await screen.findByText('Sunrise Dental Care')).toBeInTheDocument()

    expect(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: workspaceKeys.all }).length,
    ).toBeGreaterThan(0)
    expect(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: adminKeys.all }).length,
    ).toBeGreaterThan(0)

    await actor.click(screen.getByRole('button', { name: /sign out/i }))

    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})
