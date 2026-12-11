import { useState, type FormEvent } from 'react'
import { CalendarCheck, CheckCircle2 } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import type { PaginatedResponse } from '@/types/business'
import type { StaffAppointmentSummary } from '@/types/queue'

export interface AppointmentCheckInPanelProps {
  canBrowseAppointments: boolean
  appointmentsData: PaginatedResponse<StaffAppointmentSummary> | undefined
  isLoading: boolean
  isCheckingInKey: string | null
  dateFilter: string
  onDateFilterChange: (nextDate: string) => void
  onCheckIn: (
    appointmentId: string,
    appointmentServiceId: string,
  ) => Promise<void>
  onTrackExistingEntry: (
    appointment: StaffAppointmentSummary,
    serviceIndex: number,
  ) => void
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function AppointmentCheckInPanel({
  canBrowseAppointments,
  appointmentsData,
  isLoading,
  isCheckingInKey,
  dateFilter,
  onDateFilterChange,
  onCheckIn,
  onTrackExistingEntry,
}: AppointmentCheckInPanelProps) {
  const [manualAppointmentId, setManualAppointmentId] = useState('')
  const [manualServiceId, setManualServiceId] = useState('')
  const [manualError, setManualError] = useState<string | null>(null)

  const appointments = appointmentsData?.items ?? []

  const handleManualCheckIn = async (event: FormEvent) => {
    event.preventDefault()
    setManualError(null)
    if (
      !UUID_REGEX.test(manualAppointmentId.trim()) ||
      !UUID_REGEX.test(manualServiceId.trim())
    ) {
      setManualError('Provide valid appointment UUID and appointment service UUID.')
      return
    }
    await onCheckIn(manualAppointmentId.trim(), manualServiceId.trim())
    setManualAppointmentId('')
    setManualServiceId('')
  }

  return (
    <section
      aria-label="Appointment check-in"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Appointment Queue Check-In
          </h3>
          <p className="text-xs text-[#6B7280]">
            Check confirmed appointments into their queue lane within the
            branch check-in window.
          </p>
        </div>
        {canBrowseAppointments && (
          <div className="flex items-center gap-2">
            <label htmlFor="appointment-checkin-date" className="sr-only">
              Filter by date
            </label>
            <input
              id="appointment-checkin-date"
              type="date"
              value={dateFilter}
              onChange={(e) => onDateFilterChange(e.target.value)}
              className="h-8 rounded-md border border-[#E5E7EB] bg-white px-2 text-xs text-[#0A0A0B]"
            />
            {dateFilter && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => onDateFilterChange('')}
              >
                All dates
              </Button>
            )}
          </div>
        )}
      </div>

      {canBrowseAppointments ? (
        isLoading ? (
          <p className="py-4 text-center text-xs text-[#6B7280]">
            Loading confirmed appointments…
          </p>
        ) : appointments.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No confirmed appointments match"
            description="Confirmed bookings eligible for queue check-in appear here."
          />
        ) : (
          <div className="space-y-2.5">
            {appointments.map((apt) => (
              <div
                key={apt.id}
                className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#0A0A0B]">
                      {apt.bookingNumber}
                    </span>
                    <span className="text-xs font-medium text-[#374151]">
                      {apt.customer.fullName || apt.customer.phone || 'Customer'}
                    </span>
                    <Badge tone="info">
                      {new Date(apt.scheduledStart).toLocaleTimeString(
                        undefined,
                        { hour: '2-digit', minute: '2-digit' },
                      )}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {apt.services.map((svc, idx) => {
                    const actionKey = `${apt.id}:${svc.id}`
                    return (
                      <div
                        key={svc.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E7EB] bg-white px-2.5 py-2"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-[#0A0A0B]">
                            {svc.name}
                          </span>
                          <span className="text-[#6B7280]">
                            ({svc.durationMinutes} min)
                          </span>
                          {svc.assignedStaff?.fullName && (
                            <Badge tone="neutral">
                              {svc.assignedStaff.fullName}
                            </Badge>
                          )}
                          {svc.checkedIn && svc.checkIn && (
                            <Badge tone="success">
                              {svc.checkIn.token?.display ?? 'Checked in'} (
                              {svc.checkIn.status})
                            </Badge>
                          )}
                        </div>

                        {svc.checkedIn && svc.checkIn ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => onTrackExistingEntry(apt, idx)}
                          >
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Track entry
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            isLoading={isCheckingInKey === actionKey}
                            onClick={() => void onCheckIn(apt.id, svc.id)}
                          >
                            <CalendarCheck
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Check in
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <form
          onSubmit={(e) => void handleManualCheckIn(e)}
          className="grid grid-cols-1 gap-2 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3 sm:grid-cols-3 sm:items-end"
        >
          <Input
            label="Appointment ID"
            value={manualAppointmentId}
            onChange={(e) => setManualAppointmentId(e.target.value)}
            placeholder="Appointment UUID"
          />
          <Input
            label="Appointment Service ID"
            value={manualServiceId}
            onChange={(e) => setManualServiceId(e.target.value)}
            placeholder="Appointment Service UUID"
          />
          <Button
            type="submit"
            size="sm"
            isLoading={
              isCheckingInKey ===
              `${manualAppointmentId.trim()}:${manualServiceId.trim()}`
            }
          >
            Check in service
          </Button>
          {manualError && (
            <p className="text-xs text-[#DC2626] sm:col-span-3">
              {manualError}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
