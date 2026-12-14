import { useState } from 'react'
import { Lock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { AdminAuditEventsTable } from '@/features/admin/components/AdminAuditEventsTable'
import { useAdminAuditEventsQuery } from '@/features/admin/hooks/useAdminQueries'
import {
  AUDIT_ACTION_OPTIONS,
  formatAdminErrorMessage,
  isValidUuid,
} from '@/features/admin/utils/adminUtils'
import type { PlatformAdminAuditAction } from '@/types/admin'

interface AuditFilters {
  action: PlatformAdminAuditAction | ''
  businessId: string
  actorAdminId: string
  limit: number
}

const DEFAULT_AUDIT_FILTERS: AuditFilters = {
  action: '',
  businessId: '',
  actorAdminId: '',
  limit: 20,
}

export function AdminAuditLogsPage() {
  const [filters, setFilters] = useState<AuditFilters>(DEFAULT_AUDIT_FILTERS)
  const [page, setPage] = useState(1)

  const trimmedBusinessId = filters.businessId.trim()
  const trimmedActorAdminId = filters.actorAdminId.trim()

  const businessIdError =
    trimmedBusinessId && !isValidUuid(trimmedBusinessId)
      ? 'Enter a valid business UUID.'
      : null
  const actorAdminIdError =
    trimmedActorAdminId && !isValidUuid(trimmedActorAdminId)
      ? 'Enter a valid platform admin UUID.'
      : null

  const hasFilterValidationError = Boolean(businessIdError || actorAdminIdError)

  const auditQuery = useAdminAuditEventsQuery(
    {
      ...(filters.action ? { action: filters.action } : {}),
      ...(trimmedBusinessId ? { businessId: trimmedBusinessId } : {}),
      ...(trimmedActorAdminId ? { actorAdminId: trimmedActorAdminId } : {}),
      page,
      limit: filters.limit,
    },
    { enabled: !hasFilterValidationError },
  )

  const updateFilter = <K extends keyof AuditFilters>(
    key: K,
    value: AuditFilters[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const handleReset = () => {
    setFilters(DEFAULT_AUDIT_FILTERS)
    setPage(1)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Platform Admin Audit Logs
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Append-only history of platform verification, suspension, reinstatement, and admin privilege changes.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void auditQuery.refetch()}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Refresh
        </Button>
      </div>

      <div className="flex items-center gap-2 rounded-md border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs text-[#4B5563]">
        <Lock className="h-3.5 w-3.5 shrink-0 text-[#0A0A0B]" aria-hidden="true" />
        <span>
          Audit events are strictly read-only and immutable. Records cannot be edited or deleted.
        </span>
      </div>

      <section
        aria-label="Audit log filters"
        className="rounded-lg border border-[#E5E7EB] bg-white p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="audit-filter-action"
              className="mb-1 block text-[11px] font-medium text-[#374151]"
            >
              Action
            </label>
            <select
              id="audit-filter-action"
              value={filters.action}
              onChange={(event) =>
                updateFilter(
                  'action',
                  event.target.value as PlatformAdminAuditAction | '',
                )
              }
              className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
            >
              <option value="">All actions</option>
              {AUDIT_ACTION_OPTIONS.map((actionOption) => (
                <option key={actionOption} value={actionOption}>
                  {actionOption}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Business ID (UUID)"
            value={filters.businessId}
            error={businessIdError ?? undefined}
            onChange={(event) => updateFilter('businessId', event.target.value)}
            placeholder="Optional business UUID"
          />

          <Input
            label="Actor Admin ID (UUID)"
            value={filters.actorAdminId}
            error={actorAdminIdError ?? undefined}
            onChange={(event) =>
              updateFilter('actorAdminId', event.target.value)
            }
            placeholder="Optional admin UUID"
          />

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label
                htmlFor="audit-filter-limit"
                className="mb-1 block text-[11px] font-medium text-[#374151]"
              >
                Per page
              </label>
              <select
                id="audit-filter-limit"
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
      </section>

      <AdminAuditEventsTable
        items={auditQuery.data?.items ?? []}
        pagination={auditQuery.data?.pagination}
        isLoading={auditQuery.isLoading}
        isError={auditQuery.isError}
        errorMessage={
          auditQuery.isError
            ? formatAdminErrorMessage(
                auditQuery.error,
                'Unable to load platform admin audit events.',
              )
            : null
        }
        onRetry={() => void auditQuery.refetch()}
        onPageChange={setPage}
      />
    </div>
  )
}
