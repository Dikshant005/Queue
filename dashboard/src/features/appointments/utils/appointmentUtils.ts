import type { BadgeTone } from '@/components/common/Badge'
import type {
  AppointmentStatus,
  BranchAppointmentServiceItem,
} from '@/types/appointments'
import type { QueuePermission } from '@/types/auth'

export const APPOINTMENTS_VIEW_PERMISSIONS: readonly QueuePermission[] = [
  'MANAGE_APPOINTMENTS',
] as const

export function appointmentStatusTone(status: AppointmentStatus): BadgeTone {
  switch (status) {
    case 'confirmed':
      return 'info'
    case 'completed':
      return 'success'
    case 'cancelled':
      return 'neutral'
    case 'no_show':
      return 'danger'
  }
}

export function appointmentStatusLabel(status: AppointmentStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed'
    case 'completed':
      return 'Completed'
    case 'cancelled':
      return 'Cancelled'
    case 'no_show':
      return 'No-show'
  }
}

function safeFormat(
  iso: string,
  options: Intl.DateTimeFormatOptions,
  timezone?: string | null,
): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  try {
    return date.toLocaleString(undefined, {
      ...options,
      ...(timezone ? { timeZone: timezone } : {}),
    })
  } catch {
    return date.toLocaleString(undefined, options)
  }
}

export function formatAppointmentDate(
  iso: string,
  timezone?: string | null,
): string {
  return safeFormat(
    iso,
    { year: 'numeric', month: 'short', day: 'numeric' },
    timezone,
  )
}

export function formatAppointmentTimeRange(
  startIso: string,
  endIso: string,
  timezone?: string | null,
): string {
  const start = safeFormat(
    startIso,
    { hour: '2-digit', minute: '2-digit' },
    timezone,
  )
  const end = safeFormat(
    endIso,
    { hour: '2-digit', minute: '2-digit' },
    timezone,
  )
  return `${start} – ${end}`
}

export function formatAppointmentDateTime(
  iso: string | null | undefined,
  timezone?: string | null,
): string {
  if (!iso) {
    return '—'
  }
  return safeFormat(
    iso,
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
    timezone,
  )
}

export function getAppointmentAssignedStaffNames(
  services: readonly BranchAppointmentServiceItem[],
): string[] {
  const seen = new Set<string>()
  const names: string[] = []
  for (const svc of services) {
    const name = svc.assignedStaff?.fullName?.trim()
    if (name && !seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  return names
}
