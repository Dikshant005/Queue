import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GitBranch, Plus, Search, Users } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { useBranchesQuery } from '@/features/business/hooks/useBusinessSetupQueries'
import { AddStaffPanel } from '@/features/staff/components/AddStaffPanel'
import { StaffDetailPanel } from '@/features/staff/components/StaffDetailPanel'
import { StaffInvitationsPanel } from '@/features/staff/components/StaffInvitationsPanel'
import { useBranchStaffQuery } from '@/features/staff/hooks/useStaffQueries'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'

function StaffWorkspaceView({
  businessId,
  businessName,
  isOwnerWorkspace,
  scopedBranchId,
  scopedBranchName,
  isSuspended,
}: {
  businessId: string
  businessName: string
  isOwnerWorkspace: boolean
  scopedBranchId: string | null
  scopedBranchName: string | null
  isSuspended: boolean
}) {
  const { activeBranchId, selectBranch } = useWorkspace()
  const branchesQuery = useBranchesQuery(isOwnerWorkspace ? businessId : null)

  const [chosenBranchId, setChosenBranchId] = useState<string | null>(
    scopedBranchId ?? activeBranchId,
  )
  const [activeTab, setActiveTab] = useState<'directory' | 'invitations'>(
    'directory',
  )
  const [page, setPage] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>(
    'ALL',
  )
  const [showAddPanel, setShowAddPanel] = useState(false)
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null)

  const branches = branchesQuery.data?.items ?? []
  const selectedBranch = isOwnerWorkspace
    ? branches.find((b) => b.id === chosenBranchId) ??
      branches.find((b) => b.id === activeBranchId) ??
      branches[0] ??
      null
    : null

  const targetBranchId = scopedBranchId ?? selectedBranch?.id ?? null
  const targetBranchName = scopedBranchName ?? selectedBranch?.name ?? ''

  const staffQuery = useBranchStaffQuery(businessId, targetBranchId, page)
  const staffItems = useMemo(
    () => staffQuery.data?.items ?? [],
    [staffQuery.data?.items],
  )
  const pagination = staffQuery.data?.pagination

  const filteredStaff = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return staffItems.filter((member) => {
      const matchesStatus =
        statusFilter === 'ALL' || member.status === statusFilter
      const matchesQuery =
        !query ||
        member.user.fullName.toLowerCase().includes(query) ||
        member.user.phone.toLowerCase().includes(query) ||
        member.roles.some((r) => r.toLowerCase().includes(query))
      return matchesStatus && matchesQuery
    })
  }, [staffItems, searchQuery, statusFilter])

  const selectedStaff =
    staffItems.find((item) => item.branchStaffId === selectedStaffId) ??
    filteredStaff[0] ??
    null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Staff Management
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            {isOwnerWorkspace
              ? `Manage branch staff memberships, roles, overrides, and invitations for ${businessName}.`
              : `Manage branch staff for ${scopedBranchName} in ${businessName}. Branch Manager assignments require business ownership.`}
          </p>
        </div>

        {isOwnerWorkspace && branches.length > 0 && targetBranchId && (
          <div className="flex items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
            <label htmlFor="staff-branch-select" className="text-xs font-medium text-[#4B5563]">
              Branch:
            </label>
            <select
              id="staff-branch-select"
              value={targetBranchId}
              onChange={(event) => {
                setChosenBranchId(event.target.value)
                selectBranch(event.target.value)
                setPage(1)
                setSelectedStaffId(null)
              }}
              className="h-8 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                  {branch.isActive ? '' : ' (Inactive)'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {isOwnerWorkspace && branchesQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading branches"
          className="rounded-lg border border-[#E5E7EB] bg-white p-5"
        >
          <p className="text-xs text-[#6B7280]">Loading branches…</p>
        </div>
      ) : isOwnerWorkspace && branchesQuery.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          {branchesQuery.error instanceof Error
            ? branchesQuery.error.message
            : 'Unable to load branches.'}
        </div>
      ) : !targetBranchId ? (
        <EmptyState
          icon={GitBranch}
          title="Create a branch before managing staff"
          description="Staff memberships and invitations are scoped to specific branches."
          action={
            <Link
              to="/branches"
              className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Go to Branches
            </Link>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB]">
            <div className="flex gap-1" role="tablist" aria-label="Staff views">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'directory'}
                onClick={() => setActiveTab('directory')}
                className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeTab === 'directory'
                    ? 'border-[#2563EB] text-[#2563EB]'
                    : 'border-transparent text-[#6B7280] hover:text-[#0A0A0B]'
                }`}
              >
                Staff directory
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'invitations'}
                onClick={() => setActiveTab('invitations')}
                className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  activeTab === 'invitations'
                    ? 'border-[#2563EB] text-[#2563EB]'
                    : 'border-transparent text-[#6B7280] hover:text-[#0A0A0B]'
                }`}
              >
                Invitations
              </button>
            </div>

            {activeTab === 'directory' && (
              <div className="pb-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={isSuspended}
                  onClick={() => setShowAddPanel((prev) => !prev)}
                  leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  {showAddPanel ? 'Close form' : 'Add staff'}
                </Button>
              </div>
            )}
          </div>

          {activeTab === 'invitations' ? (
            <StaffInvitationsPanel
              key={`inv-${targetBranchId}`}
              businessId={businessId}
              branchId={targetBranchId}
              branchName={targetBranchName}
              isOwnerWorkspace={isOwnerWorkspace}
              isSuspended={isSuspended}
            />
          ) : (
            <div className="space-y-4">
              {showAddPanel && (
                <AddStaffPanel
                  businessId={businessId}
                  branchId={targetBranchId}
                  branchName={targetBranchName}
                  isOwnerWorkspace={isOwnerWorkspace}
                  isSuspended={isSuspended}
                  onClose={() => setShowAddPanel(false)}
                  onAdded={(staffId) => {
                    setShowAddPanel(false)
                    setSelectedStaffId(staffId)
                  }}
                />
              )}

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Filter by name, phone, or role…"
                    aria-label="Filter staff"
                    className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white pl-8 pr-3 text-xs text-[#0A0A0B] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <select
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(
                      event.target.value as 'ALL' | 'active' | 'inactive',
                    )
                  }
                  aria-label="Filter staff status"
                  className="h-9 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
                >
                  <option value="ALL">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              {staffQuery.isLoading ? (
                <div
                  role="status"
                  aria-label="Loading branch staff"
                  className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-2"
                >
                  <div className="h-4 w-40 animate-pulse rounded bg-[#F1F3F5]" />
                  <div className="h-20 w-full animate-pulse rounded bg-[#F7F8FA]" />
                </div>
              ) : staffQuery.isError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
                >
                  <span>
                    {staffQuery.error instanceof Error
                      ? staffQuery.error.message
                      : 'Unable to load branch staff.'}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void staffQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : staffItems.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title={`No staff assigned to ${targetBranchName}`}
                  description="Add an existing FLOWGUARD user directly or create an invitation from the Invitations tab."
                  action={
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSuspended}
                      onClick={() => setShowAddPanel(true)}
                      leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Add first staff member
                    </Button>
                  }
                />
              ) : (
                <div className="grid gap-6 lg:grid-cols-5">
                  <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white lg:col-span-2">
                    <div className="border-b border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                      Staff on {targetBranchName} ({filteredStaff.length})
                    </div>

                    {filteredStaff.length === 0 ? (
                      <p className="p-4 text-xs text-[#6B7280]">
                        No staff members match the current filter.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[#E5E7EB]">
                        {filteredStaff.map((member) => {
                          const isSelected =
                            selectedStaff?.branchStaffId === member.branchStaffId
                          return (
                            <li key={member.branchStaffId}>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedStaffId(member.branchStaffId)
                                }
                                className={`w-full px-4 py-3 text-left transition-colors ${
                                  isSelected
                                    ? 'bg-[#EFF6FF]/60'
                                    : 'hover:bg-[#FAFAFB]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-[#0A0A0B]">
                                    {member.user.fullName}
                                  </span>
                                  <Badge
                                    tone={
                                      member.status === 'active'
                                        ? 'success'
                                        : 'neutral'
                                    }
                                  >
                                    {member.status}
                                  </Badge>
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] text-[#6B7280]">
                                  {member.user.phone}
                                </p>
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {member.roles.map((role) => (
                                    <Badge key={role} tone="info">
                                      {role}
                                    </Badge>
                                  ))}
                                  {member.permissionOverrides.length > 0 && (
                                    <Badge tone="neutral">
                                      {member.permissionOverrides.length}{' '}
                                      override
                                      {member.permissionOverrides.length === 1
                                        ? ''
                                        : 's'}
                                    </Badge>
                                  )}
                                </div>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    {pagination && pagination.totalPages > 1 && (
                      <div className="flex items-center justify-between border-t border-[#E5E7EB] px-4 py-2.5 text-xs text-[#6B7280]">
                        <span>
                          Page {pagination.page} / {pagination.totalPages}
                        </span>
                        <div className="flex gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={pagination.page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                          >
                            Prev
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={!pagination.hasNext}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-3">
                    {selectedStaff && (
                      <StaffDetailPanel
                        businessId={businessId}
                        branchId={targetBranchId}
                        staff={selectedStaff}
                        isOwnerWorkspace={isOwnerWorkspace}
                        isSuspended={isSuspended}
                        onRemoved={() => setSelectedStaffId(null)}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function StaffPage() {
  const { activeWorkspace } = useWorkspace()

  if (!activeWorkspace) {
    return null
  }

  return (
    <StaffWorkspaceView
      key={activeWorkspace.key}
      businessId={activeWorkspace.businessId}
      businessName={activeWorkspace.businessName}
      isOwnerWorkspace={activeWorkspace.kind === 'OWNER'}
      scopedBranchId={
        activeWorkspace.kind === 'STAFF' ? activeWorkspace.branchId : null
      }
      scopedBranchName={
        activeWorkspace.kind === 'STAFF' ? activeWorkspace.branchName : null
      }
      isSuspended={activeWorkspace.verificationStatus === 'SUSPENDED'}
    />
  )
}
