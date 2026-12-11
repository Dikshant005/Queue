import { useEffect, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Info,
  Play,
  Plus,
  SkipForward,
  Ticket,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import type { ManagedBranchStaff } from '@/types/staff'
import type { QueueEntryStatus, TrackedQueueEntry } from '@/types/queue'

export interface ActiveEntryWorkbenchProps {
  branchId: string
  entries: TrackedQueueEntry[]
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
  onPinEntry: (entryId: string, status: QueueEntryStatus) => void
  onDismissEntry: (entryId: string) => void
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

function entryStatusBadge(status: QueueEntryStatus): BadgeTone {
  switch (status) {
    case 'WAITING':
      return 'neutral'
    case 'CALLED':
      return 'warning'
    case 'READY_FOR_SERVICE':
      return 'info'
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
  branchId,
  entries,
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
  onPinEntry,
  onDismissEntry,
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
  const [pinEntryId, setPinEntryId] = useState('')
  const [pinStatus, setPinStatus] = useState<QueueEntryStatus>('CALLED')
  const [pinError, setPinError] = useState<string | null>(null)

  const [reasonDialog, setReasonDialog] = useState<{
    mode: 'skip' | 'cancel'
    entry: TrackedQueueEntry
  } | null>(null)
  const [reasonInput, setReasonInput] = useState('')

  const [assignDialog, setAssignDialog] = useState<{
    mode: 'assign' | 'reassign'
    entry: TrackedQueueEntry
  } | null>(null)
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [reassignReason, setReassignReason] = useState('')
  const [assignError, setAssignError] = useState<string | null>(null)

  const hasActiveDeadlines = entries.some(
    (item) => item.status === 'CALLED' && Boolean(item.responseDeadline),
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

  const branchEntries = entries.filter((e) => e.branchId === branchId)
  const staffMap = new Map(branchStaff.map((s) => [s.branchStaffId, s]))

  const handlePinSubmit = (event: FormEvent) => {
    event.preventDefault()
    setPinError(null)
    const trimmed = pinEntryId.trim()
    if (!UUID_REGEX.test(trimmed)) {
      setPinError('Enter a valid UUID queue entry ID.')
      return
    }
    onPinEntry(trimmed, pinStatus)
    setPinEntryId('')
  }

  const handleReasonSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reasonDialog) {
      return
    }
    const trimmed = reasonInput.trim() || undefined
    if (reasonDialog.mode === 'skip') {
      await onSkipEntry(reasonDialog.entry.entryId, trimmed)
    } else {
      await onCancelEntry(reasonDialog.entry.entryId, trimmed)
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
      await onAssignStaff(assignDialog.entry.entryId, staffUuid)
    } else {
      await onReassignStaff(
        assignDialog.entry.entryId,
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
            staff.branchStaffId !== assignDialog.entry.assignedStaffId),
      )
    : []

  return (
    <section
      aria-label="Active queue entries workbench"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Active Entries & Service Execution
          </h3>
          <p className="text-xs text-[#6B7280]">
            Issue tokens, confirm presence, skip or cancel, assign eligible
            staff, and execute service steps.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#1E40AF]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <p>
          Backend currently lists only <span className="font-mono">PENDING_APPROVAL</span>{' '}
          requests and aggregate lane counts. Entries approved, called via{' '}
          <span className="font-semibold">Call next</span>, checked in from
          appointments, or pinned by ID appear here for lifecycle actions.
        </p>
      </div>

      <form
        onSubmit={handlePinSubmit}
        className="flex flex-wrap items-end gap-2 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3"
      >
        <div className="min-w-[220px] flex-1">
          <Input
            label="Pin queue entry by ID"
            value={pinEntryId}
            onChange={(e) => setPinEntryId(e.target.value)}
            placeholder="Paste queue entry UUID"
          />
        </div>
        <div className="w-44">
          <label
            htmlFor="pin-entry-status"
            className="mb-1 block text-xs font-medium text-[#374151]"
          >
            Current status
          </label>
          <select
            id="pin-entry-status"
            value={pinStatus}
            onChange={(e) =>
              setPinStatus(e.target.value as QueueEntryStatus)
            }
            className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
          >
            <option value="WAITING">WAITING</option>
            <option value="CALLED">CALLED</option>
            <option value="READY_FOR_SERVICE">READY_FOR_SERVICE</option>
            <option value="IN_SERVICE">IN_SERVICE</option>
          </select>
        </div>
        <Button type="submit" size="sm" variant="secondary">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Track entry
        </Button>
        {pinError && (
          <p className="w-full text-xs text-[#DC2626]">{pinError}</p>
        )}
      </form>

      {branchEntries.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No tracked operational entries yet"
          description="Approve a pending request, click Call next on a lane, check in an appointment, or pin an entry ID above."
        />
      ) : (
        <div className="space-y-2.5">
          {branchEntries.map((entry) => {
            const isBusy = busyEntryId === entry.entryId
            const assignedMember = entry.assignedStaffId
              ? staffMap.get(entry.assignedStaffId)
              : undefined
            const canActAsAssignedExecutor =
              hasManagementOversight ||
              (Boolean(currentBranchStaffId) &&
                entry.assignedStaffId === currentBranchStaffId)
            const canReassignInService =
              hasManagementOversight || isServiceStaffRole
            const isTerminal =
              entry.status === 'COMPLETED' ||
              entry.status === 'CANCELLED' ||
              entry.status === 'DECLINED' ||
              entry.status === 'NO_SHOW'

            return (
              <div
                key={entry.entryId}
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
                      {entry.laneName && (
                        <Badge tone="neutral">{entry.laneName}</Badge>
                      )}
                      {entry.queuePosition !== undefined &&
                        entry.queuePosition !== null && (
                          <Badge tone="info">
                            Pos #{entry.queuePosition}
                          </Badge>
                        )}
                      {typeof entry.skipCount === 'number' &&
                        entry.skipCount > 0 && (
                          <Badge tone="warning">
                            Skipped {entry.skipCount}x
                          </Badge>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#374151]">
                      {entry.customerName && (
                        <span className="font-medium text-[#0A0A0B]">
                          {entry.customerName}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-[#6B7280]">
                        ID: {entry.entryId.slice(0, 8)}…
                      </span>
                      {entry.services && entry.services.length > 0 && (
                        <span className="text-[#6B7280]">
                          • {entry.services.map((s) => s.name).join(' + ')}
                        </span>
                      )}
                      {entry.assignedStaffId && (
                        <span className="text-[#1D4ED8]">
                          • Staff:{' '}
                          {assignedMember?.user.fullName ??
                            entry.assignedStaffId.slice(0, 8)}
                        </span>
                      )}
                    </div>

                    {entry.status === 'CALLED' && entry.responseDeadline && (
                      <p className="inline-flex items-center gap-1 font-mono text-[11px] text-[#B45309]">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatDeadlineRemaining(entry.responseDeadline, nowMs)}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onDismissEntry(entry.entryId)}
                    aria-label={`Dismiss entry ${entry.entryId}`}
                    className="rounded p-1 text-[#9CA3AF] hover:bg-[#E5E7EB] hover:text-[#374151]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {!isTerminal && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E5E7EB] pt-2.5">
                    {entry.status === 'WAITING' &&
                      !entry.token &&
                      canIssueTokens && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          isLoading={isBusy}
                          onClick={() => void onIssueToken(entry.entryId)}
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
                        onClick={() => void onConfirmPresence(entry.entryId)}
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
                      !entry.assignedStaffId &&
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
                      Boolean(entry.assignedStaffId)) ||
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
                      Boolean(entry.assignedStaffId) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          disabled={!canActAsAssignedExecutor}
                          isLoading={isBusy}
                          onClick={() => void onStartService(entry.entryId)}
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
                        onClick={() => void onCompleteService(entry.entryId)}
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
                      entry.assignedStaffId &&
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
                isLoading={busyEntryId === reasonDialog.entry.entryId}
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
                isLoading={busyEntryId === assignDialog.entry.entryId}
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
