import { Link } from 'react-router-dom'
import { AlertCircle, ArrowRight, Building2, ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import {
  formatAdminDateTime,
  getOperationalBadgeTone,
  getVerificationBadgeTone,
} from '@/features/admin/utils/adminUtils'
import type { AdminBusinessSummary } from '@/types/admin'
import type { PaginationMeta } from '@/types/business'

export interface AdminVerificationTableProps {
  items: AdminBusinessSummary[]
  pagination?: PaginationMeta
  isLoading: boolean
  isError: boolean
  errorMessage?: string | null
  onRetry: () => void
  onPageChange: (page: number) => void
}

export function AdminVerificationTable({
  items,
  pagination,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onPageChange,
}: AdminVerificationTableProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading verification queue"
        className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3"
      >
        <div className="h-4 w-48 animate-pulse rounded bg-[#F1F3F5]" />
        <div className="h-12 w-full animate-pulse rounded bg-[#F7F8FA]" />
        <div className="h-12 w-full animate-pulse rounded bg-[#F7F8FA]" />
        <div className="h-12 w-full animate-pulse rounded bg-[#F7F8FA]" />
      </div>
    )
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
      >
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage ?? 'Unable to load verification queue.'}</span>
        </div>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Building2}
        title="No businesses match this filter"
        description="No businesses were returned for the selected verification status, category, or submission window."
      />
    )
  }

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-[#E5E7EB] text-left text-xs">
          <thead className="bg-[#F7F8FA] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
            <tr>
              <th scope="col" className="px-4 py-3">
                Business
              </th>
              <th scope="col" className="px-4 py-3">
                Categories
              </th>
              <th scope="col" className="px-4 py-3">
                Owners
              </th>
              <th scope="col" className="px-4 py-3">
                Profile readiness
              </th>
              <th scope="col" className="px-4 py-3">
                Verification / Status
              </th>
              <th scope="col" className="px-4 py-3">
                Submitted
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB] bg-white">
            {items.map((business) => (
              <tr key={business.id} className="hover:bg-[#FAFAFA]">
                <td className="px-4 py-3 align-top">
                  <div className="font-semibold text-[#0A0A0B]">
                    {business.name}
                  </div>
                  <p className="mt-0.5 line-clamp-2 max-w-xs text-[11px] text-[#6B7280]">
                    {business.description?.trim() || 'No description provided'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
                    {business.counts.activeBranches} active /{' '}
                    {business.counts.branches} branches ·{' '}
                    {business.counts.services} services
                  </p>
                </td>

                <td className="px-4 py-3 align-top">
                  {business.categories.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {business.categories.map((cat) => (
                        <Badge key={cat.id} tone="neutral">
                          {cat.name}
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#9CA3AF]">
                      None assigned
                    </span>
                  )}
                </td>

                <td className="px-4 py-3 align-top">
                  {business.owners.length > 0 ? (
                    <ul className="space-y-0.5 text-[#0A0A0B]">
                      {business.owners.map((owner) => (
                        <li key={owner.userId}>{owner.fullName}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-[11px] text-[#9CA3AF]">—</span>
                  )}
                </td>

                <td className="px-4 py-3 align-top">
                  <Badge
                    tone={
                      business.profileCompletion.isComplete
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {business.profileCompletion.isComplete
                      ? 'Profile complete'
                      : `Incomplete (${business.profileCompletion.missingRequirements.length} missing)`}
                  </Badge>
                </td>

                <td className="px-4 py-3 align-top">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone={getVerificationBadgeTone(
                        business.verificationStatus,
                      )}
                    >
                      {business.verificationStatus}
                    </Badge>
                    <Badge
                      tone={getOperationalBadgeTone(business.operationalStatus)}
                    >
                      {business.operationalStatus}
                    </Badge>
                  </div>
                </td>

                <td className="px-4 py-3 align-top whitespace-nowrap text-[#4B5563]">
                  {formatAdminDateTime(business.submittedForReviewAt)}
                </td>

                <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                  <Link
                    to={`/admin/verifications/${business.id}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0A0A0B] hover:border-[#2563EB] hover:text-[#2563EB]"
                  >
                    <span>Review</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3 text-xs text-[#6B7280]">
          <span className="tabular-nums">
            Page {pagination.page} of {Math.max(1, pagination.totalPages)} ·{' '}
            {pagination.total} business{pagination.total === 1 ? '' : 'es'}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pagination.page <= 1}
              onClick={() => onPageChange(pagination.page - 1)}
              leftIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!pagination.hasNext}
              onClick={() => onPageChange(pagination.page + 1)}
            >
              <span className="inline-flex items-center gap-1">
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
