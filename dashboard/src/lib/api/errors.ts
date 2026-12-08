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
