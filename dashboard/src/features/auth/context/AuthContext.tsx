import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authApi } from '@/features/auth/api/authApi'
import {
  AuthContext,
  type AuthContextValue,
  type LogoutResult,
} from '@/features/auth/context/authContextValue'
import { setSessionExpiredHandler } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import type { AuthUser } from '@/types/auth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)

  const userRef = useRef<AuthUser | null>(null)
  const inflightLogoutRef = useRef<Promise<LogoutResult> | null>(null)
  const logoutSeqRef = useRef(0)

  useEffect(() => {
    userRef.current = user
  }, [user])

  const clearAuthenticatedState = useCallback(
    (notice?: string) => {
      tokenStore.clearTokens()
      setUser(null)
      void queryClient.cancelQueries()
      queryClient.clear()
      if (notice) {
        setSessionNotice(notice)
      }
    },
    [queryClient],
  )

  useEffect(() => {
    setSessionExpiredHandler((error: ApiError) => {
      if (userRef.current !== null) {
        clearAuthenticatedState(
          error.message || 'Your session has expired. Please sign in again.',
        )
      } else {
        tokenStore.clearTokens()
        void queryClient.cancelQueries()
        queryClient.clear()
      }
    })

    const unsubscribe = tokenStore.subscribe((tokens) => {
      if (!tokens && userRef.current !== null) {
        setUser(null)
        void queryClient.cancelQueries()
        queryClient.clear()
      }
    })

    return () => {
      setSessionExpiredHandler(null)
      unsubscribe()
    }
  }, [clearAuthenticatedState, queryClient])

  const completeLogin = useCallback(
    (authenticatedUser: AuthUser) => {
      logoutSeqRef.current += 1
      inflightLogoutRef.current = null
      setIsLoggingOut(false)
      void queryClient.cancelQueries()
      queryClient.clear()
      setSessionNotice(null)
      setUser(authenticatedUser)
    },
    [queryClient],
  )

  const refreshUserProfile = useCallback(async () => {
    const requestGeneration = tokenStore.getGeneration()
    const profile = await authApi.getMe()
    if (
      tokenStore.getGeneration() !== requestGeneration ||
      !tokenStore.getAccessToken()
    ) {
      throw new ApiError({
        statusCode: 401,
        code: 'SESSION_EXPIRED',
        message: 'Session ended before profile refresh completed.',
      })
    }
    setUser(profile)
    return profile
  }, [])

  const logout = useCallback(async (): Promise<LogoutResult> => {
    if (inflightLogoutRef.current) {
      return inflightLogoutRef.current
    }

    const seq = ++logoutSeqRef.current
    let settled = false

    const logoutPromise = (async (): Promise<LogoutResult> => {
      setIsLoggingOut(true)
      const refreshToken = tokenStore.getRefreshToken()
      clearAuthenticatedState()
      setSessionNotice(null)
      let revokedRemotely = false
      let warning: string | undefined

      try {
        if (refreshToken) {
          await authApi.logout(refreshToken)
          revokedRemotely = true
        } else {
          revokedRemotely = true
        }
      } catch {
        warning =
          'Local session cleared, but server session revocation could not be confirmed.'
      } finally {
        settled = true
        if (logoutSeqRef.current === seq) {
          inflightLogoutRef.current = null
          setIsLoggingOut(false)
        }
      }

      return { revokedRemotely, warning }
    })()

    if (!settled && logoutSeqRef.current === seq) {
      inflightLogoutRef.current = logoutPromise
    }
    return logoutPromise
  }, [clearAuthenticatedState])

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null)
  }, [])

  const isAuthenticated = Boolean(user && tokenStore.getAccessToken())

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated,
      isLoggingOut,
      sessionNotice,
      completeLogin,
      refreshUserProfile,
      logout,
      clearSessionNotice,
    }),
    [
      user,
      isAuthenticated,
      isLoggingOut,
      sessionNotice,
      completeLogin,
      refreshUserProfile,
      logout,
      clearSessionNotice,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
