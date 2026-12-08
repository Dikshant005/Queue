import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { createApiClients } from '@/lib/api/client'
import { ApiError } from '@/lib/api/errors'
import { tokenStore } from '@/lib/api/tokenStore'

function makeResponse<T>(
  config: InternalAxiosRequestConfig,
  status: number,
  data: T,
) {
  return {
    data,
    status,
    statusText: String(status),
    headers: {},
    config,
  }
}

function makeAxiosRejectError(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown,
) {
  return {
    isAxiosError: true,
    config,
    response: {
      status,
      statusText: String(status),
      headers: {},
      data,
      config,
    },
    message: `Request failed with status code ${status}`,
  }
}

describe('Axios API client & single-flight refresh', () => {
  it('attaches Bearer token for authenticated requests and respects skipAuth', async () => {
    tokenStore.setTokens({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
    })

    const observedHeaders: Array<{ url?: string; auth?: unknown }> = []
    const { apiClient } = createApiClients()
    apiClient.defaults.adapter = (async (config) => {
      observedHeaders.push({
        url: config.url,
        auth: config.headers?.Authorization ?? config.headers?.get?.('Authorization'),
      })
      return makeResponse(config, 200, { ok: true })
    }) as AxiosAdapter

    await apiClient.get('/auth/me')
    await apiClient.post(
      '/auth/login/otp/send',
      { phone: '9876543210' },
      { skipAuth: true } as never,
    )

    expect(observedHeaders[0]).toEqual({
      url: '/auth/me',
      auth: 'Bearer access-1',
    })
    expect(observedHeaders[1]).toEqual({
      url: '/auth/login/otp/send',
      auth: undefined,
    })
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it('normalizes backend error payloads into ApiError', async () => {
    const { apiClient } = createApiClients()
    apiClient.defaults.adapter = (async (config) => {
      throw makeAxiosRejectError(config, 404, { status: 'CUSTOMER_NOT_FOUND' })
    }) as AxiosAdapter

    await expect(
      apiClient.post('/auth/login/otp/send', { phone: '9876543210' }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 404,
      code: 'CUSTOMER_NOT_FOUND',
    })
  })

  it('performs single-flight refresh for concurrent 401s and retries queued requests', async () => {
    tokenStore.setTokens({
      accessToken: 'expired-access',
      refreshToken: 'refresh-1',
    })

    const onSessionExpired = vi.fn()
    const { apiClient, refreshClient } = createApiClients({ onSessionExpired })

    let refreshCallCount = 0
    refreshClient.defaults.adapter = (async (config) => {
      refreshCallCount += 1
      await new Promise((resolve) => setTimeout(resolve, 15))
      expect(JSON.parse(String(config.data))).toEqual({
        refreshToken: 'refresh-1',
      })
      return makeResponse(config, 200, {
        accessToken: 'fresh-access',
        refreshToken: 'refresh-2',
      })
    }) as AxiosAdapter

    const apiAttemptAuths: string[] = []
    apiClient.defaults.adapter = (async (config) => {
      const auth = String(
        config.headers?.Authorization ?? config.headers?.get?.('Authorization') ?? '',
      )
      apiAttemptAuths.push(`${config.url}:${auth}`)
      if (auth === 'Bearer expired-access') {
        throw makeAxiosRejectError(config, 401, { status: 'UNAUTHORIZED' })
      }
      return makeResponse(config, 200, { endpoint: config.url })
    }) as AxiosAdapter

    const [resA, resB] = await Promise.all([
      apiClient.get('/auth/me'),
      apiClient.get('/business/businesses'),
    ])

    expect(refreshCallCount).toBe(1)
    expect(resA.data).toEqual({ endpoint: '/auth/me' })
    expect(resB.data).toEqual({ endpoint: '/business/businesses' })
    expect(tokenStore.getTokens()).toEqual({
      accessToken: 'fresh-access',
      refreshToken: 'refresh-2',
    })
    expect(apiAttemptAuths).toContain('/auth/me:Bearer fresh-access')
    expect(apiAttemptAuths).toContain('/business/businesses:Bearer fresh-access')
    expect(onSessionExpired).not.toHaveBeenCalled()
  })

  it('clears tokens, notifies session expiration, and does not loop when refresh fails', async () => {
    tokenStore.setTokens({
      accessToken: 'expired-access',
      refreshToken: 'revoked-refresh',
    })

    const onSessionExpired = vi.fn()
    const { apiClient, refreshClient } = createApiClients({ onSessionExpired })

    let refreshCount = 0
    refreshClient.defaults.adapter = (async (config) => {
      refreshCount += 1
      throw makeAxiosRejectError(config, 401, { status: 'SESSION_REVOKED' })
    }) as AxiosAdapter

    let apiCallCount = 0
    apiClient.defaults.adapter = (async (config) => {
      apiCallCount += 1
      throw makeAxiosRejectError(config, 401, { status: 'UNAUTHORIZED' })
    }) as AxiosAdapter

    await expect(apiClient.get('/auth/me')).rejects.toBeInstanceOf(ApiError)

    expect(apiCallCount).toBe(1)
    expect(refreshCount).toBe(1)
    expect(tokenStore.getTokens()).toBeNull()
    expect(onSessionExpired).toHaveBeenCalledTimes(1)
    expect(onSessionExpired.mock.calls[0][0]).toMatchObject({
      code: 'SESSION_REVOKED',
    })
  })

  it('does not retry refresh if retried request still returns 401', async () => {
    tokenStore.setTokens({
      accessToken: 'expired-access',
      refreshToken: 'refresh-1',
    })

    const { apiClient, refreshClient } = createApiClients()

    let refreshCount = 0
    refreshClient.defaults.adapter = (async (config) => {
      refreshCount += 1
      return makeResponse(config, 200, {
        accessToken: 'still-rejected-access',
        refreshToken: 'refresh-2',
      })
    }) as AxiosAdapter

    let apiCount = 0
    apiClient.defaults.adapter = (async (config) => {
      apiCount += 1
      throw makeAxiosRejectError(config, 401, { status: 'UNAUTHORIZED' })
    }) as AxiosAdapter

    await expect(apiClient.get('/auth/me')).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    })
    expect(refreshCount).toBe(1)
    expect(apiCount).toBe(2)
  })
})
