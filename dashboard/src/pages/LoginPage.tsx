import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { authApi } from '@/features/auth/api/authApi'
import { LoginForm } from '@/features/auth/components/LoginForm'
import { OtpVerificationForm } from '@/features/auth/components/OtpVerificationForm'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { normalizeApiError } from '@/lib/api/errors'

interface OtpChallengeState {
  phone: string
  requestId: string
  expiresAt: string
}

interface LocationState {
  from?: {
    pathname?: string
    search?: string
  }
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { completeLogin, sessionNotice, clearSessionNotice } = useAuth()

  const [challenge, setChallenge] = useState<OtpChallengeState | null>(null)
  const [lastPhone, setLastPhone] = useState('')
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)
  const [isResendingOtp, setIsResendingOtp] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)
  const [apiErrorCode, setApiErrorCode] = useState<string | null>(null)
  const [resendBlockedReason, setResendBlockedReason] = useState<string | null>(null)

  const state = (location.state ?? {}) as LocationState
  const redirectTarget =
    state.from?.pathname && state.from.pathname !== '/login'
      ? `${state.from.pathname}${state.from.search ?? ''}`
      : '/dashboard'

  const clearErrors = () => {
    setApiError(null)
    setApiErrorCode(null)
  }

  const handleSendOtp = async (phone: string) => {
    setIsSendingOtp(true)
    clearErrors()
    clearSessionNotice()
    setResendBlockedReason(null)
    setLastPhone(phone)

    try {
      const result = await authApi.sendLoginOtp({ phone })
      setChallenge({
        phone,
        requestId: result.requestId,
        expiresAt: result.expiresAt,
      })
    } catch (error) {
      const normalized = normalizeApiError(error)
      setApiError(normalized.message)
      setApiErrorCode(normalized.code)
    } finally {
      setIsSendingOtp(false)
    }
  }

  const handleResendOtp = async () => {
    if (!challenge) {
      return
    }
    setIsResendingOtp(true)
    clearErrors()

    try {
      const result = await authApi.sendLoginOtp({ phone: challenge.phone })
      setChallenge({
        phone: challenge.phone,
        requestId: result.requestId,
        expiresAt: result.expiresAt,
      })
    } catch (error) {
      const normalized = normalizeApiError(error)
      if (normalized.code === 'SMS_QUOTA_EXHAUSTED' || normalized.statusCode === 429) {
        setResendBlockedReason(normalized.message)
      } else {
        setApiError(normalized.message)
        setApiErrorCode(normalized.code)
      }
    } finally {
      setIsResendingOtp(false)
    }
  }

  const handleVerifyOtp = async (otp: string) => {
    if (!challenge) {
      return
    }
    setIsVerifyingOtp(true)
    clearErrors()

    try {
      const result = await authApi.verifyOtp({
        phone: challenge.phone,
        otp,
      })
      completeLogin(result.user)
      navigate(redirectTarget, { replace: true })
    } catch (error) {
      const normalized = normalizeApiError(error)
      setApiError(normalized.message)
      setApiErrorCode(normalized.code)
    } finally {
      setIsVerifyingOtp(false)
    }
  }

  const handleChangePhone = () => {
    setChallenge(null)
    clearErrors()
    setResendBlockedReason(null)
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col justify-between px-4 py-8 sm:px-6">
      <header className="mx-auto flex w-full max-w-[400px] items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0A0A0B] text-white">
            <ShieldCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#0A0A0B]">
            FLOWGUARD
          </span>
        </div>
        <span className="text-xs font-medium text-[#6B7280]">
          Operations Console
        </span>
      </header>

      <main className="mx-auto my-8 w-full max-w-[400px]">
        <div className="rounded-lg border border-[#E5E7EB] bg-white p-6 shadow-xs">
          <div className="mb-5">
            <h1 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
              {challenge ? 'Verify your phone' : 'Sign in to FLOWGUARD'}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
              {challenge
                ? 'Enter the 6-digit one-time passcode sent via SMS to continue.'
                : 'Sign in with the phone number linked to your FLOWGUARD owner, branch staff, or administrator account.'}
            </p>
          </div>

          {sessionNotice && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#B45309]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {challenge ? (
            <OtpVerificationForm
              key={`${challenge.requestId}-${challenge.expiresAt}`}
              phone={challenge.phone}
              expiresAt={challenge.expiresAt}
              isVerifying={isVerifyingOtp}
              isResending={isResendingOtp}
              resendBlockedReason={resendBlockedReason}
              apiError={apiError}
              apiErrorCode={apiErrorCode}
              onClearApiError={clearErrors}
              onVerifyOtp={handleVerifyOtp}
              onResendOtp={handleResendOtp}
              onChangePhone={handleChangePhone}
            />
          ) : (
            <LoginForm
              initialPhone={lastPhone}
              isSubmitting={isSendingOtp}
              apiError={apiError}
              onClearApiError={clearErrors}
              onSubmitPhone={handleSendOtp}
            />
          )}

          <div className="mt-5 border-t border-[#E5E7EB] pt-4">
            <p className="text-[11px] leading-relaxed text-[#6B7280]">
              Access permissions are enforced by FLOWGUARD backend services per
              business, branch, and platform role.
            </p>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-[400px] text-center text-[11px] text-[#6B7280]">
        FLOWGUARD Queue &amp; Appointment Operations
      </footer>
    </div>
  )
}
