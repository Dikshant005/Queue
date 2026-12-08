import { createContext } from 'react'
import type { AuthUser } from '@/types/auth'

export interface LogoutResult {
  revokedRemotely: boolean
  warning?: string
}

export interface AuthContextValue {
  user: AuthUser | null
  isAuthenticated: boolean
  isLoggingOut: boolean
  sessionNotice: string | null
  completeLogin: (user: AuthUser) => void
  refreshUserProfile: () => Promise<AuthUser>
  logout: () => Promise<LogoutResult>
  clearSessionNotice: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
