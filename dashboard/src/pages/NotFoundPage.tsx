import { Link } from 'react-router-dom'
import { FileQuestion } from 'lucide-react'
import { useAuth } from '@/features/auth/hooks/useAuth'

export function NotFoundPage() {
  const { isAuthenticated } = useAuth()
  const target = isAuthenticated ? '/dashboard' : '/login'

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-[#E5E7EB] bg-[#F7F8FA] text-[#4B5563]">
          <FileQuestion className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
          404 — Not found
        </p>
        <h1 className="mt-1 text-base font-semibold text-[#0A0A0B]">
          Page does not exist
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
          The requested route is unavailable or has moved.
        </p>
        <div className="mt-5">
          <Link
            to={target}
            className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
          >
            {isAuthenticated ? 'Go to Overview' : 'Go to Sign in'}
          </Link>
        </div>
      </div>
    </div>
  )
}
