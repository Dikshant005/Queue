import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  ClipboardCheck,
  FileText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import {
  useAdminAuditEventsQuery,
  useAdminVerificationQueueQuery,
} from '@/features/admin/hooks/useAdminQueries'
import {
  formatAdminDateTime,
  formatAdminErrorMessage,
  getAuditActionBadgeTone,
  getVerificationBadgeTone,
} from '@/features/admin/utils/adminUtils'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'

export function PlatformAdminPage() {
  const { platformAdmin, ownedBusinessSummaries, staffMemberships } =
    useWorkspace()

  const pendingQueueQuery = useAdminVerificationQueueQuery({
    status: 'PENDING_REVIEW',
    page: 1,
    limit: 5,
  })

  const recentAuditsQuery = useAdminAuditEventsQuery({
    page: 1,
    limit: 5,
  })

  const pendingItems = pendingQueueQuery.data?.items ?? []
  const pendingTotal = pendingQueueQuery.data?.pagination.total
  const auditItems = recentAuditsQuery.data?.items ?? []
  const auditTotal = recentAuditsQuery.data?.pagination.total

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Platform Administration Context
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Active platform administrator identity resolved from backend authority.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/verifications"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Verification Queue</span>
          </Link>
          <Link
            to="/admin/audit-logs"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>View Audit Logs</span>
          </Link>
        </div>
      </div>

      <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0A0A0B] text-white">
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Platform Admin Identity
              </h3>
              <p className="text-xs text-[#6B7280]">
                Independent of business ownership or branch staff memberships.
              </p>
            </div>
          </div>
          <Badge tone="info">{platformAdmin?.role ?? 'SUPER_ADMIN'}</Badge>
        </div>

        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Admin ID</dt>
            <dd className="mt-1 font-mono text-[#0A0A0B] break-all">
              {platformAdmin?.id ?? '—'}
            </dd>
          </div>
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Owned businesses</dt>
            <dd className="mt-1 font-semibold text-[#0A0A0B] tabular-nums">
              {ownedBusinessSummaries.length}
            </dd>
          </div>
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Branch memberships</dt>
            <dd className="mt-1 font-semibold text-[#0A0A0B] tabular-nums">
              {staffMemberships.length}
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#E5E7EB] bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Businesses Awaiting Review
              </h3>
              <p className="text-xs text-[#6B7280]">
                {pendingTotal !== undefined
                  ? `${pendingTotal} business${pendingTotal === 1 ? '' : 'es'} currently in PENDING_REVIEW`
                  : 'Oldest submitted verification requests first'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void pendingQueueQuery.refetch()}
                aria-label="Refresh pending queue"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Link
                to="/admin/verifications"
                className="text-xs font-medium text-[#2563EB] hover:underline"
              >
                View all
              </Link>
            </div>
          </div>

          <div className="p-4">
            {pendingQueueQuery.isLoading ? (
              <div
                role="status"
                aria-label="Loading pending verification queue"
                className="space-y-2.5"
              >
                <div className="h-10 animate-pulse rounded bg-[#F7F8FA]" />
                <div className="h-10 animate-pulse rounded bg-[#F7F8FA]" />
              </div>
            ) : pendingQueueQuery.isError ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {formatAdminErrorMessage(
                      pendingQueueQuery.error,
                      'Unable to load pending verification requests.',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void pendingQueueQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : pendingItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#6B7280]">
                No businesses are currently awaiting review.
              </p>
            ) : (
              <ul className="divide-y divide-[#E5E7EB]">
                {pendingItems.map((business) => (
                  <li
                    key={business.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-[#0A0A0B]">
                          {business.name}
                        </span>
                        <Badge
                          tone={getVerificationBadgeTone(
                            business.verificationStatus,
                          )}
                        >
                          {business.verificationStatus}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#6B7280]">
                        Submitted {formatAdminDateTime(business.submittedForReviewAt)}{' '}
                        ·{' '}
                        {business.profileCompletion.isComplete
                          ? 'Profile complete'
                          : `${business.profileCompletion.missingRequirements.length} setup item(s) missing`}
                      </p>
                    </div>

                    <Link
                      to={`/admin/verifications/${business.id}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-[#D1D5DB] px-2.5 py-1 text-xs font-medium text-[#0A0A0B] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <span>Review</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-[#E5E7EB] bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Recent Admin Audit Activity
              </h3>
              <p className="text-xs text-[#6B7280]">
                {auditTotal !== undefined
                  ? `${auditTotal} total immutable audit event${auditTotal === 1 ? '' : 's'}`
                  : 'Latest verification, lifecycle, and admin membership events'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void recentAuditsQuery.refetch()}
                aria-label="Refresh recent audit activity"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Link
                to="/admin/audit-logs"
                className="text-xs font-medium text-[#2563EB] hover:underline"
              >
                View all
              </Link>
            </div>
          </div>

          <div className="p-4">
            {recentAuditsQuery.isLoading ? (
              <div
                role="status"
                aria-label="Loading recent audit events"
                className="space-y-2.5"
              >
                <div className="h-10 animate-pulse rounded bg-[#F7F8FA]" />
                <div className="h-10 animate-pulse rounded bg-[#F7F8FA]" />
              </div>
            ) : recentAuditsQuery.isError ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {formatAdminErrorMessage(
                      recentAuditsQuery.error,
                      'Unable to load recent audit events.',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void recentAuditsQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : auditItems.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#6B7280]">
                No platform admin audit events recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-[#E5E7EB]">
                {auditItems.map((event) => (
                  <li key={event.id} className="py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={getAuditActionBadgeTone(event.action)}>
                        {event.action}
                      </Badge>
                      <span className="text-[11px] text-[#6B7280]">
                        {formatAdminDateTime(event.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#374151]">
                      {event.reason || 'No note recorded'}
                      {event.businessId && (
                        <>
                          {' '}
                          ·{' '}
                          <Link
                            to={`/admin/verifications/${event.businessId}`}
                            className="font-mono text-[#2563EB] hover:underline"
                          >
                            {event.businessId}
                          </Link>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
