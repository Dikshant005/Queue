import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { AppRoutes } from '@/app/router/AppRouter'
import { authApi } from '@/features/auth/api/authApi'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import { createAppQueryClient } from '@/lib/query/queryClient'

function renderWithRouter(initialEntries: string[] = ['/login']) {
  const queryClient = createAppQueryClient()
  return {
    queryClient,
    ...render(
      <MemoryRouter initialEntries={initialEntries}>
        <AppProviders client={queryClient}>
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    ),
  }
}

describe('Authentication UI & Session Lifecycle', () => {
  beforeEach(() => {
    vi.spyOn(accessContextApi, 'getAccessContext').mockResolvedValue({
      user: {
        id: 'user-1',
        fullName: 'Aarav Sharma',
        phone: '9876543210',
        status: 'active',
      },
      platformAdmin: null,
      ownedBusinesses: [],
      staffMemberships: [],
    })
    vi.spyOn(businessApi, 'listOwnedBusinesses').mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNext: false },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('validates Indian mobile numbers before requesting OTP', async () => {
    const sendSpy = vi.spyOn(authApi, 'sendLoginOtp')
    const user = userEvent.setup()

    renderWithRouter(['/login'])

    await user.type(screen.getByLabelText(/mobile number/i), '12345')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))

    expect(
      screen.getByText(/enter a valid 10-digit indian mobile number/i),
    ).toBeInTheDocument()
    expect(sendSpy).not.toHaveBeenCalled()
  })

  it('displays backend CUSTOMER_NOT_FOUND error when phone is unregistered', async () => {
    vi.spyOn(authApi, 'sendLoginOtp').mockRejectedValue(
      new ApiError({
        statusCode: 404,
        code: 'CUSTOMER_NOT_FOUND',
        message: 'No FLOWGUARD account was found for this phone number.',
      }),
    )
    const user = userEvent.setup()

    renderWithRouter(['/login'])

    await user.type(screen.getByLabelText(/mobile number/i), '9876543210')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))

    expect(
      await screen.findByText(/no flowguard account was found for this phone number/i),
    ).toBeInTheDocument()
  })

  it('completes OTP login, renders dashboard, and clears session + queries on logout', async () => {
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
    vi.spyOn(authApi, 'sendLoginOtp').mockResolvedValue({
      requestId: 'req-1',
      expiresAt,
    })
    vi.spyOn(authApi, 'verifyOtp').mockImplementation(async () => {
      tokenStore.setTokens({
        accessToken: 'access-abc',
        refreshToken: 'refresh-abc',
      })
      return {
        status: 'authenticated',
        accessToken: 'access-abc',
        refreshToken: 'refresh-abc',
        user: {
          id: 'user-1',
          fullName: 'Aarav Sharma',
          phone: '9876543210',
        },
      }
    })
    const logoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue({
      status: 'SESSION_REVOKED',
    })

    const user = userEvent.setup()
    const { queryClient } = renderWithRouter(['/login'])

    await user.type(screen.getByLabelText(/mobile number/i), '9876543210')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))

    const otpInput = await screen.findByLabelText(/6-digit verification code/i)
    await user.type(otpInput, '123456')
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }))

    expect(await screen.findByText(/welcome, aarav sharma/i)).toBeInTheDocument()
    expect(window.localStorage.length).toBe(0)

    await user.click(screen.getByRole('button', { name: /sign out/i }))

    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(logoutSpy).toHaveBeenCalledWith('refresh-abc')
    expect(tokenStore.getTokens()).toBeNull()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('handles invalid OTP, expired OTP, and SMS quota resend restrictions', async () => {
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
    const sendSpy = vi
      .spyOn(authApi, 'sendLoginOtp')
      .mockResolvedValueOnce({ requestId: 'req-1', expiresAt })
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 429,
          code: 'SMS_QUOTA_EXHAUSTED',
          message: 'SMS verification quota has been reached. Please try again later.',
        }),
      )

    const verifySpy = vi
      .spyOn(authApi, 'verifyOtp')
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 400,
          code: 'INVALID_OTP',
          message: 'The verification code is incorrect. Please check and try again.',
        }),
      )
      .mockRejectedValueOnce(
        new ApiError({
          statusCode: 400,
          code: 'OTP_EXPIRED',
          message: 'This verification code has expired. Please request a new OTP.',
        }),
      )

    const user = userEvent.setup()
    renderWithRouter(['/login'])

    await user.type(screen.getByLabelText(/mobile number/i), '9876543210')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))

    const otpInput = await screen.findByLabelText(/6-digit verification code/i)
    await user.type(otpInput, '111111')
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }))

    expect(
      await screen.findByText(/the verification code is incorrect/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /verify and sign in/i }))
    expect(
      await screen.findByText(/this verification code has expired/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/code expired\. request a new code\./i)).toBeInTheDocument()
    expect(verifySpy).toHaveBeenCalledTimes(2)

    const resendBtn = screen.getByRole('button', { name: /resend otp/i })
    await user.click(resendBtn)

    expect(sendSpy).toHaveBeenCalledTimes(2)
    expect(
      await screen.findByText(/sms verification quota has been reached/i),
    ).toBeInTheDocument()
    expect(resendBtn).toBeDisabled()
  })

  it('still clears local session when remote logout fails', async () => {
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
    vi.spyOn(authApi, 'sendLoginOtp').mockResolvedValue({
      requestId: 'req-1',
      expiresAt,
    })
    vi.spyOn(authApi, 'verifyOtp').mockImplementation(async () => {
      tokenStore.setTokens({
        accessToken: 'access-abc',
        refreshToken: 'refresh-abc',
      })
      return {
        status: 'authenticated',
        accessToken: 'access-abc',
        refreshToken: 'refresh-abc',
        user: { id: 'u1', fullName: 'Priya Verma', phone: '9876500000' },
      }
    })
    vi.spyOn(authApi, 'logout').mockRejectedValue(
      new ApiError({
        statusCode: null,
        code: 'NETWORK_ERROR',
        message: 'Network error',
        isNetworkError: true,
      }),
    )

    const user = userEvent.setup()
    renderWithRouter(['/login'])

    await user.type(screen.getByLabelText(/mobile number/i), '9876500000')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))
    await user.type(
      await screen.findByLabelText(/6-digit verification code/i),
      '654321',
    )
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }))

    await screen.findByText(/welcome, priya verma/i)
    await user.click(screen.getByRole('button', { name: /sign out/i }))

    await waitFor(() => {
      expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    })
    expect(tokenStore.getTokens()).toBeNull()
  })

  it('coalesces repeated concurrent logout calls and keeps state consistent', async () => {
    let resolveRemoteLogout!: (value: { status: 'SESSION_REVOKED' }) => void
    const logoutSpy = vi.spyOn(authApi, 'logout').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRemoteLogout = resolve
        }),
    )

    let latestAuth: ReturnType<typeof useAuth> | null = null
    function AuthProbe() {
      const auth = useAuth()
      latestAuth = auth
      return (
        <div>
          <span>{auth.isAuthenticated ? `AUTH:${auth.user?.fullName}` : 'ANON'}</span>
          <span>{auth.isLoggingOut ? 'LOGGING_OUT' : 'IDLE'}</span>
        </div>
      )
    }

    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProviders client={queryClient}>
          <AuthProbe />
        </AppProviders>
      </MemoryRouter>,
    )

    tokenStore.setTokens({ accessToken: 'acc-1', refreshToken: 'ref-1' })
    latestAuth!.completeLogin({
      id: 'u-rep',
      fullName: 'Aarav Sharma',
      phone: '9876543210',
    })

    expect(await screen.findByText('AUTH:Aarav Sharma')).toBeInTheDocument()

    const p1 = latestAuth!.logout()
    const p2 = latestAuth!.logout()

    expect(await screen.findByText('ANON')).toBeInTheDocument()
    expect(tokenStore.getTokens()).toBeNull()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(logoutSpy).toHaveBeenCalledTimes(1)

    resolveRemoteLogout({ status: 'SESSION_REVOKED' })
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toEqual({ revokedRemotely: true, warning: undefined })
    expect(r2).toEqual({ revokedRemotely: true, warning: undefined })
    expect(await screen.findByText('IDLE')).toBeInTheDocument()

    // Third logout when already signed out succeeds cleanly without remote call
    const r3 = await latestAuth!.logout()
    expect(r3).toEqual({ revokedRemotely: true, warning: undefined })
    expect(logoutSpy).toHaveBeenCalledTimes(1)
  })

  it('prevents in-flight getMe and workspace queries completing after logout from repopulating UI or cache', async () => {
    let resolveMe!: (user: { id: string; fullName: string; phone: string }) => void
    vi.spyOn(authApi, 'getMe').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve
        }),
    )

    let resolveAccess!: (ctx: Awaited<ReturnType<typeof accessContextApi.getAccessContext>>) => void
    vi.spyOn(accessContextApi, 'getAccessContext').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAccess = resolve
        }),
    )

    vi.spyOn(authApi, 'logout').mockResolvedValue({ status: 'SESSION_REVOKED' })

    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
    vi.spyOn(authApi, 'sendLoginOtp').mockResolvedValue({
      requestId: 'req-late',
      expiresAt,
    })
    vi.spyOn(authApi, 'verifyOtp').mockImplementation(async () => {
      tokenStore.setTokens({
        accessToken: 'access-late',
        refreshToken: 'refresh-late',
      })
      return {
        status: 'authenticated',
        accessToken: 'access-late',
        refreshToken: 'refresh-late',
        user: {
          id: 'u-late',
          fullName: 'Aarav Sharma',
          phone: '9876543210',
        },
      }
    })

    let latestAuth: ReturnType<typeof useAuth> | null = null
    function AuthGrabber() {
      latestAuth = useAuth()
      return null
    }

    const user = userEvent.setup()
    const queryClient = createAppQueryClient()
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProviders client={queryClient}>
          <AuthGrabber />
          <AppRoutes />
        </AppProviders>
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/mobile number/i), '9876543210')
    await user.click(screen.getByRole('button', { name: /send verification code/i }))
    await user.type(
      await screen.findByLabelText(/6-digit verification code/i),
      '123456',
    )
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }))

    expect(await screen.findByText(/welcome, aarav sharma/i)).toBeInTheDocument()

    const profilePromise = latestAuth!.refreshUserProfile()
    await waitFor(() => expect(resolveAccess).toBeTypeOf('function'))

    await user.click(screen.getByRole('button', { name: /sign out/i }))
    expect(await screen.findByText(/sign in to flowguard/i)).toBeInTheDocument()

    // Resolve stale in-flight requests after logout completed
    resolveMe({
      id: 'u-late',
      fullName: 'Stale Returning User',
      phone: '9876543210',
    })
    resolveAccess({
      user: {
        id: 'u-late',
        fullName: 'Stale Returning User',
        phone: '9876543210',
        status: 'active',
      },
      platformAdmin: { id: 'adm-stale', role: 'SUPER_ADMIN' },
      ownedBusinesses: [
        {
          businessId: 'biz-stale',
          name: 'Stale Secret Clinic',
          operationalStatus: 'active',
          verificationStatus: 'APPROVED',
          isVerified: true,
          isPubliclyDiscoverable: true,
          branches: [],
          effectivePermissions: ['MANAGE_SESSIONS'],
        },
      ],
      staffMemberships: [],
    })

    await expect(profilePromise).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
    expect(screen.getByText(/sign in to flowguard/i)).toBeInTheDocument()
    expect(screen.queryByText(/stale secret clinic/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/stale returning user/i)).not.toBeInTheDocument()
    expect(latestAuth!.user).toBeNull()
    expect(latestAuth!.isAuthenticated).toBe(false)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })
})
