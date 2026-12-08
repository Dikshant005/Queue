import { createContext } from 'react'
import type { DashboardRole } from '@/types/auth'
import type { OwnerBusiness } from '@/types/business'

export interface WorkspaceContextValue {
  businesses: OwnerBusiness[]
  activeBusiness: OwnerBusiness | null
  selectBusiness: (businessId: string) => void
  roles: DashboardRole[]
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  refetchBusinesses: () => void
  hasAnyRole: (allowedRoles?: readonly DashboardRole[]) => boolean
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
