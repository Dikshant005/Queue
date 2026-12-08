import { Building2, KeyRound, LayoutDashboard, ShieldCheck } from 'lucide-react'
import type { NavigationItem } from '@/types/navigation'

export const DASHBOARD_NAVIGATION: readonly NavigationItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    to: '/dashboard',
    icon: LayoutDashboard,
    description: 'Active workspace summary and role permissions',
    section: 'workspace',
  },
  {
    id: 'businesses',
    label: 'Businesses',
    to: '/businesses',
    icon: Building2,
    description: 'Owned businesses and verification status',
    allowedRoles: ['BUSINESS_OWNER'],
    section: 'workspace',
  },
  {
    id: 'platform-admin',
    label: 'Platform Admin',
    to: '/admin',
    icon: ShieldCheck,
    description: 'Platform super-admin access context',
    allowedRoles: ['SUPER_ADMIN'],
    section: 'system',
  },
  {
    id: 'access',
    label: 'Session & Access',
    to: '/access',
    icon: KeyRound,
    description: 'Authenticated identity, memberships, and permissions',
    section: 'system',
  },
]
