/** `useAuth` — consume `AuthProvider`. Throws outside provider. */
import { useContext } from 'react';
import { AuthContext } from './AuthProvider.jsx';

/**
 * @returns {{
 *   token: string|null, user: object|null, role: string|null, artisanId: string|null,
 *   isAuthenticated: boolean, loading: boolean,
 *   login: (identifier: string, password: string) => Promise<object>,
 *   logout: () => void, refresh: () => Promise<object|null>,
 *   updateLanguage: (language: 'en'|'ta') => Promise<object>,
 *   clearSession: () => void,
 * }}
 */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an <AuthProvider>');
  return ctx;
}

export default useAuth;
