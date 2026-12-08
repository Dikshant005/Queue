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

export type DashboardRole =
  | 'BUSINESS_OWNER'
  | 'BRANCH_MANAGER'
  | 'QUEUE_OPERATOR'
  | 'SERVICE_STAFF'
  | 'SUPER_ADMIN'
