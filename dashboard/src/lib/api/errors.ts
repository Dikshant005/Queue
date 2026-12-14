import axios from 'axios'

export interface ValidationIssue {
  path?: Array<string | number>
  message: string
}

export class ApiError extends Error {
  readonly statusCode: number | null
  readonly code: string
  readonly isNetworkError: boolean
  readonly details?: ValidationIssue[]
  readonly currentStatus?: string | null
  readonly missingRequirements?: string[]

  constructor(params: {
    statusCode: number | null
    code: string
    message: string
    isNetworkError?: boolean
    details?: ValidationIssue[]
    currentStatus?: string | null
    missingRequirements?: string[]
  }) {
    super(params.message)
    this.name = 'ApiError'
    this.statusCode = params.statusCode
    this.code = params.code
    this.isNetworkError = params.isNetworkError ?? false
    this.details = params.details
    this.currentStatus = params.currentStatus
    this.missingRequirements = params.missingRequirements
  }
}

const BACKEND_STATUS_MESSAGES: Record<string, string> = {
  CUSTOMER_NOT_FOUND: 'No FLOWGUARD account was found for this phone number.',
  PHONE_ALREADY_REGISTERED: 'This phone number is already registered.',
  SMS_QUOTA_EXHAUSTED: 'SMS verification quota has been reached. Please try again later.',
  SMS_DELIVERY_FAILED: 'Unable to deliver the verification code right now. Please try again.',
  OTP_NOT_FOUND: 'No active verification code was found. Please request a new OTP.',
  OTP_ALREADY_USED: 'This verification code has already been used. Request a new OTP.',
  OTP_EXPIRED: 'This verification code has expired. Please request a new OTP.',
  OTP_ATTEMPTS_EXCEEDED: 'Too many invalid attempts. Please request a new verification code.',
  INVALID_OTP: 'The verification code is incorrect. Please check and try again.',
  UNAUTHORIZED: 'Your session is unauthorized or has expired. Please sign in again.',
  SESSION_NOT_FOUND: 'Your session is no longer valid. Please sign in again.',
  SESSION_REVOKED: 'Your session has been revoked. Please sign in again.',
  SESSION_EXPIRED: 'Your session has expired. Please sign in again.',
  SESSION_ROTATION_CONFLICT: 'Your session was updated elsewhere. Please sign in again.',
  SUPER_ADMIN_REQUIRED: 'Platform administrator access is required for this action.',
  INSUFFICIENT_PERMISSION: 'You do not have permission to access this resource.',
  BUSINESS_OWNERSHIP_REQUIRED: 'Business ownership is required for this resource.',
  BUSINESS_NOT_FOUND: 'The requested business could not be found.',
  BUSINESS_SUSPENDED: 'This business is suspended and cannot be modified.',
  CATEGORY_NOT_FOUND: 'One or more selected categories could not be found.',
  DUPLICATE_BUSINESS_NAME: 'You already own a business with this name.',
  IDEMPOTENCY_KEY_CONFLICT:
    'A different submission already used this request key. Review the form and try again.',
  INVALID_VERIFICATION_TRANSITION:
    'This business cannot be submitted for review in its current verification state.',
  BUSINESS_NOT_APPROVED:
    'Business must be verified (APPROVED) before activating public operations.',
  BUSINESS_PROFILE_INCOMPLETE:
    'Complete all required profile, branch, and branch-service setup items before activating.',
  BUSINESS_HAS_ACTIVE_QUEUE_SESSION:
    'Close active queue sessions before deactivating this business.',
  BUSINESS_HAS_ACTIVE_QUEUE_ENTRIES:
    'Resolve active queue entries before deactivating this business.',
  BUSINESS_HAS_FUTURE_APPOINTMENTS:
    'Cancel or complete future confirmed appointments before deactivating this business.',
  BRANCH_NOT_FOUND: 'The requested branch could not be found.',
  DUPLICATE_BRANCH_NAME: 'A branch with this name already exists in this business.',
  BRANCH_HAS_ACTIVE_QUEUE_SESSION:
    'Close the branch queue session before deactivating this branch.',
  BRANCH_HAS_ACTIVE_QUEUE_ENTRIES:
    'Resolve active queue entries before deactivating this branch.',
  BRANCH_HAS_ACTIVE_APPOINTMENTS:
    'Resolve future confirmed appointments before deactivating this branch.',
  SERVICE_NOT_FOUND: 'The requested catalog service could not be found.',
  DUPLICATE_SERVICE_NAME: 'A service with this name already exists in this business.',
  BRANCH_SERVICE_NOT_FOUND: 'The branch service configuration could not be found.',
  BRANCH_SERVICE_ALREADY_EXISTS:
    'This catalog service is already assigned to the selected branch.',
  SERVICE_HAS_ACTIVE_QUEUE_WORK:
    'Resolve active queue entries using this service before disabling it.',
  SERVICE_HAS_ACTIVE_QUEUE_SESSION:
    'Close active queue sessions using this service before disabling it.',
  SERVICE_HAS_FUTURE_APPOINTMENTS:
    'Resolve future confirmed appointments for this service before disabling it.',
  USER_NOT_FOUND: 'No FLOWGUARD user account was found for that identifier.',
  USER_INACTIVE: 'This user account is inactive and cannot be added or activated.',
  STAFF_NOT_FOUND: 'The branch staff membership could not be found.',
  INVITATION_NOT_FOUND: 'The staff invitation could not be found.',
  OWNER_REQUIRED_FOR_BRANCH_MANAGER:
    'Only a business owner can assign, modify, invite, or revoke Branch Manager access.',
  CANNOT_MODIFY_SELF_MEMBERSHIP:
    'Branch managers cannot modify or remove their own staff membership.',
  TARGET_IS_BUSINESS_OWNER:
    'This user is already a business owner and cannot be added or invited as branch staff.',
  STAFF_MEMBER_ALREADY_EXISTS:
    'This user already has a staff membership on the selected branch.',
  STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS:
    'Reassign or complete upcoming confirmed appointments before deactivating or removing this staff member.',
  STAFF_HAS_ACTIVE_QUEUE_ENTRIES:
    'Reassign or complete active queue entries assigned to this staff member before deactivating or removing them.',
  INVITATION_ALREADY_PENDING:
    'A pending invitation already exists for this phone number on this branch.',
  INVITATION_NOT_PENDING: 'Only pending invitations can be revoked.',
  INVITATION_REVOKED: 'This invitation has been revoked.',
  INVITATION_ALREADY_USED: 'This invitation has already been accepted.',
  INVITATION_EXPIRED: 'This invitation has expired.',
  STAFF_MEMBERSHIP_REQUIRED:
    'Active branch staff or owner access is required for this branch.',
  QUEUE_NOT_CONFIGURED:
    'Configure queue settings and lanes for this branch before running sessions or check-ins.',
  QUEUE_CONFIGURATION_INCOMPLETE:
    'Queue configuration is incomplete or has no eligible active queue-enabled lane.',
  ACTIVE_SESSION_ALREADY_EXISTS: 'A queue session is already open for this branch.',
  ACTIVE_SESSION_EXISTS:
    'Close the active queue session before changing branch queue configuration.',
  ACTIVE_ENTRIES_EXIST:
    'Resolve active queue entries before changing the queue operating model.',
  NO_ACTIVE_SESSION: 'No active queue session is currently open for this branch.',
  SESSION_CLOSED: 'The queue session for this entry has already closed.',
  QUEUE_SESSION_UNAVAILABLE: 'No open queue session is available for this operation.',
  SESSION_HAS_UNRESOLVED_ENTRIES:
    'Resolve all pending, waiting, called, ready, and in-service entries before closing the session.',
  LANE_NOT_FOUND: 'The requested queue lane could not be found.',
  LANE_UNAVAILABLE: 'This queue lane is inactive or unavailable in the current session.',
  QUEUE_LANE_UNAVAILABLE: 'The target queue lane is not available in the active session.',
  LANE_PAUSED: 'Resume this queue lane before calling tokens.',
  QUEUE_LANE_PAUSED: 'This queue lane is currently paused.',
  LANE_ALREADY_PAUSED: 'This queue lane is already paused.',
  LANE_NOT_PAUSED: 'This queue lane is not paused.',
  LANE_FULL: 'Lane capacity is full. Increase lane capacity or complete current entries first.',
  CAPACITY_LIMIT_REACHED:
    'Active called tokens have reached the lane capacity limit.',
  CAPACITY_BELOW_RESERVED_COUNT:
    'Lane capacity cannot be set below currently reserved slots.',
  TASK_LANES_INCOMPLETE:
    'In TASK mode, every active queue-enabled branch service must have a lane configured.',
  INVALID_TIMEZONE: 'Provide a valid IANA timezone identifier (e.g. Asia/Kolkata).',
  INVALID_CONFIGURATION: 'Review the queue configuration settings and try again.',
  ENTRY_NOT_FOUND: 'The queue entry could not be found in this branch.',
  ENTRY_NOT_PENDING: 'Only pending approval requests can be approved or declined.',
  ENTRY_NOT_APPROVABLE:
    'This request does not match the branch queue operating model or enabled services.',
  QUEUE_SERVICE_UNAVAILABLE:
    'One or more requested services are inactive or disabled for queues.',
  ENTRY_NOT_WAITING: 'A token can only be issued for a waiting queue entry.',
  FIFO_ORDER_VIOLATION:
    'Earlier approved waiting entries in this lane must receive tokens first (FIFO order).',
  TOKEN_PREFIX_NOT_CONFIGURED:
    'Configure a token prefix on the queue lane before issuing tokens.',
  NO_WAITING_TOKEN: 'No waiting entries with issued tokens are ready to be called in this lane.',
  NO_ISSUED_TOKEN: 'Issue a token for this entry before calling or advancing it.',
  ENTRY_NOT_CALLED: 'This entry must be in CALLED state for that action.',
  RESPONSE_DEADLINE_EXPIRED:
    'The 5-minute presence confirmation window has expired.',
  INVALID_STATE_TRANSITION:
    'This action is not valid for the queue entry current status.',
  CANCELLATION_REASON_REQUIRED: 'A cancellation reason is required.',
  CAPACITY_NOT_RESERVED: 'Queue entry does not hold a valid capacity reservation.',
  STAFF_INACTIVE: 'The selected staff member or user account is inactive.',
  STAFF_SERVICE_INELIGIBLE:
    'The selected staff member is not assigned/qualified for all services in this queue entry.',
  STAFF_ALREADY_ASSIGNED: 'A staff member is already assigned; use reassign instead.',
  STAFF_NOT_ASSIGNED: 'Assign an eligible staff member before starting or completing service.',
  SAME_STAFF_REASSIGNMENT: 'Select a different staff member to reassign this entry.',
  APPOINTMENT_NOT_FOUND: 'The requested appointment could not be found.',
  APPOINTMENT_SERVICE_NOT_FOUND:
    'The requested appointment service item could not be found.',
  APPOINTMENT_NOT_ELIGIBLE:
    'This appointment is not eligible for check-in in its current status.',
  INVALID_APPOINTMENT_STATUS:
    'This appointment cannot perform that transition in its current status.',
  APPOINTMENT_ALREADY_CHECKED_IN:
    'At least one service has already been checked in; this action is no longer permitted.',
  APPOINTMENT_NO_SHOW_TOO_EARLY:
    'The branch late check-in grace window has not elapsed yet.',
  CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS:
    'Existing future confirmed appointments fall outside this updated configuration or timezone.',
  OPERATING_HOURS_NOT_FOUND:
    'The requested operating-hours entry could not be found.',
  OPERATING_HOURS_CONFLICT:
    'A weekday cannot contain both a closed marker and open operating ranges.',
  OPERATING_HOURS_OVERLAP:
    'Operating-hour ranges on the same day must not overlap.',
  OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS:
    'Existing future confirmed appointments fall outside these proposed operating hours.',
  CLOSURE_NOT_FOUND: 'The requested branch closure could not be found.',
  CLOSURE_ALREADY_EXISTS:
    'A full-day closure already exists on this date for the selected branch.',
  CLOSURE_CONFLICTS_WITH_APPOINTMENTS:
    'Future confirmed appointments already fall within this closure period.',
  STAFF_SCHEDULE_NOT_FOUND: 'The requested staff schedule entry could not be found.',
  STAFF_SCHEDULE_OVERLAP:
    'Staff schedule intervals on the same weekday must not overlap.',
  STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS:
    'Future confirmed appointments assigned to this staff member conflict with the schedule change.',
  STAFF_SERVICE_ALREADY_ASSIGNED:
    'This staff member is already qualified for the selected branch service.',
  STAFF_SERVICE_NOT_FOUND:
    'This service qualification is not currently assigned to the selected staff member.',
  STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS:
    'Future confirmed appointments assigned to this staff member require this service qualification.',
  CHECK_IN_TOO_EARLY:
    'Appointment is outside the early check-in window configured for this branch.',
  CHECK_IN_WINDOW_EXPIRED:
    'Appointment late check-in grace window has expired.',
  ALREADY_CHECKED_IN: 'This appointment service has already been checked into the queue.',
  VALIDATION_ERROR: 'Please review the submitted fields and try again.',
  INTERNAL_SERVER_ERROR: 'An unexpected server error occurred. Please try again.',
}

