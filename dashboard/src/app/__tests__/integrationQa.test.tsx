import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AxiosAdapter } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { adminApi } from '@/features/admin/api/adminApi'
import { appointmentsApi } from '@/features/appointments/api/appointmentsApi'
import { authApi } from '@/features/auth/api/authApi'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { queueApi } from '@/features/queue/api/queueApi'
import { settingsApi } from '@/features/settings/api/settingsApi'
import { staffApi } from '@/features/staff/api/staffApi'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import { createApiClients } from '@/lib/api/client'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AdminBusinessDetail } from '@/types/admin'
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
  id: 'u-qa-owner',
  fullName: 'Rohan Mehta',
  phone: '9876543210',
}

const branch1: ManagedBranch = {
  id: '11111111-1111-4111-8111-111111111111',
  businessId: 'biz-qa-1',
  name: 'North Branch',
  address: '10 MG Road',
  city: 'Bengaluru',
  latitude: 12.97,
  longitude: 77.59,
  phone: '9876500001',
  isActive: true,
  queueConfiguration: null,
  appointmentConfiguration: null,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
}

const branch2: ManagedBranch = {
  ...branch1,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'South Branch',
  address: '20 Ring Road',
}

const ownerBiz: OwnerBusiness = {
  id: 'biz-qa-1',
  name: 'Apex Diagnostics',
  description: 'Full diagnostics center',
  logo: null,
  operationalStatus: 'active',
  verificationStatus: 'APPROVED',
  isVerified: true,
  isPubliclyDiscoverable: true,
  submittedForReviewAt: '2026-04-01T00:00:00.000Z',
  reviewedAt: '2026-04-02T00:00:00.000Z',
  rejectionReason: null,
  suspensionReason: null,
  categories: [{ id: 'cat-1', name: 'Diagnostics', icon: 'medical' }],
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
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-02T00:00:00.000Z',
}

