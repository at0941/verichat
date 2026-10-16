import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { User } from "../types";
import { login, register, logout, fetchCurrentUser } from "../services/auth";
import { ensureCsrfCookie } from "../services/http";
import type { AuthCredentials } from "../types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (credentials: AuthCredentials) => Promise<string | null>; // returns error msg or null
  register: (credentials: Required<AuthCredentials>) => Promise<string | null>;
  logout: () => Promise<void>;
  /** Replace the signed-in user after a profile change so the NavBar etc. update. */
  setUser: (user: User) => void;
}

const FALLBACK: AuthContextValue = {
  user: null,
  loading: false,
  login: async () => "Auth not available",
  register: async () => "Auth not available",
  logout: async () => {},
  setUser: () => {},
};

const AuthContext = createContext<AuthContextValue>(FALLBACK);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore the session on load: get a CSRF cookie, then ask who the auth cookie belongs to.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        await ensureCsrfCookie();
        const result = await fetchCurrentUser();

        if (!cancelled) {
          setUser(result.data);
        }
      } catch {
        if (!cancelled) {
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = useCallback(async (credentials: AuthCredentials): Promise<string | null> => {
    const result = await login(credentials);
    if (result.error) return result.error.message;
    setUser(result.data);
    return null;
  }, []);

  const handleRegister = useCallback(
    async (credentials: Required<AuthCredentials>): Promise<string | null> => {
      const result = await register(credentials);
      if (result.error) return result.error.message;
      setUser(result.data);
      return null;
    },
    []
  );

  const handleLogout = useCallback(async () => {
    await logout();
    // Clear locally even if the request failed, so the UI never shows a stale session.
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login: handleLogin,
        register: handleRegister,
        logout: handleLogout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
