import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import type { DashboardRole, QueuePermission } from '@/types/auth'

export function ProtectedRoute() {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}

export function PublicOnlyRoute() {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  if (isAuthenticated) {
    const state = location.state as { from?: { pathname?: string } } | null
    const target =
      state?.from?.pathname && state.from.pathname !== '/login'
        ? state.from.pathname
        : '/dashboard'
    return <Navigate to={target} replace />
  }

  return <Outlet />
}

function PermissionLoadingFallback() {
  return (
    <div
      role="status"
      aria-label="Checking workspace permissions"
      className="flex min-h-[240px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-white"
    >
      <div className="flex items-center gap-2 text-xs text-[#6B7280]">
        <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
        <span>Verifying workspace access…</span>
      </div>
    </div>
  )
}

export interface RoleGuardProps {
  allowedRoles: readonly DashboardRole[]
  children: ReactNode
}

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const { isLoading, hasAnyRole } = useWorkspace()

  if (isLoading) {
    return <PermissionLoadingFallback />
  }

  if (!hasAnyRole(allowedRoles)) {
    return <Navigate to="/unauthorized" replace />
  }

  return <>{children}</>
}

export interface WorkspaceRoleGuardProps {
  allowedWorkspaceRoles: readonly DashboardRole[]
  children: ReactNode
}

export function WorkspaceRoleGuard({
  allowedWorkspaceRoles,
  children,
}: WorkspaceRoleGuardProps) {
  const { isLoading, activeWorkspace } = useWorkspace()

  if (isLoading) {
    return <PermissionLoadingFallback />
  }

  const workspaceRoles: readonly DashboardRole[] = activeWorkspace?.roles ?? []
  const allowed = allowedWorkspaceRoles.some((role) =>
    workspaceRoles.includes(role),
  )

  if (!allowed) {
    return <Navigate to="/unauthorized" replace />
  }

  return <>{children}</>
}

export interface WorkspacePermissionGuardProps {
  allowedAnyPermissions: readonly QueuePermission[]
  children: ReactNode
}

export function WorkspacePermissionGuard({
  allowedAnyPermissions,
  children,
}: WorkspacePermissionGuardProps) {
  const { isLoading, activeWorkspace, hasPermission } = useWorkspace()

  if (isLoading) {
    return <PermissionLoadingFallback />
  }

  if (!activeWorkspace) {
    return <Navigate to="/unauthorized" replace />
  }

  const allowed = allowedAnyPermissions.some((permission) =>
    hasPermission(permission),
  )
  if (!allowed) {
    return <Navigate to="/unauthorized" replace />
  }

  return <>{children}</>
}
