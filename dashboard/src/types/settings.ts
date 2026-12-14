import type { BranchStaffStatus, BusinessStaffRoleName } from '@/types/staff'
import type { QueueStaffRole } from '@/types/auth'

export interface BranchAppointmentConfiguration {
  id: string
  branchId: string
  acceptsAppointments: boolean
  slotIntervalMinutes: number
  bufferMinutes: number
  bookingCutoffMinutes: number
  cancellationCutoffMinutes: number
  reschedulingCutoffMinutes: number
  maxAdvanceBookingDays: number
  timezone: string
}

export interface BranchAppointmentConfigurationResponse {
  branchId: string
  configuration: BranchAppointmentConfiguration | null
}

export interface UpsertBranchAppointmentConfigPayload {
  acceptsAppointments?: boolean
  slotIntervalMinutes?: number
  bufferMinutes?: number
  bookingCutoffMinutes?: number
  cancellationCutoffMinutes?: number
  reschedulingCutoffMinutes?: number
  maxAdvanceBookingDays?: number
  timezone?: string
  reason?: string
}

export interface BranchOperatingHoursItem {
  id: string
  branchId: string
  dayOfWeek: number
  startTime: string
  endTime: string
  isClosed: boolean
}

export interface BranchOperatingHoursResponse {
  branchId: string
  items: BranchOperatingHoursItem[]
}

export interface ReplaceWeekdayOperatingHoursPayload {
  isClosed: boolean
  ranges?: Array<{ startTime: string; endTime: string }>
  reason?: string
}

export interface BranchClosureItem {
  id: string
  branchId: string
  closureDate: string | null
  startsAt: string | null
  endsAt: string | null
  reason: string | null
  createdAt: string
}

export interface CreateBranchClosurePayload {
  closureDate?: string
  startsAt?: string
  endsAt?: string
  reason?: string
}

export interface UpdateBranchClosurePayload {
  closureDate?: string
  startsAt?: string
  endsAt?: string
  reason?: string
}

export interface StaffScheduleItem {
  id: string
  branchStaffId: string
  dayOfWeek: number
  startTime: string
  endTime: string
  isAvailable: boolean
}

export interface StaffQualifiedServiceItem {
  branchServiceId: string
  serviceId: string
  name: string
  price: number
  durationMinutes: number
  appointmentEnabled: boolean
  isActive: boolean
}

export interface BranchStaffAvailabilitySummary {
  id: string
  branchId: string
  status: BranchStaffStatus
  businessRole: BusinessStaffRoleName | string
  user: {
    id: string
    fullName: string
    status: string
  }
  queueRoles: QueueStaffRole[]
  services: StaffQualifiedServiceItem[]
  schedules: StaffScheduleItem[]
}

export interface ReplaceStaffWeekdaySchedulesPayload {
  ranges: Array<{
    startTime: string
    endTime: string
    isAvailable?: boolean
  }>
  reason?: string
}

export interface AssignStaffServicePayload {
  branchServiceId: string
  reason?: string
}

export interface UpdateStaffAvailabilityStatusPayload {
  status: BranchStaffStatus
  reason?: string
}
