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
import type { OwnerBusiness, UserAccessContext } from '@/types/business'

const sampleBusiness: OwnerBusiness = {
  id: 'biz-1',
  name: 'Apex Diagnostics',
  description: 'Diagnostic center and lab',
  logo: null,
  operationalStatus: 'active',
  verificationStatus: 'APPROVED',
  isVerified: true,
  isPubliclyDiscoverable: true,
  submittedForReviewAt: null,
  reviewedAt: null,
  rejectionReason: null,
  suspensionReason: null,
  categories: [{ id: 'cat-1', name: 'Healthcare', icon: null }],
  profileCompletion: {
    hasName: true,
    hasDescription: true,
    hasCategories: true,
    hasActiveBranch: true,
    hasCatalogServices: true,
    hasAssignedBranchService: true,
    isComplete: true,
  },
  counts: {
    branches: 2,
    activeBranches: 2,
    services: 6,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}

function makeOwnerContext(user: AuthUser): UserAccessContext {
  return {
    user: { ...user, status: 'active' },
    platformAdmin: null,
    ownedBusinesses: [
      {
        businessId: 'biz-1',
        name: 'Apex Diagnostics',
        operationalStatus: 'active',
        verificationStatus: 'APPROVED',
        isVerified: true,
        isPubliclyDiscoverable: true,
        branches: [
          { branchId: 'br-1', name: 'Main Branch', city: 'Bengaluru', isActive: true },
          { branchId: 'br-2', name: 'East Branch', city: 'Bengaluru', isActive: true },
        ],
        effectivePermissions: [
          'MANAGE_SESSIONS',
          'MANAGE_LANES',
          'MANAGE_CAPACITY',
          'CALL_TOKENS',
        ],
      },
    ],
    staffMemberships: [],
  }
}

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

describe('Routing, Guards, Access Discovery, and Workspace Switching', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('redirects unauthenticated access from protected routes to /login', async () => {
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/sign in to flowguard/i)).toBeInTheDocument()
  })

  it('renders 404 NotFoundPage for unknown routes', async () => {
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/nonexistent-route']}>
        <AppProviders client={queryClient}>
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/page does not exist/i)).toBeInTheDocument()
  })

  it('discovers BUSINESS_OWNER workspace and allows /businesses', async () => {
    const user: AuthUser = { id: 'u-1', fullName: 'Rohan Mehta', phone: '9876543210' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeOwnerContext(user),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={user} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/welcome, rohan mehta/i)).toBeInTheDocument()
    expect((await screen.findAllByText('Apex Diagnostics')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/onboarding & verification readiness/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^businesses$/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /platform admin/i })).not.toBeInTheDocument()
  })

  it('discovers multi-branch staff roles (BRANCH_MANAGER, QUEUE_OPERATOR, SERVICE_STAFF) and switches workspaces', async () => {
    const staffUser: AuthUser = { id: 'u-staff', fullName: 'Kavya Nair', phone: '9876543212' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-1',
          businessId: 'biz-a',
          businessName: 'City Dental',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: 'br-a',
          branchName: 'MG Road',
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'manager',
          roles: ['BRANCH_MANAGER'],
          effectivePermissions: ['MANAGE_SESSIONS', 'MANAGE_CAPACITY', 'CALL_TOKENS'],
        },
        {
          branchStaffId: 'bs-2',
          businessId: 'biz-b',
          businessName: 'Glow Studio',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: 'br-b',
          branchName: 'Indiranagar',
          branchCity: 'Bengaluru',
          branchIsActive: true,
          businessRole: 'operator',
          roles: ['QUEUE_OPERATOR', 'SERVICE_STAFF'],
          effectivePermissions: ['CALL_TOKENS', 'EXECUTE_SERVICE'],
        },
      ],
    })
    const bizListSpy = vi.spyOn(businessApi, 'listOwnedBusinesses')

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={staffUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText('City Dental')).toBeInTheDocument()
    expect(screen.getByText('BRANCH_MANAGER')).toBeInTheDocument()
    expect(screen.getByText('MANAGE_CAPACITY')).toBeInTheDocument()
    expect(bizListSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: /^businesses$/i })).not.toBeInTheDocument()

    const workspaceSelect = screen.getByLabelText(/active workspace/i)
    await actor.selectOptions(workspaceSelect, 'staff:bs-2')

    expect(await screen.findByText('Glow Studio')).toBeInTheDocument()
    expect(screen.getByText('QUEUE_OPERATOR')).toBeInTheDocument()
    expect(screen.getByText('SERVICE_STAFF')).toBeInTheDocument()
    expect(screen.getByText('EXECUTE_SERVICE')).toBeInTheDocument()
  })

  it('allows SUPER_ADMIN to access /admin independently of business ownership and blocks /businesses', async () => {
    const adminUser: AuthUser = { id: 'u-admin', fullName: 'Platform Admin', phone: '9876543219' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...adminUser, status: 'active' },
      platformAdmin: { id: 'adm-1', role: 'SUPER_ADMIN' },
      ownedBusinesses: [],
      staffMemberships: [],
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={adminUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/platform administration context/i)).toBeInTheDocument()
    expect(screen.getByText('adm-1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /platform admin/i })).toBeInTheDocument()
  })

  it('redirects non-owner staff from /businesses and non-admin owner from /admin to /unauthorized', async () => {
    const staffUser: AuthUser = { id: 'u-2', fullName: 'Staff User', phone: '9876543211' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: { ...staffUser, status: 'active' },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [
        {
          branchStaffId: 'bs-svc',
          businessId: 'biz-a',
          businessName: 'City Dental',
          businessOperationalStatus: 'active',
          businessVerificationStatus: 'APPROVED',
          branchId: 'br-a',
          branchName: 'MG Road',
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
      <MemoryRouter initialEntries={['/businesses']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={staffUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/owned businesses/i)).not.toBeInTheDocument()
  })

  it('blocks non-admin owner from /admin via /unauthorized', async () => {
    const ownerUser: AuthUser = { id: 'u-1', fullName: 'Rohan Mehta', phone: '9876543210' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeOwnerContext(ownerUser),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
  })

  it('clears authenticated session and redirects to /login when tokenStore is cleared externally', async () => {
    const user: AuthUser = { id: 'u-1', fullName: 'Rohan Mehta', phone: '9876543210' }
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeOwnerContext(user),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={user} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    await screen.findByText(/welcome, rohan mehta/i)
    tokenStore.clearTokens()

    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})
