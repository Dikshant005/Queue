import { CalendarClock, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import {
  appointmentStatusLabel,
  appointmentStatusTone,
  formatAppointmentDate,
  formatAppointmentDateTime,
  formatAppointmentTimeRange,
  getAppointmentAssignedStaffNames,
} from '@/features/appointments/utils/appointmentUtils'
import type { BranchAppointmentSummary } from '@/types/appointments'

export interface AppointmentsTableProps {
  branchName: string
  timezone: string | null
  appointments: BranchAppointmentSummary[]
  pagination:
    | {
        page: number
        limit: number
        total: number
        totalPages: number
        hasNext: boolean
      }
    | undefined
  selectedAppointmentId: string | null
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  page: number
  onSelectAppointment: (appointmentId: string) => void
  onPageChange: (nextPage: number) => void
  onRetry: () => void
}

export function AppointmentsTable({
  branchName,
  timezone,
  appointments,
  pagination,
  selectedAppointmentId,
  isLoading,
  isError,
  errorMessage,
  page,
  onSelectAppointment,
  onPageChange,
  onRetry,
}: AppointmentsTableProps) {
  return (
    <section
      aria-label="Branch appointments list"
      className="rounded-lg border border-[#E5E7EB] bg-white overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#0A0A0B]">
            Appointments
          </h2>
          {pagination && (
            <Badge tone="neutral">{pagination.total} matching</Badge>
          )}
        </div>
        {timezone && (
          <span className="font-mono text-[11px] text-[#6B7280]">
            Timezone: {timezone}
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="p-8 text-center text-xs text-[#6B7280]">
          Loading branch appointments…
        </div>
      ) : isError ? (
        <div className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>{errorMessage ?? 'Unable to load appointments.'}</span>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : appointments.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={CalendarClock}
            title="No appointments found"
            description="No bookings match the selected branch, date, status, or staff filters."
          />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#E5E7EB] text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th scope="col" className="px-3.5 py-2.5">
                    Booking & Customer
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Schedule
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Branch
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Services
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Assigned Staff
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Status & Check-in
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6] bg-white">
                {appointments.map((apt) => {
                  const isSelected = apt.id === selectedAppointmentId
                  const staffNames = getAppointmentAssignedStaffNames(
                    apt.services,
                  )
                  const checkedInCount = apt.services.filter(
                    (svc) => svc.checkedIn,
                  ).length
                  const tz = apt.timezone ?? timezone

                  return (
                    <tr
                      key={apt.id}
                      onClick={() => onSelectAppointment(apt.id)}
                      className={`cursor-pointer transition-colors hover:bg-[#F8FAFC] ${
                        isSelected ? 'bg-[#EFF6FF]/60' : ''
                      }`}
                    >
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="font-mono text-[11px] font-semibold text-[#0A0A0B]">
                          {apt.bookingNumber}
                        </div>
                        <div className="mt-0.5 font-medium text-[#374151]">
                          {apt.customer.fullName || 'Customer'}
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                        <div className="font-medium text-[#0A0A0B]">
                          {formatAppointmentDate(apt.scheduledStart, tz)}
                        </div>
                        <div className="mt-0.5 tabular-nums text-[#6B7280]">
                          {formatAppointmentTimeRange(
                            apt.scheduledStart,
                            apt.scheduledEnd,
                            tz,
                          )}
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5 align-top text-[#374151]">
                        {branchName}
                      </td>

                      <td className="px-3.5 py-2.5 align-top">
                        <div className="max-w-[220px] font-medium text-[#0A0A0B]">
                          {apt.services.map((s) => s.name).join(', ') || '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] tabular-nums text-[#6B7280]">
                          {apt.totalDurationMinutes} min •{' '}
                          {apt.totalPrice.toFixed(2)}
                        </div>
                      </td>

                      <td className="px-3.5 py-2.5 align-top text-[#374151]">
                        {staffNames.length > 0
                          ? staffNames.join(', ')
                          : 'Unassigned'}
                      </td>

                      <td className="px-3.5 py-2.5 align-top space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={appointmentStatusTone(apt.status)}>
                            {appointmentStatusLabel(apt.status)}
                          </Badge>
                          {checkedInCount > 0 && (
                            <Badge tone="success">
                              {checkedInCount}/{apt.services.length} checked in
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          {apt.cancelledAt
                            ? `Cancelled ${formatAppointmentDateTime(apt.cancelledAt, tz)}`
                            : apt.checkedInAt
                              ? `Checked in ${formatAppointmentDateTime(apt.checkedInAt, tz)}`
                              : `Booked ${formatAppointmentDateTime(apt.createdAt, tz)}`}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#E5E7EB] px-4 py-2.5 text-xs text-[#6B7280]">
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
        </>
      )}
    </section>
  )
}
