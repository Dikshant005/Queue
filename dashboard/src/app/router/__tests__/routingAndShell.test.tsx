import { useEffect, useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { businessApi } from '@/features/workspace/api/businessApi'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'
import type { AuthUser } from '@/types/auth'
import type { OwnerBusiness } from '@/types/business'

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

describe('Routing, Guards, and Dashboard Shell', () => {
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

  it('renders dashboard shell with real owned business state for authenticated owners', async () => {
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder
            user={{ id: 'u-1', fullName: 'Rohan Mehta', phone: '9876543210' }}
          />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/welcome, rohan mehta/i)).toBeInTheDocument()
    expect((await screen.findAllByText('Apex Diagnostics')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/onboarding & verification readiness/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^businesses$/i })).toBeInTheDocument()
  })

  it('redirects authenticated users without BUSINESS_OWNER role from /businesses to /unauthorized', async () => {
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/businesses']}>
        <AppProviders client={queryClient}>
          <SessionSeeder
            user={{ id: 'u-2', fullName: 'Staff User', phone: '9876543211' }}
          />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: /access restricted/i, level: 2 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/owned businesses/i)).not.toBeInTheDocument()
  })

  it('clears authenticated session and redirects to /login when tokenStore is cleared externally', async () => {
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [sampleBusiness],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false },
    })

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppProviders client={queryClient}>
          <SessionSeeder
            user={{ id: 'u-1', fullName: 'Rohan Mehta', phone: '9876543210' }}
          />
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
