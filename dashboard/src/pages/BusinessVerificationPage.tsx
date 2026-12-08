import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Send,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import {
  OperationalStatusBadge,
  VerificationStatusBadge,
} from '@/features/business/components/StatusBadges'
import {
  useBusinessVerificationQuery,
  useSubmitVerificationMutation,
} from '@/features/business/hooks/useBusinessSetupQueries'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'

function ReadinessLinkRow({
  label,
  complete,
  to,
  actionLabel,
}: {
  label: string
  complete: boolean
  to: string
  actionLabel: string
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] py-2.5 last:border-b-0">
      <div className="flex items-center gap-2.5">
        {complete ? (
          <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" aria-hidden="true" />
        ) : (
          <Circle className="h-4 w-4 text-[#9CA3AF] shrink-0" aria-hidden="true" />
        )}
        <span className="text-xs font-medium text-[#0A0A0B]">{label}</span>
      </div>
      <div className="flex items-center gap-2.5">
        {!complete && (
          <Link
            to={to}
            className="text-xs font-medium text-[#2563EB] hover:underline"
          >
            {actionLabel}
          </Link>
        )}
        <Badge tone={complete ? 'success' : 'neutral'}>
          {complete ? 'Ready' : 'Pending'}
        </Badge>
      </div>
    </div>
  )
}

function BusinessVerificationPanel({
  businessId,
  businessName,
}: {
  businessId: string
  businessName: string
}) {
  const { showToast } = useToast()
  const verificationQuery = useBusinessVerificationQuery(businessId)
  const submitMutation = useSubmitVerificationMutation(businessId)
  const [submitError, setSubmitError] = useState<string | null>(null)

  if (verificationQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading verification status"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 space-y-3"
      >
        <div className="h-4 w-48 animate-pulse rounded bg-[#F1F3F5]" />
        <div className="h-24 w-full animate-pulse rounded bg-[#F7F8FA]" />
      </div>
    )
  }

  if (verificationQuery.isError || !verificationQuery.data) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
      >
        <span>
          {verificationQuery.error instanceof Error
            ? verificationQuery.error.message
            : 'Unable to load verification details.'}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void verificationQuery.refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  const verification = verificationQuery.data
  const canSubmit =
    verification.allowedOwnerTransitions.includes('PENDING_REVIEW')
  const completion = verification.profileCompletion

  const handleSubmit = async () => {
    if (!canSubmit || submitMutation.isPending) {
      return
    }
    setSubmitError(null)
    try {
      await submitMutation.mutateAsync()
      showToast({
        title: 'Submitted for verification',
        description: `${businessName} is now PENDING_REVIEW.`,
        tone: 'success',
      })
    } catch (error) {
      setSubmitError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Business Verification
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Track readiness and submit <strong className="font-medium text-[#0A0A0B]">{businessName}</strong> for platform administrator review.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <VerificationStatusBadge status={verification.verificationStatus} />
          <OperationalStatusBadge status={verification.operationalStatus} />
        </div>
      </div>

      {verification.verificationStatus === 'PENDING_REVIEW' && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#B45309]"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Awaiting platform administrator review</p>
            <p className="mt-0.5">
              Submitted{' '}
              {verification.submittedForReviewAt
                ? new Date(verification.submittedForReviewAt).toLocaleString()
                : 'recently'}
              . Approval can only be granted by an active platform administrator.
            </p>
          </div>
        </div>
      )}

      {verification.verificationStatus === 'APPROVED' && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs text-[#15803D]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Business verified</p>
            <p className="mt-0.5">
              {verification.isPubliclyDiscoverable
                ? 'This business is verified and publicly discoverable.'
                : 'Verification is approved. Activate operational status in Business Profile when ready to publish.'}
            </p>
          </div>
        </div>
      )}

      {verification.verificationStatus === 'REJECTED' && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Verification rejected</p>
            <p className="mt-0.5">
              {verification.rejectionReason ||
                'Review the required setup checklist, update your business details, and resubmit.'}
            </p>
          </div>
        </div>
      )}

      {verification.verificationStatus === 'SUSPENDED' && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Business suspended</p>
            <p className="mt-0.5">
              {verification.suspensionReason ||
                'This business is currently suspended by platform administration.'}
            </p>
          </div>
        </div>
      )}

      <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div>
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Required Verification Checklist
            </h3>
            <p className="text-xs text-[#6B7280]">
              Calculated directly by FLOWGUARD backend verification services.
            </p>
          </div>
          <Badge tone={completion.isComplete ? 'success' : 'warning'}>
            {completion.isComplete ? 'All requirements met' : 'Incomplete'}
          </Badge>
        </div>

        <div className="mt-2">
          <ReadinessLinkRow
            label="Business name configured"
            complete={completion.hasName}
            to="/business/profile"
            actionLabel="Edit profile"
          />
          <ReadinessLinkRow
            label="Business description provided"
            complete={completion.hasDescription}
            to="/business/profile"
            actionLabel="Add description"
          />
          <ReadinessLinkRow
            label="Categories assigned"
            complete={completion.hasCategories}
            to="/business/profile"
            actionLabel="Assign categories"
          />
          <ReadinessLinkRow
            label="At least one active branch"
            complete={completion.hasActiveBranch}
            to="/branches"
            actionLabel="Manage branches"
          />
          <ReadinessLinkRow
            label="Service catalogue created"
            complete={completion.hasCatalogServices}
            to="/services"
            actionLabel="Add services"
          />
          <ReadinessLinkRow
            label="Services assigned to active branch"
            complete={completion.hasAssignedBranchService}
            to="/services"
            actionLabel="Assign to branch"
          />
        </div>

        {submitError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-4">
          <p className="text-xs text-[#6B7280]">
            {canSubmit && !completion.isComplete
              ? 'Complete all checklist items above so platform review can approve without rejection.'
              : canSubmit
                ? 'Ready to submit for platform review.'
                : 'No owner transition available in the current status.'}
          </p>

          <Button
            type="button"
            disabled={!canSubmit}
            isLoading={submitMutation.isPending}
            onClick={handleSubmit}
            leftIcon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {verification.verificationStatus === 'REJECTED'
              ? 'Resubmit for review'
              : 'Submit for review'}
          </Button>
        </div>
      </section>
    </div>
  )
}

export function BusinessVerificationPage() {
  const { activeWorkspace } = useWorkspace()

  if (!activeWorkspace || activeWorkspace.kind !== 'OWNER') {
    return null
  }

  return (
    <BusinessVerificationPanel
      key={activeWorkspace.businessId}
      businessId={activeWorkspace.businessId}
      businessName={activeWorkspace.businessName}
    />
  )
}
