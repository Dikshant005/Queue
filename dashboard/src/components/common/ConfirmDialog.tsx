import { useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  confirmVariant?: 'primary' | 'danger'
  isLoading?: boolean
  errorMessage?: string | null
  showReasonInput?: boolean
  reasonLabel?: string
  onCancel: () => void
  onConfirm: (reason: string) => void | Promise<void>
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = 'danger',
  isLoading = false,
  errorMessage,
  showReasonInput = false,
  reasonLabel = 'Reason (optional)',
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('')

  if (!open) {
    return null
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-sm font-semibold text-[#0A0A0B]"
              >
                {title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            aria-label="Close dialog"
            className="rounded p-1 text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#0A0A0B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {showReasonInput && (
          <div className="mt-4">
            <Input
              label={reasonLabel}
              maxLength={300}
              value={reason}
              disabled={isLoading}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Optional audit log note"
            />
          </div>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="mt-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            {errorMessage}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isLoading}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            size="sm"
            isLoading={isLoading}
            onClick={() => void onConfirm(reason)}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
