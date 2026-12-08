import { Navigate, Route, Routes } from 'react-router-dom'
import {
  ProtectedRoute,
  PublicOnlyRoute,
  RoleGuard,
} from '@/app/router/RouteGuards'
import { DashboardShell } from '@/components/layout/DashboardShell'
import { AccessContextPage } from '@/pages/AccessContextPage'
import { BusinessesPage } from '@/pages/BusinessesPage'
import { DashboardOverviewPage } from '@/pages/DashboardOverviewPage'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { PlatformAdminPage } from '@/pages/PlatformAdminPage'
import { UnauthorizedPage } from '@/pages/UnauthorizedPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardShell />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardOverviewPage />} />
          <Route
            path="/businesses"
            element={
              <RoleGuard allowedRoles={['BUSINESS_OWNER']}>
                <BusinessesPage />
              </RoleGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <RoleGuard allowedRoles={['SUPER_ADMIN']}>
                <PlatformAdminPage />
              </RoleGuard>
            }
          />
          <Route path="/access" element={<AccessContextPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
