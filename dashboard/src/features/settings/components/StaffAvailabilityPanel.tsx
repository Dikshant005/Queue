import { useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  UserCog,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/common/EmptyState'
import {
  useAssignableBranchServicesQuery,
  useAssignStaffServiceMutation,
  useRemoveStaffServiceMutation,
  useReplaceStaffWeekdaySchedulesMutation,
  useStaffAvailabilityDetailQuery,
  useStaffAvailabilityListQuery,
  useUpdateStaffAvailabilityStatusMutation,
} from '@/features/settings/hooks/useSettingsQueries'
import {
  findOverlappingRangeError,
  toTimeInputValue,
  WEEKDAYS,
} from '@/features/settings/utils/settingsUtils'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'
import type { ManagedBranchService } from '@/types/business'
import type {
  BranchStaffAvailabilitySummary,
  StaffScheduleItem,
} from '@/types/settings'

export interface StaffAvailabilityPanelProps {
  businessId: string
  branchId: string
  branchName: string
  canReadBusinessBranchServices: boolean
  isSuspended: boolean
}

interface StaffRangeDraft {
  startTime: string
  endTime: string
  isAvailable: boolean
}

function buildStaffDayDrafts(items: StaffScheduleItem[]): StaffRangeDraft[] {
  return items.map((item) => ({
    startTime: toTimeInputValue(item.startTime),
    endTime: toTimeInputValue(item.endTime),
    isAvailable: item.isAvailable,
  }))
}

function staffRangesEqual(
  a: ReadonlyArray<StaffRangeDraft>,
  b: ReadonlyArray<StaffRangeDraft>,
): boolean {
  if (a.length !== b.length) {
    return false
  }
  return a.every(
    (item, idx) =>
      item.startTime === b[idx].startTime &&
      item.endTime === b[idx].endTime &&
      item.isAvailable === b[idx].isAvailable,
  )
}

function StaffWeekdayScheduleRow({
  branchId,
  businessId,
  staffId,
  dayOfWeek,
  label,
  savedItems,
  isSuspended,
}: {
  branchId: string
  businessId: string
  staffId: string
  dayOfWeek: number
  label: string
  savedItems: StaffScheduleItem[]
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const replaceMutation = useReplaceStaffWeekdaySchedulesMutation(
    branchId,
    businessId,
  )

  const baseline = buildStaffDayDrafts(savedItems)
  const [ranges, setRanges] = useState<StaffRangeDraft[]>(() => baseline)
  const [reason, setReason] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<string | null>(null)

  const isDirty = !staffRangesEqual(ranges, baseline)
  const disabled = isSuspended || replaceMutation.isPending

  const handleSave = async (overrideRanges?: StaffRangeDraft[]) => {
    if (disabled) {
      return
    }
    const target = overrideRanges ?? ranges
    setValidationError(null)
    setApiError(null)

    if (target.length > 0) {
      const overlapError = findOverlappingRangeError(target)
      if (overlapError) {
        setValidationError(overlapError)
        return
      }
    }

    try {
      await replaceMutation.mutateAsync({
        staffId,
        dayOfWeek,
        payload: {
          ranges: target,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        },
      })
      setReason('')
      showToast({
        title: `${label} schedule saved`,
        description:
          target.length === 0
            ? `${label} availability cleared.`
            : `${target.length} interval(s) saved for ${label}.`,
        tone: 'success',
      })
    } catch (error) {
      setApiError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : `Unable to save ${label} staff schedule.`,
      )
    }
  }

  return (
    <div
      data-testid={`staff-schedule-day-${dayOfWeek}`}
      className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-2.5 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-20 text-xs font-semibold text-[#0A0A0B]">
            {label}
          </span>
          {baseline.length === 0 ? (
            <Badge tone="neutral">Off</Badge>
          ) : (
            <Badge tone="success">
              Saved:{' '}
              {baseline
                .map(
                  (r) =>
                    `${r.startTime}–${r.endTime}${r.isAvailable ? '' : ' (Unavail)'}`,
                )
                .join(', ')}
            </Badge>
          )}
          {isDirty && <Badge tone="warning">Unsaved changes</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isDirty && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => {
                setRanges(baseline)
                setValidationError(null)
                setApiError(null)
              }}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled || ranges.length >= 24}
            onClick={() => {
              setValidationError(null)
              setApiError(null)
              setRanges((prev) => [
                ...prev,
                { startTime: '09:00', endTime: '17:00', isAvailable: true },
              ])
            }}
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add shift
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isDirty ? 'primary' : 'secondary'}
            isLoading={replaceMutation.isPending}
            disabled={isSuspended || (!isDirty && ranges.length === 0)}
            aria-label={`Save ${label} schedule`}
            onClick={() => void handleSave()}
          >
            <Save className="h-3 w-3" aria-hidden="true" />
            Save
          </Button>
        </div>
      </div>

      {ranges.length > 0 && (
        <div className="space-y-1.5">
          {ranges.map((range, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <input
                type="time"
                aria-label={`${label} shift ${idx + 1} start`}
                value={range.startTime}
                disabled={disabled}
                onChange={(e) => {
                  setValidationError(null)
                  setApiError(null)
                  setRanges((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, startTime: e.target.value } : item,
                    ),
                  )
                }}
                className="h-8 rounded-md border border-[#E5E7EB] bg-white px-2 text-xs text-[#0A0A0B]"
              />
              <span className="text-xs text-[#6B7280]">to</span>
              <input
                type="time"
                aria-label={`${label} shift ${idx + 1} end`}
                value={range.endTime}
                disabled={disabled}
                onChange={(e) => {
                  setValidationError(null)
                  setApiError(null)
                  setRanges((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, endTime: e.target.value } : item,
                    ),
                  )
                }}
                className="h-8 rounded-md border border-[#E5E7EB] bg-white px-2 text-xs text-[#0A0A0B]"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#374151]">
                <input
                  type="checkbox"
                  aria-label={`${label} shift ${idx + 1} available`}
                  checked={range.isAvailable}
                  disabled={disabled}
                  onChange={(e) =>
                    setRanges((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, isAvailable: e.target.checked }
                          : item,
                      ),
                    )
                  }
                  className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#2563EB]"
                />
                Available
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                aria-label={`Remove ${label} shift ${idx + 1}`}
                onClick={() => {
                  setValidationError(null)
                  setApiError(null)
                  setRanges((prev) => prev.filter((_, i) => i !== idx))
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
              </Button>
            </div>
          ))}

          <input
            type="text"
            maxLength={500}
            value={reason}
            disabled={disabled}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Schedule change reason (optional)"
            className="h-8 w-full max-w-md rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
          />
        </div>
      )}

      {(validationError || apiError) && (
        <p role="alert" className="text-xs text-[#B91C1C]">
          {validationError ?? apiError}
        </p>
      )}
    </div>
  )
}

