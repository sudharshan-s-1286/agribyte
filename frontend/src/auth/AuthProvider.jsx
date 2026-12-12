/**
 * AuthProvider — token + user state, persisted (localStorage); rehydrated via
 * `GET /api/auth/me`; automatic 401 handling; logout clears auth; language
 * `en`/`ta`. Server remains the security authority; frontend checks are
 * cosmetic. No passwords/tokens logged.
 */
import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as authApi from '../api/auth.js';
import { clearStoredAuth, getStoredToken, setStoredToken, USER_KEY } from '../api/client.js';
import { changeAppLanguage } from '../i18n/index.js';

export const AuthContext = createContext(null);

/** Time for the login transition to cover the form before the page switches under it. */
const WELCOME_COVER_MS = 300;

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredUser(user) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Convert GET /me shape to login shape. */
function toSessionUser(user) {
  if (!user) return null;
  // Defense in depth: never persist server-forbidden secret fields, even if a
  // misbehaving response includes them. Server also strips `passwordHash`.
  const { passwordHash, ...safeFields } = user;
  void passwordHash;
  return {
    id: safeFields.id,
    name: safeFields.name,
    role: safeFields.role,
    artisanId: safeFields.artisanId ?? null,
    language: safeFields.language ?? 'en',
    ...safeFields, // current DB fields; never passwordHash
  };
}

/**
 * @param {{children: React.ReactNode}} props
 */
export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => readStoredUser());
  const [loading, setLoading] = useState(Boolean(getStoredToken()));
  // Set only by a fresh login (never by rehydration); drives LoginTransition.
  const [welcome, setWelcome] = useState(null);
  const endWelcome = useCallback(() => setWelcome(null), []);
  const navigate = useNavigate();

  const clearSession = useCallback(() => {
    clearStoredAuth();
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setWelcome(null);
    writeStoredUser(null);
  }, []);

  const applySession = useCallback((sessionToken, sessionUser) => {
    setStoredToken(sessionToken);
    setToken(sessionToken);
    const safeUser = toSessionUser(sessionUser);
    setUser(safeUser);
    writeStoredUser(safeUser);
    if (safeUser?.language === 'ta' || safeUser?.language === 'en') changeAppLanguage(safeUser.language);
  }, []);

  const refresh = useCallback(async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      clearSession();
      setLoading(false);
      return null;
    }
    try {
      const currentUser = await authApi.me();
      const safeUser = toSessionUser(currentUser);
      setToken(currentToken);
      setUser(safeUser);
      writeStoredUser(safeUser);
      if (safeUser?.language === 'ta' || safeUser?.language === 'en') await changeAppLanguage(safeUser.language);
      return safeUser;
    } catch {
      clearSession();
      return null;
    } finally {
      setLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Automatic 401 handling: clear auth + send to login (unless already there).
  useEffect(() => {
    const onUnauthorized = () => {
      clearSession();
      // navigate only when not on login, to avoid loops
      if (window.location.pathname !== '/login') navigate('/login', { replace: true });
    };
    window.addEventListener('agribyte:unauthorized', onUnauthorized);
    return () => window.removeEventListener('agribyte:unauthorized', onUnauthorized);
  }, [clearSession, navigate]);

  /** @param {string} identifier @param {string} password @param {string} [role] */
  const login = useCallback(
    async (identifier, password, role) => {
      const data = await authApi.login({ identifier, password, ...(role ? { role } : {}) });
      setWelcome({ name: data.user?.name ?? '' });
      await new Promise((resolve) => { setTimeout(resolve, WELCOME_COVER_MS); });
      applySession(data.token, data.user);
      return toSessionUser(data.user);
    },
    [applySession],
  );

  const logout = useCallback(() => {
    clearSession();
    navigate('/login', { replace: true });
  }, [clearSession, navigate]);

  /** @param {'en'|'ta'} language */
  const updateLanguage = useCallback(async (language) => {
    const updated = await authApi.updateLanguage(language);
    const safeUser = toSessionUser(updated ?? { ...user, language });
    setUser((prev) => ({ ...(prev ?? {}), ...safeUser }));
    writeStoredUser(safeUser);
    await changeAppLanguage(language);
    return safeUser;
  }, [user]);

  const value = useMemo(
    () => ({
      token,
      user,
      role: user?.role ?? null,
      artisanId: user?.artisanId ?? null,
      isAuthenticated: Boolean(token && user),
      loading,
      welcome,
      endWelcome,
      login,
      logout,
      refresh,
      updateLanguage,
      clearSession,
    }),
    [token, user, loading, welcome, endWelcome, login, logout, refresh, updateLanguage, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthProvider;
