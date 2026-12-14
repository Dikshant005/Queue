import { useState } from 'react'
import { Plus, RefreshCw, RotateCcw, Save, Trash2 } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { useReplaceWeekdayOperatingHoursMutation } from '@/features/settings/hooks/useSettingsQueries'
import {
  findOverlappingRangeError,
  toTimeInputValue,
  WEEKDAYS,
} from '@/features/settings/utils/settingsUtils'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'
import type { BranchOperatingHoursItem } from '@/types/settings'

export interface OperatingHoursPanelProps {
  branchId: string
  branchName: string
  timezone: string | null
  items: BranchOperatingHoursItem[]
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  isSuspended: boolean
  onRetry: () => void
}

interface TimeRangeDraft {
  startTime: string
  endTime: string
}

interface WeekdaySnapshot {
  configured: boolean
  isClosed: boolean
  ranges: TimeRangeDraft[]
}

function buildWeekdaySnapshot(
  dayItems: BranchOperatingHoursItem[],
): WeekdaySnapshot {
  if (dayItems.length === 0) {
    return {
      configured: false,
      isClosed: false,
      ranges: [],
    }
  }
  const hasClosed = dayItems.some((item) => item.isClosed)
  if (hasClosed) {
    return {
      configured: true,
      isClosed: true,
      ranges: [],
    }
  }
  return {
    configured: true,
    isClosed: false,
    ranges: dayItems.map((item) => ({
      startTime: toTimeInputValue(item.startTime),
      endTime: toTimeInputValue(item.endTime),
    })),
  }
}

function rangesEqual(
  a: ReadonlyArray<TimeRangeDraft>,
  b: ReadonlyArray<TimeRangeDraft>,
): boolean {
  if (a.length !== b.length) {
    return false
  }
  return a.every(
    (item, idx) =>
      item.startTime === b[idx].startTime && item.endTime === b[idx].endTime,
  )
}

