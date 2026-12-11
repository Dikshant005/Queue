export type QueueOperatingModel = 'VISIT' | 'TASK'

export type QueueSessionStatus = 'open' | 'stopping_incoming' | 'closed'

export type QueueEntryType =
  | 'CUSTOMER_VISIT'
  | 'CUSTOMER_TASK'
  | 'APPOINTMENT_SERVICE'

export type QueueEntryStatus =
  | 'PENDING_APPROVAL'
  | 'WAITING'
  | 'CALLED'
  | 'READY_FOR_SERVICE'
  | 'IN_SERVICE'
  | 'COMPLETED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'NO_SHOW'

export type QueueTokenStatus =
  | 'waiting'
  | 'called'
  | 'ready_for_service'
  | 'in_service'
  | 'completed'
  | 'cancelled'
  | 'no_show'

export type QueueAvailabilityStatus =
  | 'NOT_CONFIGURED'
  | 'NO_ACTIVE_SESSION'
  | 'STOPPING_INCOMING'
  | 'OPEN'
  | 'NO_AVAILABLE_LANES'

export interface QueueTokenData {
  id: string
  number: number
  prefix: string
  display: string
  status: string
}

export interface BranchQueueConfigurationSummary {
  id: string
  operatingModel: QueueOperatingModel
  timezone: string
  closingTime: string | null
  appointmentEarlyCheckInMinutes: number
  appointmentLateGraceMinutes: number
}

export interface ConfiguredQueueLane {
  id: string
  kind: QueueOperatingModel
  branchServiceId: string | null
  name: string | null
  tokenPrefix: string
  capacity: number
  isActive: boolean
}

export interface ConfiguredBranchServiceSummary {
  id: string
  isActive: boolean
  queueEnabled: boolean
  appointmentEnabled: boolean
}

export interface ActiveSessionLaneSnapshot {
  id: string
  laneId: string
  capacity: number
  reservedCount: number
  tokenPrefix: string
  isPaused: boolean
}

export interface ActiveSessionSnapshot {
  id: string
  status: string
  sessionLanes: ActiveSessionLaneSnapshot[]
}

export interface BranchQueueConfigurationResponse {
  branchId: string
  configuration: BranchQueueConfigurationSummary | null
  lanes: ConfiguredQueueLane[]
  services: ConfiguredBranchServiceSummary[]
  activeSession: ActiveSessionSnapshot | null
}

export interface UpdateBranchQueueConfigurationPayload {
  operatingModel: QueueOperatingModel
  timezone: string
  closingTime: string
  appointmentEarlyCheckInMinutes?: number
  appointmentLateGraceMinutes?: number
  visitLane?: {
    name: string
    tokenPrefix: string
    capacity: number
  }
  taskLanes?: Array<{
    branchServiceId: string
    name: string
    tokenPrefix: string
    capacity: number
  }>
  reason?: string
}

export interface UpdateQueueLaneCapacityPayload {
  capacity: number
  reason: string
}

export interface UpdateQueueLaneCapacityResult {
  laneId: string
  sessionLaneId: string | null
  previousCapacity: number
  capacity: number
  reservedCount: number
}

export interface UpdateBranchServiceQueueStatusPayload {
  queueEnabled?: boolean
  isActive?: boolean
  reason?: string
}

export interface UpdateBranchServiceQueueStatusResult {
  id: string
  branchId: string
  isActive: boolean
  queueEnabled: boolean
}

export interface QueueSessionSummary {
  id: string
  branchId: string
  status: string
  sessionDate: string
  startsAt: string
  endsAt: string
  openedAt: string | null
  stoppedIncomingAt: string | null
  closedAt: string | null
  branchCloseAt: string | null
  lanes: Array<{
    id: string
    laneId: string
    kind: string
    branchServiceId: string | null
    name: string | null
    capacity: number
    reservedCount: number
    tokenPrefix: string
    isPaused: boolean
  }>
}

export interface LaneManagementResult {
  lane: {
    id: string
    sessionLaneId: string
    sessionId: string
    name: string | null
    isPaused: boolean
    reservedCount: number
    capacity: number
    acceptsNewRequests: boolean
  }
}

export interface BranchQueuePublicLane {
  name: string | null
  type: QueueOperatingModel
  active: boolean
  service: { id: string; name: string } | null
  paused: boolean
  capacity: number
  availableCapacity: number
  waitingCount: number
  calledCount: number
  currentlyServing: string[]
  acceptsNewRequests: boolean
}

export interface BranchQueuePublicService {
  id: string
  branchServiceId: string
  name: string
  active: boolean
  queueEnabled: boolean
  acceptsNewRequests: boolean
}

export interface BranchQueueInformation {
  branch: {
    id: string
    name: string
    businessName: string
    operatingModel: QueueOperatingModel | null
  }
  configurationStatus: 'CONFIGURED' | 'NOT_CONFIGURED'
  availability: QueueAvailabilityStatus
  session: {
    status: string
    openedAt: string | null
    acceptsIncoming: boolean
  } | null
  lanes: BranchQueuePublicLane[]
  services: BranchQueuePublicService[]
}

export interface PendingQueueEntryService {
  branchServiceId: string
  name: string
  price: number
  durationMinutes: number
  order: number
}

