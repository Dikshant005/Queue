import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'

export function UnauthorizedPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-[#0A0A0B]">
          Access restricted
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
          Your current account context does not have permission to view this section.
          Authorization is enforced by FLOWGUARD backend services.
        </p>
        <div className="mt-5 flex justify-center gap-2.5">
          <Link
            to="/dashboard"
            className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            Return to Overview
          </Link>
          <Link
            to="/access"
            className="inline-flex h-8 items-center rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            View access context
          </Link>
        </div>
      </div>
    </div>
  )
}
