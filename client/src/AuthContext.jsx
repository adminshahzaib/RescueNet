// AuthContext.jsx: who is signed in.
// - On page load it tries /auth/refresh (the cookie) to restore the session ("boot sequence").
// - Exposes: user, loading, login(), logout().
import { createContext, useContext, useEffect, useState } from 'react';
import { post, refreshSession, setToken, setSessionEndedHandler } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true); // true while we check the cookie

  // If a later refresh fails, api.js calls this and we go back to the login screen.
  useEffect(() => {
    setSessionEndedHandler(() => { setToken(null); setUser(null); });
  }, []);

  // Boot: restore the session if the refresh cookie is still valid.
  useEffect(() => {
    refreshSession()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const data = await post('/api/auth/login', { email, password }); // throws ApiError on 401/422
    setToken(data.accessToken);
    setUser(data.user);
  }

  async function logout() {
    try { await post('/api/auth/logout'); } catch { /* ignore: we leave anyway */ }
    setToken(null);
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>;
}
