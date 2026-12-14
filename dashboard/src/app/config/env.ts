const DEFAULT_DEV_API_BASE_URL = 'http://localhost:3000/api/v1'
const DEFAULT_PROD_API_BASE_URL = '/api/v1'

export function resolveApiBaseUrl(options?: {
  buildApiBaseUrl?: string
  isProd?: boolean
}): string {
  const candidate = options?.buildApiBaseUrl?.trim()
  if (candidate) {
    return candidate.replace(/\/+$/, '')
  }

  const isProd = options?.isProd ?? import.meta.env.MODE === 'production'
  return isProd ? DEFAULT_PROD_API_BASE_URL : DEFAULT_DEV_API_BASE_URL
}

export const appConfig = {
  appName: 'FLOWGUARD',
  apiBaseUrl: resolveApiBaseUrl({
    buildApiBaseUrl: import.meta.env.VITE_API_BASE_URL,
  }),
  requestTimeoutMs: 15_000,
} as const
