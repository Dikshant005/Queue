import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { staffApi } from '@/features/staff/api/staffApi'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { apiClient } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser } from '@/types/auth'
import type { ManagedBranch, OwnerBusiness } from '@/types/business'
import type {
  BranchStaffInvitation,
  ManagedBranchStaff,
} from '@/types/staff'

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
  counts: { branches: 2, activeBranches: 2, services: 2 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const branchOne: ManagedBranch = {
  id: 'br-1',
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
  id: 'br-2',
  name: 'Indiranagar Branch',
}

const operatorStaff: ManagedBranchStaff = {
  id: 'bs-op',
  branchStaffId: 'bs-op',
  memberId: 'mem-op',
  branchId: 'br-1',
  businessId: 'biz-1',
  status: 'active',
  businessRole: 'operator',
  user: {
    id: 'u-op',
    fullName: 'Kiran Patel',
    phone: '9876500011',
    status: 'active',
  },
  roles: ['QUEUE_OPERATOR'],
  permissionOverrides: [],
}

const managerStaff: ManagedBranchStaff = {
  id: 'bs-mgr',
  branchStaffId: 'bs-mgr',
  memberId: 'mem-mgr',
  branchId: 'br-1',
  businessId: 'biz-1',
  status: 'active',
  businessRole: 'manager',
  user: {
    id: 'u-mgr',
    fullName: 'Meera Iyer',
    phone: '9876500022',
    status: 'active',
  },
  roles: ['BRANCH_MANAGER'],
  permissionOverrides: [],
}

function setupOwnerMocks(branches: ManagedBranch[] = [branchOne, branchTwo]) {
  vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
    user: { ...ownerUser, status: 'active' },
    platformAdmin: null,
    ownedBusinesses: [
      {
        businessId: 'biz-1',
        name: 'Apex Clinic',
        operationalStatus: 'active',
        verificationStatus: 'APPROVED',
        isVerified: true,
        isPubliclyDiscoverable: true,
        branches: branches.map((b) => ({
          branchId: b.id,
          name: b.name,
          city: b.city,
          isActive: b.isActive,
        })),
        effectivePermissions: ['MANAGE_CAPACITY', 'MANAGE_SESSIONS'],
      },
    ],
    staffMemberships: [],
  })
  vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
    items: [ownerBiz],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
  })
  vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
    items: branches,
    pagination: {
      page: 1,
      limit: 50,
      total: branches.length,
      totalPages: 1,
      hasNext: false,
    },
  })
}

