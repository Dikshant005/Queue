import type { QueueStaffRole } from '@/types/auth'
import type {
  QueueEntryStatus,
  QueueEntryType,
  QueueTokenData,
} from '@/types/queue'

export type AppointmentStatus =
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show'

export interface AppointmentAssignedStaff {
  id: string
  fullName: string | null
}

export interface AppointmentServiceQueueCheckIn {
  queueEntryId: string
  entryType: QueueEntryType
  status: QueueEntryStatus
  queueLaneId: string
  sessionLaneId: string
  assignedStaffId: string | null
  checkedInAt: string
  serviceStartedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  noShowAt: string | null
  token: QueueTokenData | null
}

export interface BranchAppointmentServiceItem {
  id: string
  branchServiceId: string
  serviceId: string
  name: string
  price: number
  durationMinutes: number
  serviceOrder: number
  scheduledStart: string
  scheduledEnd: string
  isActiveSlot: boolean
  assignedStaff: AppointmentAssignedStaff | null
  checkedIn: boolean
  checkIn: AppointmentServiceQueueCheckIn | null
}

export interface BranchAppointmentSummary {
  id: string
  branchId: string
  bookingNumber: string
  status: AppointmentStatus
  scheduledStart: string
  scheduledEnd: string
  totalPrice: number
  totalDurationMinutes: number
  cancellationReason: string | null
  cancellationNotes: string | null
  cancelledAt: string | null
  checkedInAt: string | null
  timezone: string | null
  createdAt: string
  updatedAt: string
  customer: {
    id: string
    fullName: string | null
  }
  services: BranchAppointmentServiceItem[]
}

export interface BranchAppointmentEvent {
  id: string
  eventType: string | null
  previousStatus: string | null
  newStatus: string
  actorType: string | null
  actorUserId: string | null
  reason: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface BranchAppointmentDetail extends BranchAppointmentSummary {
  events: BranchAppointmentEvent[]
}

export interface BranchAppointmentListResponse {
  branchId: string
  timezone: string
  items: BranchAppointmentSummary[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    hasNext: boolean
  }
}

export interface BranchAppointmentFilterParams {
  page?: number
  limit?: number
  date?: string
  fromDate?: string
  toDate?: string
  status?: AppointmentStatus
  staffId?: string
  branchServiceId?: string
  serviceId?: string
}

export interface CancelAppointmentPayload {
  reason: string
  notes?: string
}

export interface TransitionAppointmentPayload {
  reason?: string
  notes?: string
}

export interface AppointmentFilterStaffItem {
  id: string
  branchId: string
  status: string
  businessRole: string
  user: {
    id: string
    fullName: string
    status: string
  }
  queueRoles: QueueStaffRole[]
}