function renderWithSession(initialEntries: string[], user: AuthUser) {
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

describe('Dashboard Cross-Feature Integration & QA (Part 19)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    tokenStore.clearTokens()
  })

  it('prevents in-flight token refresh from restoring tokens after logout', async () => {
    tokenStore.setTokens({
      accessToken: 'expired-access',
      refreshToken: 'refresh-old',
    })

    const onSessionExpired = vi.fn()
    const { apiClient, refreshClient } = createApiClients({ onSessionExpired })

    let resolveRefresh!: (value: unknown) => void
    refreshClient.defaults.adapter = (config) =>
      new Promise((resolve) => {
        resolveRefresh = () =>
          resolve({
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              accessToken: 'stale-refreshed-access',
              refreshToken: 'stale-refreshed-refresh',
            },
          })
      })

    apiClient.defaults.adapter = (async (config) => {
      throw {
        isAxiosError: true,
        config,
        message: 'Unauthorized',
        response: {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config,
          data: { status: 'UNAUTHORIZED' },
        },
      }
    }) as AxiosAdapter

    const pendingRequest = apiClient.get('/auth/me')
    await waitFor(() => expect(resolveRefresh).toBeTypeOf('function'))

    // Simulate logout clearing tokens before /auth/refresh resolves
    tokenStore.clearTokens()
    resolveRefresh(undefined)

    await expect(pendingRequest).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
    })
    expect(tokenStore.getTokens()).toBeNull()
  })

  it('clears authenticated UI immediately on logout even while logout request is pending', async () => {
    const actor = userEvent.setup()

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
          branches: [
            { branchId: branch1.id, name: branch1.name, city: 'Bengaluru', isActive: true },
          ],
          effectivePermissions: ['MANAGE_SESSIONS'],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [ownerBiz],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    let resolveLogout!: (value: { status: 'SESSION_REVOKED' }) => void
    vi.spyOn(authApi, 'logout').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLogout = resolve
        }),
    )

    const { queryClient } = renderWithSession(['/dashboard'], ownerUser)
    expect(await screen.findByText(/welcome, rohan mehta/i)).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /sign out/i }))

    // Immediately redirects to /login and wipes query cache without waiting for remote revoke
    expect(await screen.findByText(/sign in to flowguard/i)).toBeInTheDocument()
    expect(tokenStore.getTokens()).toBeNull()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)

    resolveLogout({ status: 'SESSION_REVOKED' })
  })

  it('enforces real backend SUSPENDED verificationStatus (inactive operationalStatus) on Queue and Settings', async () => {
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...ownerUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [
        {
          businessId: ownerBiz.id,
          name: ownerBiz.name,
          operationalStatus: 'inactive',
          verificationStatus: 'SUSPENDED',
          isVerified: false,
          isPubliclyDiscoverable: false,
          branches: [
            { branchId: branch1.id, name: branch1.name, city: 'Bengaluru', isActive: true },
          ],
          effectivePermissions: [
            'MANAGE_SESSIONS',
            'MANAGE_LANES',
            'MANAGE_CAPACITY',
            'MANAGE_APPOINTMENTS',
          ],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [{ ...ownerBiz, operationalStatus: 'inactive', verificationStatus: 'SUSPENDED' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
      items: [branch1],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(queueApi, 'getBranchQueueConfiguration').mockResolvedValue({
      branchId: branch1.id,
      configuration: null,
      lanes: [],
      services: [],
      activeSession: null,
    })
    vi.spyOn(queueApi, 'getPublicBranchQueue').mockResolvedValue({
      branch: {
        id: branch1.id,
        name: branch1.name,
        businessName: ownerBiz.name,
        operatingModel: null,
      },
      configurationStatus: 'NOT_CONFIGURED',
      availability: 'NOT_CONFIGURED',
      session: null,
      lanes: [],
      services: [],
    })
    vi.spyOn(queueApi, 'listOperationalEntries').mockResolvedValue({
      lanes: [],
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })
    vi.spyOn(settingsApi, 'getAppointmentConfiguration').mockResolvedValue({
      branchId: branch1.id,
      configuration: null,
    })

    const queueRender = renderWithSession(['/queue'], ownerUser)
    expect(
      await screen.findByText(/this business is currently suspended/i),
    ).toBeInTheDocument()
    queueRender.unmount()

    renderWithSession(['/settings'], ownerUser)
    expect(
      await screen.findByText(/this business is suspended\. branch configuration changes are disabled/i),
    ).toBeInTheDocument()
  })

  it('prevents unauthorized branch-services fetch for QUEUE_OPERATOR with MANAGE_CAPACITY override and respects SERVICE_STAFF overrides', async () => {
    const queueOpUser: AuthUser = {
      id: 'u-qop',
      fullName: 'Queue Operator',
      phone: '9800001111',
    }

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...queueOpUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-qop',
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: branch1.id,
          branchName: branch1.name,
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'operator',
          roles: ['QUEUE_OPERATOR'],
          effectivePermissions: ['MANAGE_CAPACITY', 'CALL_TOKENS'],
        },
      ],
    })

    const branchServicesSpy = vi.spyOn(businessApi, 'listBranchServices')
    vi.spyOn(queueApi, 'getBranchQueueConfiguration').mockResolvedValue({
      branchId: branch1.id,
      configuration: null,
      lanes: [],
      services: [],
      activeSession: null,
    })
    vi.spyOn(queueApi, 'getPublicBranchQueue').mockResolvedValue({
      branch: {
        id: branch1.id,
        name: branch1.name,
        businessName: ownerBiz.name,
        operatingModel: null,
      },
      configurationStatus: 'NOT_CONFIGURED',
      availability: 'NOT_CONFIGURED',
      session: null,
      lanes: [],
      services: [],
    })
    vi.spyOn(queueApi, 'listOperationalEntries').mockResolvedValue({
      lanes: [],
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })

    const qopRender = renderWithSession(['/queue'], queueOpUser)
    expect(await screen.findByText(/queue operations/i)).toBeInTheDocument()
    expect(branchServicesSpy).not.toHaveBeenCalled()
    qopRender.unmount()

    const svcOverrideUser: AuthUser = {
      id: 'u-svc-ov',
      fullName: 'Service Staff Override',
      phone: '9800002222',
    }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...svcOverrideUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-svc-ov',
          businessId: ownerBiz.id,
          businessName: ownerBiz.name,
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: branch1.id,
          branchName: branch1.name,
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['EXECUTE_SERVICE', 'MANAGE_APPOINTMENTS'],
        },
      ],
    })
    vi.spyOn(appointmentsApi, 'listBranchAppointments').mockResolvedValue({
      branchId: branch1.id,
      timezone: 'Asia/Kolkata',
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })
    vi.spyOn(appointmentsApi, 'listAppointmentFilterStaff').mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNext: false },
    })

    const svcApptRender = renderWithSession(['/appointments'], svcOverrideUser)
    expect(
      await screen.findByRole('heading', { name: /^appointments$/i, level: 1 }),
    ).toBeInTheDocument()
    svcApptRender.unmount()

    renderWithSession(['/staff'], svcOverrideUser)
    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
  })

  it('synchronizes TopNav branch switching into StaffPage and invalidates cross-feature caches', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...ownerUser, status: 'active' },
      platformAdmin: { id: 'adm-dual', role: 'SUPER_ADMIN' },
      ownedBusinesses: [
        {
          businessId: ownerBiz.id,
          name: ownerBiz.name,
          operationalStatus: 'active',
          verificationStatus: 'APPROVED',
          isVerified: true,
          isPubliclyDiscoverable: true,
          branches: [
            { branchId: branch1.id, name: branch1.name, city: 'Bengaluru', isActive: true },
            { branchId: branch2.id, name: branch2.name, city: 'Bengaluru', isActive: true },
          ],
          effectivePermissions: ['MANAGE_SESSIONS', 'MANAGE_APPOINTMENTS'] as QueuePermission[],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [ownerBiz],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
      items: [branch1, branch2],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1, hasNext: false },
    })
    vi.spyOn(staffApi, 'listInvitations').mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })
    vi.spyOn(staffApi, 'listBranchStaff').mockImplementation(async (_bizId, brId) => ({
      items:
        brId === branch1.id
          ? [
              {
                id: 'st-north',
                branchStaffId: 'st-north',
                memberId: 'bm-1',
                branchId: branch1.id,
                businessId: ownerBiz.id,
                businessRole: 'staff',
                status: 'active',
                user: { id: 'u-n', fullName: 'North Staff Member', phone: '9911000001', status: 'active' },
                roles: ['QUEUE_OPERATOR'],
                permissionOverrides: [],
              },
            ]
          : [
              {
                id: 'st-south',
                branchStaffId: 'st-south',
                memberId: 'bm-2',
                branchId: branch2.id,
                businessId: ownerBiz.id,
                businessRole: 'staff',
                status: 'active',
                user: { id: 'u-s', fullName: 'South Staff Member', phone: '9911000002', status: 'active' },
                roles: ['SERVICE_STAFF'],
                permissionOverrides: [],
              },
            ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    }))
    vi.spyOn(staffApi, 'addBranchStaff').mockResolvedValue({
      id: 'st-new',
      branchStaffId: 'st-new',
      memberId: 'bm-new',
      branchId: branch2.id,
      businessId: ownerBiz.id,
      businessRole: 'staff',
      status: 'active',
      user: { id: 'u-new', fullName: 'New Staff', phone: '9911000003', status: 'active' },
      roles: ['SERVICE_STAFF'],
      permissionOverrides: [],
    })

    const { queryClient } = renderWithSession(['/staff'], ownerUser)
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    expect(
      (await screen.findAllByText('North Staff Member')).length,
    ).toBeGreaterThanOrEqual(1)

    await actor.selectOptions(
      screen.getByLabelText(/active branch/i),
      branch2.id,
    )

    expect(
      (await screen.findAllByText('South Staff Member')).length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('North Staff Member')).not.toBeInTheDocument()

    // Trigger Add Staff on South Branch and verify cross-feature invalidation
    await actor.click(screen.getByRole('button', { name: /add staff/i }))
    await actor.type(screen.getByLabelText(/registered user phone/i), '9911000003')
    await actor.click(screen.getByRole('button', { name: /add staff member/i }))

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: workspaceKeys.branchAppointmentStaff(branch2.id),
      })
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branch2.id),
      })
    })
  })

  it('invalidates workspace business detail and access-context when dual-role super-admin reinstates owned business', async () => {
    const actor = userEvent.setup()

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...ownerUser, status: 'active' },
      platformAdmin: { id: 'adm-dual', role: 'SUPER_ADMIN' },
      ownedBusinesses: [
        {
          businessId: '99999999-9999-4999-8999-999999999999',
          name: ownerBiz.name,
          operationalStatus: 'inactive',
          verificationStatus: 'SUSPENDED',
          isVerified: false,
          isPubliclyDiscoverable: false,
          branches: [],
          effectivePermissions: ['MANAGE_SESSIONS'],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [{ ...ownerBiz, id: '99999999-9999-4999-8999-999999999999' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const suspendedDetail: AdminBusinessDetail = {
      id: '99999999-9999-4999-8999-999999999999',
      name: ownerBiz.name,
      description: ownerBiz.description,
      logo: null,
      operationalStatus: 'inactive',
      verificationStatus: 'SUSPENDED',
      isVerified: false,
      isPubliclyDiscoverable: false,
      submittedForReviewAt: '2026-04-01T00:00:00.000Z',
      reviewedAt: '2026-04-02T00:00:00.000Z',
      reviewedByAdminId: 'adm-dual',
      rejectionReason: null,
      suspensionReason: 'Temporary hold',
      suspendedAt: '2026-04-03T00:00:00.000Z',
      suspendedByAdminId: 'adm-dual',
      reinstatedAt: null,
      reinstatedByAdminId: null,
      categories: [],
      owners: [{ userId: ownerUser.id, fullName: ownerUser.fullName, assignedAt: '2026-04-01T00:00:00.000Z' }],
      profileCompletion: { ...ownerBiz.profileCompletion, missingRequirements: [] },
      counts: ownerBiz.counts,
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-03T00:00:00.000Z',
      branches: [],
      services: [],
      submissionHistory: { ownerSubmissions: [], adminReviews: [] },
    }

    vi.spyOn(adminApi, 'getBusinessVerificationDetail').mockResolvedValue(suspendedDetail)
    vi.spyOn(adminApi, 'reinstateBusiness').mockResolvedValue({
      ...suspendedDetail,
      verificationStatus: 'APPROVED',
      operationalStatus: 'inactive',
      suspensionReason: null,
    })

    const { queryClient } = renderWithSession(
      ['/admin/verifications/99999999-9999-4999-8999-999999999999'],
      ownerUser,
    )
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    expect(await screen.findByText('Verification: SUSPENDED')).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /reinstate business/i }))
    await actor.click(
      await screen.findByRole('button', { name: /confirm reinstatement/i }),
    )

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: workspaceKeys.businessDetail('99999999-9999-4999-8999-999999999999'),
      })
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: workspaceKeys.businessVerification('99999999-9999-4999-8999-999999999999'),
      })
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['workspace', 'access-context'],
      })
    })
  })
})
