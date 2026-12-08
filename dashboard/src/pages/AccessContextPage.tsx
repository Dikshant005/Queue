import { useState } from 'react'
import { AlertCircle, RefreshCw, Shield } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { useToast } from '@/hooks/useToast'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { normalizeApiError } from '@/lib/api/errors'

export function AccessContextPage() {
  const { user, refreshUserProfile } = useAuth()
  const { roles, businesses } = useWorkspace()
  const { showToast } = useToast()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleRefreshProfile = async () => {
    setIsRefreshing(true)
    setErrorMessage(null)
    try {
      await refreshUserProfile()
      showToast({
        title: 'Profile synced',
        description: 'Latest user details loaded from GET /api/v1/auth/me.',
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
            Authenticated user identity, resolved dashboard roles, and backend authorization scope.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          isLoading={isRefreshing}
          onClick={handleRefreshProfile}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Sync profile (/auth/me)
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
              Resolved Role &amp; Backend Contract Notes
            </h3>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <span className="text-[#6B7280]">Detected roles</span>
              <div className="flex flex-wrap gap-1.5">
                {roles.length > 0 ? (
                  roles.map((role) => (
                    <Badge key={role} tone="info">
                      {role}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="neutral">No owner role detected</Badge>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-2">
              <span className="text-[#6B7280]">Owned businesses</span>
              <span className="font-medium text-[#0A0A0B] tabular-nums">
                {businesses.length}
              </span>
            </div>

            <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3 text-[11px] leading-relaxed text-[#4B5563]">
              <p className="font-medium text-[#0A0A0B]">
                Current backend authorization boundaries
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  <code>GET /api/v1/auth/me</code> returns base user identity without roles or
                  admin flags.
                </li>
                <li>
                  <code>GET /api/v1/business/businesses</code> lists businesses owned by the
                  authenticated user.
                </li>
                <li>
                  Branch staff memberships (<code>BRANCH_MANAGER</code>,{' '}
                  <code>QUEUE_OPERATOR</code>, <code>SERVICE_STAFF</code>) and{' '}
                  <code>SUPER_ADMIN</code> status do not yet have a dedicated self-discovery
                  endpoint in the backend.
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
