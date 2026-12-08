const DEFAULT_API_BASE_URL = 'http://localhost:3000/api/v1'

function normalizeBaseUrl(rawValue: string | undefined): string {
  const trimmed = rawValue?.trim()
  if (!trimmed) {
    return DEFAULT_API_BASE_URL
  }
  return trimmed.replace(/\/+$/, '')
}

export const appConfig = {
  appName: 'FLOWGUARD',
  apiBaseUrl: normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL),
  requestTimeoutMs: 15_000,
} as const
