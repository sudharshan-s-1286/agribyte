/**
 * `ProtectedRoute`. Cosmetic frontend guard; **server remains the authority.**
 * Redirects unauthenticated users to /login; role-limited routes → /unauthorized.
 * `roles` = exact role values. `children` or `<Outlet>`.
 */
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { AuthLoadingState } from '../auth/AuthLoadingState.jsx';

/**
 * @param {{children?: React.ReactNode, roles?: string[]}} props
 */
export function ProtectedRoute({ children, roles }) {
  const { isAuthenticated, user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <AuthLoadingState />;
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && roles.length > 0 && !roles.includes(user?.role)) return <Navigate to="/unauthorized" replace />;

  return children ?? null;
}

export default ProtectedRoute;
