import { describe, expect, it } from 'vitest'
import { resolveApiBaseUrl } from '@/app/config/env'

describe('resolveApiBaseUrl', () => {
  it('uses configured VITE_API_BASE_URL and strips trailing slashes', () => {
    expect(
      resolveApiBaseUrl({
        buildApiBaseUrl: 'https://api.prod.example/api/v1///',
        isProd: true,
      }),
    ).toBe('https://api.prod.example/api/v1')
  })

  it('never hardcodes localhost in production when env is unset', () => {
    expect(
      resolveApiBaseUrl({
        buildApiBaseUrl: undefined,
        isProd: true,
      }),
    ).toBe('/api/v1')
  })

  it('retains local API fallback in development and test modes', () => {
    expect(
      resolveApiBaseUrl({
        buildApiBaseUrl: undefined,
        isProd: false,
      }),
    ).toBe('http://localhost:3000/api/v1')
  })
})
