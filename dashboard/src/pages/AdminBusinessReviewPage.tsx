import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { AdminBusinessReviewPanel } from '@/features/admin/components/AdminBusinessReviewPanel'
import {
  useAdminBusinessDetailQuery,
  useApproveBusinessVerificationMutation,
  useReinstateBusinessMutation,
  useRejectBusinessVerificationMutation,
  useSuspendBusinessMutation,
} from '@/features/admin/hooks/useAdminQueries'
import {
  formatAdminErrorMessage,
  isValidUuid,
} from '@/features/admin/utils/adminUtils'
import { useToast } from '@/hooks/useToast'
import type {
  ApproveVerificationPayload,
  ReinstateBusinessPayload,
  RejectVerificationPayload,
  SuspendBusinessPayload,
} from '@/types/admin'

export function AdminBusinessReviewPage() {
  const { businessId = '' } = useParams<{ businessId: string }>()
  const { showToast } = useToast()
  const [actionError, setActionError] = useState<string | null>(null)

  const validBusinessId = isValidUuid(businessId)

  const detailQuery = useAdminBusinessDetailQuery(businessId, {
    enabled: validBusinessId,
  })
  const approveMutation = useApproveBusinessVerificationMutation(businessId)
  const rejectMutation = useRejectBusinessVerificationMutation(businessId)
  const suspendMutation = useSuspendBusinessMutation(businessId)
  const reinstateMutation = useReinstateBusinessMutation(businessId)

  const isMutating =
    approveMutation.isPending ||
    rejectMutation.isPending ||
    suspendMutation.isPending ||
    reinstateMutation.isPending

  const handleApprove = async (
    payload: ApproveVerificationPayload,
  ): Promise<boolean> => {
    setActionError(null)
    try {
      const updated = await approveMutation.mutateAsync(payload)
      showToast({
        title: 'Verification approved',
        description: updated.operationalStatus === 'active'
          ? `${updated.name} is now APPROVED and active.`
          : `${updated.name} is now APPROVED (operational status: ${updated.operationalStatus}).`,
        tone: 'success',
      })
      return true
    } catch (error) {
      setActionError(
        formatAdminErrorMessage(error, 'Unable to approve business verification.'),
      )
      return false
    }
  }

  const handleReject = async (
    payload: RejectVerificationPayload,
  ): Promise<boolean> => {
    setActionError(null)
    try {
      const updated = await rejectMutation.mutateAsync(payload)
      showToast({
        title: 'Verification rejected',
        description: `${updated.name} verification was rejected and operational status set to inactive.`,
        tone: 'warning',
      })
      return true
    } catch (error) {
      setActionError(
        formatAdminErrorMessage(error, 'Unable to reject business verification.'),
      )
      return false
    }
  }

  const handleSuspend = async (
    payload: SuspendBusinessPayload,
  ): Promise<boolean> => {
    setActionError(null)
    try {
      const updated = await suspendMutation.mutateAsync(payload)
      showToast({
        title: 'Business suspended',
        description: `${updated.name} has been suspended and hidden from public discovery.`,
        tone: 'warning',
      })
      return true
    } catch (error) {
      setActionError(
        formatAdminErrorMessage(error, 'Unable to suspend business.'),
      )
      return false
    }
  }

  const handleReinstate = async (
    payload: ReinstateBusinessPayload,
  ): Promise<boolean> => {
    setActionError(null)
    try {
      const updated = await reinstateMutation.mutateAsync(payload)
      showToast({
        title: 'Business reinstated',
        description: `${updated.name} returned to APPROVED (operational status remains inactive until owner activates).`,
        tone: 'success',
      })
      return true
    } catch (error) {
      setActionError(
        formatAdminErrorMessage(error, 'Unable to reinstate business.'),
      )
      return false
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/admin/verifications"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Verification Queue</span>
        </Link>

        {validBusinessId && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void detailQuery.refetch()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Refresh details
          </Button>
        )}
      </div>

      {!validBusinessId ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Invalid business identifier in URL.</span>
        </div>
      ) : detailQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading business review detail"
          className="rounded-lg border border-[#E5E7EB] bg-white p-6 space-y-3"
        >
          <div className="h-5 w-64 animate-pulse rounded bg-[#F1F3F5]" />
          <div className="h-24 w-full animate-pulse rounded bg-[#F7F8FA]" />
        </div>
      ) : detailQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {formatAdminErrorMessage(
                detailQuery.error,
                'Unable to load business review details.',
              )}
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void detailQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : detailQuery.data ? (
        <AdminBusinessReviewPanel
          detail={detailQuery.data}
          isMutating={isMutating}
          actionError={actionError}
          onClearActionError={() => setActionError(null)}
          onApprove={handleApprove}
          onReject={handleReject}
          onSuspend={handleSuspend}
          onReinstate={handleReinstate}
        />
      ) : null}
    </div>
  )
}
