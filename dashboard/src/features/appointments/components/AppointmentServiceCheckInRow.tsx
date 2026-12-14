import { CalendarCheck } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import {
  formatAppointmentDateTime,
  formatAppointmentTimeRange,
} from '@/features/appointments/utils/appointmentUtils'
import type { QueueEntryStatus, QueueEntryType, QueueTokenData } from '@/types/queue'

export interface SharedAppointmentServiceItem {
  id: string
  name: string
  price: number
  durationMinutes: number
  serviceOrder: number
  scheduledStart: string
  scheduledEnd: string
  isActiveSlot: boolean
  assignedStaff: { id: string; fullName: string | null } | null
  checkedIn: boolean
  checkIn: {
    queueEntryId: string
    entryType: QueueEntryType
    status: QueueEntryStatus
    queueLaneId: string
    checkedInAt: string
    serviceStartedAt: string | null
    completedAt: string | null
    cancelledAt: string | null
    noShowAt: string | null
    token: QueueTokenData | null
  } | null
}

export interface AppointmentServiceCheckInRowProps {
  service: SharedAppointmentServiceItem
  timezone?: string | null
  canCheckIn: boolean
  isAppointmentConfirmed: boolean
  isCheckingIn: boolean
  showDetailedMetadata?: boolean
  onCheckIn: () => Promise<void>
}

export function AppointmentServiceCheckInRow({
  service,
  timezone,
  canCheckIn,
  isAppointmentConfirmed,
  isCheckingIn,
  showDetailedMetadata = false,
  onCheckIn,
}: AppointmentServiceCheckInRowProps) {
  const showCheckInButton =
    canCheckIn &&
    isAppointmentConfirmed &&
    !service.checkedIn &&
    service.isActiveSlot

  return (
    <div className="rounded border border-[#E5E7EB] bg-white px-3 py-2.5 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {showDetailedMetadata && (
            <span className="font-mono text-[11px] text-[#6B7280]">
              #{service.serviceOrder}
            </span>
          )}
          <span className="font-medium text-[#0A0A0B]">{service.name}</span>
          {showDetailedMetadata && (
            <span className="tabular-nums text-[#374151]">
              {service.price.toFixed(2)}
            </span>
          )}
          <span className="text-[#6B7280]">({service.durationMinutes} min)</span>
          {service.assignedStaff?.fullName && (
            <Badge tone="neutral">{service.assignedStaff.fullName}</Badge>
          )}
          {service.checkedIn && service.checkIn && (
            <Badge tone="success">
              {service.checkIn.token?.display ?? 'Checked in'} (
              {service.checkIn.status})
            </Badge>
          )}
          {!service.isActiveSlot && <Badge tone="neutral">Inactive slot</Badge>}
        </div>

        {service.checkedIn ? (
          <Badge tone="success">Checked in</Badge>
        ) : showCheckInButton ? (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={isCheckingIn}
            onClick={() => void onCheckIn()}
          >
            <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Check in
          </Button>
        ) : null}
      </div>

      {showDetailedMetadata && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6B7280]">
          <span>
            Slot: {formatAppointmentTimeRange(service.scheduledStart, service.scheduledEnd, timezone)}
          </span>
          {service.checkIn && (
            <>
              <span className="font-mono">
                Queue entry: {service.checkIn.queueEntryId.slice(0, 8)}…
              </span>
              <span className="font-mono">
                Lane: {service.checkIn.queueLaneId.slice(0, 8)}…
              </span>
              <span>
                Checked in:{' '}
                {formatAppointmentDateTime(
                  service.checkIn.checkedInAt,
                  timezone,
                )}
              </span>
              {service.checkIn.serviceStartedAt && (
                <span>
                  Started:{' '}
                  {formatAppointmentDateTime(
                    service.checkIn.serviceStartedAt,
                    timezone,
                  )}
                </span>
              )}
              {service.checkIn.completedAt && (
                <span>
                  Completed:{' '}
                  {formatAppointmentDateTime(
                    service.checkIn.completedAt,
                    timezone,
                  )}
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