export interface PendingQueueEntry {
  id: string
  entryType: QueueEntryType
  status: 'PENDING_APPROVAL'
  submittedAt: string
  customer: {
    fullName: string | null
    phone: string | null
  }
  services: PendingQueueEntryService[]
  lane: {
    id: string
    name: string | null
    kind: QueueOperatingModel
  }
  session: {
    id: string
    status: string
    openedAt: string | null
  }
}

export interface ApproveQueueEntryResult {
  id: string
  status: 'WAITING'
  capacityReserved: true
  reservedCount: number
}

export interface DeclineQueueEntryResult {
  id: string
  status: 'DECLINED'
  reason: string | null
}

export interface IssueQueueTokenResult {
  token: QueueTokenData
  entry: { id: string; status: 'WAITING' }
  lane: { id: string; name: string | null }
  session: { id: string; status: string }
}

export interface CallNextQueueEntryResult {
  token: QueueTokenData
  entry: { id: string; status: 'CALLED' }
  lane: { id: string; name: string | null }
  session: { id: string; status: string }
  calledAt: string
  responseDeadline: string
}

export interface SkipQueueEntryResult {
  token: QueueTokenData
  entry: { id: string; status: 'WAITING' }
  queuePosition: number
}

export interface ConfirmPresenceResult {
  token: QueueTokenData
  entry: { id: string; status: 'READY_FOR_SERVICE' }
  confirmedAt: string
}

export interface AssignStaffResult {
  entry: {
    id: string
    status: 'READY_FOR_SERVICE'
    assignedStaffId: string
    assignedAt: string
  }
  token: QueueTokenData
}

export interface ReassignStaffResult {
  entry: {
    id: string
    status: 'READY_FOR_SERVICE' | 'IN_SERVICE'
    previousStaffId: string
    assignedStaffId: string
    assignedAt: string
  }
  token: QueueTokenData
  reason: string | null
}

export interface StartServiceResult {
  entry: {
    id: string
    status: 'IN_SERVICE'
    assignedStaffId: string
    serviceStartedAt: string
  }
  token: QueueTokenData
}

export interface CompleteServiceResult {
  entry: {
    id: string
    status: 'COMPLETED'
    assignedStaffId: string
    capacityReserved: false
    completedAt: string
    capacityReleasedAt: string
  }
  token: QueueTokenData
  reservedCount: number
}

export interface CancelQueueEntryResult {
  entry: {
    id: string
    branchId: string
    status: 'CANCELLED'
    cancelledAt: string
    capacityReserved: false
    capacityReleasedAt: string | null
    reason: string | null
  }
  token: QueueTokenData | null
}

export interface StaffAppointmentServiceCheckInInfo {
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

export interface StaffAppointmentServiceItem {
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
  assignedStaff: { id: string; fullName: string | null } | null
  checkedIn: boolean
  checkIn: StaffAppointmentServiceCheckInInfo | null
}

export interface StaffAppointmentSummary {
  id: string
  branchId: string
  bookingNumber: string
  status: string
  scheduledStart: string
  scheduledEnd: string
  totalPrice: number
  totalDurationMinutes: number
  checkedInAt: string | null
  timezone: string | null
  customer: {
    id: string
    fullName: string | null
    phone: string | null
  }
  services: StaffAppointmentServiceItem[]
}

export interface AppointmentCheckInResult {
  appointment: {
    id: string
    bookingNumber: string
    status: string
    scheduledStart: string
    scheduledEnd: string
  }
  appointmentService: {
    id: string
    branchServiceId: string
    checkedInAt: string
  }
  entry: {
    id: string
    entryType: 'APPOINTMENT_SERVICE'
    status: string
    capacityReserved: boolean
    waitingSequence: number | null
    queuePosition: number | null
    approvedAt: string | null
    service: {
      branchServiceId: string
      name: string
      price: number
      durationMinutes: number
    }
  }
  token: QueueTokenData | null
  lane: {
    id: string
    kind: string
    name: string | null
    reservedCount: number
    capacity: number
  }
  session: {
    id: string
    status: string
  }
}

export interface OperationalQueueEntry {
  id: string
  branchId: string
  entryType: QueueEntryType
  status: QueueEntryStatus
  capacityReserved: boolean
  skipCount: number
  waitingSequence: number | null
  queuePosition: number | null
  customer: {
    fullName: string | null
  }
  lane: {
    id: string
    name: string | null
    kind: QueueOperatingModel
  }
  session: {
    id: string
    status: string
    openedAt: string | null
  }
  token: QueueTokenData | null
  services: PendingQueueEntryService[]
  assignedStaff: {
    id: string
    fullName: string | null
  } | null
  appointment: {
    id: string
    bookingNumber: string
    appointmentServiceId: string
  } | null
  timestamps: {
    createdAt: string
    approvedAt: string | null
    calledAt: string | null
    responseDeadline: string | null
    presenceConfirmedAt: string | null
    assignedAt: string | null
    serviceStartedAt: string | null
    completedAt: string | null
    cancelledAt: string | null
    declinedAt: string | null
    noShowAt: string | null
  }
  reasons: {
    declineReason: string | null
    cancellationReason: string | null
  }
}

export interface OperationalLaneFilterOption {
  id: string
  name: string | null
  kind: QueueOperatingModel
}

export interface OperationalQueueEntryListResponse {
  items: OperationalQueueEntry[]
  lanes: OperationalLaneFilterOption[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    hasNext: boolean
  }
}

export interface OperationalQueueEntryFilterParams {
  status?: QueueEntryStatus[]
  laneId?: string
  page?: number
  limit?: number
}
