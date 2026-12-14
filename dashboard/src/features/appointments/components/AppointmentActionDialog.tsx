import { useState, type FormEvent } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'

export type AppointmentDialogMode = 'cancel' | 'complete' | 'no_show'

export interface AppointmentActionDialogProps {
  mode: AppointmentDialogMode | null
  bookingNumber: string
  isLoading: boolean
  errorMessage: string | null
  onClose: () => void
  onSubmit: (payload: { reason: string; notes?: string }) => Promise<void>
}

const DIALOG_META: Record<
  AppointmentDialogMode,
  {
    title: string
    description: string
    confirmLabel: string
    variant: 'primary' | 'danger'
    reasonRequired: boolean
    reasonPlaceholder: string
  }
> = {
  cancel: {
    title: 'Cancel appointment?',
    description:
      'Cancelling marks this confirmed booking cancelled and records the reason in the appointment audit trail. Bookings with any checked-in service cannot be cancelled.',
    confirmLabel: 'Confirm cancel',
    variant: 'danger',
    reasonRequired: true,
    reasonPlaceholder: 'e.g. Customer requested cancellation',
  },
  complete: {
    title: 'Mark appointment completed?',
    description:
      'Marks the appointment completed in the staff management ledger without altering active queue token lifecycles.',
    confirmLabel: 'Confirm complete',
    variant: 'primary',
    reasonRequired: false,
    reasonPlaceholder: 'Optional completion note',
  },
  no_show: {
    title: 'Mark appointment as no-show?',
    description:
      'Marks the appointment no-show once the branch late check-in grace window has elapsed and no service has been checked in.',
    confirmLabel: 'Confirm no-show',
    variant: 'danger',
    reasonRequired: false,
    reasonPlaceholder: 'e.g. Customer did not arrive within grace window',
  },
}

export function AppointmentActionDialog({
  mode,
  bookingNumber,
  isLoading,
  errorMessage,
  onClose,
  onSubmit,
}: AppointmentActionDialogProps) {
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  if (!mode) {
    return null
  }

  const meta = DIALOG_META[mode]

  const handleFormSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setValidationError(null)
    const trimmedReason = reason.trim()
    if (meta.reasonRequired && trimmedReason.length === 0) {
      setValidationError('A cancellation reason is required.')
      return
    }
    await onSubmit({
      reason: trimmedReason,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <form
        noValidate
        onSubmit={(e) => void handleFormSubmit(e)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="appointment-action-dialog-title"
        className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-lg space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] bg-[#F8FAFC] text-[#0A0A0B]">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="appointment-action-dialog-title"
                className="text-sm font-semibold text-[#0A0A0B]"
              >
                {meta.title}
              </h3>
              <p className="mt-0.5 font-mono text-[11px] text-[#6B7280]">
                {bookingNumber}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                {meta.description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            aria-label="Close dialog"
            className="rounded p-1 text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#0A0A0B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <Input
          label={meta.reasonRequired ? 'Reason (required)' : 'Reason (optional)'}
          required={meta.reasonRequired}
          maxLength={500}
          value={reason}
          disabled={isLoading}
          onChange={(e) => {
            setReason(e.target.value)
            if (validationError) setValidationError(null)
          }}
          placeholder={meta.reasonPlaceholder}
          error={validationError}
        />

        <Input
          label="Notes (optional)"
          maxLength={1000}
          value={notes}
          disabled={isLoading}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional staff notes"
        />

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            {errorMessage}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isLoading}
            onClick={onClose}
          >
            Close
          </Button>
          <Button
            type="submit"
            variant={meta.variant}
            size="sm"
            isLoading={isLoading}
          >
            {meta.confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  )
}
