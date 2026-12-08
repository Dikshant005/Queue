import { Building2, KeyRound, LayoutDashboard } from 'lucide-react'
import type { NavigationItem } from '@/types/navigation'

export const DASHBOARD_NAVIGATION: readonly NavigationItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    to: '/dashboard',
    icon: LayoutDashboard,
    description: 'Workspace summary and onboarding readiness',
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
    id: 'access',
    label: 'Session & Access',
    to: '/access',
    icon: KeyRound,
    description: 'Authenticated identity and role resolution',
    section: 'system',
  },
]
