import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { tokenStore } from '@/lib/api/tokenStore'

afterEach(() => {
  cleanup()
  tokenStore.clearTokens()
  window.localStorage.clear()
  window.sessionStorage.clear()
})
