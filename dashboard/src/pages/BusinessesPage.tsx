import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Plus, Search } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { EmptyState } from '@/components/common/EmptyState'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import type { BusinessVerificationStatus } from '@/types/business'

function verificationTone(
  status: BusinessVerificationStatus,
): 'neutral' | 'warning' | 'success' | 'danger' {
  switch (status) {
    case 'APPROVED':
      return 'success'
    case 'PENDING_REVIEW':
      return 'warning'
    case 'REJECTED':
    case 'SUSPENDED':
      return 'danger'
    case 'DRAFT':
    default:
      return 'neutral'
  }
}

export function BusinessesPage() {
  const { businesses, activeBusiness, selectBusiness } = useWorkspace()
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return businesses.filter((business) => {
      const matchesStatus =
        statusFilter === 'ALL' || business.verificationStatus === statusFilter
      const matchesQuery =
        !query ||
        business.name.toLowerCase().includes(query) ||
        business.categories.some((c) => c.name.toLowerCase().includes(query))
      return matchesStatus && matchesQuery
    })
  }, [businesses, searchQuery, statusFilter])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Owned Businesses
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Select a business to set the active dashboard workspace context.
          </p>
        </div>
        <Link
          to="/onboarding/register"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Register business</span>
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Filter by business or category…"
            aria-label="Filter businesses"
            className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white pl-8 pr-3 text-xs text-[#0A0A0B] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="Filter by verification status"
          className="h-9 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
        >
          <option value="ALL">All statuses</option>
          <option value="DRAFT">DRAFT</option>
          <option value="PENDING_REVIEW">PENDING_REVIEW</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="SUSPENDED">SUSPENDED</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No matching businesses"
          description="Adjust your search or status filter to view owned businesses."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                  <th className="px-4 py-2.5">Business</th>
                  <th className="px-4 py-2.5">Verification</th>
                  <th className="px-4 py-2.5">Operational</th>
                  <th className="px-4 py-2.5">Branches</th>
                  <th className="px-4 py-2.5">Services</th>
                  <th className="px-4 py-2.5">Setup</th>
                  <th className="px-4 py-2.5 text-right">Context</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filtered.map((biz) => {
                  const isActive = activeBusiness?.id === biz.id
                  return (
                    <tr
                      key={biz.id}
                      className={isActive ? 'bg-[#EFF6FF]/40' : 'hover:bg-[#FAFAFB]'}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0A0A0B]">{biz.name}</div>
                        {biz.categories.length > 0 && (
                          <div className="mt-0.5 text-[11px] text-[#6B7280]">
                            {biz.categories.map((c) => c.name).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={verificationTone(biz.verificationStatus)}>
                          {biz.verificationStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={biz.operationalStatus === 'active' ? 'info' : 'neutral'}
                        >
                          {biz.operationalStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#4B5563]">
                        {biz.counts.activeBranches} / {biz.counts.branches}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[#4B5563]">
                        {biz.counts.services}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={biz.profileCompletion.isComplete ? 'success' : 'warning'}
                        >
                          {biz.profileCompletion.isComplete ? 'Complete' : 'Incomplete'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isActive ? (
                          <Badge tone="info">Active</Badge>
                        ) : (
                          <button
                            type="button"
                            onClick={() => selectBusiness(biz.id)}
                            className="font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                          >
                            Select
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
