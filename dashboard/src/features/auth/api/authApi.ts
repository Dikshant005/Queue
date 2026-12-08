import { apiClient, type ApiRequestConfig } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import type {
  AuthUser,
  LogoutResponse,
  OtpSendRequest,
  OtpSendResponse,
  OtpVerifyRequest,
  OtpVerifyResponse,
} from '@/types/auth'

const unauthenticatedConfig: Partial<ApiRequestConfig> = {
  skipAuth: true,
  skipAuthRefresh: true,
}

export const authApi = {
  async sendLoginOtp(payload: OtpSendRequest): Promise<OtpSendResponse> {
    const response = await apiClient.post<OtpSendResponse>(
      '/auth/login/otp/send',
      payload,
      unauthenticatedConfig,
    )
    return response.data
  },

  async verifyOtp(payload: OtpVerifyRequest): Promise<OtpVerifyResponse> {
    const response = await apiClient.post<OtpVerifyResponse>(
      '/auth/otp/verify',
      payload,
      unauthenticatedConfig,
    )
    const data = response.data
    if (!data.accessToken || !data.refreshToken || !data.user?.id) {
      throw new ApiError({
        statusCode: 500,
        code: 'INVALID_AUTH_RESPONSE',
        message: 'Authentication response was incomplete. Please try again.',
      })
    }
    tokenStore.setTokens({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    })
    return data
  },

  async getMe(): Promise<AuthUser> {
    const response = await apiClient.get<AuthUser>('/auth/me')
    return response.data
  },

  async logout(refreshToken: string): Promise<LogoutResponse> {
    const response = await apiClient.post<LogoutResponse>(
      '/auth/logout',
      { refreshToken },
      unauthenticatedConfig,
    )
    return response.data
  },
}