function WeekdayOperatingHoursRow({
  branchId,
  dayOfWeek,
  label,
  savedItems,
  isSuspended,
}: {
  branchId: string
  dayOfWeek: number
  label: string
  savedItems: BranchOperatingHoursItem[]
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const replaceMutation = useReplaceWeekdayOperatingHoursMutation(branchId)
  const snapshot = buildWeekdaySnapshot(savedItems)

  const [isClosed, setIsClosed] = useState(snapshot.isClosed)
  const [ranges, setRanges] = useState<TimeRangeDraft[]>(() =>
    snapshot.ranges.length > 0
      ? snapshot.ranges
      : snapshot.isClosed
        ? []
        : [{ startTime: '09:00', endTime: '18:00' }],
  )
  const [reason, setReason] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<string | null>(null)

  const isDirty = !snapshot.configured
    ? isClosed || ranges.length > 0
    : isClosed !== snapshot.isClosed ||
      (!isClosed && !rangesEqual(ranges, snapshot.ranges))

  const disabled = isSuspended || replaceMutation.isPending

  const handleToggleClosed = (checked: boolean) => {
    setValidationError(null)
    setApiError(null)
    setIsClosed(checked)
    if (!checked && ranges.length === 0) {
      setRanges([{ startTime: '09:00', endTime: '18:00' }])
    }
  }

  const handleReset = () => {
    setValidationError(null)
    setApiError(null)
    setReason('')
    setIsClosed(snapshot.isClosed)
    setRanges(
      snapshot.ranges.length > 0
        ? snapshot.ranges
        : snapshot.isClosed
          ? []
          : [{ startTime: '09:00', endTime: '18:00' }],
    )
  }

  const handleSave = async () => {
    if (disabled) {
      return
    }
    setValidationError(null)
    setApiError(null)

    if (!isClosed) {
      if (ranges.length === 0) {
        setValidationError('Open days require at least one time range.')
        return
      }
      const overlapError = findOverlappingRangeError(ranges)
      if (overlapError) {
        setValidationError(overlapError)
        return
      }
    }

    try {
      await replaceMutation.mutateAsync({
        dayOfWeek,
        payload: {
          isClosed,
          ...(isClosed ? {} : { ranges }),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        },
      })
      setReason('')
      showToast({
        title: `${label} hours saved`,
        description: isClosed
          ? `${label} marked closed.`
          : `${ranges.length} operating range(s) updated.`,
        tone: 'success',
      })
    } catch (error) {
      setApiError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : `Unable to save ${label} operating hours.`,
      )
    }
  }

  return (
    <div
      data-testid={`operating-hours-day-${dayOfWeek}`}
      className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 text-xs font-semibold text-[#0A0A0B]">
            {label}
          </span>
          {!snapshot.configured ? (
            <Badge tone="neutral">Not configured</Badge>
          ) : snapshot.isClosed ? (
            <Badge tone="neutral">Saved: Closed</Badge>
          ) : (
            <Badge tone="success">
              Saved:{' '}
              {snapshot.ranges
                .map((r) => `${r.startTime}–${r.endTime}`)
                .join(', ')}
            </Badge>
          )}
          {isDirty && <Badge tone="warning">Unsaved changes</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#374151]">
            <input
              type="checkbox"
              aria-label={`${label} closed`}
              checked={isClosed}
              disabled={disabled}
              onChange={(e) => handleToggleClosed(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#2563EB]"
            />
            Closed
          </label>

          {snapshot.configured && isDirty && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={handleReset}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            variant={isDirty ? 'primary' : 'secondary'}
            isLoading={replaceMutation.isPending}
            disabled={isSuspended}
            aria-label={`Save ${label} hours`}
            onClick={() => void handleSave()}
          >
            <Save className="h-3 w-3" aria-hidden="true" />
            Save day
          </Button>
        </div>
      </div>

      {!isClosed && (
        <div className="space-y-2">
          {ranges.map((range, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`oh-${dayOfWeek}-start-${idx}`}>
                {label} range {idx + 1} start time
              </label>
              <input
                id={`oh-${dayOfWeek}-start-${idx}`}
                aria-label={`${label} range ${idx + 1} start time`}
                type="time"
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
              <label className="sr-only" htmlFor={`oh-${dayOfWeek}-end-${idx}`}>
                {label} range {idx + 1} end time
              </label>
              <input
                id={`oh-${dayOfWeek}-end-${idx}`}
                aria-label={`${label} range ${idx + 1} end time`}
                type="time"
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
              {ranges.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={disabled}
                  aria-label={`Remove ${label} range ${idx + 1}`}
                  onClick={() => {
                    setValidationError(null)
                    setApiError(null)
                    setRanges((prev) => prev.filter((_, i) => i !== idx))
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled || ranges.length >= 24}
              onClick={() =>
                setRanges((prev) => [
                  ...prev,
                  { startTime: '14:00', endTime: '18:00' },
                ])
              }
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add interval
            </Button>

            <input
              type="text"
              maxLength={500}
              value={reason}
              disabled={disabled}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Audit reason (optional)"
              aria-label={`${label} audit reason`}
              className="h-8 flex-1 min-w-[180px] rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] placeholder:text-[#9CA3AF]"
            />
          </div>
        </div>
      )}

      {isClosed && (
        <input
          type="text"
          maxLength={500}
          value={reason}
          disabled={disabled}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Audit reason for closing weekday (optional)"
          aria-label={`${label} audit reason`}
          className="h-8 w-full max-w-md rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] placeholder:text-[#9CA3AF]"
        />
      )}

      {(validationError || apiError) && (
        <p role="alert" className="text-xs text-[#B91C1C]">
          {validationError ?? apiError}
        </p>
      )}
    </div>
  )
}

export function OperatingHoursPanel({
  branchId,
  branchName,
  timezone,
  items,
  isLoading,
  isError,
  errorMessage,
  isSuspended,
  onRetry,
}: OperatingHoursPanelProps) {
  if (isLoading) {
    return (
      <section
        aria-label="Branch operating hours"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 text-center text-xs text-[#6B7280]"
      >
        Loading branch operating hours…
      </section>
    )
  }

  if (isError) {
    return (
      <section
        aria-label="Branch operating hours"
        className="rounded-lg border border-[#E5E7EB] bg-white p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>
            {errorMessage ?? 'Unable to load branch operating hours.'}
          </span>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </section>
    )
  }

  const byDay = new Map<number, BranchOperatingHoursItem[]>()
  for (const item of items) {
    const existing = byDay.get(item.dayOfWeek) ?? []
    existing.push(item)
    byDay.set(item.dayOfWeek, existing)
  }

  return (
    <section
      aria-label="Branch operating hours"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0A0A0B]">
            Weekly Operating Hours
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Configure open intervals or mark weekdays closed for {branchName}.
            Supports split shifts on the same day.
          </p>
        </div>
        <Badge tone="neutral">
          Timezone: {timezone ?? 'Asia/Kolkata (default)'}
        </Badge>
      </div>

      <div className="space-y-2.5">
        {WEEKDAYS.map((day) => {
          const dayItems = byDay.get(day.dayOfWeek) ?? []
          const rowKey = `${branchId}:${day.dayOfWeek}:${dayItems.map((i) => `${i.id}:${i.isClosed}:${i.startTime}:${i.endTime}`).join('|')}`
          return (
            <WeekdayOperatingHoursRow
              key={rowKey}
              branchId={branchId}
              dayOfWeek={day.dayOfWeek}
              label={day.label}
              savedItems={dayItems}
              isSuspended={isSuspended}
            />
          )
        })}
      </div>
    </section>
  )
}
