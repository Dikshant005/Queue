import { useNavigate } from 'react-router-dom'
import { Building2, GitBranch, LogOut, Menu, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import type { BusinessVerificationStatus } from '@/types/business'

export interface TopNavProps {
  pageTitle: string
  onOpenMobileMenu: () => void
}

function verificationTone(
  status: BusinessVerificationStatus,
): 'neutral' | 'warning' | 'success' | 'danger' {
  switch (status) {
    case 'APPROVED':
      return 'success'
    case 'PENDING_REVIEW':
      return 'warning'
    case 'REJECTED':
    case 'SUSPENDED':
      return 'danger'
    case 'DRAFT':
    default:
      return 'neutral'
  }
}

export function TopNav({ pageTitle, onOpenMobileMenu }: TopNavProps) {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { user, logout, isLoggingOut } = useAuth()
  const {
    workspaces,
    activeWorkspace,
    activeBranchId,
    isSuperAdmin,
    selectWorkspace,
    selectBranch,
  } = useWorkspace()

  const handleLogout = async () => {
    const result = await logout()
    if (result.warning) {
      showToast({
        title: 'Signed out locally',
        description: result.warning,
        tone: 'warning',
      })
    }
    navigate('/login', { replace: true })
  }

  const ownerBranches =
    activeWorkspace?.kind === 'OWNER' ? activeWorkspace.branches : []

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#E5E7EB] bg-white px-4 sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E7EB] text-[#4B5563] hover:bg-[#F7F8FA] hover:text-[#0A0A0B]"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <h1 className="truncate text-sm font-semibold text-[#0A0A0B]">
          {pageTitle}
        </h1>
      </div>

      <div className="flex items-center gap-2.5">
        {isSuperAdmin && (
          <Badge tone="info" className="hidden sm:inline-flex">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            <span>SUPER_ADMIN</span>
          </Badge>
        )}

        {workspaces.length > 1 && activeWorkspace ? (
          <div className="hidden sm:flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
            <label htmlFor="active-workspace-select" className="sr-only">
              Active workspace
            </label>
            <select
              id="active-workspace-select"
              value={activeWorkspace.key}
              onChange={(event) => selectWorkspace(event.target.value)}
              className="h-8 max-w-[240px] rounded-md border border-[#D1D5DB] bg-white px-2 text-xs font-medium text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.key} value={ws.key}>
                  {ws.kind === 'OWNER'
                    ? `${ws.businessName} (Owner)`
                    : `${ws.businessName} · ${ws.branchName} (${ws.roles.join(', ') || ws.businessRole})`}
                </option>
              ))}
            </select>
            <Badge tone={verificationTone(activeWorkspace.verificationStatus)}>
              {activeWorkspace.verificationStatus}
            </Badge>
          </div>
        ) : activeWorkspace ? (
          <div className="hidden sm:flex items-center gap-2 rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1">
            <Building2 className="h-3.5 w-3.5 text-[#4B5563]" aria-hidden="true" />
            <span className="max-w-[180px] truncate text-xs font-medium text-[#0A0A0B]">
              {activeWorkspace.kind === 'OWNER'
                ? activeWorkspace.businessName
                : `${activeWorkspace.businessName} · ${activeWorkspace.branchName}`}
            </span>
            <Badge tone={verificationTone(activeWorkspace.verificationStatus)}>
              {activeWorkspace.verificationStatus}
            </Badge>
          </div>
        ) : !isSuperAdmin ? (
          <span className="hidden sm:inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1 text-[11px] font-medium text-[#6B7280]">
            No workspace context
          </span>
        ) : null}

        {ownerBranches.length > 1 && activeBranchId && (
          <div className="hidden xl:flex items-center gap-1.5">
            <GitBranch className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
            <label htmlFor="active-branch-select" className="sr-only">
              Active branch
            </label>
            <select
              id="active-branch-select"
              value={activeBranchId}
              onChange={(event) => selectBranch(event.target.value)}
              className="h-8 max-w-[160px] rounded-md border border-[#D1D5DB] bg-white px-2 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            >
              {ownerBranches.map((branch) => (
                <option key={branch.branchId} value={branch.branchId}>
                  {branch.name}
                  {branch.isActive ? '' : ' (Inactive)'}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="hidden md:flex items-center border-l border-[#E5E7EB] pl-3 text-xs text-[#4B5563]">
          <span className="max-w-[140px] truncate font-medium text-[#0A0A0B]">
            {user?.fullName}
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          isLoading={isLoggingOut}
          onClick={handleLogout}
          leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Sign out
        </Button>
      </div>
    </header>
  )
}
