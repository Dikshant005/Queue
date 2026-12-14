import type { QueuePermission } from '@/types/auth'

export const SETTINGS_VIEW_PERMISSIONS: readonly QueuePermission[] = [
  'MANAGE_APPOINTMENTS',
] as const

export const WEEKDAYS: ReadonlyArray<{
  dayOfWeek: number
  label: string
  shortLabel: string
}> = [
  { dayOfWeek: 0, label: 'Sunday', shortLabel: 'Sun' },
  { dayOfWeek: 1, label: 'Monday', shortLabel: 'Mon' },
  { dayOfWeek: 2, label: 'Tuesday', shortLabel: 'Tue' },
  { dayOfWeek: 3, label: 'Wednesday', shortLabel: 'Wed' },
  { dayOfWeek: 4, label: 'Thursday', shortLabel: 'Thu' },
  { dayOfWeek: 5, label: 'Friday', shortLabel: 'Fri' },
  { dayOfWeek: 6, label: 'Saturday', shortLabel: 'Sat' },
]

export function toTimeInputValue(timeString: string): string {
  return timeString.slice(0, 5)
}

export function timeStringToSeconds(timeString: string): number {
  const parts = timeString.trim().split(':').map(Number)
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) {
    return -1
  }
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] ?? 0)
}

export function findOverlappingRangeError(
  ranges: ReadonlyArray<{ startTime: string; endTime: string }>,
): string | null {
  const parsed: Array<{ start: number; end: number }> = []
  for (const range of ranges) {
    if (!range.startTime || !range.endTime) {
      return 'Each range requires both start and end time.'
    }
    const start = timeStringToSeconds(range.startTime)
    const end = timeStringToSeconds(range.endTime)
    if (start < 0 || end < 0) {
      return 'Time must use HH:MM format.'
    }
    if (start >= end) {
      return 'Start time must be earlier than end time.'
    }
    parsed.push({ start, end })
  }

  const sorted = [...parsed].sort((a, b) => a.start - b.start)
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].start < sorted[i - 1].end) {
      return 'Time ranges on the same weekday must not overlap.'
    }
  }
  return null
}

export function resolveEffectiveBranchTimezone(
  timezone?: string | null,
): string {
  return timezone?.trim() || 'Asia/Kolkata'
}

function getZonedParts(
  date: Date,
  timeZone: string,
): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts = formatter.formatToParts(date)
  const lookup: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = part.value
    }
  }
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    hour: Number(lookup.hour),
    minute: Number(lookup.minute),
    second: Number(lookup.second),
  }
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const zoned = getZonedParts(new Date(utcMs), timeZone)
  const zonedAsUtcMs = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second,
  )
  return zonedAsUtcMs - utcMs
}

export type ZonedDateTimeConversionResult =
  | { ok: true; iso: string }
  | {
      ok: false
      reason: 'INVALID_FORMAT' | 'NONEXISTENT_LOCAL_TIME'
      message: string
    }

/**
 * Converts a YYYY-MM-DDTHH:MM wall-clock string in the given IANA timezone to a UTC ISO string.
 * Rejects nonexistent local times skipped during DST spring-forward transitions.
 * For ambiguous fall-back times, deterministic two-pass offset lookup resolves using the offset
 * observed around the target UTC timestamp (e.g. for America/New_York 2026-11-01T01:30,
 * selects the first occurrence at 2026-11-01T05:30:00.000Z).
 */
export function convertZonedDateTimeLocalToUtcIso(
  dateTimeLocal: string,
  timeZone: string,
): ZonedDateTimeConversionResult {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
      dateTimeLocal.trim(),
    )
  if (!match) {
    return {
      ok: false,
      reason: 'INVALID_FORMAT',
      message: 'Provide valid start and end timestamps.',
    }
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0

  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second)
  const check = new Date(targetUtcMs)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) {
    return {
      ok: false,
      reason: 'INVALID_FORMAT',
      message: 'Provide valid start and end timestamps.',
    }
  }

  try {
    const firstOffset = getTimeZoneOffsetMs(targetUtcMs, timeZone)
    const candidateMs = targetUtcMs - firstOffset
    const secondOffset = getTimeZoneOffsetMs(candidateMs, timeZone)
    const resolvedMs = targetUtcMs - secondOffset
    const resolvedParts = getZonedParts(new Date(resolvedMs), timeZone)

    if (
      resolvedParts.year !== year ||
      resolvedParts.month !== month ||
      resolvedParts.day !== day ||
      resolvedParts.hour !== hour ||
      resolvedParts.minute !== minute ||
      resolvedParts.second !== second
    ) {
      return {
        ok: false,
        reason: 'NONEXISTENT_LOCAL_TIME',
        message: `Selected time (${dateTimeLocal.trim()}) does not exist in ${timeZone} due to a daylight-saving transition.`,
      }
    }

    return { ok: true, iso: new Date(resolvedMs).toISOString() }
  } catch {
    const fallback = new Date(dateTimeLocal)
    if (Number.isNaN(fallback.getTime())) {
      return {
        ok: false,
        reason: 'INVALID_FORMAT',
        message: 'Provide valid start and end timestamps.',
      }
    }
    return { ok: true, iso: fallback.toISOString() }
  }
}

export function zonedDateTimeLocalToUtcIso(
  dateTimeLocal: string,
  timeZone: string,
): string | null {
  const result = convertZonedDateTimeLocalToUtcIso(dateTimeLocal, timeZone)
  return result.ok ? result.iso : null
}

export function utcIsoToZonedDateTimeLocal(
  iso: string | null | undefined,
  timeZone: string,
): string {
  if (!iso) {
    return ''
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  try {
    const zoned = getZonedParts(date, timeZone)
    return `${zoned.year}-${pad(zoned.month)}-${pad(zoned.day)}T${pad(zoned.hour)}:${pad(zoned.minute)}`
  } catch {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
}

export function formatClosureDateTime(
  iso: string | null | undefined,
  timezone?: string | null,
): string {
  if (!iso) {
    return '—'
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  const effectiveTimezone = resolveEffectiveBranchTimezone(timezone)
  try {
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: effectiveTimezone,
    })
  } catch {
    return date.toLocaleString()
  }
}
