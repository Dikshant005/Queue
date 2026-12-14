import { useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  GitBranch,
  History,
  Layers,
  ShieldCheck,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import {
  AdminActionDialog,
  type AdminConfirmActionKind,
} from '@/features/admin/components/AdminActionDialog'
import {
  formatAdminDateTime,
  formatMissingRequirement,
  getAuditActionBadgeTone,
  getOperationalBadgeTone,
  getVerificationBadgeTone,
} from '@/features/admin/utils/adminUtils'
import type {
  AdminBusinessDetail,
  ApproveVerificationPayload,
  ReinstateBusinessPayload,
  RejectVerificationPayload,
  SuspendBusinessPayload,
} from '@/types/admin'

export interface AdminBusinessReviewPanelProps {
  detail: AdminBusinessDetail
  isMutating: boolean
  actionError: string | null
  onClearActionError: () => void
  onApprove: (payload: ApproveVerificationPayload) => Promise<boolean>
  onReject: (payload: RejectVerificationPayload) => Promise<boolean>
  onSuspend: (payload: SuspendBusinessPayload) => Promise<boolean>
  onReinstate: (payload: ReinstateBusinessPayload) => Promise<boolean>
}

function CompletionRow({ label, complete }: { label: string; complete: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-[#E5E7EB] py-2 last:border-b-0">
      <div className="flex items-center gap-2 text-xs">
        {complete ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
        ) : (
          <Circle className="h-4 w-4 shrink-0 text-[#9CA3AF]" aria-hidden="true" />
        )}
        <span className="text-[#0A0A0B]">{label}</span>
      </div>
      <Badge tone={complete ? 'success' : 'neutral'}>
        {complete ? 'Complete' : 'Incomplete'}
      </Badge>
    </div>
  )
}

export function AdminBusinessReviewPanel({
  detail,
  isMutating,
  actionError,
  onClearActionError,
  onApprove,
  onReject,
  onSuspend,
  onReinstate,
}: AdminBusinessReviewPanelProps) {
  const [approvalNote, setApprovalNote] = useState('')
  const [activateBusiness, setActivateBusiness] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [rejectionValidation, setRejectionValidation] = useState<string | null>(
    null,
  )
  const [suspensionReason, setSuspensionReason] = useState('')
  const [suspensionValidation, setSuspensionValidation] = useState<
    string | null
  >(null)
  const [reinstatementNote, setReinstatementNote] = useState('')
  const [pendingDialog, setPendingDialog] =
    useState<AdminConfirmActionKind | null>(null)

  const branchNameById = new Map(
    detail.branches.map((branch) => [branch.id, branch.name]),
  )

  const openDialog = (action: AdminConfirmActionKind) => {
    onClearActionError()
    if (action === 'reject') {
      const trimmed = rejectionReason.trim()
      if (trimmed.length < 5) {
        setRejectionValidation(
          'A meaningful rejection reason (at least 5 characters) is required.',
        )
        return
      }
      if (trimmed.length > 1000) {
        setRejectionValidation('Rejection reason must be 1000 characters or fewer.')
        return
      }
      setRejectionValidation(null)
    }

    if (action === 'suspend') {
      const trimmed = suspensionReason.trim()
      if (trimmed.length < 5) {
        setSuspensionValidation(
          'An explicit suspension reason (at least 5 characters) is required.',
        )
        return
      }
      if (trimmed.length > 1000) {
        setSuspensionValidation(
          'Suspension reason must be 1000 characters or fewer.',
        )
        return
      }
      setSuspensionValidation(null)
    }

    setPendingDialog(action)
  }

  const closeDialog = () => {
    if (isMutating) {
      return
    }
    setPendingDialog(null)
    onClearActionError()
  }

  const handleConfirmAction = async () => {
    if (!pendingDialog || isMutating) {
      return
    }

    let ok = false
    if (pendingDialog === 'approve') {
      ok = await onApprove({
        note: approvalNote.trim() || undefined,
        activateBusiness,
      })
      if (ok) {
        setApprovalNote('')
        setActivateBusiness(false)
      }
    } else if (pendingDialog === 'reject') {
      ok = await onReject({ reason: rejectionReason.trim() })
      if (ok) {
        setRejectionReason('')
      }
    } else if (pendingDialog === 'suspend') {
      ok = await onSuspend({ reason: suspensionReason.trim() })
      if (ok) {
        setSuspensionReason('')
      }
    } else if (pendingDialog === 'reinstate') {
      ok = await onReinstate({
        note: reinstatementNote.trim() || undefined,
      })
      if (ok) {
        setReinstatementNote('')
      }
    }

    if (ok) {
      setPendingDialog(null)
    }
  }

  const currentDialogReasonOrNote =
    pendingDialog === 'approve'
      ? approvalNote
      : pendingDialog === 'reject'
        ? rejectionReason
        : pendingDialog === 'suspend'
          ? suspensionReason
          : pendingDialog === 'reinstate'
            ? reinstatementNote
            : undefined

  return (
    <div className="space-y-6">
      {detail.verificationStatus === 'REJECTED' && detail.rejectionReason && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Latest rejection reason</p>
            <p className="mt-0.5">{detail.rejectionReason}</p>
          </div>
        </div>
      )}

      {detail.verificationStatus === 'SUSPENDED' && detail.suspensionReason && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Active suspension reason</p>
            <p className="mt-0.5">{detail.suspensionReason}</p>
          </div>
        </div>
      )}

      <section className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0B]">
                {detail.name}
              </h2>
              <Badge tone={getVerificationBadgeTone(detail.verificationStatus)}>
                Verification: {detail.verificationStatus}
              </Badge>
              <Badge tone={getOperationalBadgeTone(detail.operationalStatus)}>
                Operational: {detail.operationalStatus}
              </Badge>
              <Badge tone={detail.isPubliclyDiscoverable ? 'info' : 'neutral'}>
                Discovery: {detail.isPubliclyDiscoverable ? 'Visible' : 'Hidden'}
              </Badge>
            </div>
            <p className="mt-1 font-mono text-[11px] text-[#6B7280]">
              Business ID: {detail.id}
            </p>
            <p className="mt-2 max-w-3xl text-xs text-[#374151]">
              {detail.description?.trim() || 'No business description provided.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {detail.categories.length > 0 ? (
              detail.categories.map((cat) => (
                <Badge key={cat.id} tone="neutral">
                  {cat.name}
                </Badge>
              ))
            ) : (
              <Badge tone="warning">No categories assigned</Badge>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-2 divide-y divide-[#E5E7EB] text-xs sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
          <div className="px-5 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Owners ({detail.owners.length})
            </dt>
            <dd className="mt-1 space-y-0.5 text-[#0A0A0B]">
              {detail.owners.length > 0 ? (
                detail.owners.map((owner) => (
                  <div key={owner.userId} className="font-medium">
                    {owner.fullName}
                  </div>
                ))
              ) : (
                <span className="text-[#9CA3AF]">—</span>
              )}
            </dd>
          </div>
          <div className="px-5 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Submitted for review
            </dt>
            <dd className="mt-1 font-medium text-[#0A0A0B]">
              {formatAdminDateTime(detail.submittedForReviewAt)}
            </dd>
          </div>
          <div className="px-5 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Last reviewed
            </dt>
            <dd className="mt-1 font-medium text-[#0A0A0B]">
              {formatAdminDateTime(detail.reviewedAt)}
            </dd>
          </div>
          <div className="px-5 py-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Branches / Services
            </dt>
            <dd className="mt-1 font-semibold text-[#0A0A0B] tabular-nums">
              {detail.counts.activeBranches} active / {detail.counts.branches}{' '}
              branches · {detail.counts.services} services
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
          <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Profile Completeness
              </h3>
              <p className="text-xs text-[#6B7280]">
                Separate from verification status; all required items must be complete before approval.
              </p>
            </div>
            <Badge
              tone={detail.profileCompletion.isComplete ? 'success' : 'warning'}
            >
              {detail.profileCompletion.isComplete
                ? 'Ready for approval'
                : `${detail.profileCompletion.missingRequirements.length} missing`}
            </Badge>
          </div>

          <div className="mt-3">
            <CompletionRow
              label="Business name configured"
              complete={detail.profileCompletion.hasName}
            />
            <CompletionRow
              label="Business description provided"
              complete={detail.profileCompletion.hasDescription}
            />
            <CompletionRow
              label="Business categories assigned"
              complete={detail.profileCompletion.hasCategories}
            />
            <CompletionRow
              label="At least one active branch"
              complete={detail.profileCompletion.hasActiveBranch}
            />
            <CompletionRow
              label="Service catalog configured"
              complete={detail.profileCompletion.hasCatalogServices}
            />
            <CompletionRow
              label="Services assigned to active branch"
              complete={detail.profileCompletion.hasAssignedBranchService}
            />
          </div>

          {!detail.profileCompletion.isComplete &&
            detail.profileCompletion.missingRequirements.length > 0 && (
              <div className="mt-3 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
                <p className="font-medium">Missing requirements:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {detail.profileCompletion.missingRequirements.map((req) => (
                    <li key={req}>{formatMissingRequirement(req)}</li>
                  ))}
                </ul>
              </div>
            )}
        </section>

        <section className="space-y-4">
          <div className="rounded-lg border border-[#E5E7EB] bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 text-[#2563EB]"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-[#0A0A0B]">
                  Verification Decision
                </h3>
              </div>
              <Badge tone={getVerificationBadgeTone(detail.verificationStatus)}>
                {detail.verificationStatus}
              </Badge>
            </div>

            {detail.verificationStatus === 'PENDING_REVIEW' ? (
              <div className="mt-4 space-y-5">
                {!detail.profileCompletion.isComplete && (
                  <p className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
                    Profile is incomplete. Backend approval will return a conflict until the owner completes setup.
                  </p>
                )}

                <div className="space-y-3 rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
                  <Input
                    label="Approval note (optional)"
                    maxLength={500}
                    value={approvalNote}
                    disabled={isMutating}
                    onChange={(event) => setApprovalNote(event.target.value)}
                    placeholder="Optional audit note (max 500 characters)"
                  />

                  <label className="flex items-start gap-2 text-xs text-[#374151]">
                    <input
                      type="checkbox"
                      checked={activateBusiness}
                      disabled={isMutating}
                      onChange={(event) =>
                        setActivateBusiness(event.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span>
                      <strong className="font-medium text-[#0A0A0B]">
                        Activate business immediately upon approval
                      </strong>{' '}
                      (sets operational status to active; leave unchecked to keep it inactive until owner activates).
                    </span>
                  </label>

                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={isMutating}
                    onClick={() => openDialog('approve')}
                  >
                    Approve verification
                  </Button>
                </div>

                <div className="space-y-3 rounded-md border border-[#FECACA] bg-[#FEF2F2]/40 p-3.5">
                  <div>
                    <label
                      htmlFor="admin-rejection-reason"
                      className="mb-1 block text-xs font-medium text-[#0A0A0B]"
                    >
                      Rejection reason (required, min 5 characters)
                    </label>
                    <textarea
                      id="admin-rejection-reason"
                      rows={3}
                      maxLength={1000}
                      value={rejectionReason}
                      disabled={isMutating}
                      onChange={(event) => {
                        setRejectionReason(event.target.value)
                        if (rejectionValidation) {
                          setRejectionValidation(null)
                        }
                      }}
                      placeholder="Explain what the business owner must fix before resubmitting"
                      className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
                    />
                    {rejectionValidation && (
                      <p role="alert" className="mt-1 text-xs text-[#B91C1C]">
                        {rejectionValidation}
                      </p>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={isMutating}
                    onClick={() => openDialog('reject')}
                  >
                    Reject verification
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#6B7280]">
                Verification approval and rejection are only available when status is{' '}
                <strong className="font-medium text-[#0A0A0B]">
                  PENDING_REVIEW
                </strong>
                . Current verification status is{' '}
                <strong className="font-medium text-[#0A0A0B]">
                  {detail.verificationStatus}
                </strong>
                .
              </p>
            )}
          </div>

          <div className="rounded-lg border border-[#E5E7EB] bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Lifecycle Controls (Suspend / Reinstate)
              </h3>
              <Badge tone={getOperationalBadgeTone(detail.operationalStatus)}>
                Operational: {detail.operationalStatus}
              </Badge>
            </div>

            {detail.verificationStatus === 'APPROVED' ? (
              <div className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="admin-suspension-reason"
                    className="mb-1 block text-xs font-medium text-[#0A0A0B]"
                  >
                    Suspension reason (required, min 5 characters)
                  </label>
                  <textarea
                    id="admin-suspension-reason"
                    rows={3}
                    maxLength={1000}
                    value={suspensionReason}
                    disabled={isMutating}
                    onChange={(event) => {
                      setSuspensionReason(event.target.value)
                      if (suspensionValidation) {
                        setSuspensionValidation(null)
                      }
                    }}
                    placeholder="Document policy, safety, or compliance reason for suspension"
                    className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
                  />
                  {suspensionValidation && (
                    <p role="alert" className="mt-1 text-xs text-[#B91C1C]">
                      {suspensionValidation}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={isMutating}
                  onClick={() => openDialog('suspend')}
                >
                  Suspend business
                </Button>
              </div>
            ) : detail.verificationStatus === 'SUSPENDED' ? (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-[#6B7280]">
                  Reinstatement sets verification back to{' '}
                  <strong className="font-medium text-[#0A0A0B]">APPROVED</strong>{' '}
                  and keeps operational status{' '}
                  <strong className="font-medium text-[#0A0A0B]">inactive</strong>{' '}
                  until the owner explicitly reactivates operations.
                </p>

                <Input
                  label="Reinstatement note (optional)"
                  maxLength={1000}
                  value={reinstatementNote}
                  disabled={isMutating}
                  onChange={(event) => setReinstatementNote(event.target.value)}
                  placeholder="Optional note explaining resolution"
                />

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isMutating}
                  onClick={() => openDialog('reinstate')}
                >
                  Reinstate business
                </Button>
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#6B7280]">
                Suspension requires verification status{' '}
                <strong className="font-medium text-[#0A0A0B]">APPROVED</strong>;
                reinstatement requires{' '}
                <strong className="font-medium text-[#0A0A0B]">SUSPENDED</strong>.
              </p>
            )}
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex items-center gap-2 border-b border-[#E5E7EB] px-5 py-3.5">
          <GitBranch className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Branches ({detail.branches.length})
          </h3>
        </div>
        {detail.branches.length === 0 ? (
          <p className="px-5 py-4 text-xs text-[#6B7280]">
            No branches configured yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#E5E7EB] text-left text-xs">
              <thead className="bg-[#F7F8FA] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                <tr>
                  <th className="px-4 py-2.5">Branch</th>
                  <th className="px-4 py-2.5">Address</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Queue / Appointments</th>
                  <th className="px-4 py-2.5">Assigned services</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {detail.branches.map((branch) => (
                  <tr key={branch.id}>
                    <td className="px-4 py-2.5 font-medium text-[#0A0A0B]">
                      {branch.name}
                    </td>
                    <td className="px-4 py-2.5 text-[#4B5563]">
                      {branch.address}
                      {branch.city ? `, ${branch.city}` : ''}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={branch.isActive ? 'success' : 'neutral'}>
                        {branch.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-[#4B5563]">
                      Queue: {branch.queueConfigured ? 'Configured' : 'Not set'} ·
                      Appointments:{' '}
                      {branch.appointmentsConfigured ? 'Enabled' : 'Disabled'}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[#0A0A0B]">
                      {branch.assignedServicesCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex items-center gap-2 border-b border-[#E5E7EB] px-5 py-3.5">
          <Layers className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Services &amp; Branch Assignments ({detail.services.length})
          </h3>
        </div>
        {detail.services.length === 0 ? (
          <p className="px-5 py-4 text-xs text-[#6B7280]">
            No catalog services configured yet.
          </p>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {detail.services.map((service) => (
              <div key={service.id} className="px-5 py-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#0A0A0B]">
                      {service.name}
                    </p>
                    {service.description && (
                      <p className="mt-0.5 text-[#6B7280]">
                        {service.description}
                      </p>
                    )}
                  </div>
                  <Badge tone="neutral">
                    {service.branchAssignments.length} branch assignment
                    {service.branchAssignments.length === 1 ? '' : 's'}
                  </Badge>
                </div>

                {service.branchAssignments.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {service.branchAssignments.map((assignment) => (
                      <div
                        key={assignment.branchServiceId}
                        className="rounded border border-[#E5E7EB] bg-[#F7F8FA] px-2.5 py-1.5 text-[11px] text-[#374151]"
                      >
                        <span className="font-medium text-[#0A0A0B]">
                          {branchNameById.get(assignment.branchId) ??
                            assignment.branchId}
                        </span>{' '}
                        · ₹{assignment.price} · {assignment.durationMinutes} min ·{' '}
                        {assignment.isActive ? 'Active' : 'Inactive'}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex items-center gap-2 border-b border-[#E5E7EB] px-5 py-3.5">
          <History className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Submission &amp; Admin Review History
          </h3>
        </div>
        <div className="grid divide-y divide-[#E5E7EB] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              Admin review actions (
              {detail.submissionHistory.adminReviews.length})
            </h4>
            {detail.submissionHistory.adminReviews.length === 0 ? (
              <p className="mt-2 text-xs text-[#9CA3AF]">
                No admin review actions recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5 text-xs">
                {detail.submissionHistory.adminReviews.map((review) => (
                  <li
                    key={review.id}
                    className="rounded border border-[#E5E7EB] bg-[#F7F8FA] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={getAuditActionBadgeTone(review.action)}>
                        {review.action}
                      </Badge>
                      <span className="text-[11px] text-[#6B7280]">
                        {formatAdminDateTime(review.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#374151]">
                      Verification:{' '}
                      {review.previousVerificationStatus ?? '—'} →{' '}
                      {review.newVerificationStatus ?? '—'} · Operational:{' '}
                      {review.previousOperationalStatus ?? '—'} →{' '}
                      {review.newOperationalStatus ?? '—'}
                    </p>
                    {review.reason && (
                      <p className="mt-1 text-[#0A0A0B]">{review.reason}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              Owner verification submissions (
              {detail.submissionHistory.ownerSubmissions.length})
            </h4>
            {detail.submissionHistory.ownerSubmissions.length === 0 ? (
              <p className="mt-2 text-xs text-[#9CA3AF]">
                No owner submissions recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {detail.submissionHistory.ownerSubmissions.map((submission) => (
                  <li
                    key={submission.id}
                    className="flex items-center justify-between rounded border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2"
                  >
                    <span className="font-medium text-[#0A0A0B]">
                      {submission.action}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      {formatAdminDateTime(submission.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <AdminActionDialog
        open={pendingDialog !== null}
        action={pendingDialog}
        businessName={detail.name}
        activateBusiness={activateBusiness}
        reasonOrNote={currentDialogReasonOrNote}
        isLoading={isMutating}
        errorMessage={actionError}
        onCancel={closeDialog}
        onConfirm={handleConfirmAction}
      />
    </div>
  )
}
