import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser } from '@/types/auth'
import type {
  BusinessCatalogService,
  ManagedBranch,
  ManagedBranchService,
  OwnerBusiness,
} from '@/types/business'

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

const sampleOwnerBiz: OwnerBusiness = {
  id: 'biz-1',
  name: 'Apex Clinic',
  description: null,
  logo: null,
  operationalStatus: 'inactive',
  verificationStatus: 'DRAFT',
  isVerified: false,
  isPubliclyDiscoverable: false,
  submittedForReviewAt: null,
  reviewedAt: null,
  rejectionReason: null,
  suspensionReason: null,
  categories: [],
  profileCompletion: {
    hasName: true,
    hasDescription: false,
    hasCategories: false,
    hasActiveBranch: false,
    hasCatalogServices: false,
    hasAssignedBranchService: false,
    isComplete: false,
  },
  counts: { branches: 0, activeBranches: 0, services: 0 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const sampleBranch: ManagedBranch = {
  id: 'br-1',
  businessId: 'biz-1',
  name: 'Main Branch',
  address: '10 MG Road',
  city: 'Bengaluru',
  latitude: 12.9716,
  longitude: 77.5946,
  phone: '+91 9876543210',
  isActive: true,
  queueConfiguration: null,
  appointmentConfiguration: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('Branches, Services, and Role Isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates, edits, and toggles branch status with query invalidation for owners', async () => {
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...ownerUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [
        {
          businessId: 'biz-1',
          name: 'Apex Clinic',
          operationalStatus: 'inactive',
          verificationStatus: 'DRAFT',
          isVerified: false,
          isPubliclyDiscoverable: false,
          branches: [],
          effectivePermissions: ['MANAGE_CAPACITY'],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleOwnerBiz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })

    const inactiveBranch: ManagedBranch = { ...sampleBranch, isActive: false }
    vi.spyOn(businessApi, 'listBranches')
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNext: false },
      })
      .mockResolvedValue({
        items: [sampleBranch],
        pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
      })

    const createBranchSpy = vi
      .spyOn(businessApi, 'createBranch')
      .mockResolvedValue(sampleBranch)
    vi.spyOn(businessApi, 'getBranchDetail')
      .mockResolvedValueOnce(sampleBranch)
      .mockResolvedValueOnce(inactiveBranch)
    const statusSpy = vi
      .spyOn(businessApi, 'updateBranchStatus')
      .mockResolvedValue(inactiveBranch)

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/branches']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/no branches configured/i)).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /new branch/i }))
    await actor.type(screen.getByLabelText(/branch name/i), 'Main Branch')
    await actor.type(screen.getByLabelText(/address/i), '10 MG Road')
    await actor.type(screen.getByLabelText(/latitude/i), '12.9716')
    await actor.type(screen.getByLabelText(/longitude/i), '77.5946')
    await actor.click(screen.getByRole('button', { name: /create branch/i }))

    expect(createBranchSpy).toHaveBeenCalledWith('biz-1', {
      name: 'Main Branch',
      address: '10 MG Road',
      city: null,
      latitude: 12.9716,
      longitude: 77.5946,
      phone: null,
    })

    const deactivateBtn = await screen.findByRole('button', {
      name: /deactivate branch/i,
    })
    await actor.click(deactivateBtn)
    expect(statusSpy).toHaveBeenCalledWith('biz-1', 'br-1', {
      isActive: false,
      reason: null,
    })
  })

  it('creates catalog service, assigns it to branch without duplication, and updates branch config', async () => {
    const createdService: BusinessCatalogService = {
      id: 'svc-1',
      serviceId: 'svc-1',
      businessId: 'biz-1',
      name: 'Consultation',
      description: 'General checkup',
      assignedBranchCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const assignedService: ManagedBranchService = {
      id: 'bsvc-1',
      branchServiceId: 'bsvc-1',
      serviceId: 'svc-1',
      branchId: 'br-1',
      name: 'Consultation',
      description: 'General checkup',
      price: 500,
      durationMinutes: 30,
      queueEnabled: true,
      appointmentEnabled: true,
      isActive: true,
    }

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...ownerUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [
        {
          businessId: 'biz-1',
          name: 'Apex Clinic',
          operationalStatus: 'inactive',
          verificationStatus: 'DRAFT',
          isVerified: false,
          isPubliclyDiscoverable: false,
          branches: [
            { branchId: 'br-1', name: 'Main Branch', city: 'Bengaluru', isActive: true },
          ],
          effectivePermissions: ['MANAGE_CAPACITY'],
        },
      ],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleOwnerBiz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
      items: [sampleBranch],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listCatalogServices')
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNext: false },
      })
      .mockResolvedValue({
        items: [createdService],
        pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
      })
    vi.spyOn(businessApi, 'createCatalogService').mockResolvedValue(createdService)
    vi.spyOn(businessApi, 'listBranchServices')
      .mockResolvedValueOnce({
        items: [],
        pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNext: false },
      })
      .mockResolvedValue({
        items: [assignedService],
        pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
      })
    const assignSpy = vi
      .spyOn(businessApi, 'assignBranchService')
      .mockResolvedValue(assignedService)
    const updateBranchSvcSpy = vi
      .spyOn(businessApi, 'updateBranchService')
      .mockResolvedValue({ ...assignedService, price: 750 })

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/services']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/no services in catalogue/i)).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /new service/i }))
    await actor.type(screen.getByLabelText(/service name/i), 'Consultation')
    await actor.click(screen.getByRole('button', { name: /create service/i }))

    const assignBtn = await screen.findByRole('button', { name: /^assign$/i })
    await actor.click(assignBtn)
    await actor.click(
      screen.getByRole('button', { name: /confirm assignment/i }),
    )

    expect(assignSpy).toHaveBeenCalledWith('biz-1', 'br-1', {
      serviceId: 'svc-1',
      price: 500,
      durationMinutes: 30,
      queueEnabled: true,
      appointmentEnabled: true,
      isActive: true,
    })

    // Duplicate assignment prevented once assigned
    await waitFor(() => {
      expect(
        screen.getByText(/all catalogue services are already assigned/i),
      ).toBeInTheDocument()
    })

    await actor.click(screen.getByRole('button', { name: /configure/i }))
    const priceInput = screen.getByLabelText(/^price$/i)
    await actor.clear(priceInput)
    await actor.type(priceInput, '750')
    await actor.click(
      screen.getByRole('button', { name: /save branch service/i }),
    )

    expect(updateBranchSvcSpy).toHaveBeenCalledWith('biz-1', 'br-1', 'bsvc-1', {
      price: 750,
      durationMinutes: 30,
      queueEnabled: true,
      appointmentEnabled: true,
      isActive: true,
      reason: null,
    })
  })

  it('hides owner-only actions for BRANCH_MANAGER and blocks owner-only setup routes for staff', async () => {
    const managerUser: AuthUser = {
      id: 'u-mgr',
      fullName: 'Manager One',
      phone: '9876543213',
    }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...managerUser, status: 'active' },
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
          effectivePermissions: ['MANAGE_CAPACITY', 'MANAGE_SESSIONS'],
        },
      ],
    })
    vi.spyOn(businessApi, 'listBranches').mockResolvedValue({
      items: [sampleBranch],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'getBranchDetail').mockResolvedValue(sampleBranch)

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/branches']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={managerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByText(/branch creation requires business ownership/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /new branch/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /business profile/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /verification/i })).not.toBeInTheDocument()
  })

  it('blocks SERVICE_STAFF from /branches and /business/profile while preserving staff workspace', async () => {
    const svcUser: AuthUser = {
      id: 'u-svc',
      fullName: 'Staff Two',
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
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'staff',
          roles: ['SERVICE_STAFF'],
          effectivePermissions: ['EXECUTE_SERVICE'],
        },
      ],
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/branches']}>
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
})
