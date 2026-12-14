import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { DASHBOARD_NAVIGATION } from '@/app/router/navigation'
import { Sidebar } from '@/components/layout/Sidebar'
import { TopNav } from '@/components/layout/TopNav'

function resolvePageTitle(pathname: string): string {
  if (pathname.startsWith('/admin/verifications/')) {
    return 'Business Review'
  }
  const matched = [...DASHBOARD_NAVIGATION]
    .sort((a, b) => b.to.length - a.to.length)
    .find((item) => pathname.startsWith(item.to))
  if (matched) {
    return matched.label
  }
  if (pathname === '/onboarding/register') {
    return 'Register Business'
  }
  if (pathname === '/unauthorized') {
    return 'Access Restricted'
  }
  return 'FLOWGUARD'
}

export function DashboardShell() {
  const location = useLocation()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  const pageTitle = resolvePageTitle(location.pathname)

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex">
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        isMobileOpen={isMobileMenuOpen}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopNav
          pageTitle={pageTitle}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />

        <main className="flex-1 px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
