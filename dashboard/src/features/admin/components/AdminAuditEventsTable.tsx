import { Link } from 'react-router-dom'
import { AlertCircle, ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import {
  formatAdminDateTime,
  formatAuditMetadataEntries,
  getAuditActionBadgeTone,
} from '@/features/admin/utils/adminUtils'
import type { PlatformAdminAuditEventItem } from '@/types/admin'
import type { PaginationMeta } from '@/types/business'

export interface AdminAuditEventsTableProps {
  items: PlatformAdminAuditEventItem[]
  pagination?: PaginationMeta
  isLoading: boolean
  isError: boolean
  errorMessage?: string | null
  onRetry: () => void
  onPageChange: (page: number) => void
}

export function AdminAuditEventsTable({
  items,
  pagination,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onPageChange,
}: AdminAuditEventsTableProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading platform admin audit events"
        className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3"
      >
        <div className="h-4 w-48 animate-pulse rounded bg-[#F1F3F5]" />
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
          <span>{errorMessage ?? 'Unable to load platform admin audit log.'}</span>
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
        icon={FileText}
        title="No audit events found"
        description="No immutable audit events match the active filters."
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
                Timestamp
              </th>
              <th scope="col" className="px-4 py-3">
                Action
              </th>
              <th scope="col" className="px-4 py-3">
                Target
              </th>
              <th scope="col" className="px-4 py-3">
                State transitions
              </th>
              <th scope="col" className="px-4 py-3">
                Reason &amp; metadata
              </th>
              <th scope="col" className="px-4 py-3">
                Actor / Correlation
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB] bg-white">
            {items.map((event) => {
              const metadataEntries = formatAuditMetadataEntries(event.metadata)

              return (
                <tr key={event.id} className="hover:bg-[#FAFAFA]">
                  <td className="px-4 py-3 align-top whitespace-nowrap text-[#4B5563]">
                    {formatAdminDateTime(event.createdAt)}
                  </td>

                  <td className="px-4 py-3 align-top">
                    <Badge tone={getAuditActionBadgeTone(event.action)}>
                      {event.action}
                    </Badge>
                  </td>

                  <td className="px-4 py-3 align-top">
                    {event.businessId ? (
                      <div>
                        <span className="text-[11px] text-[#6B7280]">
                          Business:{' '}
                        </span>
                        <Link
                          to={`/admin/verifications/${event.businessId}`}
                          className="font-mono text-[11px] text-[#2563EB] hover:underline break-all"
                        >
                          {event.businessId}
                        </Link>
                      </div>
                    ) : null}
                    {event.targetUserId ? (
                      <div className="mt-0.5">
                        <span className="text-[11px] text-[#6B7280]">
                          Target user:{' '}
                        </span>
                        <span className="font-mono text-[11px] text-[#0A0A0B] break-all">
                          {event.targetUserId}
                        </span>
                      </div>
                    ) : null}
                    {!event.businessId && !event.targetUserId && (
                      <span className="text-[#9CA3AF]">—</span>
                    )}
                  </td>

                  <td className="px-4 py-3 align-top text-[11px] text-[#374151]">
                    {event.previousVerificationStatus ||
                    event.newVerificationStatus ? (
                      <div>
                        <span className="text-[#6B7280]">Verification: </span>
                        <span className="font-medium text-[#0A0A0B]">
                          {event.previousVerificationStatus ?? '—'} →{' '}
                          {event.newVerificationStatus ?? '—'}
                        </span>
                      </div>
                    ) : null}
                    {event.previousOperationalStatus ||
                    event.newOperationalStatus ? (
                      <div className="mt-0.5">
                        <span className="text-[#6B7280]">Operational: </span>
                        <span className="font-medium text-[#0A0A0B]">
                          {event.previousOperationalStatus ?? '—'} →{' '}
                          {event.newOperationalStatus ?? '—'}
                        </span>
                      </div>
                    ) : null}
                    {!event.previousVerificationStatus &&
                      !event.newVerificationStatus &&
                      !event.previousOperationalStatus &&
                      !event.newOperationalStatus && (
                        <span className="text-[#9CA3AF]">—</span>
                      )}
                  </td>

                  <td className="px-4 py-3 align-top max-w-xs">
                    {event.reason ? (
                      <p className="text-[#0A0A0B] whitespace-pre-wrap">
                        {event.reason}
                      </p>
                    ) : (
                      <p className="text-[#9CA3AF]">No reason recorded</p>
                    )}

                    {metadataEntries.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {metadataEntries.map((entry) => (
                          <span
                            key={entry.key}
                            className="inline-flex items-center rounded border border-[#E5E7EB] bg-[#F7F8FA] px-1.5 py-0.5 font-mono text-[10px] text-[#4B5563]"
                          >
                            {entry.key}: {entry.value}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>

                  <td className="px-4 py-3 align-top font-mono text-[11px] text-[#4B5563]">
                    <div>
                      <span className="font-sans text-[#6B7280]">Admin: </span>
                      {event.actorAdminId ?? '—'}
                    </div>
                    {event.correlationId && (
                      <div className="mt-0.5">
                        <span className="font-sans text-[#6B7280]">Corr: </span>
                        {event.correlationId}
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3 text-xs text-[#6B7280]">
          <span className="tabular-nums">
            Page {pagination.page} of {Math.max(1, pagination.totalPages)} ·{' '}
            {pagination.total} event{pagination.total === 1 ? '' : 's'}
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
