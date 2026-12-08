export interface AuthUser {
  id: string
  fullName: string
  phone: string
  createdAt?: string
}

export interface AuthTokens {
  accessToken: string
  refreshToken: string
}

export interface OtpSendRequest {
  phone: string
}

export interface OtpSendResponse {
  requestId: string
  expiresAt: string
}

export interface OtpVerifyRequest {
  phone: string
  otp: string
}

export interface OtpVerifyResponse {
  status: string
  accessToken: string
  refreshToken: string
  user: AuthUser
}

export interface RefreshSessionResponse {
  accessToken: string
  refreshToken: string
}

export interface LogoutResponse {
  status: 'SESSION_REVOKED' | 'SESSION_ALREADY_INVALID'
}

export type QueueStaffRole =
  | 'BRANCH_MANAGER'
  | 'QUEUE_OPERATOR'
  | 'SERVICE_STAFF'

export type QueuePermission =
  | 'MANAGE_SESSIONS'
  | 'MANAGE_LANES'
  | 'MANAGE_CAPACITY'
  | 'REVIEW_REQUESTS'
  | 'APPROVE_REQUESTS'
  | 'DECLINE_REQUESTS'
  | 'CALL_TOKENS'
  | 'ISSUE_TOKENS'
  | 'SKIP_TOKENS'
  | 'CONFIRM_PRESENCE'
  | 'ASSIGN_STAFF'
  | 'REASSIGN_STAFF'
  | 'EXECUTE_SERVICE'
  | 'CANCEL_ENTRIES'
  | 'CHECK_IN_APPOINTMENTS'
  | 'MANAGE_APPOINTMENTS'
  | 'MANAGE_REVIEWS'

export type PlatformAdminRole = 'SUPER_ADMIN'

export type DashboardRole = 'BUSINESS_OWNER' | QueueStaffRole | PlatformAdminRole
