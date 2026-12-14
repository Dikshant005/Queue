import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GitBranch, ListOrdered } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import {
  useBranchesQuery,
  useBranchServicesQuery,
} from '@/features/business/hooks/useBusinessSetupQueries'
import {
  ActiveEntryWorkbench,
  type OperationalStatusPreset,
} from '@/features/queue/components/ActiveEntryWorkbench'
import { AppointmentCheckInPanel } from '@/features/queue/components/AppointmentCheckInPanel'
import { LaneOperationsGrid } from '@/features/queue/components/LaneOperationsGrid'
import { PendingRequestsPanel } from '@/features/queue/components/PendingRequestsPanel'
import { QueueConfigurationModal } from '@/features/queue/components/QueueConfigurationModal'
import { SessionOverviewBar } from '@/features/queue/components/SessionOverviewBar'
import {
  getCheckInErrorToast,
  useAppointmentCheckInMutation,
  useApproveQueueEntryMutation,
  useAssignQueueStaffMutation,
  useBranchQueueConfigurationQuery,
  useCallNextQueueEntryMutation,
  useCancelQueueEntryMutation,
  useCompleteQueueServiceMutation,
  useConfirmedAppointmentsQuery,
  useConfirmPresenceMutation,
  useDeclineQueueEntryMutation,
  useIssueTokenMutation,
  useLanePauseMutation,
  useOperationalQueueEntriesQuery,
  usePendingQueueEntriesQuery,
  usePublicBranchQueueQuery,
  useReassignQueueStaffMutation,
  useSessionLifecycleMutation,
  useSkipQueueEntryMutation,
  useStartQueueServiceMutation,
  useUpdateBranchServiceQueueStatusMutation,
  useUpdateQueueConfigurationMutation,
  useUpdateQueueLaneCapacityMutation,
} from '@/features/queue/hooks/useQueueQueries'
import { useBranchStaffQuery } from '@/features/staff/hooks/useStaffQueries'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'
import type {
  PendingQueueEntry,
  QueueEntryStatus,
  UpdateBranchQueueConfigurationPayload,
} from '@/types/queue'

const OPERATIONAL_STATUS_MAP: Record<
  OperationalStatusPreset,
  QueueEntryStatus[]
> = {
  ACTIVE: ['WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE'],
  WAITING: ['WAITING'],
  CALLED: ['CALLED'],
  READY_FOR_SERVICE: ['READY_FOR_SERVICE'],
  IN_SERVICE: ['IN_SERVICE'],
  PENDING_APPROVAL: ['PENDING_APPROVAL'],
  TERMINAL: ['COMPLETED', 'CANCELLED', 'DECLINED', 'NO_SHOW'],
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'Queue operation failed.'
}

