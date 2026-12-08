import { useState } from 'react'
import { AlertCircle, RefreshCw, Shield } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'

export function AccessContextPage() {
  const { user, refreshUserProfile } = useAuth()
  const {
    roles,
    platformAdmin,
    ownedBusinessSummaries,
    staffMemberships,
    refetchBusinesses,
  } = useWorkspace()
  const { showToast } = useToast()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleRefreshContext = async () => {
    setIsRefreshing(true)
    setErrorMessage(null)
    try {
      await refreshUserProfile()
      refetchBusinesses()
      showToast({
        title: 'Access context synced',
        description: 'User profile and workspace memberships refreshed from backend.',
        tone: 'success',
      })
    } catch (error) {
      setErrorMessage(normalizeApiError(error).message)
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Session &amp; Access Context
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Authenticated user identity, resolved memberships, and backend effective permissions.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          isLoading={isRefreshing}
          onClick={handleRefreshContext}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Sync access context
        </Button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Authenticated User
          </h3>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between gap-4 border-b border-[#E5E7EB] pb-2">
              <dt className="text-[#6B7280]">Full name</dt>
              <dd className="font-medium text-[#0A0A0B]">{user?.fullName ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-[#E5E7EB] pb-2">
              <dt className="text-[#6B7280]">Phone</dt>
              <dd className="font-mono text-[#0A0A0B]">{user?.phone ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-[#E5E7EB] pb-2">
              <dt className="text-[#6B7280]">User ID</dt>
              <dd className="font-mono text-[#4B5563] break-all">{user?.id ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#6B7280]">Token persistence</dt>
              <dd>
                <Badge tone="info">In-memory only</Badge>
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Resolved Roles &amp; Scope
            </h3>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-2">
              <span className="text-[#6B7280]">Resolved roles</span>
              <div className="flex flex-wrap justify-end gap-1.5">
                {roles.length > 0 ? (
                  roles.map((role) => (
                    <Badge key={role} tone="info">
                      {role}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="neutral">No dashboard roles</Badge>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <span className="text-[#6B7280]">Platform admin</span>
              <span className="font-medium text-[#0A0A0B]">
                {platformAdmin ? platformAdmin.role : 'None'}
              </span>
            </div>

            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <span className="text-[#6B7280]">Owned businesses</span>
              <span className="font-medium text-[#0A0A0B] tabular-nums">
                {ownedBusinessSummaries.length}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#6B7280]">Active staff branch memberships</span>
              <span className="font-medium text-[#0A0A0B] tabular-nums">
                {staffMemberships.length}
              </span>
            </div>
          </div>
        </section>
      </div>

      {staffMemberships.length > 0 && (
        <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Branch Staff Memberships
          </h3>
          <div className="mt-3 divide-y divide-[#E5E7EB]">
            {staffMemberships.map((membership) => (
              <div key={membership.branchStaffId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#0A0A0B]">
                      {membership.businessName} · {membership.branchName}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">
                      Business role: {membership.businessRole}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {membership.roles.map((role) => (
                      <Badge key={role} tone="info">
                        {role}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {membership.effectivePermissions.map((permission) => (
                    <Badge key={permission} tone="neutral">
                      {permission}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
