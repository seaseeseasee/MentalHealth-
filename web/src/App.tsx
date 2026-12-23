import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { RequireProfile, useAuth } from './auth.tsx';
import { BottomNav, Loading } from './components/ui.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Start } from './pages/Start.tsx';
import { AdminLogin } from './admin/AdminLogin.tsx';
import { RequireStaff } from './admin/staff.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { AssessmentList } from './pages/AssessmentList.tsx';
import { AssessmentDetail } from './pages/AssessmentDetail.tsx';
import { Questionnaire } from './pages/Questionnaire.tsx';
import { ResultPage } from './pages/ResultPage.tsx';
import { History } from './pages/History.tsx';
import { SelfCare } from './pages/SelfCare.tsx';
import { Profile } from './pages/Profile.tsx';
import { AdminLayout } from './admin/AdminLayout.tsx';
import { Reports } from './admin/Reports.tsx';
import { Dashboard as AdminDashboard } from './admin/Dashboard.tsx';
import { AssessmentManagement } from './admin/AssessmentManagement.tsx';
import { UserManagement } from './admin/UserManagement.tsx';
import { SystemSettings } from './admin/SystemSettings.tsx';
import { PublicDashboard } from './dashboard/PublicDashboard.tsx';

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
          <Route index element={<AdminDashboard />} />
          <Route path="assessments" element={<AssessmentManagement />} />
          <Route path="users" element={<UserManagement />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<SystemSettings />} />
          {/* Addresses from before the menu was reduced to five groups. */}
          <Route path="analytics/users" element={<Navigate to="/admin?tab=users" replace />} />
          <Route path="analytics/assessments" element={<Navigate to="/admin?tab=assessments" replace />} />
          <Route path="analytics/visitors" element={<Navigate to="/admin?tab=visitors" replace />} />
          <Route path="overview" element={<Navigate to="/admin?tab=performance" replace />} />
          <Route path="risk" element={<Navigate to="/admin?tab=risk" replace />} />
          <Route path="assessment-config" element={<Navigate to="/admin/assessments" replace />} />
          <Route path="staff" element={<Navigate to="/admin/users" replace />} />
          <Route path="audit" element={<Navigate to="/admin/settings?tab=audit" replace />} />
          <Route path="system" element={<Navigate to="/admin/settings?tab=system" replace />} />
          <Route path="account" element={<Navigate to="/admin/settings?tab=account" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
