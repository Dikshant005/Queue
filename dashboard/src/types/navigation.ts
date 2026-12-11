import type { LucideIcon } from 'lucide-react'
import type { DashboardRole, QueuePermission } from '@/types/auth'

export interface NavigationItem {
  id: string
  label: string
  to: string
  icon: LucideIcon
  description?: string
  /**
   * Global role requirement (across any owned business, staff role, or platformAdmin).
   */
  allowedRoles?: readonly DashboardRole[]
  /**
   * Active workspace role requirement (scoped to the currently selected workspace).
   */
  allowedWorkspaceRoles?: readonly DashboardRole[]
  /**
   * Active workspace permission requirement (at least one permission from backend effectivePermissions).
   */
  allowedAnyPermissions?: readonly QueuePermission[]
  section: 'workspace' | 'setup' | 'system'
}
