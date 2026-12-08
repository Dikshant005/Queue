import { Link } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Circle,
  GitBranch,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { type WorkspaceOption } from '@/features/workspace/context/workspaceContextValue'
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

function ReadinessRow({ label, complete }: { label: string; complete: boolean }) {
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

function ActiveBusinessSummary({
  business,
  effectivePermissionCount,
}: {
  business: OwnerBusiness
  effectivePermissionCount: number
}) {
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
              <Badge tone="info">BUSINESS_OWNER</Badge>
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
              Granted permissions
            </dt>
            <dd className="mt-1 text-sm font-semibold text-[#0A0A0B] tabular-nums">
              {effectivePermissionCount}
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

        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#E5E7EB] pt-4">
          <Link
            to="/business/profile"
            className="inline-flex h-8 items-center rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            Edit profile
          </Link>
          <Link
            to="/branches"
            className="inline-flex h-8 items-center rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            Configure branches
          </Link>
          <Link
            to="/services"
            className="inline-flex h-8 items-center rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            Configure services
          </Link>
          <Link
            to="/business/verification"
            className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            Verification status
          </Link>
        </div>
      </section>
    </div>
  )
}

function ActiveStaffBranchSummary({
  workspace,
}: {
  workspace: Extract<WorkspaceOption, { kind: 'STAFF' }>
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#0A0A0B]">
                {workspace.businessName}
              </h2>
              <Badge tone={getVerificationBadgeTone(workspace.verificationStatus)}>
                {workspace.verificationStatus}
              </Badge>
              <Badge
                tone={workspace.operationalStatus === 'active' ? 'info' : 'neutral'}
              >
                {workspace.operationalStatus}
              </Badge>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#6B7280]">
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Branch: <strong className="font-medium text-[#0A0A0B]">{workspace.branchName}</strong>
                {workspace.branchCity ? ` · ${workspace.branchCity}` : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {workspace.roles.map((role) => (
              <Badge key={role} tone="info">
                {role}
              </Badge>
            ))}
          </div>
        </div>

        <div className="px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
            Effective branch permissions ({workspace.effectivePermissions.length})
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {workspace.effectivePermissions.map((permission) => (
              <Badge key={permission} tone="neutral">
                {permission}
              </Badge>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function DashboardOverviewPage() {
  const { user } = useAuth()
  const {
    workspaces,
    activeWorkspace,
    activeBusiness,
    isSuperAdmin,
    platformAdmin,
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
            Workspace context, active branch scope, and backend-resolved permissions.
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

      {isSuperAdmin && platformAdmin && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs text-[#0A0A0B]">
            <ShieldCheck className="h-4 w-4 text-[#2563EB] shrink-0" aria-hidden="true" />
            <span>
              Active <strong>{platformAdmin.role}</strong> identity enabled independently of business memberships.
            </span>
          </div>
          <Link
            to="/admin"
            className="text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            Open Platform Admin context
          </Link>
        </div>
      )}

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
            <span>{errorMessage ?? 'Unable to load workspace access context.'}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={refetchBusinesses}>
            Retry
          </Button>
        </div>
      ) : activeWorkspace?.kind === 'OWNER' && activeBusiness ? (
        <ActiveBusinessSummary
          business={activeBusiness}
          effectivePermissionCount={activeWorkspace.effectivePermissions.length}
        />
      ) : activeWorkspace?.kind === 'STAFF' ? (
        <ActiveStaffBranchSummary workspace={activeWorkspace} />
      ) : isSuperAdmin ? null : (
        <section className="rounded-lg border border-[#E5E7EB] bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8]">
                <Building2 className="h-3 w-3" aria-hidden="true" />
                <span>Business Onboarding</span>
              </div>
              <h3 className="text-base font-semibold text-[#0A0A0B]">
                Register and configure your business
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
                No owned businesses or active branch staff memberships were found on this account. Start by registering a business profile, then add branches, configure your service catalogue, and submit for platform verification.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                to="/onboarding/register"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2563EB] px-3.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Register your business</span>
              </Link>
              <Link
                to="/access"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Session &amp; access</span>
              </Link>
            </div>
          </div>

          <ol className="mt-5 grid gap-3 border-t border-[#E5E7EB] pt-4 text-xs sm:grid-cols-3">
            <li className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
              <p className="font-semibold text-[#0A0A0B]">1. Register business</p>
              <p className="mt-1 text-[#6B7280]">
                Create your business record in DRAFT status with name, description, and categories.
              </p>
            </li>
            <li className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
              <p className="font-semibold text-[#0A0A0B]">2. Branches &amp; services</p>
              <p className="mt-1 text-[#6B7280]">
                Add at least one active branch, build your service catalogue, and assign branch pricing.
              </p>
            </li>
            <li className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
              <p className="font-semibold text-[#0A0A0B]">3. Submit for review</p>
              <p className="mt-1 text-[#6B7280]">
                Submit completed setup for platform administrator verification before going live.
              </p>
            </li>
          </ol>
        </section>
      )}

      {workspaces.length > 1 && activeWorkspace && (
        <p className="text-xs text-[#6B7280]">
          Active workspace:{' '}
          <span className="font-medium text-[#0A0A0B]">
            {activeWorkspace.kind === 'OWNER'
              ? `${activeWorkspace.businessName} (Owner)`
              : `${activeWorkspace.businessName} · ${activeWorkspace.branchName}`}
          </span>
          . Switch between {workspaces.length} available workspaces using the top bar selector.
        </p>
      )}
    </div>
  )
}
