// The anonymous user session. Staff sign-in is in admin/staff.tsx.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, useLiveData, type Profile } from './api.ts';
import { Loading } from './components/ui.tsx';
import { saveName } from './localName.ts';
import { clearAllDrafts } from './pages/Questionnaire.tsx';

interface VisitorState {
  profile: Profile | null;
  loading: boolean;
  setProfile: (profile: Profile | null) => void;
  /** Ends the session on this browser and forgets the name and unfinished answers. */
  endSession: () => Promise<void>;
  /** Deletes everything stored about this profile, on the server and in this browser. */
  deleteData: () => Promise<void>;
}

const VisitorContext = createContext<VisitorState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checked, setChecked] = useState(false);
  const { pathname } = useLocation();
  // Both staff areas use their own cookies; they must not be counted as anonymous visits.
  const inAdmin = pathname === '/admin' || pathname.startsWith('/admin/') ||
    pathname === '/dashboard' || pathname.startsWith('/dashboard/');

  // On load, on every page change and when the tab regains focus. This is what records a visit, so staff pages
  // do not do it.
  useLiveData(() => {
    if (inAdmin) return;
    api.session()
      .then(({ user }) => {
        if (!user) clearAllDrafts();
        setProfile(user);
      })
      .catch(() => undefined)
      .finally(() => setChecked(true));
  }, [pathname]);

  const forget = useCallback(() => {
    clearAllDrafts();
    saveName('');
    setProfile(null);
  }, []);

  const endSession = useCallback(async () => {
    await api.logout();
    forget();
  }, [forget]);

  const deleteData = useCallback(async () => {
    await api.deleteData();
    forget();
  }, [forget]);

  return (
    <VisitorContext.Provider value={{ profile, loading: !checked, setProfile, endSession, deleteData }}>
      {children}
    </VisitorContext.Provider>
  );
}

export function useAuth(): VisitorState {
  const ctx = useContext(VisitorContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Pages that need the form first. The API enforces the same rule. */
export function RequireProfile({ children }: { children: ReactNode }) {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!profile) return <Navigate to="/start" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
