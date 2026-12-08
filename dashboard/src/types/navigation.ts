import type { LucideIcon } from 'lucide-react'
import type { DashboardRole } from '@/types/auth'

export interface NavigationItem {
  id: string
  label: string
  to: string
  icon: LucideIcon
  description?: string
  /**
   * When omitted or empty, accessible to any authenticated dashboard user.
   * When provided, user must hold at least one matching role.
   */
  allowedRoles?: readonly DashboardRole[]
  section: 'workspace' | 'system'
}
