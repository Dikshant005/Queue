import type { AuthTokens } from '@/types/auth'

type TokenListener = (tokens: AuthTokens | null) => void

/**
 * In-memory token store.
 *
 * Security note: The FLOWGUARD backend returns `refreshToken` in JSON bodies and
 * does not set HttpOnly cookies. Refresh tokens are intentionally kept strictly in
 * memory (never `localStorage` or `sessionStorage`) to avoid persistent XSS exposure.
 * Trade-off: full page reloads clear the in-memory session and require re-authentication.
 */
class InMemoryTokenStore {
  private tokens: AuthTokens | null = null
  private generation = 0
  private listeners = new Set<TokenListener>()

  getGeneration(): number {
    return this.generation
  }

  getTokens(): AuthTokens | null {
    return this.tokens ? { ...this.tokens } : null
  }

  getAccessToken(): string | null {
    return this.tokens?.accessToken ?? null
  }

  getRefreshToken(): string | null {
    return this.tokens?.refreshToken ?? null
  }

  setTokens(nextTokens: AuthTokens): void {
    this.generation += 1
    this.tokens = {
      accessToken: nextTokens.accessToken,
      refreshToken: nextTokens.refreshToken,
    }
    this.notify()
  }

  rotateTokens(
    nextTokens: AuthTokens,
    expectedGeneration: number,
    expectedRefreshToken: string,
  ): boolean {
    if (
      this.tokens === null ||
      this.generation !== expectedGeneration ||
      this.tokens.refreshToken !== expectedRefreshToken
    ) {
      return false
    }
    this.tokens = {
      accessToken: nextTokens.accessToken,
      refreshToken: nextTokens.refreshToken,
    }
    this.notify()
    return true
  }

  clearTokens(): void {
    if (this.tokens === null) {
      return
    }
    this.generation += 1
    this.tokens = null
    this.notify()
  }

  subscribe(listener: TokenListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify(): void {
    const snapshot = this.getTokens()
    for (const listener of this.listeners) {
      listener(snapshot)
    }
  }
}

export const tokenStore = new InMemoryTokenStore()
