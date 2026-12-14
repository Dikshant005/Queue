import { Navigate, Route, Routes } from 'react-router-dom'
import {
  ProtectedRoute,
  PublicOnlyRoute,
  RoleGuard,
  SuperAdminGuard,
  WorkspacePermissionGuard,
  WorkspaceRoleGuard,
} from '@/app/router/RouteGuards'
import { QUEUE_OPERATIONS_PERMISSIONS } from '@/features/queue/utils/queuePermissions'
import { APPOINTMENTS_VIEW_PERMISSIONS } from '@/features/appointments/utils/appointmentUtils'
import { SETTINGS_VIEW_PERMISSIONS } from '@/features/settings/utils/settingsUtils'
import { DashboardShell } from '@/components/layout/DashboardShell'
import { AccessContextPage } from '@/pages/AccessContextPage'
import { AdminAuditLogsPage } from '@/pages/AdminAuditLogsPage'
import { AdminBusinessReviewPage } from '@/pages/AdminBusinessReviewPage'
import { AdminVerificationQueuePage } from '@/pages/AdminVerificationQueuePage'
import { AppointmentsPage } from '@/pages/AppointmentsPage'
import { BranchSettingsPage } from '@/pages/BranchSettingsPage'
import { BranchesPage } from '@/pages/BranchesPage'
import { BusinessesPage } from '@/pages/BusinessesPage'
import { BusinessProfilePage } from '@/pages/BusinessProfilePage'
import { BusinessVerificationPage } from '@/pages/BusinessVerificationPage'
import { DashboardOverviewPage } from '@/pages/DashboardOverviewPage'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { PlatformAdminPage } from '@/pages/PlatformAdminPage'
import { QueuePage } from '@/pages/QueuePage'
import { RegisterBusinessPage } from '@/pages/RegisterBusinessPage'
import { ServicesPage } from '@/pages/ServicesPage'
import { StaffPage } from '@/pages/StaffPage'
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
            path="/queue"
            element={
              <WorkspacePermissionGuard
                allowedAnyPermissions={QUEUE_OPERATIONS_PERMISSIONS}
              >
                <QueuePage />
              </WorkspacePermissionGuard>
            }
          />
          <Route
            path="/appointments"
            element={
              <WorkspacePermissionGuard
                allowedAnyPermissions={APPOINTMENTS_VIEW_PERMISSIONS}
              >
                <AppointmentsPage />
              </WorkspacePermissionGuard>
            }
          />
          <Route
            path="/settings"
            element={
              <WorkspacePermissionGuard
                allowedAnyPermissions={SETTINGS_VIEW_PERMISSIONS}
              >
                <BranchSettingsPage />
              </WorkspacePermissionGuard>
            }
          />
          <Route path="/onboarding/register" element={<RegisterBusinessPage />} />
          <Route
            path="/businesses"
            element={
              <RoleGuard allowedRoles={['BUSINESS_OWNER']}>
                <BusinessesPage />
              </RoleGuard>
            }
          />
          <Route
            path="/business/profile"
            element={
              <WorkspaceRoleGuard allowedWorkspaceRoles={['BUSINESS_OWNER']}>
                <BusinessProfilePage />
              </WorkspaceRoleGuard>
            }
          />
          <Route
            path="/business/verification"
            element={
              <WorkspaceRoleGuard allowedWorkspaceRoles={['BUSINESS_OWNER']}>
                <BusinessVerificationPage />
              </WorkspaceRoleGuard>
            }
          />
          <Route
            path="/branches"
            element={
              <WorkspaceRoleGuard
                allowedWorkspaceRoles={['BUSINESS_OWNER', 'BRANCH_MANAGER']}
              >
                <BranchesPage />
              </WorkspaceRoleGuard>
            }
          />
          <Route
            path="/services"
            element={
              <WorkspaceRoleGuard
                allowedWorkspaceRoles={['BUSINESS_OWNER', 'BRANCH_MANAGER']}
              >
                <ServicesPage />
              </WorkspaceRoleGuard>
            }
          />
          <Route
            path="/staff"
            element={
              <WorkspaceRoleGuard
                allowedWorkspaceRoles={['BUSINESS_OWNER', 'BRANCH_MANAGER']}
              >
                <StaffPage />
              </WorkspaceRoleGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <SuperAdminGuard>
                <PlatformAdminPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/admin/verifications"
            element={
              <SuperAdminGuard>
                <AdminVerificationQueuePage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/admin/verifications/:businessId"
            element={
              <SuperAdminGuard>
                <AdminBusinessReviewPage />
              </SuperAdminGuard>
            }
          />
          <Route
            path="/admin/audit-logs"
            element={
              <SuperAdminGuard>
                <AdminAuditLogsPage />
              </SuperAdminGuard>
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
