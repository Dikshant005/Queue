import {
  Ban,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  UserX,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import type { AppointmentDialogMode } from '@/features/appointments/components/AppointmentActionDialog'
import { AppointmentServiceCheckInRow } from '@/features/appointments/components/AppointmentServiceCheckInRow'
import {
  appointmentStatusLabel,
  appointmentStatusTone,
  formatAppointmentDate,
  formatAppointmentDateTime,
  formatAppointmentTimeRange,
  getAppointmentAssignedStaffNames,
} from '@/features/appointments/utils/appointmentUtils'
import type { BranchAppointmentDetail } from '@/types/appointments'

export interface AppointmentDetailPanelProps {
  branchName: string
  detail: BranchAppointmentDetail | undefined
  selectedAppointmentId: string | null
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  canManageAppointments: boolean
  canCheckInAppointments: boolean
  isMutatingLifecycle: boolean
  checkingInKey: string | null
  onRetry: () => void
  onOpenLifecycleAction: (mode: AppointmentDialogMode) => void
  onCheckInService: (
    appointmentId: string,
    appointmentServiceId: string,
  ) => Promise<void>
}

export function AppointmentDetailPanel({
  branchName,
  detail,
  selectedAppointmentId,
  isLoading,
  isError,
  errorMessage,
  canManageAppointments,
  canCheckInAppointments,
  isMutatingLifecycle,
  checkingInKey,
  onRetry,
  onOpenLifecycleAction,
  onCheckInService,
}: AppointmentDetailPanelProps) {
  if (!selectedAppointmentId) {
    return (
      <section
        aria-label="Appointment details"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6"
      >
        <EmptyState
          icon={CalendarClock}
          title="Select an appointment"
          description="Choose a booking from the list to inspect snapshot services, queue check-in status, and lifecycle events."
        />
      </section>
    )
  }

  if (isLoading) {
    return (
      <section
        aria-label="Appointment details"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 text-center text-xs text-[#6B7280]"
      >
        Loading appointment details…
      </section>
    )
  }

  if (isError || !detail) {
    return (
      <section
        aria-label="Appointment details"
        className="rounded-lg border border-[#E5E7EB] bg-white p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>{errorMessage ?? 'Unable to load appointment details.'}</span>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </section>
    )
  }

  const isConfirmed = detail.status === 'confirmed'
  const hasAnyCheckedIn = detail.services.some((svc) => svc.checkedIn)
  const staffNames = getAppointmentAssignedStaffNames(detail.services)

  return (
    <section
      aria-label="Appointment details"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-sm font-semibold text-[#0A0A0B]">
              {detail.bookingNumber}
            </h3>
            <Badge tone={appointmentStatusTone(detail.status)}>
              {appointmentStatusLabel(detail.status)}
            </Badge>
            <Badge tone="neutral">{branchName}</Badge>
          </div>
          <p className="mt-1 text-xs font-medium text-[#0A0A0B]">
            Customer: {detail.customer.fullName || 'Customer'}
          </p>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            {formatAppointmentDate(detail.scheduledStart, detail.timezone)} •{' '}
            {formatAppointmentTimeRange(
              detail.scheduledStart,
              detail.scheduledEnd,
              detail.timezone,
            )}
            {detail.timezone ? ` (${detail.timezone})` : ''}
          </p>
        </div>

        <div className="text-right text-xs">
          <div className="font-semibold tabular-nums text-[#0A0A0B]">
            Total: {detail.totalPrice.toFixed(2)}
          </div>
          <div className="text-[#6B7280]">
            Duration: {detail.totalDurationMinutes} min
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-2 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-[11px] font-medium text-[#6B7280]">
            Assigned staff
          </dt>
          <dd className="mt-0.5 text-[#0A0A0B]">
            {staffNames.length > 0 ? staffNames.join(', ') : 'Unassigned'}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-[#6B7280]">
            Booked / Updated
          </dt>
          <dd className="mt-0.5 text-[#0A0A0B]">
            {formatAppointmentDateTime(detail.createdAt, detail.timezone)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-[#6B7280]">
            Checked in at
          </dt>
          <dd className="mt-0.5 text-[#0A0A0B]">
            {formatAppointmentDateTime(detail.checkedInAt, detail.timezone)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-[#6B7280]">
            Cancelled at
          </dt>
          <dd className="mt-0.5 text-[#0A0A0B]">
            {formatAppointmentDateTime(detail.cancelledAt, detail.timezone)}
          </dd>
        </div>
        {(detail.cancellationReason || detail.cancellationNotes) && (
          <div className="sm:col-span-2 border-t border-[#E5E7EB] pt-2">
            <dt className="text-[11px] font-medium text-[#6B7280]">
              Cancellation details
            </dt>
            <dd className="mt-0.5 text-[#374151]">
              {detail.cancellationReason}
              {detail.cancellationNotes ? ` — ${detail.cancellationNotes}` : ''}
            </dd>
          </div>
        )}
      </dl>

      {canManageAppointments && isConfirmed && (
        <div className="space-y-1.5 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={isMutatingLifecycle}
              onClick={() => onOpenLifecycleAction('complete')}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Complete appointment
            </Button>

            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={isMutatingLifecycle || hasAnyCheckedIn}
              onClick={() => onOpenLifecycleAction('cancel')}
            >
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel appointment
            </Button>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isMutatingLifecycle || hasAnyCheckedIn}
              onClick={() => onOpenLifecycleAction('no_show')}
            >
              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
              Mark no-show
            </Button>
          </div>

          {hasAnyCheckedIn && (
            <p className="text-[11px] text-[#6B7280]">
              Cancel and no-show are unavailable because at least one service
              has been checked into the queue.
            </p>
          )}
        </div>
      )}

      {!isConfirmed && (
        <p className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs text-[#6B7280]">
          This appointment is in a terminal state (
          {appointmentStatusLabel(detail.status).toLowerCase()}). Lifecycle and
          check-in actions are disabled.
        </p>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#374151]">
            Booked Services ({detail.services.length})
          </h4>
          <span className="text-[11px] text-[#6B7280]">
            Historical snapshot pricing & duration
          </span>
        </div>

        <div className="space-y-2">
          {detail.services.map((svc) => {
            const actionKey = `${detail.id}:${svc.id}`
            return (
              <AppointmentServiceCheckInRow
                key={svc.id}
                service={svc}
                timezone={detail.timezone}
                canCheckIn={canCheckInAppointments}
                isAppointmentConfirmed={isConfirmed}
                isCheckingIn={checkingInKey === actionKey}
                showDetailedMetadata
                onCheckIn={() => onCheckInService(detail.id, svc.id)}
              />
            )
          })}
        </div>
      </div>

      {detail.events.length > 0 && (
        <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#374151]">
            Lifecycle Events
          </h4>
          <ul className="space-y-1.5">
            {detail.events.map((event) => (
              <li
                key={event.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#F3F4F6] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px]"
              >
                <div className="space-x-1.5">
                  <span className="font-mono font-medium text-[#0A0A0B]">
                    {event.eventType ?? event.newStatus}
                  </span>
                  {event.previousStatus && (
                    <span className="text-[#6B7280]">
                      ({event.previousStatus} → {event.newStatus})
                    </span>
                  )}
                  {event.actorType && (
                    <span className="text-[#6B7280]">• {event.actorType}</span>
                  )}
                  {event.reason && (
                    <span className="text-[#374151]">— {event.reason}</span>
                  )}
                </div>
                <span className="text-[#6B7280]">
                  {formatAppointmentDateTime(event.createdAt, detail.timezone)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
