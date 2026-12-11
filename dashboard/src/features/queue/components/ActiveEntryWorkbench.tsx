import { useEffect, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Play,
  SkipForward,
  Ticket,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import type { PaginatedResponse } from '@/types/business'
import type { ManagedBranchStaff } from '@/types/staff'
import type {
  OperationalLaneFilterOption,
  OperationalQueueEntry,
  QueueEntryStatus,
} from '@/types/queue'

export type OperationalStatusPreset =
  | 'ACTIVE'
  | 'WAITING'
  | 'CALLED'
  | 'READY_FOR_SERVICE'
  | 'IN_SERVICE'
  | 'PENDING_APPROVAL'
  | 'TERMINAL'

export interface ActiveEntryWorkbenchProps {
  entries: OperationalQueueEntry[]
  pagination: PaginatedResponse<OperationalQueueEntry>['pagination'] | undefined
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  lanes: OperationalLaneFilterOption[]
  statusPreset: OperationalStatusPreset
  selectedLaneId: string
  page: number
  branchStaff: ManagedBranchStaff[]
  canReadStaffList: boolean
  currentBranchStaffId: string | null
  hasManagementOversight: boolean
  isServiceStaffRole: boolean
  canIssueTokens: boolean
  canSkipTokens: boolean
  canConfirmPresence: boolean
  canAssignStaff: boolean
  canReassignStaff: boolean
  canExecuteService: boolean
  canCancelEntries: boolean
  busyEntryId: string | null
  onStatusPresetChange: (preset: OperationalStatusPreset) => void
  onLaneFilterChange: (laneId: string) => void
  onPageChange: (nextPage: number) => void
  onIssueToken: (entryId: string) => Promise<void>
  onConfirmPresence: (entryId: string) => Promise<void>
  onSkipEntry: (entryId: string, reason?: string) => Promise<void>
  onAssignStaff: (entryId: string, staffId: string) => Promise<void>
  onReassignStaff: (
    entryId: string,
    staffId: string,
    reason?: string,
  ) => Promise<void>
  onStartService: (entryId: string) => Promise<void>
  onCompleteService: (entryId: string) => Promise<void>
  onCancelEntry: (entryId: string, reason?: string) => Promise<void>
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATUS_PRESET_OPTIONS: ReadonlyArray<{
  value: OperationalStatusPreset
  label: string
}> = [
  { value: 'ACTIVE', label: 'Active queue' },
  { value: 'WAITING', label: 'Waiting' },
  { value: 'CALLED', label: 'Called' },
  { value: 'READY_FOR_SERVICE', label: 'Ready' },
  { value: 'IN_SERVICE', label: 'In service' },
  { value: 'PENDING_APPROVAL', label: 'Pending' },
  { value: 'TERMINAL', label: 'Terminal' },
]

function entryStatusBadge(status: QueueEntryStatus): BadgeTone {
  switch (status) {
    case 'PENDING_APPROVAL':
    case 'CALLED':
      return 'warning'
    case 'WAITING':
      return 'neutral'
    case 'READY_FOR_SERVICE':
    case 'IN_SERVICE':
      return 'info'
    case 'COMPLETED':
      return 'success'
    case 'DECLINED':
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'danger'
    default:
      return 'neutral'
  }
}

function formatDeadlineRemaining(deadlineIso: string, nowMs: number): string {
  const diffSeconds = Math.floor((Date.parse(deadlineIso) - nowMs) / 1000)
  if (Number.isNaN(diffSeconds)) {
    return ''
  }
  if (diffSeconds <= 0) {
    return 'Presence window expired'
  }
  const mins = Math.floor(diffSeconds / 60)
  const secs = diffSeconds % 60
  return `${mins}m ${String(secs).padStart(2, '0')}s left`
}

function isStaffSelectableForAssignment(staff: ManagedBranchStaff): boolean {
  return (
    staff.status === 'active' &&
    (staff.roles.includes('SERVICE_STAFF') ||
      staff.roles.includes('BRANCH_MANAGER'))
  )
}

export function ActiveEntryWorkbench({
  entries,
  pagination,
  isLoading,
  isError,
  errorMessage,
  lanes,
  statusPreset,
  selectedLaneId,
  page,
  branchStaff,
  canReadStaffList,
  currentBranchStaffId,
  hasManagementOversight,
  isServiceStaffRole,
  canIssueTokens,
  canSkipTokens,
  canConfirmPresence,
  canAssignStaff,
  canReassignStaff,
  canExecuteService,
  canCancelEntries,
  busyEntryId,
  onStatusPresetChange,
  onLaneFilterChange,
  onPageChange,
  onIssueToken,
  onConfirmPresence,
  onSkipEntry,
  onAssignStaff,
  onReassignStaff,
  onStartService,
  onCompleteService,
  onCancelEntry,
}: ActiveEntryWorkbenchProps) {
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [reasonDialog, setReasonDialog] = useState<{
    mode: 'skip' | 'cancel'
    entry: OperationalQueueEntry
  } | null>(null)
  const [reasonInput, setReasonInput] = useState('')

  const [assignDialog, setAssignDialog] = useState<{
    mode: 'assign' | 'reassign'
    entry: OperationalQueueEntry
  } | null>(null)
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [reassignReason, setReassignReason] = useState('')
  const [assignError, setAssignError] = useState<string | null>(null)

  const hasActiveDeadlines = entries.some(
    (item) => item.status === 'CALLED' && Boolean(item.timestamps.responseDeadline),
  )

  useEffect(() => {
    if (!hasActiveDeadlines) {
      return
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasActiveDeadlines])

  const staffMap = new Map(branchStaff.map((s) => [s.branchStaffId, s]))

  const handleReasonSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reasonDialog) {
      return
    }
    const trimmed = reasonInput.trim() || undefined
    if (reasonDialog.mode === 'skip') {
      await onSkipEntry(reasonDialog.entry.id, trimmed)
    } else {
      await onCancelEntry(reasonDialog.entry.id, trimmed)
    }
    setReasonDialog(null)
    setReasonInput('')
  }

  const handleAssignSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!assignDialog) {
      return
    }
    setAssignError(null)
    const staffUuid = selectedStaffId.trim()
    if (!UUID_REGEX.test(staffUuid)) {
      setAssignError('Select or enter a valid staff UUID.')
      return
    }
    if (assignDialog.mode === 'assign') {
      await onAssignStaff(assignDialog.entry.id, staffUuid)
    } else {
      await onReassignStaff(
        assignDialog.entry.id,
        staffUuid,
        reassignReason.trim() || undefined,
      )
    }
    setAssignDialog(null)
    setSelectedStaffId('')
    setReassignReason('')
  }

  const dialogStaffOptions = assignDialog
    ? branchStaff.filter(
        (staff) =>
          isStaffSelectableForAssignment(staff) &&
          (assignDialog.mode === 'assign' ||
            staff.branchStaffId !== assignDialog.entry.assignedStaff?.id),
      )
    : []

  return (
    <section
      aria-label="Operational queue entries workbench"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Operational Queue Entries
            </h3>
            {pagination && (
              <Badge tone="neutral">{pagination.total} entries</Badge>
            )}
          </div>
          <p className="text-xs text-[#6B7280]">
            Server-synced queue entries scoped to your branch permissions. Issue
            tokens, confirm presence, assign staff, and execute service steps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div>
            <label
              htmlFor="operational-status-filter"
              className="sr-only"
            >
              Filter by status
            </label>
            <select
              id="operational-status-filter"
              aria-label="Filter by status"
              value={statusPreset}
              onChange={(e) =>
                onStatusPresetChange(e.target.value as OperationalStatusPreset)
              }
              className="h-8 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
            >
              {STATUS_PRESET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {lanes.length > 0 && (
            <div>
              <label htmlFor="operational-lane-filter" className="sr-only">
                Filter by lane
              </label>
              <select
                id="operational-lane-filter"
                aria-label="Filter by lane"
                value={selectedLaneId}
                onChange={(e) => onLaneFilterChange(e.target.value)}
                className="h-8 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
              >
                <option value="">All lanes</option>
                {lanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.name ?? `${lane.kind} Lane`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <p className="py-6 text-center text-xs text-[#6B7280]">
          Loading operational queue entries…
        </p>
      ) : isError ? (
        <p className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          {errorMessage ?? 'Unable to load operational queue entries.'}
        </p>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No queue entries match the current filters"
          description="Operational queue entries matching your selected status and lane filters appear here."
        />
      ) : (
        <div className="space-y-2.5">
          {entries.map((entry) => {
            const isBusy = busyEntryId === entry.id
            const assignedStaffId = entry.assignedStaff?.id ?? null
            const assignedMember = assignedStaffId
              ? staffMap.get(assignedStaffId)
              : undefined
            const assignedDisplay =
              entry.assignedStaff?.fullName ??
              assignedMember?.user.fullName ??
              (assignedStaffId ? assignedStaffId.slice(0, 8) : null)

            const canActAsAssignedExecutor =
              hasManagementOversight ||
              (Boolean(currentBranchStaffId) &&
                assignedStaffId === currentBranchStaffId)
            const canReassignInService =
              hasManagementOversight || isServiceStaffRole
            const isTerminal =
              entry.status === 'COMPLETED' ||
              entry.status === 'CANCELLED' ||
              entry.status === 'DECLINED' ||
              entry.status === 'NO_SHOW'

            const totalMinutes = entry.services.reduce(
              (sum, svc) => sum + svc.durationMinutes,
              0,
            )

            return (
              <div
                key={entry.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.token ? (
                        <span className="rounded bg-[#0A0A0B] px-2 py-0.5 font-mono text-xs font-semibold text-white">
                          {entry.token.display}
                        </span>
                      ) : (
                        <span className="rounded bg-[#E5E7EB] px-2 py-0.5 font-mono text-[11px] font-medium text-[#374151]">
                          No token yet
                        </span>
                      )}
                      <Badge tone={entryStatusBadge(entry.status)}>
                        {entry.status}
                      </Badge>
                      <Badge tone="neutral">{entry.entryType}</Badge>
                      <Badge tone="neutral">
                        {entry.lane.name ?? entry.lane.kind}
                      </Badge>
                      {entry.appointment && (
                        <Badge tone="info">
                          {entry.appointment.bookingNumber}
                        </Badge>
                      )}
                      {entry.queuePosition !== null && (
                        <Badge tone="info">Pos #{entry.queuePosition}</Badge>
                      )}
                      {entry.skipCount > 0 && (
                        <Badge tone="warning">
                          Skipped {entry.skipCount}x
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#374151]">
                      {entry.customer.fullName && (
                        <span className="font-medium text-[#0A0A0B]">
                          {entry.customer.fullName}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-[#6B7280]">
                        ID: {entry.id.slice(0, 8)}…
                      </span>
                      {entry.services.length > 0 && (
                        <span className="text-[#6B7280]">
                          • {entry.services.map((s) => s.name).join(' + ')} (
                          {totalMinutes} min)
                        </span>
                      )}
                      {assignedDisplay && (
                        <span className="text-[#1D4ED8]">
                          • Staff: {assignedDisplay}
                        </span>
                      )}
                    </div>

                    {entry.status === 'CALLED' &&
                      entry.timestamps.responseDeadline && (
                        <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#B45309]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDeadlineRemaining(
                            entry.timestamps.responseDeadline,
                            nowMs,
                          )}
                        </p>
                      )}

                    {(entry.reasons.cancellationReason ||
                      entry.reasons.declineReason) && (
                      <p className="text-[11px] text-[#6B7280]">
                        Reason:{' '}
                        {entry.reasons.cancellationReason ??
                          entry.reasons.declineReason}
                      </p>
                    )}
                  </div>
                </div>

                {!isTerminal && entry.status !== 'PENDING_APPROVAL' && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E5E7EB] pt-2.5">
                    {entry.status === 'WAITING' &&
                      !entry.token &&
                      canIssueTokens && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          isLoading={isBusy}
                          onClick={() => void onIssueToken(entry.id)}
                        >
                          <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                          Issue token
                        </Button>
                      )}

                    {entry.status === 'WAITING' && entry.token && (
                      <span className="text-[11px] text-[#6B7280]">
                        Token {entry.token.display} ready — use Call next on its
                        lane.
                      </span>
                    )}

                    {entry.status === 'CALLED' && canConfirmPresence && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        isLoading={isBusy}
                        onClick={() => void onConfirmPresence(entry.id)}
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Confirm presence
                      </Button>
                    )}

                    {entry.status === 'CALLED' && canSkipTokens && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => {
                          setReasonInput('')
                          setReasonDialog({ mode: 'skip', entry })
                        }}
                      >
                        <SkipForward
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Skip token
                      </Button>
                    )}

                    {entry.status === 'READY_FOR_SERVICE' &&
                      !assignedStaffId &&
                      canAssignStaff && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => {
                            setAssignError(null)
                            setSelectedStaffId('')
                            setReassignReason('')
                            setAssignDialog({ mode: 'assign', entry })
                          }}
                        >
                          <UserPlus
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Assign staff
                        </Button>
                      )}

                    {((entry.status === 'READY_FOR_SERVICE' &&
                      Boolean(assignedStaffId)) ||
                      (entry.status === 'IN_SERVICE' &&
                        canReassignInService)) &&
                      canReassignStaff && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => {
                            setAssignError(null)
                            setSelectedStaffId('')
                            setReassignReason('')
                            setAssignDialog({ mode: 'reassign', entry })
                          }}
                        >
                          <UserPlus
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Reassign staff
                        </Button>
                      )}

                    {entry.status === 'READY_FOR_SERVICE' &&
                      canExecuteService &&
                      Boolean(assignedStaffId) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          disabled={!canActAsAssignedExecutor}
                          isLoading={isBusy}
                          onClick={() => void onStartService(entry.id)}
                        >
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          Start service
                        </Button>
                      )}

                    {entry.status === 'IN_SERVICE' && canExecuteService && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={!canActAsAssignedExecutor}
                        isLoading={isBusy}
                        onClick={() => void onCompleteService(entry.id)}
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Complete service
                      </Button>
                    )}

                    {(entry.status === 'READY_FOR_SERVICE' ||
                      entry.status === 'IN_SERVICE') &&
                      canExecuteService &&
                      Boolean(assignedStaffId) &&
                      !canActAsAssignedExecutor && (
                        <span className="text-[11px] text-[#6B7280]">
                          Assigned to another staff member.
                        </span>
                      )}

                    {canCancelEntries && (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={isBusy}
                        onClick={() => {
                          setReasonInput('')
                          setReasonDialog({ mode: 'cancel', entry })
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#F3F4F6] pt-2.5 text-xs text-[#6B7280]">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!pagination.hasNext}
                  onClick={() => onPageChange(page + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {reasonDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="entry-reason-title"
        >
          <form
            onSubmit={(e) => void handleReasonSubmit(e)}
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-3"
          >
            <h4
              id="entry-reason-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              {reasonDialog.mode === 'skip'
                ? 'Skip called token?'
                : 'Cancel queue entry?'}
            </h4>
            <p className="text-xs text-[#6B7280]">
              {reasonDialog.mode === 'skip'
                ? 'Skipping returns this entry to WAITING at the back of the lane and preserves its capacity reservation.'
                : 'Cancelling terminates this queue entry and releases its reserved lane capacity immediately.'}
            </p>
            <Input
              label="Reason (optional)"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder={
                reasonDialog.mode === 'skip'
                  ? 'e.g. Customer stepped away'
                  : 'e.g. Customer requested cancellation'
              }
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReasonDialog(null)}
              >
                Close
              </Button>
              <Button
                type="submit"
                variant={reasonDialog.mode === 'cancel' ? 'danger' : 'primary'}
                isLoading={busyEntryId === reasonDialog.entry.id}
              >
                {reasonDialog.mode === 'skip' ? 'Skip token' : 'Confirm cancel'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {assignDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assign-staff-title"
        >
          <form
            onSubmit={(e) => void handleAssignSubmit(e)}
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-3"
          >
            <h4
              id="assign-staff-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              {assignDialog.mode === 'assign'
                ? 'Assign eligible staff'
                : 'Reassign service staff'}
            </h4>
            <p className="text-xs text-[#6B7280]">
              Staff must be active and qualified for all services in this queue
              entry.
            </p>

            {canReadStaffList && branchStaff.length > 0 ? (
              <div>
                <label
                  htmlFor="assign-staff-select"
                  className="mb-1 block text-xs font-medium text-[#374151]"
                >
                  Select staff member
                </label>
                <select
                  id="assign-staff-select"
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
                >
                  <option value="">Choose staff…</option>
                  {dialogStaffOptions.map((staff) => (
                    <option key={staff.branchStaffId} value={staff.branchStaffId}>
                      {staff.user.fullName} ({staff.roles.join(', ')})
                    </option>
                  ))}
                </select>
                {dialogStaffOptions.length === 0 && (
                  <p className="mt-1 text-[11px] text-[#D97706]">
                    No active branch staff match every service in this entry.
                  </p>
                )}
              </div>
            ) : (
              <Input
                label="Target staff UUID"
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                placeholder="Branch staff UUID"
              />
            )}

            {assignDialog.mode === 'reassign' && (
              <Input
                label="Reassignment reason (optional)"
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                placeholder="e.g. Shift handover"
              />
            )}

            {assignError && (
              <p className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-xs text-[#991B1B]">
                {assignError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setAssignDialog(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                isLoading={busyEntryId === assignDialog.entry.id}
              >
                {assignDialog.mode === 'assign' ? 'Assign staff' : 'Reassign'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
