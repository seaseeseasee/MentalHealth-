// Staff sign-in, separate from the visitor session.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loading } from '../components/ui.tsx';
import { adminApi, type Staff } from './adminApi.ts';

interface StaffState { staff: Staff; signOut: () => Promise<void> }
const StaffContext = createContext<StaffState | null>(null);

export function useStaff(): StaffState {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error('useStaff must be used inside RequireStaff');
  return ctx;
}

/** Admin and analyst accounts only. The API enforces the same rule. */
export function RequireStaff({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null | undefined>(undefined);
  const { pathname } = useLocation();

  useEffect(() => {
    adminApi.me().then(({ staff }) => setStaff(staff)).catch(() => setStaff(null));
  }, [pathname]);

  if (staff === undefined) return <Loading />;
  if (!staff) return <Navigate to="/admin/login" replace state={{ from: pathname }} />;
  const signOut = async () => {
    await adminApi.logout().catch(() => undefined);
    setStaff(null);
  };
  return <StaffContext.Provider value={{ staff, signOut }}>{children}</StaffContext.Provider>;
}

/** Pages only an administrator may open. The API refuses the same requests from other roles. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { staff } = useStaff();
  if (staff.role !== 'admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}
