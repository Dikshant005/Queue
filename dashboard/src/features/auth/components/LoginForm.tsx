import { useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import {
  normalizeIndianPhoneInput,
  validateIndianPhone,
} from '@/features/auth/utils/phoneValidation'

export interface LoginFormProps {
  initialPhone?: string
  isSubmitting: boolean
  apiError: string | null
  onClearApiError: () => void
  onSubmitPhone: (phone: string) => Promise<void>
}

export function LoginForm({
  initialPhone = '',
  isSubmitting,
  apiError,
  onClearApiError,
  onSubmitPhone,
}: LoginFormProps) {
  const [phone, setPhone] = useState(initialPhone)
  const [validationError, setValidationError] = useState<string | null>(null)

  const handlePhoneChange = (rawValue: string) => {
    const normalized = normalizeIndianPhoneInput(rawValue).slice(0, 10)
    setPhone(normalized)
    if (validationError) {
      setValidationError(null)
    }
    if (apiError) {
      onClearApiError()
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const error = validateIndianPhone(phone)
    if (error) {
      setValidationError(error)
      return
    }
    await onSubmitPhone(phone)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <Input
        label="Mobile number"
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="9876543210"
        maxLength={10}
        value={phone}
        disabled={isSubmitting}
        onChange={(event) => handlePhoneChange(event.target.value)}
        prefixSlot="+91"
        error={validationError}
        hint="Enter the 10-digit registered Indian mobile number."
      />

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
        isLoading={isSubmitting}
        className="w-full"
      >
        <span>Send verification code</span>
        {!isSubmitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
      </Button>
    </form>
  )
}
