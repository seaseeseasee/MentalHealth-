import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { RequireProfile, useAuth } from './auth.tsx';
import { BottomNav, Loading } from './components/ui.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Start } from './pages/Start.tsx';
import { AdminLogin } from './admin/AdminLogin.tsx';
import { AdminOnly, RequireStaff } from './admin/staff.tsx';
import { DashboardHome } from './admin/analytics/DashboardHome.tsx';
import { UserAnalytics } from './admin/analytics/UserAnalytics.tsx';
import { AssessmentAnalytics } from './admin/analytics/AssessmentAnalytics.tsx';
import { VisitorAnalytics } from './admin/analytics/VisitorAnalytics.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { AssessmentList } from './pages/AssessmentList.tsx';
import { AssessmentDetail } from './pages/AssessmentDetail.tsx';
import { Questionnaire } from './pages/Questionnaire.tsx';
import { ResultPage } from './pages/ResultPage.tsx';
import { History } from './pages/History.tsx';
import { SelfCare } from './pages/SelfCare.tsx';
import { Profile } from './pages/Profile.tsx';
import { AdminLayout } from './admin/AdminLayout.tsx';
import { Overview } from './admin/Overview.tsx';
import { UserStats } from './admin/UserStats.tsx';
import { AssessmentStats } from './admin/AssessmentStats.tsx';
import { RiskAnalytics } from './admin/RiskAnalytics.tsx';
import { Reports } from './admin/Reports.tsx';
import { AssessmentConfig, Settings } from './admin/Manage.tsx';
import { PublicDashboard } from './dashboard/PublicDashboard.tsx';
import { StaffUsers } from './admin/StaffUsers.tsx';
import { AuditLog } from './admin/AuditLog.tsx';
import { SystemStatus } from './admin/SystemStatus.tsx';
import { Account } from './admin/Account.tsx';

function WithNav({ children }: { children: ReactNode }) {
  return (
    <RequireProfile>
      {children}
      <BottomNav />
    </RequireProfile>
  );
}

/** Pages anyone may browse; the menu appears once the form has been completed. */
function Open({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) return <Loading />;
  return (
    <>
      {children}
      {profile && <BottomNav />}
    </>
  );
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  if (loading) return <Loading />;
  if (profile) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

export function App() {
  const { pathname } = useLocation();
  // Block body on purpose: newer browsers return a Promise from scrollTo, which
  // React would otherwise treat as the effect's cleanup function and crash.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="app">
      <Routes>
        {/* Opening the site shows the welcome page first; the start steps follow from its buttons. */}
        <Route path="/" element={<PublicOnly><Navigate to="/welcome" replace /></PublicOnly>} />
        <Route path="/welcome" element={<PublicOnly><Welcome /></PublicOnly>} />
        <Route path="/start" element={<Start />} />
        {/* Links to the former account pages. */}
        <Route path="/login" element={<Navigate to="/start" replace />} />
        <Route path="/register" element={<Navigate to="/start" replace />} />
        <Route path="/home" element={<WithNav><Dashboard /></WithNav>} />
        <Route path="/assessments" element={<Open><AssessmentList /></Open>} />
        <Route path="/assessments/:id" element={<AssessmentDetail />} />
        <Route path="/assessments/:id/take" element={<RequireProfile><Questionnaire /></RequireProfile>} />
        <Route path="/results/:id" element={<RequireProfile><ResultPage /></RequireProfile>} />
        <Route path="/history" element={<WithNav><History /></WithNav>} />
        <Route path="/care" element={<WithNav><SelfCare /></WithNav>} />
        <Route path="/profile" element={<WithNav><Profile /></WithNav>} />
        {/* Public statistics: aggregate figures only, no sign-in. */}
        <Route path="/dashboard" element={<PublicDashboard />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<RequireStaff><AdminLayout /></RequireStaff>}>
          <Route index element={<DashboardHome />} />
          <Route path="analytics/users" element={<UserAnalytics />} />
          <Route path="analytics/assessments" element={<AssessmentAnalytics />} />
          <Route path="analytics/visitors" element={<VisitorAnalytics />} />
          <Route path="overview" element={<Overview />} />
          <Route path="users" element={<UserStats />} />
          <Route path="assessments" element={<AssessmentStats />} />
          <Route path="risk" element={<RiskAnalytics />} />
          <Route path="reports" element={<Reports />} />
          <Route path="assessment-config" element={<AssessmentConfig />} />
          <Route path="settings" element={<Settings />} />
          <Route path="staff" element={<AdminOnly><StaffUsers /></AdminOnly>} />
          <Route path="audit" element={<AdminOnly><AuditLog /></AdminOnly>} />
          <Route path="system" element={<AdminOnly><SystemStatus /></AdminOnly>} />
          <Route path="account" element={<Account />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
