import { useState, type FormEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Inbox, XCircle } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import type { PaginatedResponse } from '@/types/business'
import type { PendingQueueEntry } from '@/types/queue'

export interface PendingRequestsPanelProps {
  data: PaginatedResponse<PendingQueueEntry> | undefined
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  page: number
  canApprove: boolean
  canDecline: boolean
  reviewingEntryId: string | null
  onPageChange: (nextPage: number) => void
  onApprove: (entry: PendingQueueEntry) => Promise<void>
  onDecline: (entry: PendingQueueEntry, reason?: string) => Promise<void>
}

export function PendingRequestsPanel({
  data,
  isLoading,
  isError,
  errorMessage,
  page,
  canApprove,
  canDecline,
  reviewingEntryId,
  onPageChange,
  onApprove,
  onDecline,
}: PendingRequestsPanelProps) {
  const [declineTarget, setDeclineTarget] = useState<PendingQueueEntry | null>(
    null,
  )
  const [declineReason, setDeclineReason] = useState('')

  const items = data?.items ?? []
  const pagination = data?.pagination

  const handleDeclineSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!declineTarget) {
      return
    }
    await onDecline(declineTarget, declineReason.trim() || undefined)
    setDeclineTarget(null)
    setDeclineReason('')
  }

  return (
    <section
      aria-label="Pending approval requests"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Pending Queue Requests (FIFO)
            </h3>
            {pagination && (
              <Badge tone={pagination.total > 0 ? 'warning' : 'neutral'}>
                {pagination.total} pending
              </Badge>
            )}
          </div>
          <p className="text-xs text-[#6B7280]">
            Ordered oldest-first. Approving reserves lane capacity and moves the
            request to WAITING.
          </p>
        </div>
      </div>

      {isLoading ? (
        <p className="py-6 text-center text-xs text-[#6B7280]">
          Loading pending requests…
        </p>
      ) : isError ? (
        <p className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          {errorMessage ?? 'Unable to load pending requests.'}
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No pending requests"
          description="Incoming customer queue join requests appear here for FIFO approval or decline."
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((entry, idx) => {
            const totalMinutes = entry.services.reduce(
              (sum, s) => sum + s.durationMinutesSnapshot,
              0,
            )
            const customerDisplay =
              entry.customer.fullName?.trim() ||
              entry.customer.phone ||
              'Customer'
            const isRowBusy = reviewingEntryId === entry.id

            return (
              <div
                key={entry.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#6B7280]">
                      #{(page - 1) * (pagination?.limit ?? 20) + idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-[#0A0A0B]">
                      {customerDisplay}
                    </span>
                    {entry.customer.fullName && entry.customer.phone && (
                      <span className="font-mono text-[11px] text-[#6B7280]">
                        {entry.customer.phone}
                      </span>
                    )}
                    <Badge tone="info">{entry.entryType}</Badge>
                    <Badge tone="neutral">
                      {entry.lane.name ?? entry.lane.kind}
                    </Badge>
                  </div>
                  <p className="text-xs text-[#374151]">
                    {entry.services.map((s) => s.serviceNameSnapshot).join(' + ')}{' '}
                    <span className="text-[#6B7280]">
                      ({totalMinutes} min • requested{' '}
                      {new Date(entry.createdAt).toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      )
                    </span>
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {canApprove && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      isLoading={isRowBusy}
                      onClick={() => void onApprove(entry)}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Approve
                    </Button>
                  )}
                  {canDecline && (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={isRowBusy}
                      onClick={() => {
                        setDeclineReason('')
                        setDeclineTarget(entry)
                      }}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Decline
                    </Button>
                  )}
                </div>
              </div>
            )
          })}

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#F3F4F6] pt-2.5 text-xs text-[#6B7280]">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!pagination.hasNext}
                  onClick={() => onPageChange(page + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {declineTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="decline-entry-title"
        >
          <form
            onSubmit={(e) => void handleDeclineSubmit(e)}
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-3"
          >
            <h4
              id="decline-entry-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              Decline queue request?
            </h4>
            <p className="text-xs text-[#6B7280]">
              Request from{' '}
              <span className="font-medium text-[#0A0A0B]">
                {declineTarget.customer.fullName ||
                  declineTarget.customer.phone ||
                  'Customer'}
              </span>{' '}
              will be declined without reserving capacity.
            </p>
            <Input
              label="Decline reason (optional)"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="e.g. Service closing soon"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDeclineTarget(null)
                  setDeclineReason('')
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                isLoading={reviewingEntryId === declineTarget.id}
              >
                Decline request
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
