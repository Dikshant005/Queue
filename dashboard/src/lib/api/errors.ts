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

  constructor(params: {
    statusCode: number | null
    code: string
    message: string
    isNetworkError?: boolean
    details?: ValidationIssue[]
  }) {
    super(params.message)
    this.name = 'ApiError'
    this.statusCode = params.statusCode
    this.code = params.code
    this.isNetworkError = params.isNetworkError ?? false
    this.details = params.details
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
  VALIDATION_ERROR: 'Please review the submitted fields and try again.',
  INTERNAL_SERVER_ERROR: 'An unexpected server error occurred. Please try again.',
}

interface BackendErrorPayload {
  status?: unknown
  message?: unknown
  errors?: unknown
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
    return new ApiError({
      statusCode,
      code,
      message: getBackendErrorMessage(code, serverMessage),
      details: issues,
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