function BranchQueueWorkspace({
  businessId,
  branchId,
  branchName,
  isSuspended,
}: {
  businessId: string
  branchId: string
  branchName: string
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const { activeWorkspace, hasPermission } = useWorkspace()

  const canReadConfig =
    hasPermission('MANAGE_SESSIONS') ||
    hasPermission('MANAGE_LANES') ||
    hasPermission('MANAGE_CAPACITY')
  const canManageSessions = hasPermission('MANAGE_SESSIONS')
  const canManageLanes = hasPermission('MANAGE_LANES')
  const canManageCapacity = hasPermission('MANAGE_CAPACITY')
  const canReviewRequests = hasPermission('REVIEW_REQUESTS')
  const canApproveRequests = hasPermission('APPROVE_REQUESTS')
  const canDeclineRequests = hasPermission('DECLINE_REQUESTS')
  const canCallTokens = hasPermission('CALL_TOKENS')
  const canIssueTokens = hasPermission('ISSUE_TOKENS')
  const canSkipTokens = hasPermission('SKIP_TOKENS')
  const canConfirmPresence = hasPermission('CONFIRM_PRESENCE')
  const canAssignStaff = hasPermission('ASSIGN_STAFF')
  const canReassignStaff = hasPermission('REASSIGN_STAFF')
  const canExecuteService = hasPermission('EXECUTE_SERVICE')
  const canCancelEntries = hasPermission('CANCEL_ENTRIES')
  const canCheckInAppointments = hasPermission('CHECK_IN_APPOINTMENTS')
  const canManageAppointments = hasPermission('MANAGE_APPOINTMENTS')

  const hasManagementOversight =
    activeWorkspace?.kind === 'OWNER' ||
    (activeWorkspace?.kind === 'STAFF' &&
      activeWorkspace.roles.includes('BRANCH_MANAGER'))
  const isServiceStaffRole =
    activeWorkspace?.kind === 'STAFF' &&
    activeWorkspace.roles.includes('SERVICE_STAFF')
  const currentBranchStaffId =
    activeWorkspace?.kind === 'STAFF' ? activeWorkspace.branchStaffId : null
  const canReadStaffList =
    hasManagementOversight && (canAssignStaff || canReassignStaff)

  const [autoRefresh, setAutoRefresh] = useState(true)
  const [pendingPage, setPendingPage] = useState(1)
  const [statusPreset, setStatusPreset] =
    useState<OperationalStatusPreset>('ACTIVE')
  const [selectedLaneId, setSelectedLaneId] = useState('')
  const [operationalPage, setOperationalPage] = useState(1)
  const [appointmentDate, setAppointmentDate] = useState('')
  const [showConfigModal, setShowConfigModal] = useState(false)
  const [configModalVersion, setConfigModalVersion] = useState(0)

  const [callingLaneId, setCallingLaneId] = useState<string | null>(null)
  const [pausingLaneId, setPausingLaneId] = useState<string | null>(null)
  const [updatingCapacityLaneId, setUpdatingCapacityLaneId] = useState<
    string | null
  >(null)
  const [reviewingEntryId, setReviewingEntryId] = useState<string | null>(null)
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null)
  const [checkingInKey, setCheckingInKey] = useState<string | null>(null)

  const configQuery = useBranchQueueConfigurationQuery(branchId, {
    enabled: canReadConfig,
    autoRefresh,
  })
  const publicQuery = usePublicBranchQueueQuery(branchId, {
    enabled: true,
    autoRefresh,
  })
  const pendingQuery = usePendingQueueEntriesQuery(branchId, pendingPage, {
    enabled: canReviewRequests,
    autoRefresh,
  })
  const operationalQuery = useOperationalQueueEntriesQuery(
    branchId,
    {
      status: OPERATIONAL_STATUS_MAP[statusPreset],
      laneId: selectedLaneId || undefined,
      page: operationalPage,
      limit: 20,
    },
    {
      enabled: true,
      autoRefresh,
    },
  )
  const appointmentsQuery = useConfirmedAppointmentsQuery(branchId, 1, {
    enabled: canCheckInAppointments && canManageAppointments,
    autoRefresh,
    date: appointmentDate || undefined,
  })
  const canReadBranchServices = hasManagementOversight && canManageCapacity
  const branchServicesQuery = useBranchServicesQuery(
    canReadBranchServices ? businessId : null,
    canReadBranchServices ? branchId : null,
  )
  const branchStaffQuery = useBranchStaffQuery(
    canReadStaffList ? businessId : null,
    canReadStaffList ? branchId : null,
    1,
  )

  const updateConfigMutation = useUpdateQueueConfigurationMutation(branchId)
  const updateCapacityMutation = useUpdateQueueLaneCapacityMutation(branchId)
  const updateServiceQueueMutation = useUpdateBranchServiceQueueStatusMutation(
    branchId,
    businessId,
  )
  const sessionMutation = useSessionLifecycleMutation(branchId)
  const lanePauseMutation = useLanePauseMutation(branchId)
  const approveMutation = useApproveQueueEntryMutation(branchId)
  const declineMutation = useDeclineQueueEntryMutation(branchId)
  const callNextMutation = useCallNextQueueEntryMutation(branchId)
  const issueTokenMutation = useIssueTokenMutation(branchId)
  const skipMutation = useSkipQueueEntryMutation(branchId)
  const confirmPresenceMutation = useConfirmPresenceMutation(branchId)
  const assignStaffMutation = useAssignQueueStaffMutation(branchId)
  const reassignStaffMutation = useReassignQueueStaffMutation(branchId)
  const startServiceMutation = useStartQueueServiceMutation(branchId)
  const completeServiceMutation = useCompleteQueueServiceMutation(branchId)
  const cancelEntryMutation = useCancelQueueEntryMutation(branchId)
  const checkInMutation = useAppointmentCheckInMutation(branchId)

  const latestDataUpdatedAt = useMemo(() => {
    const timestamps = [
      configQuery.dataUpdatedAt,
      publicQuery.dataUpdatedAt,
      pendingQuery.dataUpdatedAt,
      operationalQuery.dataUpdatedAt,
      appointmentsQuery.dataUpdatedAt,
    ].filter((t) => t > 0)
    if (timestamps.length === 0) {
      return null
    }
    return new Date(Math.max(...timestamps))
  }, [
    configQuery.dataUpdatedAt,
    publicQuery.dataUpdatedAt,
    pendingQuery.dataUpdatedAt,
    operationalQuery.dataUpdatedAt,
    appointmentsQuery.dataUpdatedAt,
  ])

  const handleRefreshAll = () => {
    if (canReadConfig) void configQuery.refetch()
    void publicQuery.refetch()
    void operationalQuery.refetch()
    if (canReviewRequests) void pendingQuery.refetch()
    if (canCheckInAppointments && canManageAppointments) {
      void appointmentsQuery.refetch()
    }
  }

  const handleSessionAction = async (
    action: 'open' | 'stop-incoming' | 'resume-incoming' | 'close',
    reason?: string,
  ) => {
    try {
      await sessionMutation.mutateAsync({ action, reason })
      const labels: Record<typeof action, string> = {
        open: 'Queue session opened',
        'stop-incoming': 'Incoming queue requests stopped',
        'resume-incoming': 'Incoming queue requests resumed',
        close: 'Queue session closed',
      }
      showToast({ title: labels[action], tone: 'success' })
    } catch (error) {
      showToast({
        title: 'Session action failed',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    }
  }

  const handleSaveConfig = async (
    payload: UpdateBranchQueueConfigurationPayload,
  ) => {
    try {
      await updateConfigMutation.mutateAsync(payload)
      setShowConfigModal(false)
      showToast({ title: 'Queue configuration saved', tone: 'success' })
    } catch (error) {
      showToast({
        title: 'Failed to save configuration',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    }
  }

  const handleToggleServiceQueue = async (
    branchServiceId: string,
    nextQueueEnabled: boolean,
  ) => {
    try {
      await updateServiceQueueMutation.mutateAsync({
        branchServiceId,
        payload: { queueEnabled: nextQueueEnabled },
      })
      showToast({
        title: nextQueueEnabled
          ? 'Service enabled for queue'
          : 'Service disabled for queue',
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Failed to update branch service',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    }
  }

  const handleCallNext = async (laneId: string) => {
    setCallingLaneId(laneId)
    try {
      const result = await callNextMutation.mutateAsync(laneId)
      showToast({
        title: `Called token ${result.token.display}`,
        description: `Presence deadline set in ${result.lane.name ?? 'lane'}.`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to call next token',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setCallingLaneId(null)
    }
  }

  const handlePauseLane = async (laneId: string, reason?: string) => {
    setPausingLaneId(laneId)
    try {
      const res = await lanePauseMutation.mutateAsync({
        laneId,
        action: 'pause',
        reason,
      })
      showToast({
        title: `${res.lane.name ?? 'Lane'} paused`,
        tone: 'warning',
      })
    } catch (error) {
      showToast({
        title: 'Unable to pause lane',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setPausingLaneId(null)
    }
  }

  const handleResumeLane = async (laneId: string, reason?: string) => {
    setPausingLaneId(laneId)
    try {
      const res = await lanePauseMutation.mutateAsync({
        laneId,
        action: 'resume',
        reason,
      })
      showToast({
        title: `${res.lane.name ?? 'Lane'} resumed`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to resume lane',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setPausingLaneId(null)
    }
  }

  const handleUpdateCapacity = async (
    laneId: string,
    capacity: number,
    reason: string,
  ) => {
    setUpdatingCapacityLaneId(laneId)
    try {
      await updateCapacityMutation.mutateAsync({
        laneId,
        payload: { capacity, reason },
      })
      showToast({
        title: `Lane capacity updated to ${capacity}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to update capacity',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setUpdatingCapacityLaneId(null)
    }
  }

  const handleApprove = async (entry: PendingQueueEntry) => {
    setReviewingEntryId(entry.id)
    try {
      const result = await approveMutation.mutateAsync(entry.id)
      showToast({
        title: 'Request approved',
        description: `Moved to WAITING (${result.reservedCount} reserved). Issue a token next.`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to approve request',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setReviewingEntryId(null)
    }
  }

  const handleDecline = async (entry: PendingQueueEntry, reason?: string) => {
    setReviewingEntryId(entry.id)
    try {
      await declineMutation.mutateAsync({ entryId: entry.id, reason })
      showToast({ title: 'Request declined', tone: 'info' })
    } catch (error) {
      showToast({
        title: 'Unable to decline request',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setReviewingEntryId(null)
    }
  }

  const handleIssueToken = async (entryId: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await issueTokenMutation.mutateAsync(entryId)
      showToast({
        title: `Issued token ${result.token.display}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to issue token',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleConfirmPresence = async (entryId: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await confirmPresenceMutation.mutateAsync(entryId)
      showToast({
        title: `Presence confirmed for ${result.token.display}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to confirm presence',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleSkipEntry = async (entryId: string, reason?: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await skipMutation.mutateAsync({ entryId, reason })
      showToast({
        title: `Token ${result.token.display} skipped`,
        description: `Returned to WAITING (position #${result.queuePosition}).`,
        tone: 'warning',
      })
    } catch (error) {
      showToast({
        title: 'Unable to skip token',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleAssignStaff = async (entryId: string, staffId: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await assignStaffMutation.mutateAsync({ entryId, staffId })
      showToast({
        title: `Assigned staff for ${result.token.display}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to assign staff',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleReassignStaff = async (
    entryId: string,
    staffId: string,
    reason?: string,
  ) => {
    setBusyEntryId(entryId)
    try {
      const result = await reassignStaffMutation.mutateAsync({
        entryId,
        staffId,
        reason,
      })
      showToast({
        title: `Reassigned staff for ${result.token.display}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to reassign staff',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleStartService = async (entryId: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await startServiceMutation.mutateAsync(entryId)
      showToast({
        title: `Started service for ${result.token.display}`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to start service',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleCompleteService = async (entryId: string) => {
    setBusyEntryId(entryId)
    try {
      const result = await completeServiceMutation.mutateAsync(entryId)
      showToast({
        title: `Completed service for ${result.token.display}`,
        description: `Lane reserved count now ${result.reservedCount}.`,
        tone: 'success',
      })
    } catch (error) {
      showToast({
        title: 'Unable to complete service',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleCancelEntry = async (entryId: string, reason?: string) => {
    setBusyEntryId(entryId)
    try {
      await cancelEntryMutation.mutateAsync({ entryId, reason })
      showToast({
        title: 'Queue entry cancelled',
        tone: 'info',
      })
    } catch (error) {
      showToast({
        title: 'Unable to cancel queue entry',
        description: extractErrorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusyEntryId(null)
    }
  }

  const handleAppointmentCheckIn = async (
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
          : 'Appointment checked into queue',
        tone: 'success',
      })
    } catch (error) {
      showToast(getCheckInErrorToast(error, 'Unable to check in appointment'))
    } finally {
      setCheckingInKey(null)
    }
  }

  const isAnyFetching =
    configQuery.isFetching ||
    publicQuery.isFetching ||
    pendingQuery.isFetching ||
    operationalQuery.isFetching ||
    appointmentsQuery.isFetching

  return (
    <div className="space-y-4">
      {isSuspended && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          This business is currently suspended. Operational state changes may be
          blocked by the backend.
        </div>
      )}

      <SessionOverviewBar
        branchName={branchName}
        configData={configQuery.data}
        publicData={publicQuery.data}
        canReadConfig={canReadConfig}
        canManageSessions={canManageSessions}
        canManageCapacity={canManageCapacity}
        autoRefresh={autoRefresh}
        isFetching={isAnyFetching}
        isSessionMutating={sessionMutation.isPending}
        lastUpdatedAt={latestDataUpdatedAt}
        onToggleAutoRefresh={() => setAutoRefresh((prev) => !prev)}
        onRefreshNow={handleRefreshAll}
        onSessionAction={handleSessionAction}
        onOpenConfigModal={() => {
          setConfigModalVersion((v) => v + 1)
          setShowConfigModal(true)
        }}
      />

      {canReadConfig && configQuery.isError && (
        <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          {extractErrorMessage(configQuery.error)}
        </div>
      )}

      <LaneOperationsGrid
        configData={configQuery.data}
        publicData={publicQuery.data}
        canManageLanes={canManageLanes}
        canManageCapacity={canManageCapacity}
        canCallTokens={canCallTokens}
        callingLaneId={callingLaneId}
        pausingLaneId={pausingLaneId}
        updatingCapacityLaneId={updatingCapacityLaneId}
        onCallNext={handleCallNext}
        onPauseLane={handlePauseLane}
        onResumeLane={handleResumeLane}
        onUpdateCapacity={handleUpdateCapacity}
      />

      {canReviewRequests && (
        <PendingRequestsPanel
          data={pendingQuery.data}
          isLoading={pendingQuery.isLoading}
          isError={pendingQuery.isError}
          errorMessage={
            pendingQuery.isError
              ? extractErrorMessage(pendingQuery.error)
              : null
          }
          page={pendingPage}
          canApprove={canApproveRequests}
          canDecline={canDeclineRequests}
          reviewingEntryId={reviewingEntryId}
          onPageChange={setPendingPage}
          onApprove={handleApprove}
          onDecline={handleDecline}
        />
      )}

      <ActiveEntryWorkbench
        entries={operationalQuery.data?.items ?? []}
        pagination={operationalQuery.data?.pagination}
        isLoading={operationalQuery.isLoading}
        isError={operationalQuery.isError}
        errorMessage={
          operationalQuery.isError
            ? extractErrorMessage(operationalQuery.error)
            : null
        }
        lanes={operationalQuery.data?.lanes ?? []}
        statusPreset={statusPreset}
        selectedLaneId={selectedLaneId}
        page={operationalPage}
        branchStaff={branchStaffQuery.data?.items ?? []}
        canReadStaffList={canReadStaffList && !branchStaffQuery.isError}
        currentBranchStaffId={currentBranchStaffId}
        hasManagementOversight={hasManagementOversight}
        isServiceStaffRole={isServiceStaffRole}
        canIssueTokens={canIssueTokens}
        canSkipTokens={canSkipTokens}
        canConfirmPresence={canConfirmPresence}
        canAssignStaff={canAssignStaff}
        canReassignStaff={canReassignStaff}
        canExecuteService={canExecuteService}
        canCancelEntries={canCancelEntries}
        busyEntryId={busyEntryId}
        onStatusPresetChange={(nextPreset) => {
          setStatusPreset(nextPreset)
          setOperationalPage(1)
        }}
        onLaneFilterChange={(nextLaneId) => {
          setSelectedLaneId(nextLaneId)
          setOperationalPage(1)
        }}
        onPageChange={setOperationalPage}
        onIssueToken={handleIssueToken}
        onConfirmPresence={handleConfirmPresence}
        onSkipEntry={handleSkipEntry}
        onAssignStaff={handleAssignStaff}
        onReassignStaff={handleReassignStaff}
        onStartService={handleStartService}
        onCompleteService={handleCompleteService}
        onCancelEntry={handleCancelEntry}
      />

      {canCheckInAppointments && (
        <AppointmentCheckInPanel
          canBrowseAppointments={canManageAppointments}
          appointmentsData={appointmentsQuery.data}
          isLoading={appointmentsQuery.isLoading}
          isCheckingInKey={checkingInKey}
          dateFilter={appointmentDate}
          onDateFilterChange={setAppointmentDate}
          onCheckIn={handleAppointmentCheckIn}
        />
      )}

      {showConfigModal && configQuery.data && (
        <QueueConfigurationModal
          key={`${branchId}:${configModalVersion}`}
          configData={configQuery.data}
          publicData={publicQuery.data}
          branchServices={branchServicesQuery.data?.items ?? []}
          isSaving={updateConfigMutation.isPending}
          isUpdatingService={updateServiceQueueMutation.isPending}
          onClose={() => setShowConfigModal(false)}
          onSaveConfig={handleSaveConfig}
          onToggleServiceQueue={handleToggleServiceQueue}
        />
      )}
    </div>
  )
}

export function QueuePage() {
  const { activeWorkspace, activeBranchId, selectBranch } = useWorkspace()

  const isOwnerWorkspace = activeWorkspace?.kind === 'OWNER'
  const branchesQuery = useBranchesQuery(
    isOwnerWorkspace ? activeWorkspace.businessId : null,
  )

  if (!activeWorkspace) {
    return (
      <div className="space-y-4">
        <EmptyState
          icon={ListOrdered}
          title="No active business or branch workspace"
          description="Select a business or branch workspace to manage queue sessions, lanes, and tokens."
          action={
            <Link
              to="/dashboard"
              className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Return to overview
            </Link>
          }
        />
      </div>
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
            Queue Operations
          </h1>
          <p className="text-xs text-[#6B7280]">
            Real-time session, lane, FIFO request review, token calling, and
            service execution workspace.
          </p>
        </div>

        {isOwnerWorkspace && ownerBranches.length > 0 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="queue-branch-selector"
              className="text-xs font-medium text-[#374151]"
            >
              Branch
            </label>
            <select
              id="queue-branch-selector"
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
          title="No branch available for queues"
          description="Create at least one branch for this business before configuring queue sessions and lanes."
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
        <BranchQueueWorkspace
          key={`${activeWorkspace.key}:${targetBranchId}`}
          businessId={activeWorkspace.businessId}
          branchId={targetBranchId}
          branchName={targetBranchName}
          isSuspended={
            activeWorkspace.verificationStatus === 'SUSPENDED' ||
            activeWorkspace.operationalStatus === 'suspended'
          }
        />
      )}
    </div>
  )
}
