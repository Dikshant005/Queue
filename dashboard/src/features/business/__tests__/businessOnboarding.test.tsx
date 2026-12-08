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
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser } from '@/types/auth'
import type {
  BusinessVerificationSummary,
  OwnerBusiness,
  OwnerBusinessDetail,
  UserAccessContext,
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
  fullName: 'Ananya Rao',
  phone: '9876543210',
}

function makeBusiness(overrides: Partial<OwnerBusiness> = {}): OwnerBusiness {
  return {
    id: 'biz-1',
    name: 'Prime Wellness',
    description: 'Wellness center',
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
      hasDescription: true,
      hasCategories: false,
      hasActiveBranch: false,
      hasCatalogServices: false,
      hasAssignedBranchService: false,
      isComplete: false,
    },
    counts: { branches: 0, activeBranches: 0, services: 0 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeContext(
  businesses: OwnerBusiness[],
  overrides: Partial<UserAccessContext> = {},
): UserAccessContext {
  return {
    user: { ...ownerUser, status: 'active' },
    platformAdmin: null,
    ownedBusinesses: businesses.map((biz) => ({
      businessId: biz.id,
      name: biz.name,
      operationalStatus: biz.operationalStatus,
      verificationStatus: biz.verificationStatus,
      isVerified: biz.isVerified,
      isPubliclyDiscoverable: biz.isPubliclyDiscoverable,
      branches: [],
      effectivePermissions: ['MANAGE_SESSIONS', 'MANAGE_CAPACITY'],
    })),
    staffMemberships: [],
    ...overrides,
  }
}

describe('Business Onboarding, Profile & Verification', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows onboarding landing for user with no business and registers a new business with validation & duplicate prevention', async () => {
    const createdBiz = makeBusiness()
    const getContextSpy = vi
      .spyOn(accessContextApi, 'getAccessContext')
      .mockResolvedValueOnce(makeContext([]))
      .mockResolvedValueOnce(makeContext([createdBiz]))

    vi.spyOn(businessApi, 'listActiveCategories').mockResolvedValue([])
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [createdBiz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })

    let resolveRegister!: (value: OwnerBusiness) => void
    const registerSpy = vi
      .spyOn(businessApi, 'registerBusiness')
      .mockImplementation(
        () =>
          new Promise<OwnerBusiness>((resolve) => {
            resolveRegister = resolve
          }),
      )

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByText(/register and configure your business/i),
    ).toBeInTheDocument()

    await actor.click(screen.getByRole('link', { name: /register your business/i }))
    expect(
      await screen.findByRole('heading', { name: /register a business/i }),
    ).toBeInTheDocument()

    // Empty category response shows helpful message and no manual UUID input
    expect(
      await screen.findByText(
        /category selection is temporarily unavailable and can be completed later/i,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText(/category uuid/i)).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText(/uuid/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add id/i })).not.toBeInTheDocument()

    // Validation failure
    await actor.type(screen.getByLabelText(/business name/i), 'A')
    await actor.click(screen.getByRole('button', { name: /^register business$/i }))
    expect(
      screen.getByText(/business name must be at least 2 characters/i),
    ).toBeInTheDocument()
    expect(registerSpy).not.toHaveBeenCalled()

    await actor.clear(screen.getByLabelText(/business name/i))
    await actor.type(screen.getByLabelText(/business name/i), 'Prime Wellness')

    const submitBtn = screen.getByRole('button', { name: /^register business$/i })
    await actor.click(submitBtn)
    // Duplicate submission while pending is prevented
    expect(submitBtn).toBeDisabled()
    await actor.click(submitBtn)
    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0][0]).not.toHaveProperty('categoryIds')

    resolveRegister(createdBiz)

    expect(await screen.findByText('Prime Wellness')).toBeInTheDocument()
    expect(getContextSpy).toHaveBeenCalledTimes(2)
  })

  it('displays available categories and registers a business with selected categories without manual UUID entry', async () => {
    const catHealth = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Healthcare',
      icon: null,
    }
    const catSalon = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Salon',
      icon: null,
    }
    const createdBiz = makeBusiness({
      categories: [catHealth],
      profileCompletion: {
        hasName: true,
        hasDescription: false,
        hasCategories: true,
        hasActiveBranch: false,
        hasCatalogServices: false,
        hasAssignedBranchService: false,
        isComplete: false,
      },
    })

    vi.spyOn(accessContextApi, 'getAccessContext')
      .mockResolvedValueOnce(makeContext([]))
      .mockResolvedValueOnce(makeContext([createdBiz]))
    vi.spyOn(businessApi, 'listActiveCategories').mockResolvedValue([
      catHealth,
      catSalon,
    ])
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [createdBiz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    const registerSpy = vi
      .spyOn(businessApi, 'registerBusiness')
      .mockResolvedValue(createdBiz)

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/onboarding/register']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    const healthcareCheckbox = await screen.findByRole('checkbox', {
      name: /healthcare/i,
    })
    expect(
      screen.getByRole('checkbox', { name: /salon/i }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText(/category uuid/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add id/i })).not.toBeInTheDocument()

    await actor.type(screen.getByLabelText(/business name/i), 'Prime Wellness')
    await actor.click(healthcareCheckbox)
    await actor.click(screen.getByRole('button', { name: /^register business$/i }))

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy.mock.calls[0][0]).toMatchObject({
      name: 'Prime Wellness',
      categoryIds: [catHealth.id],
    })
    expect(await screen.findByText('Prime Wellness')).toBeInTheDocument()
  })

  it('loads and edits business profile and handles backend duplicate name errors', async () => {
    const biz = makeBusiness()
    const updatedBiz = makeBusiness({
      name: 'Prime Wellness Studio',
      description: 'Updated clinic',
    })
    const detail: OwnerBusinessDetail = { ...biz, branches: [] }

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeContext([biz]),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [biz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listActiveCategories').mockResolvedValue([])
    vi.spyOn(businessApi, 'getOwnedBusinessDetail').mockResolvedValue(detail)
    const updateSpy = vi
      .spyOn(businessApi, 'updateOwnedBusinessProfile')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 409,
          code: 'DUPLICATE_BUSINESS_NAME',
          message: 'You already own a business with this name.',
        }),
      )
      .mockResolvedValueOnce(updatedBiz)

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/business/profile']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    const nameInput = await screen.findByLabelText(/business name/i)
    await actor.clear(nameInput)
    await actor.type(nameInput, 'Prime Wellness Studio')
    await actor.click(screen.getByRole('button', { name: /save profile/i }))

    expect(
      await screen.findByText(/you already own a business with this name/i),
    ).toBeInTheDocument()

    await actor.click(screen.getByRole('button', { name: /save profile/i }))
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2))
    expect(await screen.findByText(/business profile saved/i)).toBeInTheDocument()
  })

  it('renders verification rejected/suspended states and submits DRAFT business for review', async () => {
    const biz = makeBusiness({
      verificationStatus: 'REJECTED',
      rejectionReason: 'Missing branch address details',
    })

    const initialVerification: BusinessVerificationSummary = {
      businessId: 'biz-1',
      verificationStatus: 'REJECTED',
      operationalStatus: 'inactive',
      isVerified: false,
      isPubliclyDiscoverable: false,
      submittedForReviewAt: '2026-01-01T00:00:00.000Z',
      reviewedAt: '2026-01-02T00:00:00.000Z',
      rejectionReason: 'Missing branch address details',
      suspensionReason: null,
      profileCompletion: biz.profileCompletion,
      allowedOwnerTransitions: ['PENDING_REVIEW'],
      adminApprovalDeferred: true,
    }
    const submittedVerification: BusinessVerificationSummary = {
      ...initialVerification,
      verificationStatus: 'PENDING_REVIEW',
      rejectionReason: null,
      allowedOwnerTransitions: [],
    }

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeContext([biz]),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [biz],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'getVerificationStatus')
      .mockResolvedValueOnce(initialVerification)
      .mockResolvedValueOnce(submittedVerification)
    const submitSpy = vi
      .spyOn(businessApi, 'submitForVerification')
      .mockResolvedValue(submittedVerification)

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/business/verification']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByText(/missing branch address details/i),
    ).toBeInTheDocument()

    await actor.click(
      screen.getByRole('button', { name: /resubmit for review/i }),
    )
    expect(submitSpy).toHaveBeenCalledWith('biz-1')
    expect(
      await screen.findByText(/awaiting platform administrator review/i),
    ).toBeInTheDocument()
  })

  it('prevents stale workspace data when switching between multiple owned businesses and clears cache on logout', async () => {
    const biz1 = makeBusiness({ id: 'biz-1', name: 'Alpha Clinic' })
    const biz2 = makeBusiness({ id: 'biz-2', name: 'Beta Spa' })

    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue(
      makeContext([biz1, biz2]),
    )
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [biz1, biz2],
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1, hasNext: false },
    })
    vi.spyOn(businessApi, 'listActiveCategories').mockResolvedValue([])
    vi.spyOn(businessApi, 'getOwnedBusinessDetail').mockImplementation(
      async (id) =>
        id === 'biz-1'
          ? { ...biz1, branches: [] }
          : { ...biz2, branches: [] },
    )

    const actor = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/business/profile']}>
        <AppProviders client={queryClient}>
          <SessionSeeder user={ownerUser} />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    const nameInput = await screen.findByLabelText(/business name/i)
    expect(nameInput).toHaveValue('Alpha Clinic')

    await actor.selectOptions(
      screen.getByLabelText(/active workspace/i),
      'owner:biz-2',
    )

    await waitFor(() => {
      expect(screen.getByLabelText(/business name/i)).toHaveValue('Beta Spa')
    })

    await actor.click(screen.getByRole('button', { name: /sign out/i }))
    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})
