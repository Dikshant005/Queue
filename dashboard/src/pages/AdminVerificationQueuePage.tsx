import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { AdminVerificationTable } from '@/features/admin/components/AdminVerificationTable'
import { useAdminVerificationQueueQuery } from '@/features/admin/hooks/useAdminQueries'
import {
  VERIFICATION_STATUS_OPTIONS,
  formatAdminErrorMessage,
} from '@/features/admin/utils/adminUtils'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import type { BusinessVerificationStatus } from '@/types/business'

interface QueueFilters {
  status: BusinessVerificationStatus
  categoryId: string
  submittedFrom: string
  submittedTo: string
  limit: number
}

const DEFAULT_FILTERS: QueueFilters = {
  status: 'PENDING_REVIEW',
  categoryId: '',
  submittedFrom: '',
  submittedTo: '',
  limit: 20,
}

export function AdminVerificationQueuePage() {
  const [filters, setFilters] = useState<QueueFilters>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)

  const categoriesQuery = useQuery({
    queryKey: workspaceKeys.categories,
    queryFn: () => businessApi.listActiveCategories(),
  })

  const dateRangeError =
    filters.submittedFrom &&
    filters.submittedTo &&
    filters.submittedFrom > filters.submittedTo
      ? 'Submitted from date must be on or before Submitted to date.'
      : null

  const queueQuery = useAdminVerificationQueueQuery(
    {
      status: filters.status,
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.submittedFrom
        ? { submittedFrom: filters.submittedFrom }
        : {}),
      ...(filters.submittedTo ? { submittedTo: filters.submittedTo } : {}),
      page,
      limit: filters.limit,
    },
    { enabled: !dateRangeError },
  )

  const updateFilter = <K extends keyof QueueFilters>(
    key: K,
    value: QueueFilters[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const handleReset = () => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }

  const categories = categoriesQuery.data ?? []

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Business Verification Queue
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Review submitted onboarding profiles, inspect readiness, and manage verification lifecycle decisions.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void queueQuery.refetch()}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Refresh
        </Button>
      </div>

      <section
        aria-label="Verification queue filters"
        className="rounded-lg border border-[#E5E7EB] bg-white p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label
              htmlFor="admin-filter-status"
              className="mb-1 block text-[11px] font-medium text-[#374151]"
            >
              Verification status
            </label>
            <select
              id="admin-filter-status"
              value={filters.status}
              onChange={(event) =>
                updateFilter(
                  'status',
                  event.target.value as BusinessVerificationStatus,
                )
              }
              className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            >
              {VERIFICATION_STATUS_OPTIONS.map((statusOption) => (
                <option key={statusOption} value={statusOption}>
                  {statusOption}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="admin-filter-category"
              className="mb-1 block text-[11px] font-medium text-[#374151]"
            >
              Category
            </label>
            <select
              id="admin-filter-category"
              value={filters.categoryId}
              disabled={categories.length === 0}
              onChange={(event) => updateFilter('categoryId', event.target.value)}
              className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] disabled:bg-[#F7F8FA] disabled:text-[#6B7280] focus:border-[#2563EB] focus:outline-none"
            >
              <option value="">
                {categories.length > 0
                  ? 'All categories'
                  : 'No active public categories'}
              </option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="admin-filter-from"
              className="mb-1 block text-[11px] font-medium text-[#374151]"
            >
              Submitted from
            </label>
            <input
              id="admin-filter-from"
              type="date"
              value={filters.submittedFrom}
              onChange={(event) =>
                updateFilter('submittedFrom', event.target.value)
              }
              className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="admin-filter-to"
              className="mb-1 block text-[11px] font-medium text-[#374151]"
            >
              Submitted to
            </label>
            <input
              id="admin-filter-to"
              type="date"
              value={filters.submittedTo}
              onChange={(event) =>
                updateFilter('submittedTo', event.target.value)
              }
              className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label
                htmlFor="admin-filter-limit"
                className="mb-1 block text-[11px] font-medium text-[#374151]"
              >
                Per page
              </label>
              <select
                id="admin-filter-limit"
                value={filters.limit}
                onChange={(event) =>
                  updateFilter('limit', Number(event.target.value))
                }
                className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleReset}
              className="h-9"
            >
              Reset
            </Button>
          </div>
        </div>

        {dateRangeError && (
          <p role="alert" className="mt-2.5 text-xs text-[#B91C1C]">
            {dateRangeError}
          </p>
        )}
      </section>

      <AdminVerificationTable
        items={queueQuery.data?.items ?? []}
        pagination={queueQuery.data?.pagination}
        isLoading={queueQuery.isLoading}
        isError={queueQuery.isError}
        errorMessage={
          queueQuery.isError
            ? formatAdminErrorMessage(
                queueQuery.error,
                'Unable to load verification queue.',
              )
            : null
        }
        onRetry={() => void queueQuery.refetch()}
        onPageChange={setPage}
      />
    </div>
  )
}