interface BackendErrorPayload {
  status?: unknown
  message?: unknown
  errors?: unknown
  currentStatus?: unknown
  missingRequirements?: unknown
}

function extractValidationIssues(rawErrors: unknown): ValidationIssue[] | undefined {
  if (!Array.isArray(rawErrors)) {
    return undefined
  }
  const issues: ValidationIssue[] = []
  for (const item of rawErrors) {
    if (item && typeof item === 'object' && 'message' in item && typeof item.message === 'string') {
      issues.push({
        path: Array.isArray((item as { path?: unknown }).path)
          ? ((item as { path: Array<string | number> }).path)
          : undefined,
        message: item.message,
      })
    }
  }
  return issues.length > 0 ? issues : undefined
}

export function getBackendErrorMessage(code: string, fallback?: string): string {
  return BACKEND_STATUS_MESSAGES[code] ?? fallback ?? 'Request failed. Please try again.'
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error
  }

  if (axios.isAxiosError(error)) {
    if (!error.response) {
      return new ApiError({
        statusCode: null,
        code: error.code === 'ECONNABORTED' ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        message:
          error.code === 'ECONNABORTED'
            ? 'The request timed out. Check your connection and try again.'
            : 'Unable to reach the FLOWGUARD server. Check your network connection.',
        isNetworkError: true,
      })
    }

    const statusCode = error.response.status
    const payload = (error.response.data ?? {}) as BackendErrorPayload
    const rawCode = typeof payload.status === 'string' ? payload.status : undefined
    const issues = extractValidationIssues(payload.errors)

    if (issues && (!rawCode || rawCode === 'VALIDATION_ERROR')) {
      return new ApiError({
        statusCode,
        code: 'VALIDATION_ERROR',
        message: issues[0].message,
        details: issues,
      })
    }

    const code = rawCode ?? `HTTP_${statusCode}`
    const serverMessage = typeof payload.message === 'string' ? payload.message : undefined
    const currentStatus =
      typeof payload.currentStatus === 'string' || payload.currentStatus === null
        ? payload.currentStatus
        : undefined
    const missingRequirements = Array.isArray(payload.missingRequirements)
      ? payload.missingRequirements.filter((item): item is string => typeof item === 'string')
      : undefined
    return new ApiError({
      statusCode,
      code,
      message: getBackendErrorMessage(code, serverMessage),
      details: issues,
      currentStatus,
      missingRequirements:
        missingRequirements && missingRequirements.length > 0
          ? missingRequirements
          : undefined,
    })
  }

  if (error instanceof Error) {
    return new ApiError({
      statusCode: null,
      code: 'UNKNOWN_ERROR',
      message: error.message || 'An unexpected error occurred.',
    })
  }

  return new ApiError({
    statusCode: null,
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred.',
  })
}
