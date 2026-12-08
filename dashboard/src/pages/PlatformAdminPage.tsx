import { ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'

export function PlatformAdminPage() {
  const { platformAdmin, ownedBusinessSummaries, staffMemberships } =
    useWorkspace()

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
          Platform Administration Context
        </h2>
        <p className="mt-0.5 text-xs text-[#6B7280]">
          Active platform administrator identity resolved from backend authority.
        </p>
      </div>

      <section className="rounded-lg border border-[#E5E7EB] bg-white p-5">
        <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0A0A0B] text-white">
              <ShieldCheck className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Platform Admin Identity
              </h3>
              <p className="text-xs text-[#6B7280]">
                Independent of business ownership or branch staff memberships.
              </p>
            </div>
          </div>
          <Badge tone="info">{platformAdmin?.role ?? 'SUPER_ADMIN'}</Badge>
        </div>

        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Admin ID</dt>
            <dd className="mt-1 font-mono text-[#0A0A0B] break-all">
              {platformAdmin?.id ?? '—'}
            </dd>
          </div>
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Owned businesses</dt>
            <dd className="mt-1 font-semibold text-[#0A0A0B] tabular-nums">
              {ownedBusinessSummaries.length}
            </dd>
          </div>
          <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <dt className="text-[#6B7280]">Branch memberships</dt>
            <dd className="mt-1 font-semibold text-[#0A0A0B] tabular-nums">
              {staffMemberships.length}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
