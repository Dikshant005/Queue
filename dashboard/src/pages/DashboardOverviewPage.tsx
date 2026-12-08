import { Link } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Circle,
  KeyRound,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import type { BusinessVerificationStatus, OwnerBusiness } from '@/types/business'

function getVerificationBadgeTone(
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

interface ReadinessRowProps {
  label: string
  complete: boolean
}

function ReadinessRow({ label, complete }: ReadinessRowProps) {
  return (
    <div className="flex items-center justify-between border-b border-[#E5E7EB] py-2.5 last:border-b-0">
      <div className="flex items-center gap-2.5">
        {complete ? (
          <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" aria-hidden="true" />
        ) : (
          <Circle className="h-4 w-4 text-[#9CA3AF] shrink-0" aria-hidden="true" />
        )}
        <span className="text-xs font-medium text-[#0A0A0B]">{label}</span>
      </div>
      <Badge tone={complete ? 'success' : 'neutral'}>
        {complete ? 'Ready' : 'Pending'}
      </Badge>
    </div>
  )
}

function ActiveBusinessSummary({ business }: { business: OwnerBusiness }) {
  const completion = business.profileCompletion

  return (
    <div className="space-y-4">
      {business.verificationStatus === 'REJECTED' && business.rejectionReason && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Verification rejected</p>
            <p className="mt-0.5">{business.rejectionReason}</p>
          </div>
        </div>
      )}

      {business.verificationStatus === 'SUSPENDED' && business.suspensionReason && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Business suspended</p>
            <p className="mt-0.5">{business.suspensionReason}</p>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0B]">
                {business.name}
              </h2>
              <Badge tone={getVerificationBadgeTone(business.verificationStatus)}>
                {business.verificationStatus}
              </Badge>
              <Badge
                tone={business.operationalStatus === 'active' ? 'info' : 'neutral'}
              >
                {business.operationalStatus}
              </Badge>
            </div>
            {business.description ? (
              <p className="mt-1 text-xs text-[#6B7280] max-w-2xl">
                {business.description}
              </p>
            ) : (
              <p className="mt-1 text-xs text-[#9CA3AF]">
                No business description configured yet.
              </p>
            )}
          </div>

          <Link
            to="/businesses"
            className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
          >
            View all owned businesses
          </Link>
        </div>

        <dl className="grid grid-cols-2 divide-y divide-[#E5E7EB] sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
          <div className="px-5 py-3.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Branches
            </dt>
            <dd className="mt-1 text-sm font-semibold text-[#0A0A0B] tabular-nums">
              {business.counts.activeBranches} active / {business.counts.branches} total
            </dd>
          </div>
          <div className="px-5 py-3.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Catalog services
            </dt>
            <dd className="mt-1 text-sm font-semibold text-[#0A0A0B] tabular-nums">
              {business.counts.services}
            </dd>
          </div>
          <div className="px-5 py-3.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Public discovery
            </dt>
            <dd className="mt-1 text-sm font-semibold text-[#0A0A0B]">
              {business.isPubliclyDiscoverable ? 'Visible' : 'Hidden'}
            </dd>
          </div>
          <div className="px-5 py-3.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Profile readiness
            </dt>
            <dd className="mt-1 text-sm font-semibold text-[#0A0A0B]">
              {completion.isComplete ? 'Complete' : 'Incomplete'}
            </dd>
          </div>
        </dl>
      </div>

      <section className="rounded-lg border border-[#E5E7EB] bg-white px-5 py-4">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Onboarding &amp; Verification Readiness
            </h3>
            <p className="text-xs text-[#6B7280]">
              Derived directly from backend profile completion status.
            </p>
          </div>
          <Badge tone={completion.isComplete ? 'success' : 'warning'}>
            {completion.isComplete ? 'Ready for verification' : 'Setup in progress'}
          </Badge>
        </div>

        <div className="mt-3">
          <ReadinessRow label="Business name configured" complete={completion.hasName} />
          <ReadinessRow
            label="Business description provided"
            complete={completion.hasDescription}
          />
          <ReadinessRow label="Categories assigned" complete={completion.hasCategories} />
          <ReadinessRow
            label="At least one active branch"
            complete={completion.hasActiveBranch}
          />
          <ReadinessRow
            label="Service catalog created"
            complete={completion.hasCatalogServices}
          />
          <ReadinessRow
            label="Services assigned to active branch"
            complete={completion.hasAssignedBranchService}
          />
        </div>
      </section>
    </div>
  )
}

export function DashboardOverviewPage() {
  const { user } = useAuth()
  const {
    businesses,
    activeBusiness,
    isLoading,
    isError,
    errorMessage,
    refetchBusinesses,
  } = useWorkspace()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Welcome, {user?.fullName ?? 'Operator'}
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Workspace foundation and authenticated business context.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={refetchBusinesses}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Refresh workspace
        </Button>
      </div>

      {isLoading ? (
        <div
          role="status"
          aria-label="Loading workspace data"
          className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3"
        >
          <div className="h-4 w-48 animate-pulse rounded bg-[#F1F3F5]" />
          <div className="h-3 w-72 animate-pulse rounded bg-[#F1F3F5]" />
          <div className="h-20 w-full animate-pulse rounded bg-[#F7F8FA]" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage ?? 'Unable to load owned businesses.'}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={refetchBusinesses}>
            Retry
          </Button>
        </div>
      ) : activeBusiness ? (
        <ActiveBusinessSummary business={activeBusiness} />
      ) : (
        <div className="space-y-4">
          <EmptyState
            icon={Building2}
            title="No owned businesses on this account"
            description="Your session is authenticated, and GET /api/v1/business/businesses returned 0 owned businesses. If you operate as branch staff or a platform administrator, note that the current backend does not expose a staff-membership or admin-status discovery endpoint."
            action={
              <Link
                to="/access"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Inspect session &amp; access</span>
              </Link>
            }
          />
        </div>
      )}

      {businesses.length > 1 && (
        <p className="text-xs text-[#6B7280]">
          Showing active context for <span className="font-medium text-[#0A0A0B]">{activeBusiness?.name}</span>. Use the top bar switcher or{' '}
          <Link to="/businesses" className="font-medium text-[#2563EB] hover:underline">
            Businesses
          </Link>{' '}
          to switch context across {businesses.length} owned businesses.
        </p>
      )}
    </div>
  )
}
