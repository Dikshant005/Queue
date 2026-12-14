import { AlertTriangle, ShieldCheck, X } from 'lucide-react'
import { Button } from '@/components/common/Button'

export type AdminConfirmActionKind =
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'reinstate'

export interface AdminActionDialogProps {
  open: boolean
  action: AdminConfirmActionKind | null
  businessName: string
  activateBusiness?: boolean
  reasonOrNote?: string
  isLoading?: boolean
  errorMessage?: string | null
  onCancel: () => void
  onConfirm: () => void | Promise<void>
}

interface DialogMeta {
  title: string
  description: string
  confirmLabel: string
  variant: 'primary' | 'danger'
}

function getDialogMeta(
  action: AdminConfirmActionKind,
  businessName: string,
  activateBusiness: boolean,
): DialogMeta {
  switch (action) {
    case 'approve':
      return {
        title: `Approve verification for ${businessName}`,
        description: activateBusiness
          ? 'Verification status will transition to APPROVED and operational status will immediately be set to active (`activateBusiness: true`).'
          : 'Verification status will transition to APPROVED. Operational status will remain unchanged (`activateBusiness: false`) until the business owner activates it.',
        confirmLabel: 'Confirm approval',
        variant: 'primary',
      }
    case 'reject':
      return {
        title: `Reject verification for ${businessName}`,
        description:
          'Verification status will transition to REJECTED, operational status will be set to inactive, and the rejection reason will be visible to the business owner.',
        confirmLabel: 'Confirm rejection',
        variant: 'danger',
      }
    case 'suspend':
      return {
        title: `Suspend ${businessName}`,
        description:
          'Verification status will transition to SUSPENDED, operational status will become inactive, and public discovery will be disabled immediately. Suspension fails if any branch has active queue sessions, active queue entries, or future confirmed appointments.',
        confirmLabel: 'Confirm suspension',
        variant: 'danger',
      }
    case 'reinstate':
      return {
        title: `Reinstate ${businessName}`,
        description:
          'Verification status will return to APPROVED and the suspension reason will be cleared. Operational status remains inactive (`inactive`) until the business owner explicitly activates the business.',
        confirmLabel: 'Confirm reinstatement',
        variant: 'primary',
      }
  }
}

export function AdminActionDialog({
  open,
  action,
  businessName,
  activateBusiness = false,
  reasonOrNote,
  isLoading = false,
  errorMessage,
  onCancel,
  onConfirm,
}: AdminActionDialogProps) {
  if (!open || !action) {
    return null
  }

  const meta = getDialogMeta(action, businessName, activateBusiness)
  const isDanger = meta.variant === 'danger'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-action-dialog-title"
        className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div
              className={
                isDanger
                  ? 'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                  : 'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
              }
            >
              {isDanger ? (
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <h3
                id="admin-action-dialog-title"
                className="text-sm font-semibold text-[#0A0A0B]"
              >
                {meta.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                {meta.description}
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

        {reasonOrNote?.trim() && (
          <div className="mt-4 rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-xs">
            <p className="font-medium text-[#374151]">
              {action === 'reject' || action === 'suspend'
                ? 'Recorded reason'
                : 'Audit note'}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-[#0A0A0B]">
              {reasonOrNote.trim()}
            </p>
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
            variant={meta.variant}
            size="sm"
            isLoading={isLoading}
            onClick={() => void onConfirm()}
          >
            {meta.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
