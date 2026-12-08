import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '@/features/auth/hooks/useAuth'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/context/workspaceContextValue'
import { useOwnedBusinesses } from '@/features/workspace/hooks/useOwnedBusinesses'
import type { DashboardRole } from '@/types/auth'
import type { OwnerBusiness } from '@/types/business'

interface WorkspaceQuerySnapshot {
  businesses: OwnerBusiness[]
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  refetch: () => void
}

const EMPTY_SNAPSHOT: WorkspaceQuerySnapshot = {
  businesses: [],
  isLoading: false,
  isError: false,
  errorMessage: null,
  refetch: () => {},
}

function WorkspaceQueryBridge({
  onSnapshot,
}: {
  onSnapshot: (snapshot: WorkspaceQuerySnapshot) => void
}) {
  const { data, isLoading, isError, error, refetch } = useOwnedBusinesses()
  const onSnapshotRef = useRef(onSnapshot)

  useEffect(() => {
    onSnapshotRef.current = onSnapshot
  }, [onSnapshot])

  const refetchBusinesses = useCallback(() => {
    void refetch()
  }, [refetch])

  useEffect(() => {
    onSnapshotRef.current({
      businesses: data?.items ?? [],
      isLoading,
      isError,
      errorMessage: error instanceof Error ? error.message : null,
      refetch: refetchBusinesses,
    })
  }, [data, isLoading, isError, error, refetchBusinesses])

  return null
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  const [snapshot, setSnapshot] = useState<WorkspaceQuerySnapshot>(EMPTY_SNAPSHOT)
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null)

  const effectiveSnapshot = isAuthenticated ? snapshot : EMPTY_SNAPSHOT
  const businesses = effectiveSnapshot.businesses

  const activeBusiness = useMemo(() => {
    if (businesses.length === 0) {
      return null
    }
    if (selectedBusinessId) {
      const matched = businesses.find((b) => b.id === selectedBusinessId)
      if (matched) {
        return matched
      }
    }
    return businesses[0]
  }, [businesses, selectedBusinessId])

  const roles = useMemo<DashboardRole[]>(() => {
    if (!isAuthenticated || businesses.length === 0) {
      return []
    }
    return ['BUSINESS_OWNER']
  }, [isAuthenticated, businesses.length])

  const selectBusiness = useCallback((businessId: string) => {
    setSelectedBusinessId(businessId)
  }, [])

  const hasAnyRole = useCallback(
    (allowedRoles?: readonly DashboardRole[]) => {
      if (!allowedRoles || allowedRoles.length === 0) {
        return true
      }
      return allowedRoles.some((role) => roles.includes(role))
    },
    [roles],
  )

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      businesses,
      activeBusiness,
      selectBusiness,
      roles,
      isLoading: effectiveSnapshot.isLoading,
      isError: effectiveSnapshot.isError,
      errorMessage: effectiveSnapshot.errorMessage,
      refetchBusinesses: effectiveSnapshot.refetch,
      hasAnyRole,
    }),
    [
      businesses,
      activeBusiness,
      selectBusiness,
      roles,
      effectiveSnapshot.isLoading,
      effectiveSnapshot.isError,
      effectiveSnapshot.errorMessage,
      effectiveSnapshot.refetch,
      hasAnyRole,
    ],
  )

  return (
    <WorkspaceContext.Provider value={value}>
      {isAuthenticated && <WorkspaceQueryBridge onSnapshot={setSnapshot} />}
      {children}
    </WorkspaceContext.Provider>
  )
}
