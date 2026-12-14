import { NavLink } from 'react-router-dom'
import {
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from 'lucide-react'
import { DASHBOARD_NAVIGATION } from '@/app/router/navigation'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { maskPhoneNumber } from '@/features/auth/utils/phoneValidation'
import { cn } from '@/lib/utils/cn'

export interface SidebarProps {
  isCollapsed: boolean
  isMobileOpen: boolean
  onToggleCollapse: () => void
  onCloseMobile: () => void
}

export function Sidebar({
  isCollapsed,
  isMobileOpen,
  onToggleCollapse,
  onCloseMobile,
}: SidebarProps) {
  const { user } = useAuth()
  const { hasAnyRole, hasPermission, activeWorkspace } = useWorkspace()

  const activeWorkspaceRoles = activeWorkspace?.roles ?? []
  const visibleItems = DASHBOARD_NAVIGATION.filter((item) => {
    if (!hasAnyRole(item.allowedRoles)) {
      return false
    }
    if (item.allowedWorkspaceRoles && item.allowedWorkspaceRoles.length > 0) {
      const roleMatch = item.allowedWorkspaceRoles.some((role) =>
        (activeWorkspaceRoles as readonly string[]).includes(role),
      )
      if (!roleMatch) {
        return false
      }
    }
    if (item.allowedAnyPermissions && item.allowedAnyPermissions.length > 0) {
      return item.allowedAnyPermissions.some((permission) =>
        hasPermission(permission),
      )
    }
    return true
  })
  const workspaceItems = visibleItems.filter((item) => item.section === 'workspace')
  const setupItems = visibleItems.filter((item) => item.section === 'setup')
  const systemItems = visibleItems.filter((item) => item.section === 'system')

  const renderSection = (title: string, items: typeof visibleItems) => {
    if (items.length === 0) {
      return null
    }
    return (
      <div className="space-y-1">
        {!isCollapsed && (
          <p className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
            {title}
          </p>
        )}
        <ul className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon
            return (
              <li key={item.id}>
                <NavLink
                  to={item.to}
                  end={item.to === '/admin'}
                  onClick={onCloseMobile}
                  title={isCollapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                      isCollapsed && 'justify-center px-2',
                      isActive
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-white',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0A0A0B] text-white border-r border-[#27272A]">
      <div
        className={cn(
          'flex h-14 items-center border-b border-[#27272A] px-3',
          isCollapsed ? 'justify-center' : 'justify-between',
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#18181B] border border-[#27272A]">
            <ShieldCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          {!isCollapsed && (
            <span className="truncate text-sm font-semibold tracking-tight text-white">
              FLOWGUARD
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] hover:bg-[#18181B] hover:text-white"
        >
          {isCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] hover:bg-[#18181B] hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {renderSection('Workspace', workspaceItems)}
        {renderSection('Business Setup', setupItems)}
        {renderSection('System', systemItems)}
      </nav>

      <div className="border-t border-[#27272A] p-3">
        {isCollapsed ? (
          <div
            title={user ? `${user.fullName} (${maskPhoneNumber(user.phone)})` : undefined}
            className="mx-auto flex h-8 w-8 items-center justify-center rounded-md bg-[#18181B] border border-[#27272A] text-xs font-semibold text-white"
          >
            {user?.fullName.trim().charAt(0).toUpperCase() || 'U'}
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#18181B] border border-[#27272A] text-xs font-semibold text-white">
              {user?.fullName.trim().charAt(0).toUpperCase() || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-white">
                {user?.fullName ?? 'Authenticated User'}
              </p>
              <p className="truncate text-[11px] text-[#A1A1AA] tabular-nums">
                {user ? maskPhoneNumber(user.phone) : ''}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <>
      <aside
        className={cn(
          'hidden lg:block shrink-0 transition-[width] duration-150',
          isCollapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {isMobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 h-full w-64 max-w-[80vw]">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  )
}