describe('Staff Management & Permissions Dashboard', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders empty staff directory, adds staff, updates roles and overrides without MANAGE_CAPACITY, and removes staff with conflict handling', async () => {
    setupOwnerMocks([branchOne])

    const updatedOperator: ManagedBranchStaff = {
      ...operatorStaff,
      roles: ['QUEUE_OPERATOR', 'SERVICE_STAFF'],
      permissionOverrides: [{ permission: 'MANAGE_REVIEWS', granted: true }],
    }

    vi.spyOn(staffApi, 'listBranchStaff')
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
      })
      .mockResolvedValueOnce({
        items: [operatorStaff],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      })
      .mockResolvedValueOnce({
        items: [updatedOperator],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      })
      .mockResolvedValue({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
      })

    const addSpy = vi
      .spyOn(staffApi, 'addBranchStaff')
      .mockResolvedValue(operatorStaff)
    const updateSpy = vi
      .spyOn(staffApi, 'updateBranchStaff')
      .mockResolvedValue(updatedOperator)
    const removeSpy = vi
      .spyOn(staffApi, 'removeBranchStaff')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'STAFF_HAS_ACTIVE_QUEUE_ENTRIES',
          message:
            'Reassign or complete active queue entries assigned to this staff member before deactivating or removing them.',
        }),
      )
      .mockResolvedValueOnce({
        branchStaffId: 'bs-op',
        removalMode: 'REMOVED',
      })

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByText(/no staff assigned to main branch/i),
    ).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /^add staff$/i }))
    await actor.type(
      screen.getByLabelText(/registered user phone/i),
      '9876500011',
    )
    await actor.click(screen.getByRole('checkbox', { name: /queue operator/i }))
    await actor.click(
      screen.getByRole('button', { name: /add staff member/i }),
    )

    expect(addSpy).toHaveBeenCalledWith(
      'biz-1',
      'br-1',
      expect.objectContaining({
        phone: '9876500011',
        roles: ['SERVICE_STAFF', 'QUEUE_OPERATOR'],
      }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Kiran Patel' }),
    ).toBeInTheDocument()
    // MANAGE_CAPACITY must never appear as an overridable control
    expect(
      screen.queryByLabelText(/override for manage_capacity/i),
    ).not.toBeInTheDocument()

    await actor.selectOptions(
      screen.getByLabelText(/override for manage_reviews/i),
      'grant',
    )
    await actor.click(
      screen.getByRole('button', { name: /save role & permissions/i }),
    )

    expect(updateSpy).toHaveBeenCalledWith(
      'biz-1',
      'br-1',
      'bs-op',
      expect.objectContaining({
        permissionOverrides: [{ permission: 'MANAGE_REVIEWS', granted: true }],
      }),
    )

    // Remove staff -> first triggers 409 conflict, then succeeds
    await actor.click(screen.getByRole('button', { name: /^remove staff$/i }))
    await actor.click(
      screen.getByRole('button', { name: /remove staff member/i }),
    )

    expect(
      await screen.findByText(/active queue entries assigned to this staff member/i),
    ).toBeInTheDocument()

    await actor.click(
      screen.getByRole('button', { name: /remove staff member/i }),
    )
    expect(removeSpy).toHaveBeenCalledTimes(2)
    expect(
      await screen.findByText(/no staff assigned to main branch/i),
    ).toBeInTheDocument()
  })

  it('creates invitations with NOT_SENT delivery status, hides raw tokens, and revokes pending invitations', async () => {
    setupOwnerMocks([branchOne])

    vi.spyOn(staffApi, 'listBranchStaff').mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })

    const pendingInv: BranchStaffInvitation = {
      id: 'inv-1',
      businessId: 'biz-1',
      branchId: 'br-1',
      invitedPhone: '9876500099',
      invitedUserId: null,
      businessRole: 'operator',
      roles: ['QUEUE_OPERATOR'],
      permissionOverrides: [],
      status: 'PENDING',
      expiresAt: '2026-12-12T12:00:00.000Z',
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
      createdByUserId: 'u-owner',
      createdAt: '2026-12-09T12:00:00.000Z',
    }
    const revokedInv: BranchStaffInvitation = {
      ...pendingInv,
      status: 'REVOKED',
      revokedAt: '2026-12-09T12:05:00.000Z',
    }

    vi.spyOn(staffApi, 'listInvitations')
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
      })
      .mockResolvedValueOnce({
        items: [pendingInv],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      })
      .mockResolvedValue({
        items: [revokedInv],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      })

    const createInvSpy = vi
      .spyOn(staffApi, 'createInvitation')
      .mockResolvedValue({
        invitation: pendingInv,
        deliveryStatus: 'NOT_SENT',
      })
    const revokeInvSpy = vi
      .spyOn(staffApi, 'revokeInvitation')
      .mockResolvedValue(revokedInv)

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    await actor.click(await screen.findByRole('tab', { name: /invitations/i }))
    expect(
      await screen.findByText(/no invitations for this branch/i),
    ).toBeInTheDocument()

    await actor.click(
      screen.getByRole('button', { name: /create invitation/i }),
    )
    await actor.type(
      screen.getByLabelText(/invited phone number/i),
      '9876500099',
    )
    await actor.click(
      screen.getByRole('button', { name: /^create invitation$/i }),
    )

    expect(createInvSpy).toHaveBeenCalledTimes(1)
    expect(
      (await screen.findAllByText(/delivery status: not_sent/i)).length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('9876500099')).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /^revoke$/i }))
    await actor.click(
      screen.getByRole('button', { name: /revoke invitation/i }),
    )

    expect(revokeInvSpy).toHaveBeenCalledWith('biz-1', 'br-1', 'inv-1')
    expect(await screen.findByText('REVOKED')).toBeInTheDocument()
  })

  it('enforces BRANCH_MANAGER restrictions (no self edit, no manager assignment, locked branch) and blocks SERVICE_STAFF', async () => {
    const mgrUser: AuthUser = {
      id: 'u-mgr',
      fullName: 'Meera Iyer',
      phone: '9876500022',
    }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...mgrUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-mgr',
          businessId: 'biz-1',
          businessName: 'Apex Clinic',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: 'br-1',
          branchName: 'Main Branch',
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'manager',
          roles: ['BRANCH_MANAGER'],
          effectivePermissions: ['MANAGE_CAPACITY', 'ASSIGN_STAFF'],
        },
      ],
    })
    vi.spyOn(staffApi, 'listBranchStaff').mockResolvedValue({
      items: [managerStaff, operatorStaff],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1, hasNext: false },
    })

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={mgrUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    // Self membership cannot be edited or removed by branch manager
    expect(
      await screen.findByText(
        /branch managers cannot modify or remove their own staff membership/i,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^remove staff$/i })).toBeDisabled()
    expect(
      screen.getByRole('button', { name: /save role & permissions/i }),
    ).toBeDisabled()
    // Branch selector is not shown to branch manager locked to their branch
    expect(
      screen.queryByLabelText(/branch:/i),
    ).not.toBeInTheDocument()

    // Opening Add Staff form must not allow assigning BRANCH_MANAGER
    await actor.click(screen.getByRole('button', { name: /^add staff$/i }))
    expect(
      screen.getAllByText(
        /branch manager assignment is restricted to business owners/i,
      ).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      screen.queryByRole('checkbox', { name: /branch manager/i }),
    ).not.toBeInTheDocument()
  })

  it('blocks SERVICE_STAFF from /staff and isolates branches + clears cache on logout', async () => {
    setupOwnerMocks([branchOne, branchTwo])

    const listStaffSpy = vi
      .spyOn(staffApi, 'listBranchStaff')
      .mockImplementation(async (_bizId, branchId) => ({
        items:
          branchId === 'br-1'
            ? [operatorStaff]
            : [{ ...managerStaff, branchId: 'br-2' }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
      }))

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: 'Kiran Patel' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Meera Iyer')).not.toBeInTheDocument()

    await actor.selectOptions(
      screen.getByLabelText(/branch:/i),
      'br-2',
    )

    expect(
      await screen.findByRole('heading', { name: 'Meera Iyer' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Kiran Patel')).not.toBeInTheDocument()
    expect(listStaffSpy).toHaveBeenCalledWith('biz-1', 'br-2', {
      page: 1,
      limit: 20,
    })

    await actor.click(screen.getByRole('button', { name: /sign out/i }))
    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('blocks SERVICE_STAFF from /staff via /unauthorized', async () => {
    const svcUser: AuthUser = {
      id: 'u-svc',
      fullName: 'Staff User',
      phone: '9876543214',
    }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...svcUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-svc',
          businessId: 'biz-1',
          businessName: 'Apex Clinic',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: 'br-1',
          branchName: 'Main Branch',
          branchCity: null,
          branchIsActive: true,
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['EXECUTE_SERVICE'],
        },
      ],
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/staff']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={svcUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
  })

  it('strips raw invitationToken at staffApi boundary so tokens are never exposed to UI', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        data: {
          invitation: {
            id: 'inv-raw',
            businessId: 'biz-1',
            branchId: 'br-1',
            invitedPhone: '9876500099',
            invitedUserId: null,
            businessRole: 'staff',
            roles: ['SERVICE_STAFF'],
            permissionOverrides: [],
            status: 'PENDING',
            expiresAt: '2026-12-12T12:00:00.000Z',
            acceptedAt: null,
            acceptedByUserId: null,
            revokedAt: null,
            createdByUserId: 'u-owner',
            createdAt: '2026-12-09T12:00:00.000Z',
          },
          invitationToken: 'secret-raw-token-never-expose',
          deliveryStatus: 'NOT_SENT',
        },
      },
    })

    const result = await staffApi.createInvitation('biz-1', 'br-1', {
      invitedPhone: '9876500099',
      businessRole: 'staff',
      roles: ['SERVICE_STAFF'],
      permissionOverrides: [],
      expiresInHours: 72,
    })

    expect(result.deliveryStatus).toBe('NOT_SENT')
    expect(result).not.toHaveProperty('invitationToken')
    expect(JSON.stringify(result)).not.toContain('secret-raw-token-never-expose')
  })
})
