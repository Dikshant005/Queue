import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, GitBranch } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import {
  AppointmentActionDialog,
  type AppointmentDialogMode,
} from '@/features/appointments/components/AppointmentActionDialog'
import { AppointmentDetailPanel } from '@/features/appointments/components/AppointmentDetailPanel'
import {
  AppointmentsFilterBar,
  type AppointmentsFilterState,
} from '@/features/appointments/components/AppointmentsFilterBar'
import { AppointmentsTable } from '@/features/appointments/components/AppointmentsTable'
import {
  useAppointmentCheckInMutation,
  useAppointmentFilterStaffQuery,
  useBranchAppointmentDetailQuery,
  useBranchAppointmentsQuery,
  useCancelAppointmentMutation,
  useCompleteAppointmentMutation,
  useMarkAppointmentNoShowMutation,
} from '@/features/appointments/hooks/useAppointmentQueries'
import { getCheckInErrorToast } from '@/features/queue/hooks/useQueueQueries'
import { useBranchesQuery } from '@/features/business/hooks/useBusinessSetupQueries'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'

const INITIAL_FILTERS: AppointmentsFilterState = {
  date: '',
  fromDate: '',
  toDate: '',
  status: '',
  staffId: '',
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'Appointment operation failed.'
}

function BranchAppointmentsWorkspace({
  branchId,
  branchName,
}: {
  branchId: string
  branchName: string
}) {
  const { showToast } = useToast()
  const { hasPermission } = useWorkspace()

  const canManageAppointments = hasPermission('MANAGE_APPOINTMENTS')
  const canCheckInAppointments = hasPermission('CHECK_IN_APPOINTMENTS')

  const [filters, setFilters] =
    useState<AppointmentsFilterState>(INITIAL_FILTERS)
  const [page, setPage] = useState(1)
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<
    string | null
  >(null)
  const [dialogMode, setDialogMode] = useState<AppointmentDialogMode | null>(
    null,
  )
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [checkingInKey, setCheckingInKey] = useState<string | null>(null)

  const dateRangeError =
    filters.fromDate && filters.toDate && filters.fromDate > filters.toDate
      ? 'From date must be on or before To date.'
      : null

  const appointmentsQuery = useBranchAppointmentsQuery(
    branchId,
    {
      page,
      limit: 20,
      ...(filters.date ? { date: filters.date } : {}),
      ...(!filters.date && filters.fromDate
        ? { fromDate: filters.fromDate }
        : {}),
      ...(!filters.date && filters.toDate ? { toDate: filters.toDate } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.staffId ? { staffId: filters.staffId } : {}),
    },
    { enabled: canManageAppointments && !dateRangeError },
  )

  const staffFilterQuery = useAppointmentFilterStaffQuery(branchId, {
    enabled: canManageAppointments,
  })

  const appointments = appointmentsQuery.data?.items ?? []
  const effectiveSelectedId =
    selectedAppointmentId &&
    appointments.some((apt) => apt.id === selectedAppointmentId)
      ? selectedAppointmentId
      : appointments[0]?.id ?? null

  const detailQuery = useBranchAppointmentDetailQuery(
    branchId,
    effectiveSelectedId,
    { enabled: canManageAppointments && Boolean(effectiveSelectedId) },
  )

  const cancelMutation = useCancelAppointmentMutation(branchId)
  const completeMutation = useCompleteAppointmentMutation(branchId)
  const noShowMutation = useMarkAppointmentNoShowMutation(branchId)
  const checkInMutation = useAppointmentCheckInMutation(branchId)

  const isMutatingLifecycle =
    cancelMutation.isPending ||
    completeMutation.isPending ||
    noShowMutation.isPending

  const handleLifecycleSubmit = async (payload: {
    reason: string
    notes?: string
  }) => {
    if (!dialogMode || !effectiveSelectedId) {
      return
    }
    setDialogError(null)
    try {
      if (dialogMode === 'cancel') {
        await cancelMutation.mutateAsync({
          appointmentId: effectiveSelectedId,
          payload: { reason: payload.reason, notes: payload.notes },
        })
        showToast({ title: 'Appointment cancelled', tone: 'info' })
      } else if (dialogMode === 'complete') {
        await completeMutation.mutateAsync({
          appointmentId: effectiveSelectedId,
          payload: {
            ...(payload.reason ? { reason: payload.reason } : {}),
            ...(payload.notes ? { notes: payload.notes } : {}),
          },
        })
        showToast({ title: 'Appointment marked completed', tone: 'success' })
      } else {
        await noShowMutation.mutateAsync({
          appointmentId: effectiveSelectedId,
          payload: {
            ...(payload.reason ? { reason: payload.reason } : {}),
            ...(payload.notes ? { notes: payload.notes } : {}),
          },
        })
        showToast({ title: 'Appointment marked no-show', tone: 'info' })
      }
      setDialogMode(null)
    } catch (error) {
      const message = extractErrorMessage(error)
      setDialogError(message)
      showToast({
        title: 'Appointment update failed',
        description: message,
        tone: 'danger',
      })
    }
  }

  const handleCheckInService = async (
    appointmentId: string,
    appointmentServiceId: string,
  ) => {
    const key = `${appointmentId}:${appointmentServiceId}`
    if (checkingInKey === key) {
      return
    }
    setCheckingInKey(key)
    try {
      const result = await checkInMutation.mutateAsync({
        appointmentId,
        appointmentServiceId,
      })
      showToast({
        title: result.token
          ? `Checked in — Token ${result.token.display}`
          : 'Appointment service checked in',
        description: `Queue entry status: ${result.entry.status}.`,
        tone: 'success',
      })
    } catch (error) {
      showToast(getCheckInErrorToast(error, 'Check-in failed'))
    } finally {
      setCheckingInKey(null)
    }
  }

  const handleRefreshAll = () => {
    void appointmentsQuery.refetch()
    if (effectiveSelectedId) {
      void detailQuery.refetch()
    }
  }

  const activeBookingNumber =
    detailQuery.data?.bookingNumber ??
    appointments.find((apt) => apt.id === effectiveSelectedId)?.bookingNumber ??
    ''

  return (
    <div className="space-y-4">
      <AppointmentsFilterBar
        filters={filters}
        staffOptions={staffFilterQuery.data?.items ?? []}
        dateRangeError={dateRangeError}
        isFetching={appointmentsQuery.isFetching || detailQuery.isFetching}
        onFiltersChange={(next) => {
          setFilters(next)
          setPage(1)
        }}
        onClearFilters={() => {
          setFilters(INITIAL_FILTERS)
          setPage(1)
        }}
        onRefresh={handleRefreshAll}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <AppointmentsTable
            branchName={branchName}
            timezone={appointmentsQuery.data?.timezone ?? null}
            appointments={appointments}
            pagination={appointmentsQuery.data?.pagination}
            selectedAppointmentId={effectiveSelectedId}
            isLoading={appointmentsQuery.isLoading}
            isError={appointmentsQuery.isError}
            errorMessage={
              appointmentsQuery.isError
                ? extractErrorMessage(appointmentsQuery.error)
                : null
            }
            page={page}
            onSelectAppointment={setSelectedAppointmentId}
            onPageChange={setPage}
            onRetry={() => void appointmentsQuery.refetch()}
          />
        </div>

        <div className="xl:col-span-5">
          <AppointmentDetailPanel
            branchName={branchName}
            detail={detailQuery.data}
            selectedAppointmentId={effectiveSelectedId}
            isLoading={detailQuery.isLoading}
            isError={detailQuery.isError}
            errorMessage={
              detailQuery.isError
                ? extractErrorMessage(detailQuery.error)
                : null
            }
            canManageAppointments={canManageAppointments}
            canCheckInAppointments={canCheckInAppointments}
            isMutatingLifecycle={isMutatingLifecycle}
            checkingInKey={checkingInKey}
            onRetry={() => void detailQuery.refetch()}
            onOpenLifecycleAction={(mode) => {
              setDialogError(null)
              setDialogMode(mode)
            }}
            onCheckInService={handleCheckInService}
          />
        </div>
      </div>

      <AppointmentActionDialog
        key={dialogMode ?? 'closed'}
        mode={dialogMode}
        bookingNumber={activeBookingNumber}
        isLoading={isMutatingLifecycle}
        errorMessage={dialogError}
        onClose={() => {
          if (!isMutatingLifecycle) {
            setDialogMode(null)
            setDialogError(null)
          }
        }}
        onSubmit={handleLifecycleSubmit}
      />
    </div>
  )
}

export function AppointmentsPage() {
  const { activeWorkspace, activeBranchId, selectBranch } = useWorkspace()

  const isOwnerWorkspace = activeWorkspace?.kind === 'OWNER'
  const branchesQuery = useBranchesQuery(
    isOwnerWorkspace ? activeWorkspace.businessId : null,
  )

  if (!activeWorkspace) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="No active business or branch workspace"
        description="Select a business or branch workspace to view and manage appointments."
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
            Appointments
          </h1>
          <p className="text-xs text-[#6B7280]">
            Branch booking schedule, snapshot services, lifecycle transitions,
            and queue check-in operations.
          </p>
        </div>

        {isOwnerWorkspace && ownerBranches.length > 0 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="appointments-branch-selector"
              className="text-xs font-medium text-[#374151]"
            >
              Branch
            </label>
            <select
              id="appointments-branch-selector"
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
          description="Create at least one branch for this business before managing appointments."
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
        <BranchAppointmentsWorkspace
          key={`${activeWorkspace.key}:${targetBranchId}`}
          branchId={targetBranchId}
          branchName={targetBranchName}
        />
      )}
    </div>
  )
}
