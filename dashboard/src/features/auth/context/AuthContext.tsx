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

  useEffect(() => {
    userRef.current = user
  }, [user])

  const clearAuthenticatedState = useCallback(
    (notice?: string) => {
      tokenStore.clearTokens()
      setUser(null)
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
        queryClient.clear()
      }
    })

    const unsubscribe = tokenStore.subscribe((tokens) => {
      if (!tokens && userRef.current !== null) {
        setUser(null)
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
      queryClient.clear()
      setSessionNotice(null)
      setUser(authenticatedUser)
    },
    [queryClient],
  )

  const refreshUserProfile = useCallback(async () => {
    const profile = await authApi.getMe()
    setUser(profile)
    return profile
  }, [])

  const logout = useCallback(async (): Promise<LogoutResult> => {
    setIsLoggingOut(true)
    const refreshToken = tokenStore.getRefreshToken()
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
      clearAuthenticatedState()
      setSessionNotice(null)
      setIsLoggingOut(false)
    }

    return { revokedRemotely, warning }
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
