import axios, {
  type AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios'
import { appConfig } from '@/app/config/env'
import { ApiError, normalizeApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'
import type { AuthTokens, RefreshSessionResponse } from '@/types/auth'

export interface ApiRequestConfig extends InternalAxiosRequestConfig {
  skipAuth?: boolean
  skipAuthRefresh?: boolean
  _retry?: boolean
  _authGeneration?: number
}

const NON_REFRESHABLE_PATHS = [
  '/auth/refresh',
  '/auth/logout',
  '/auth/otp/verify',
  '/auth/login/otp/send',
  '/auth/signup/otp/send',
]

function isNonRefreshableUrl(url: string | undefined): boolean {
  if (!url) {
    return false
  }
  return NON_REFRESHABLE_PATHS.some((path) => url.includes(path))
}

function setAuthorizationHeader(
  headers: ApiRequestConfig['headers'],
  accessToken: string,
): void {
  if (headers && typeof headers.set === 'function') {
    headers.set('Authorization', `Bearer ${accessToken}`)
    return
  }
  if (headers) {
    ;(headers as Record<string, string>).Authorization = `Bearer ${accessToken}`
  }
}

let sessionExpiredHandler: ((error: ApiError) => void) | null = null

export function setSessionExpiredHandler(
  handler: ((error: ApiError) => void) | null,
): void {
  sessionExpiredHandler = handler
}

export interface CreateApiClientOptions {
  baseURL?: string
  timeoutMs?: number
  onSessionExpired?: (error: ApiError) => void
}

export function createApiClients(options: CreateApiClientOptions = {}): {
  apiClient: AxiosInstance
  refreshClient: AxiosInstance
} {
  const baseURL = options.baseURL ?? appConfig.apiBaseUrl
  const timeout = options.timeoutMs ?? appConfig.requestTimeoutMs

  const refreshClient = axios.create({
    baseURL,
    timeout,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  })

  const apiClient = axios.create({
    baseURL,
    timeout,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  })

  let inflightRefresh: {
    generation: number
    refreshToken: string
    promise: Promise<AuthTokens>
  } | null = null

  const executeSingleFlightRefresh = async (
    refreshToken: string,
    expectedGeneration: number,
  ): Promise<AuthTokens> => {
    if (
      !inflightRefresh ||
      inflightRefresh.generation !== expectedGeneration ||
      inflightRefresh.refreshToken !== refreshToken
    ) {
      const promise = refreshClient
        .post<RefreshSessionResponse>('/auth/refresh', { refreshToken })
        .then((response) => {
          const { accessToken, refreshToken: nextRefreshToken } = response.data
          if (!accessToken || !nextRefreshToken) {
            throw new ApiError({
              statusCode: 401,
              code: 'SESSION_EXPIRED',
              message: 'Refresh response was incomplete. Please sign in again.',
            })
          }
          const nextTokens: AuthTokens = {
            accessToken,
            refreshToken: nextRefreshToken,
          }
          const rotated = tokenStore.rotateTokens(
            nextTokens,
            expectedGeneration,
            refreshToken,
          )
          if (!rotated) {
            throw new ApiError({
              statusCode: 401,
              code: 'SESSION_EXPIRED',
              message: 'Session ended or changed before token refresh completed.',
            })
          }
          return nextTokens
        })
        .catch((err: unknown) => {
          const normalized = normalizeApiError(err)
          if (
            !normalized.isNetworkError &&
            tokenStore.getGeneration() === expectedGeneration
          ) {
            tokenStore.clearTokens()
            const notifyExpired = options.onSessionExpired ?? sessionExpiredHandler
            notifyExpired?.(normalized)
          }
          throw normalized
        })
        .finally(() => {
          if (
            inflightRefresh &&
            inflightRefresh.generation === expectedGeneration &&
            inflightRefresh.refreshToken === refreshToken
          ) {
            inflightRefresh = null
          }
        })

      inflightRefresh = {
        generation: expectedGeneration,
        refreshToken,
        promise,
      }
    }
    return inflightRefresh.promise
  }

  apiClient.interceptors.request.use((config) => {
    const requestConfig = config as ApiRequestConfig
    if (!requestConfig.skipAuth) {
      const generation = tokenStore.getGeneration()
      const accessToken = tokenStore.getAccessToken()
      if (accessToken) {
        requestConfig._authGeneration = generation
        setAuthorizationHeader(requestConfig.headers, accessToken)
      }
    }
    return requestConfig
  })

  apiClient.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalConfig = error.config as ApiRequestConfig | undefined
      const status = error.response?.status

      if (
        status === 401 &&
        originalConfig &&
        !originalConfig._retry &&
        !originalConfig.skipAuthRefresh &&
        !isNonRefreshableUrl(originalConfig.url)
      ) {
        const currentGeneration = tokenStore.getGeneration()
        const requestGeneration = originalConfig._authGeneration
        if (
          requestGeneration !== undefined &&
          requestGeneration !== currentGeneration
        ) {
          return Promise.reject(
            new ApiError({
              statusCode: 401,
              code: 'SESSION_EXPIRED',
              message: 'Session ended before the request completed.',
            }),
          )
        }

        const effectiveGeneration = requestGeneration ?? currentGeneration
        const currentRefreshToken = tokenStore.getRefreshToken()
        if (!currentRefreshToken) {
          const authError = normalizeApiError(error)
          if (tokenStore.getGeneration() === effectiveGeneration) {
            tokenStore.clearTokens()
            const notifyExpired = options.onSessionExpired ?? sessionExpiredHandler
            notifyExpired?.(authError)
          }
          return Promise.reject(authError)
        }

        originalConfig._retry = true
        try {
          const nextTokens = await executeSingleFlightRefresh(
            currentRefreshToken,
            effectiveGeneration,
          )
          if (
            tokenStore.getGeneration() !== effectiveGeneration ||
            !tokenStore.getAccessToken()
          ) {
            return Promise.reject(
              new ApiError({
                statusCode: 401,
                code: 'SESSION_EXPIRED',
                message: 'Session ended before retrying request.',
              }),
            )
          }
          setAuthorizationHeader(originalConfig.headers, nextTokens.accessToken)
          return await apiClient.request(originalConfig)
        } catch (refreshError) {
          return Promise.reject(normalizeApiError(refreshError))
        }
      }

      return Promise.reject(normalizeApiError(error))
    },
  )

  return { apiClient, refreshClient }
}

const clients = createApiClients()
export const apiClient = clients.apiClient
export const refreshClient = clients.refreshClient
