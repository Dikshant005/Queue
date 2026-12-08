import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertCircle, ArrowLeft, Clock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import {
  maskPhoneNumber,
  validateOtpCode,
} from '@/features/auth/utils/phoneValidation'

export interface OtpVerificationFormProps {
  phone: string
  expiresAt: string
  isVerifying: boolean
  isResending: boolean
  resendBlockedReason: string | null
  apiError: string | null
  apiErrorCode: string | null
  onClearApiError: () => void
  onVerifyOtp: (otp: string) => Promise<void>
  onResendOtp: () => Promise<void>
  onChangePhone: () => void
}

function formatCountdown(remainingSeconds: number): string {
  const mins = Math.floor(remainingSeconds / 60)
  const secs = remainingSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function OtpVerificationForm({
  phone,
  expiresAt,
  isVerifying,
  isResending,
  resendBlockedReason,
  apiError,
  apiErrorCode,
  onClearApiError,
  onVerifyOtp,
  onResendOtp,
  onChangePhone,
}: OtpVerificationFormProps) {
  const [otp, setOtp] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const expiresAtMs = useMemo(() => {
    const parsed = Date.parse(expiresAt)
    return Number.isFinite(parsed) ? parsed : 0
  }, [expiresAt])

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => {
      window.clearInterval(intervalId)
    }
  }, [expiresAtMs])

  const remainingSeconds = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000))
  const isExpiredByTime = remainingSeconds === 0 || apiErrorCode === 'OTP_EXPIRED'

  const handleOtpChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '').slice(0, 6)
    setOtp(digitsOnly)
    if (validationError) {
      setValidationError(null)
    }
    if (apiError) {
      onClearApiError()
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const error = validateOtpCode(otp)
    if (error) {
      setValidationError(error)
      return
    }
    await onVerifyOtp(otp)
  }

  const handleResend = async () => {
    setOtp('')
    setValidationError(null)
    onClearApiError()
    await onResendOtp()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
            Verification code sent to
          </p>
          <p className="text-sm font-medium text-[#0A0A0B] tabular-nums">
            {maskPhoneNumber(phone)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isVerifying || isResending}
          onClick={onChangePhone}
          leftIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Change
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          label="6-digit verification code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          maxLength={6}
          value={otp}
          disabled={isVerifying || isResending}
          onChange={(event) => handleOtpChange(event.target.value)}
          error={validationError}
          className="font-mono tracking-[0.28em] text-base"
        />

        <div className="flex items-center justify-between text-xs">
          <span
            className={
              isExpiredByTime
                ? 'inline-flex items-center gap-1.5 font-medium text-[#B45309]'
                : 'inline-flex items-center gap-1.5 text-[#6B7280] tabular-nums'
            }
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {isExpiredByTime
              ? 'Code expired. Request a new code.'
              : `Expires in ${formatCountdown(remainingSeconds)}`}
          </span>

          <button
            type="button"
            disabled={isVerifying || isResending || Boolean(resendBlockedReason)}
            onClick={handleResend}
            className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:text-[#1D4ED8] disabled:cursor-not-allowed disabled:text-[#9CA3AF]"
          >
            <RefreshCw
              className={isResending ? 'h-3 w-3 animate-spin' : 'h-3 w-3'}
              aria-hidden="true"
            />
            <span>{isResending ? 'Sending…' : 'Resend OTP'}</span>
          </button>
        </div>

        {resendBlockedReason && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#B45309]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{resendBlockedReason}</span>
          </div>
        )}

        {apiError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{apiError}</span>
          </div>
        )}

        <Button
          type="submit"
          size="lg"
          isLoading={isVerifying}
          disabled={isResending}
          className="w-full"
        >
          Verify and sign in
        </Button>
      </form>
    </div>
  )
}