function StaffDetailEditor({
  businessId,
  branchId,
  branchName,
  staff,
  branchServices,
  isServicesLoading,
  isServicesError,
  servicesErrorMessage,
  onRetryServices,
  canReadBusinessBranchServices,
  isSuspended,
}: {
  businessId: string
  branchId: string
  branchName: string
  staff: BranchStaffAvailabilitySummary
  branchServices: ManagedBranchService[]
  isServicesLoading: boolean
  isServicesError: boolean
  servicesErrorMessage: string | null
  onRetryServices: () => void
  canReadBusinessBranchServices: boolean
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const assignServiceMutation = useAssignStaffServiceMutation(
    branchId,
    businessId,
  )
  const removeServiceMutation = useRemoveStaffServiceMutation(
    branchId,
    businessId,
  )
  const statusMutation = useUpdateStaffAvailabilityStatusMutation(
    branchId,
    businessId,
  )

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [qualificationError, setQualificationError] = useState<string | null>(
    null,
  )
  const [confirmDeactivate, setConfirmDeactivate] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)

  const qualifiedIds = new Set(staff.services.map((s) => s.branchServiceId))
  const assignableServices = branchServices.filter(
    (svc) => !qualifiedIds.has(svc.branchServiceId) && svc.isActive,
  )

  const byDay = new Map<number, StaffScheduleItem[]>()
  for (const sched of staff.schedules) {
    const list = byDay.get(sched.dayOfWeek) ?? []
    list.push(sched)
    byDay.set(sched.dayOfWeek, list)
  }

  const handleAssignService = async () => {
    if (assignServiceMutation.isPending || isSuspended) {
      return
    }
    setQualificationError(null)
    const targetId = selectedServiceId.trim()
    if (!targetId) {
      setQualificationError('Select or enter a branch service to assign.')
      return
    }
    try {
      await assignServiceMutation.mutateAsync({
        staffId: staff.id,
        payload: { branchServiceId: targetId },
      })
      setSelectedServiceId('')
      showToast({
        title: 'Service qualification added',
        description: `Updated qualified services for ${staff.user.fullName}.`,
        tone: 'success',
      })
    } catch (error) {
      setQualificationError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to assign service qualification.',
      )
    }
  }

  const handleRemoveService = async (branchServiceId: string) => {
    if (removeServiceMutation.isPending || isSuspended) {
      return
    }
    setQualificationError(null)
    try {
      await removeServiceMutation.mutateAsync({
        staffId: staff.id,
        branchServiceId,
      })
      showToast({
        title: 'Service qualification removed',
        tone: 'info',
      })
    } catch (error) {
      setQualificationError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to remove service qualification.',
      )
    }
  }

  const handleUpdateStatus = async (
    nextStatus: 'active' | 'inactive',
    reason?: string,
  ) => {
    if (statusMutation.isPending || isSuspended) {
      return
    }
    setStatusError(null)
    try {
      await statusMutation.mutateAsync({
        staffId: staff.id,
        payload: {
          status: nextStatus,
          ...(reason?.trim() ? { reason: reason.trim() } : {}),
        },
      })
      setConfirmDeactivate(false)
      showToast({
        title:
          nextStatus === 'active'
            ? 'Staff member activated'
            : 'Staff member deactivated',
        tone: 'info',
      })
    } catch (error) {
      const msg =
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to update staff status.'
      setStatusError(msg)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              {staff.user.fullName}
            </h3>
            <Badge tone={staff.status === 'active' ? 'success' : 'neutral'}>
              {staff.status}
            </Badge>
            <Badge tone="neutral">{branchName}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Roles:{' '}
            {staff.queueRoles.length > 0
              ? staff.queueRoles.join(', ')
              : staff.businessRole}
          </p>
        </div>

        <div>
          {staff.status === 'active' ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isSuspended || statusMutation.isPending}
              onClick={() => {
                setStatusError(null)
                setConfirmDeactivate(true)
              }}
            >
              Deactivate staff
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="primary"
              isLoading={statusMutation.isPending}
              disabled={isSuspended}
              onClick={() => void handleUpdateStatus('active')}
            >
              Activate staff
            </Button>
          )}
        </div>
      </div>

      {statusError && !confirmDeactivate && (
        <p
          role="alert"
          className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
        >
          {statusError}
        </p>
      )}

      <div className="space-y-2 rounded-md border border-[#E5E7EB] p-3">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#374151]">
            Appointment Service Qualifications ({staff.services.length})
          </h4>
          <p className="text-[11px] text-[#6B7280]">
            Qualified services determine which appointment slots this staff
            member can fulfill at {branchName}.
          </p>
        </div>

        {staff.services.length === 0 ? (
          <p className="text-xs text-[#6B7280]">
            No services assigned to this staff member yet.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {staff.services.map((svc) => (
              <li
                key={svc.branchServiceId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#0A0A0B]">{svc.name}</span>
                  <span className="tabular-nums text-[#6B7280]">
                    {svc.price.toFixed(2)} • {svc.durationMinutes} min
                  </span>
                  {!svc.appointmentEnabled && (
                    <Badge tone="warning">Appointments disabled</Badge>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isSuspended || removeServiceMutation.isPending}
                  aria-label={`Remove ${svc.name} qualification`}
                  onClick={() => void handleRemoveService(svc.branchServiceId)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        {canReadBusinessBranchServices ? (
          isServicesLoading ? (
            <p className="pt-1 text-xs text-[#6B7280]">
              Loading branch services…
            </p>
          ) : isServicesError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-xs text-[#991B1B]">
              <span>
                {servicesErrorMessage ?? 'Unable to load branch services.'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={onRetryServices}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry services
              </Button>
            </div>
          ) : assignableServices.length === 0 ? (
            <p className="pt-1 text-xs text-[#6B7280]">
              {branchServices.length === 0
                ? 'No active services exist on this branch yet.'
                : 'All active branch services are already assigned to this staff member.'}
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <div className="flex-1 min-w-[200px]">
                <label
                  htmlFor="assign-staff-service-select"
                  className="mb-1 block text-[11px] font-medium text-[#374151]"
                >
                  Assign branch service
                </label>
                <select
                  id="assign-staff-service-select"
                  aria-label="Assign branch service"
                  value={selectedServiceId}
                  disabled={isSuspended || assignServiceMutation.isPending}
                  onChange={(e) => {
                    setQualificationError(null)
                    setSelectedServiceId(e.target.value)
                  }}
                  className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
                >
                  <option value="">Choose active branch service…</option>
                  {assignableServices.map((svc) => (
                    <option
                      key={svc.branchServiceId}
                      value={svc.branchServiceId}
                    >
                      {svc.name} ({svc.durationMinutes} min)
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                isLoading={assignServiceMutation.isPending}
                disabled={isSuspended || !selectedServiceId}
                onClick={() => void handleAssignService()}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Assign service
              </Button>
            </div>
          )
        ) : (
          <p className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-2 text-[11px] text-[#4B5563]">
            Assigning new service qualifications requires Business Owner or
            Branch Manager access to list branch services.
          </p>
        )}

        {qualificationError && (
          <p role="alert" className="text-xs text-[#B91C1C]">
            {qualificationError}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#374151]">
            Weekly Availability Schedules
          </h4>
          <p className="text-[11px] text-[#6B7280]">
            Add work intervals per day. Unchecking Available marks an interval
            as a non-bookable break/unavailable block.
          </p>
        </div>

        <div className="space-y-2">
          {WEEKDAYS.map((day) => {
            const items = byDay.get(day.dayOfWeek) ?? []
            const rowKey = `${branchId}:${staff.id}:${day.dayOfWeek}:${items.map((i) => `${i.id}:${i.startTime}:${i.endTime}:${i.isAvailable}`).join('|')}`
            return (
              <StaffWeekdayScheduleRow
                key={rowKey}
                branchId={branchId}
                businessId={businessId}
                staffId={staff.id}
                dayOfWeek={day.dayOfWeek}
                label={day.label}
                savedItems={items}
                isSuspended={isSuspended}
              />
            )
          })}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeactivate}
        title={`Deactivate ${staff.user.fullName}?`}
        description="Deactivating prevents new appointment assignments. The backend rejects deactivation if this staff member has upcoming confirmed appointments or active queue entries."
        confirmLabel="Confirm deactivate"
        isLoading={statusMutation.isPending}
        errorMessage={statusError}
        showReasonInput
        reasonLabel="Audit reason (optional)"
        onCancel={() => {
          if (!statusMutation.isPending) {
            setConfirmDeactivate(false)
            setStatusError(null)
          }
        }}
        onConfirm={(reason) => handleUpdateStatus('inactive', reason)}
      />
    </div>
  )
}

function StaffAvailabilityContent({
  businessId,
  branchId,
  branchName,
  canReadBusinessBranchServices,
  isSuspended,
}: StaffAvailabilityPanelProps) {
  const [page, setPage] = useState(1)
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null)

  const staffListQuery = useStaffAvailabilityListQuery(branchId, page)
  const branchServicesQuery = useAssignableBranchServicesQuery(
    canReadBusinessBranchServices ? businessId : null,
    canReadBusinessBranchServices ? branchId : null,
    { enabled: canReadBusinessBranchServices },
  )

  const staffItems = staffListQuery.data?.items ?? []
  const pagination = staffListQuery.data?.pagination
  const effectiveStaffId =
    selectedStaffId && staffItems.some((item) => item.id === selectedStaffId)
      ? selectedStaffId
      : staffItems[0]?.id ?? null

  const detailQuery = useStaffAvailabilityDetailQuery(
    branchId,
    effectiveStaffId,
    { enabled: Boolean(effectiveStaffId) },
  )

  return (
    <section
      aria-label="Staff schedules and availability"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-4"
    >
      <div className="border-b border-[#E5E7EB] pb-3">
        <h2 className="text-sm font-semibold text-[#0A0A0B]">
          Staff Schedules &amp; Availability
        </h2>
        <p className="mt-0.5 text-xs text-[#6B7280]">
          Configure per-weekday working windows, availability blocks, service
          qualifications, and operational status for {branchName}.
        </p>
      </div>

      {staffListQuery.isLoading ? (
        <div className="p-6 text-center text-xs text-[#6B7280]">
          Loading branch staff…
        </div>
      ) : staffListQuery.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>
            {staffListQuery.error instanceof Error
              ? staffListQuery.error.message
              : 'Unable to load branch staff.'}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void staffListQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : staffItems.length === 0 ? (
        <EmptyState
          icon={UserCog}
          title="No branch staff configured"
          description="Add staff members in the Staff module before configuring individual availability schedules."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-2">
            <ul className="space-y-1.5">
              {staffItems.map((member) => {
                const isSelected = member.id === effectiveStaffId
                return (
                  <li key={member.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedStaffId(member.id)}
                      className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                          : 'border-[#E5E7EB] bg-[#F8FAFC] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0A0A0B]">
                          {member.user.fullName}
                        </span>
                        <Badge
                          tone={
                            member.status === 'active' ? 'success' : 'neutral'
                          }
                        >
                          {member.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-[#6B7280]">
                        {member.schedules.length} schedule(s) •{' '}
                        {member.services.length} service(s)
                      </p>
                    </button>
                  </li>
                )
              })}
            </ul>

            {pagination && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#6B7280]">
                <span>
                  Page {pagination.page} of {Math.max(pagination.totalPages, 1)} •{' '}
                  {pagination.total} staff
                </span>
                {pagination.totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Prev
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={!pagination.hasNext}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-8">
            {detailQuery.isLoading ? (
              <div className="p-6 text-center text-xs text-[#6B7280]">
                Loading staff availability…
              </div>
            ) : detailQuery.isError || !detailQuery.data ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
                <span>
                  {detailQuery.error instanceof Error
                    ? detailQuery.error.message
                    : 'Unable to load staff availability.'}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void detailQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <StaffDetailEditor
                key={`${branchId}:${detailQuery.data.id}:${detailQuery.data.status}`}
                businessId={businessId}
                branchId={branchId}
                branchName={branchName}
                staff={detailQuery.data}
                branchServices={branchServicesQuery.data ?? []}
                isServicesLoading={branchServicesQuery.isLoading}
                isServicesError={branchServicesQuery.isError}
                servicesErrorMessage={
                  branchServicesQuery.error instanceof Error
                    ? branchServicesQuery.error.message
                    : null
                }
                onRetryServices={() => void branchServicesQuery.refetch()}
                canReadBusinessBranchServices={canReadBusinessBranchServices}
                isSuspended={isSuspended}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}

export function StaffAvailabilityPanel(props: StaffAvailabilityPanelProps) {
  return <StaffAvailabilityContent key={props.branchId} {...props} />
}
