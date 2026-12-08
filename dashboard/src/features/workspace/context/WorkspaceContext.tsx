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
  type WorkspaceOption,
} from '@/features/workspace/context/workspaceContextValue'
import { useAccessContext } from '@/features/workspace/hooks/useAccessContext'
import { useOwnedBusinesses } from '@/features/workspace/hooks/useOwnedBusinesses'
import type { DashboardRole, QueuePermission } from '@/types/auth'
import type { OwnerBusiness, UserAccessContext } from '@/types/business'

interface WorkspaceQuerySnapshot {
  accessContext: UserAccessContext | null
  businesses: OwnerBusiness[]
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  refetch: () => void
}

const EMPTY_PERMISSIONS: ReadonlySet<QueuePermission> = new Set()

const EMPTY_SNAPSHOT: WorkspaceQuerySnapshot = {
  accessContext: null,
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
  const accessQuery = useAccessContext()
  const hasOwnedBusinesses =
    (accessQuery.data?.ownedBusinesses.length ?? 0) > 0
  const ownedQuery = useOwnedBusinesses(hasOwnedBusinesses)
  const onSnapshotRef = useRef(onSnapshot)
  const refetchAccessRef = useRef(accessQuery.refetch)
  const refetchOwnedRef = useRef(ownedQuery.refetch)

  useEffect(() => {
    onSnapshotRef.current = onSnapshot
    refetchAccessRef.current = accessQuery.refetch
    refetchOwnedRef.current = ownedQuery.refetch
  }, [onSnapshot, accessQuery.refetch, ownedQuery.refetch])

  const refetchAll = useCallback(() => {
    void refetchAccessRef.current().then((res) => {
      if ((res.data?.ownedBusinesses.length ?? 0) > 0) {
        return refetchOwnedRef.current()
      }
      return undefined
    })
  }, [])

  useEffect(() => {
    const isLoading =
      accessQuery.isLoading || (hasOwnedBusinesses && ownedQuery.isLoading)
    const isError =
      accessQuery.isError || (hasOwnedBusinesses && ownedQuery.isError)
    const err = accessQuery.error ?? ownedQuery.error

    onSnapshotRef.current({
      accessContext: accessQuery.data ?? null,
      businesses: ownedQuery.data?.items ?? [],
      isLoading,
      isError,
      errorMessage: err instanceof Error ? err.message : null,
      refetch: refetchAll,
    })
  }, [
    accessQuery.data,
    accessQuery.isLoading,
    accessQuery.isError,
    accessQuery.error,
    hasOwnedBusinesses,
    ownedQuery.data,
    ownedQuery.isLoading,
    ownedQuery.isError,
    ownedQuery.error,
    refetchAll,
  ])

  return null
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  const [snapshot, setSnapshot] = useState<WorkspaceQuerySnapshot>(EMPTY_SNAPSHOT)
  const [selectedWorkspaceKey, setSelectedWorkspaceKey] = useState<string | null>(
    null,
  )
  const [selectedBranchByBusiness, setSelectedBranchByBusiness] = useState<
    Record<string, string>
  >({})

  const effectiveSnapshot = isAuthenticated ? snapshot : EMPTY_SNAPSHOT
  const accessContext = effectiveSnapshot.accessContext
  const businesses = effectiveSnapshot.businesses
  const isResolvingAccess =
    isAuthenticated &&
    (effectiveSnapshot.isLoading ||
      (accessContext === null && !effectiveSnapshot.isError))

  const platformAdmin = accessContext?.platformAdmin ?? null
  const isSuperAdmin = Boolean(platformAdmin)
  const ownedBusinessSummaries = useMemo(
    () => accessContext?.ownedBusinesses ?? [],
    [accessContext?.ownedBusinesses],
  )
  const staffMemberships = useMemo(
    () => accessContext?.staffMemberships ?? [],
    [accessContext?.staffMemberships],
  )

  const workspaces = useMemo<WorkspaceOption[]>(() => {
    const ownerOptions: WorkspaceOption[] = ownedBusinessSummaries.map((biz) => ({
      key: `owner:${biz.businessId}`,
      kind: 'OWNER',
      businessId: biz.businessId,
      businessName: biz.name,
      operationalStatus: biz.operationalStatus,
      verificationStatus: biz.verificationStatus,
      branches: biz.branches,
      roles: ['BUSINESS_OWNER'],
      effectivePermissions: biz.effectivePermissions,
      ownedSummary: biz,
    }))

    const staffOptions: WorkspaceOption[] = staffMemberships.map((staff) => ({
      key: `staff:${staff.branchStaffId}`,
      kind: 'STAFF',
      branchStaffId: staff.branchStaffId,
      businessId: staff.businessId,
      businessName: staff.businessName,
      branchId: staff.branchId,
      branchName: staff.branchName,
      branchCity: staff.branchCity,
      operationalStatus: staff.businessOperationalStatus,
      verificationStatus: staff.businessVerificationStatus,
      businessRole: staff.businessRole,
      roles: staff.roles,
      effectivePermissions: staff.effectivePermissions,
      staffMembership: staff,
    }))

    return [...ownerOptions, ...staffOptions]
  }, [ownedBusinessSummaries, staffMemberships])

  const activeWorkspace = useMemo(() => {
    if (workspaces.length === 0) {
      return null
    }
    if (selectedWorkspaceKey) {
      const matched = workspaces.find((w) => w.key === selectedWorkspaceKey)
      if (matched) {
        return matched
      }
    }
    return workspaces[0]
  }, [workspaces, selectedWorkspaceKey])

  const activeBranchId = useMemo(() => {
    if (!activeWorkspace) {
      return null
    }
    if (activeWorkspace.kind === 'STAFF') {
      return activeWorkspace.branchId
    }
    const branches = activeWorkspace.branches
    if (branches.length === 0) {
      return null
    }
    const chosen = selectedBranchByBusiness[activeWorkspace.businessId]
    if (chosen && branches.some((b) => b.branchId === chosen)) {
      return chosen
    }
    const firstActive = branches.find((b) => b.isActive)
    return firstActive ? firstActive.branchId : branches[0].branchId
  }, [activeWorkspace, selectedBranchByBusiness])

  const activeBusiness = useMemo(() => {
    if (businesses.length === 0) {
      return null
    }
    if (activeWorkspace?.kind === 'OWNER') {
      const matched = businesses.find((b) => b.id === activeWorkspace.businessId)
      if (matched) {
        return matched
      }
    }
    return businesses[0]
  }, [businesses, activeWorkspace])

  const roles = useMemo<DashboardRole[]>(() => {
    if (!isAuthenticated || !accessContext) {
      return []
    }
    const roleSet = new Set<DashboardRole>()
    if (accessContext.platformAdmin) {
      roleSet.add(accessContext.platformAdmin.role)
    }
    if (accessContext.ownedBusinesses.length > 0) {
      roleSet.add('BUSINESS_OWNER')
    }
    for (const membership of accessContext.staffMemberships) {
      for (const role of membership.roles) {
        roleSet.add(role)
      }
    }
    return Array.from(roleSet)
  }, [isAuthenticated, accessContext])

  const activePermissions = useMemo<ReadonlySet<QueuePermission>>(() => {
    if (!activeWorkspace) {
      return EMPTY_PERMISSIONS
    }
    return new Set(activeWorkspace.effectivePermissions)
  }, [activeWorkspace])

  const selectWorkspace = useCallback((workspaceKey: string) => {
    setSelectedWorkspaceKey(workspaceKey)
  }, [])

  const selectBranch = useCallback(
    (branchId: string) => {
      if (activeWorkspace?.kind !== 'OWNER') {
        return
      }
      setSelectedBranchByBusiness((prev) => ({
        ...prev,
        [activeWorkspace.businessId]: branchId,
      }))
    },
    [activeWorkspace],
  )

  const selectBusiness = useCallback((businessId: string) => {
    setSelectedWorkspaceKey(`owner:${businessId}`)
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

  const hasPermission = useCallback(
    (permission: QueuePermission) => activePermissions.has(permission),
    [activePermissions],
  )

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      accessContext,
      platformAdmin,
      isSuperAdmin,
      ownedBusinessSummaries,
      staffMemberships,
      workspaces,
      activeWorkspace,
      activeBranchId,
      businesses,
      activeBusiness,
      roles,
      activePermissions,
      isLoading: isResolvingAccess,
      isError: effectiveSnapshot.isError,
      errorMessage: effectiveSnapshot.errorMessage,
      selectWorkspace,
      selectBranch,
      selectBusiness,
      refetchBusinesses: effectiveSnapshot.refetch,
      hasAnyRole,
      hasPermission,
    }),
    [
      accessContext,
      platformAdmin,
      isSuperAdmin,
      ownedBusinessSummaries,
      staffMemberships,
      workspaces,
      activeWorkspace,
      activeBranchId,
      businesses,
      activeBusiness,
      roles,
      activePermissions,
      isResolvingAccess,
      effectiveSnapshot.isError,
      effectiveSnapshot.errorMessage,
      effectiveSnapshot.refetch,
      selectWorkspace,
      selectBranch,
      selectBusiness,
      hasAnyRole,
      hasPermission,
    ],
  )

  return (
    <WorkspaceContext.Provider value={value}>
      {isAuthenticated && <WorkspaceQueryBridge onSnapshot={setSnapshot} />}
      {children}
    </WorkspaceContext.Provider>
  )
}
