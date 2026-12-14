import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarOff,
  Clock,
  GitBranch,
  SlidersHorizontal,
  UserCog,
} from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { useBranchesQuery } from '@/features/business/hooks/useBusinessSetupQueries'
import { AppointmentConfigurationPanel } from '@/features/settings/components/AppointmentConfigurationPanel'
import { BranchClosuresPanel } from '@/features/settings/components/BranchClosuresPanel'
import { OperatingHoursPanel } from '@/features/settings/components/OperatingHoursPanel'
import { StaffAvailabilityPanel } from '@/features/settings/components/StaffAvailabilityPanel'
import {
  useBranchAppointmentConfigQuery,
  useBranchOperatingHoursQuery,
} from '@/features/settings/hooks/useSettingsQueries'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'

type SettingsTab = 'appointments' | 'hours' | 'closures' | 'staff'

const SETTINGS_TABS: ReadonlyArray<{
  id: SettingsTab
  label: string
  icon: typeof SlidersHorizontal
}> = [
  { id: 'appointments', label: 'Appointment rules', icon: SlidersHorizontal },
  { id: 'hours', label: 'Operating hours', icon: Clock },
  { id: 'closures', label: 'Closures & holidays', icon: CalendarOff },
  { id: 'staff', label: 'Staff availability', icon: UserCog },
]

function BranchSettingsWorkspace({
  businessId,
  branchId,
  branchName,
  canReadBusinessBranchServices,
  isSuspended,
}: {
  businessId: string
  branchId: string
  branchName: string
  canReadBusinessBranchServices: boolean
  isSuspended: boolean
}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appointments')

  const configQuery = useBranchAppointmentConfigQuery(branchId)
  const operatingHoursQuery = useBranchOperatingHoursQuery(branchId, {
    enabled: activeTab === 'hours',
  })

  const branchTimezone = configQuery.data?.configuration?.timezone ?? null

  return (
    <div className="space-y-4">
      {isSuspended && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          This business is suspended. Branch configuration changes are disabled.
        </div>
      )}

      <div
        role="tablist"
        aria-label="Branch settings sections"
        className="flex flex-wrap gap-1.5 border-b border-[#E5E7EB] pb-2"
      >
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[#0A0A0B] text-white'
                  : 'bg-[#F1F3F5] text-[#374151] hover:bg-[#E5E7EB]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'appointments' && (
        <AppointmentConfigurationPanel
          branchId={branchId}
          branchName={branchName}
          configuration={configQuery.data?.configuration}
          isLoading={configQuery.isLoading}
          isError={configQuery.isError}
          errorMessage={
            configQuery.error instanceof Error
              ? configQuery.error.message
              : null
          }
          isSuspended={isSuspended}
          onRetry={() => void configQuery.refetch()}
        />
      )}

      {activeTab === 'hours' && (
        <OperatingHoursPanel
          branchId={branchId}
          branchName={branchName}
          timezone={branchTimezone}
          items={operatingHoursQuery.data?.items ?? []}
          isLoading={operatingHoursQuery.isLoading}
          isError={operatingHoursQuery.isError}
          errorMessage={
            operatingHoursQuery.error instanceof Error
              ? operatingHoursQuery.error.message
              : null
          }
          isSuspended={isSuspended}
          onRetry={() => void operatingHoursQuery.refetch()}
        />
      )}

      {activeTab === 'closures' && (
        <BranchClosuresPanel
          branchId={branchId}
          branchName={branchName}
          timezone={branchTimezone}
          isSuspended={isSuspended}
        />
      )}

      {activeTab === 'staff' && (
        <StaffAvailabilityPanel
          businessId={businessId}
          branchId={branchId}
          branchName={branchName}
          canReadBusinessBranchServices={canReadBusinessBranchServices}
          isSuspended={isSuspended}
        />
      )}
    </div>
  )
}

export function BranchSettingsPage() {
  const { activeWorkspace, activeBranchId, selectBranch } = useWorkspace()

  const isOwnerWorkspace = activeWorkspace?.kind === 'OWNER'
  const branchesQuery = useBranchesQuery(
    isOwnerWorkspace ? activeWorkspace.businessId : null,
  )

  if (!activeWorkspace) {
    return (
      <EmptyState
        icon={SlidersHorizontal}
        title="No active business or branch workspace"
        description="Select a business or branch workspace before configuring branch scheduling settings."
        action={
          <Link
            to="/dashboard"
            className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            Return to overview
          </Link>
        }
      />
    )
  }

  const canReadBusinessBranchServices =
    isOwnerWorkspace || activeWorkspace.roles.includes('BRANCH_MANAGER')

  const ownerBranches = branchesQuery.data?.items ?? []
  const targetBranchId =
    activeWorkspace.kind === 'STAFF'
      ? activeWorkspace.branchId
      : activeBranchId ?? ownerBranches[0]?.id ?? null

  const targetBranchName =
    activeWorkspace.kind === 'STAFF'
      ? activeWorkspace.branchName
      : ownerBranches.find((b) => b.id === targetBranchId)?.name ??
        activeWorkspace.branches.find((b) => b.branchId === targetBranchId)
          ?.name ??
        'Branch'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Branch Settings &amp; Availability
          </h1>
          <p className="text-xs text-[#6B7280]">
            Configure appointment rules, operating hours, holiday closures, and
            staff schedules for {targetBranchName}.
          </p>
        </div>

        {isOwnerWorkspace && ownerBranches.length > 0 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="settings-branch-selector"
              className="text-xs font-medium text-[#374151]"
            >
              Branch
            </label>
            <select
              id="settings-branch-selector"
              value={targetBranchId ?? ''}
              onChange={(e) => selectBranch(e.target.value)}
              className="h-9 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
            >
              {ownerBranches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!targetBranchId ? (
        <EmptyState
          icon={GitBranch}
          title="No branch available"
          description="Create at least one branch before configuring operating hours, closures, and appointment rules."
          action={
            <Link
              to="/branches"
              className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Manage branches
            </Link>
          }
        />
      ) : (
        <BranchSettingsWorkspace
          key={`${activeWorkspace.key}:${targetBranchId}`}
          businessId={activeWorkspace.businessId}
          branchId={targetBranchId}
          branchName={targetBranchName}
          canReadBusinessBranchServices={canReadBusinessBranchServices}
          isSuspended={
            activeWorkspace.verificationStatus === 'SUSPENDED' ||
            activeWorkspace.operationalStatus === 'suspended'
          }
        />
      )}
    </div>
  )
}
