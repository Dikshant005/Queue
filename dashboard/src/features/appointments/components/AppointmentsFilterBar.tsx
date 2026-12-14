import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/common/Button'
import type {
  AppointmentFilterStaffItem,
  AppointmentStatus,
} from '@/types/appointments'

export interface AppointmentsFilterState {
  date: string
  fromDate: string
  toDate: string
  status: AppointmentStatus | ''
  staffId: string
}

export interface AppointmentsFilterBarProps {
  filters: AppointmentsFilterState
  staffOptions: AppointmentFilterStaffItem[]
  dateRangeError: string | null
  isFetching: boolean
  onFiltersChange: (next: AppointmentsFilterState) => void
  onClearFilters: () => void
  onRefresh: () => void
}

export function AppointmentsFilterBar({
  filters,
  staffOptions,
  dateRangeError,
  isFetching,
  onFiltersChange,
  onClearFilters,
  onRefresh,
}: AppointmentsFilterBarProps) {
  const hasActiveFilters = Boolean(
    filters.date ||
      filters.fromDate ||
      filters.toDate ||
      filters.status ||
      filters.staffId,
  )

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white p-3 space-y-2.5">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
        <div>
          <label
            htmlFor="appointments-date-filter"
            className="mb-1 block text-[11px] font-medium text-[#374151]"
          >
            Specific date
          </label>
          <input
            id="appointments-date-filter"
            aria-label="Filter by date"
            type="date"
            value={filters.date}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                date: e.target.value,
                fromDate: '',
                toDate: '',
              })
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="appointments-from-date"
            className="mb-1 block text-[11px] font-medium text-[#374151]"
          >
            From date
          </label>
          <input
            id="appointments-from-date"
            aria-label="From date"
            type="date"
            value={filters.fromDate}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                date: '',
                fromDate: e.target.value,
              })
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="appointments-to-date"
            className="mb-1 block text-[11px] font-medium text-[#374151]"
          >
            To date
          </label>
          <input
            id="appointments-to-date"
            aria-label="To date"
            type="date"
            value={filters.toDate}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                date: '',
                toDate: e.target.value,
              })
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="appointments-status-filter"
            className="mb-1 block text-[11px] font-medium text-[#374151]"
          >
            Status
          </label>
          <select
            id="appointments-status-filter"
            aria-label="Filter by status"
            value={filters.status}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                status: e.target.value as AppointmentStatus | '',
              })
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-show</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="appointments-staff-filter"
            className="mb-1 block text-[11px] font-medium text-[#374151]"
          >
            Assigned staff
          </label>
          <select
            id="appointments-staff-filter"
            aria-label="Filter by staff"
            value={filters.staffId}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                staffId: e.target.value,
              })
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
          >
            <option value="">All staff</option>
            {staffOptions.map((member) => (
              <option key={member.id} value={member.id}>
                {member.user.fullName}
                {member.status !== 'active' ? ' (Inactive)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2">
          {hasActiveFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onClearFilters}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label="Refresh appointments"
            onClick={onRefresh}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </div>
      </div>

      {dateRangeError && (
        <p role="alert" className="text-xs text-[#B91C1C]">
          {dateRangeError}
        </p>
      )}
    </div>
  )
}
