import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { User } from "../types";
import { login, register, logout, getCurrentUser } from "../services/auth";
import type { AuthCredentials } from "../types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (credentials: AuthCredentials) => Promise<string | null>; // returns error msg or null
  register: (credentials: Required<AuthCredentials>) => Promise<string | null>;
  logout: () => void;
}

const FALLBACK: AuthContextValue = {
  user: null,
  loading: false,
  login: async () => "Auth not available",
  register: async () => "Auth not available",
  logout: () => {},
};

const AuthContext = createContext<AuthContextValue>(FALLBACK);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setUser(getCurrentUser());
    setLoading(false);
  }, []);

  const handleLogin = useCallback(async (credentials: AuthCredentials): Promise<string | null> => {
    const result = await login(credentials);
    if ("code" in result) return result.message;
    setUser(result.user);
    return null;
  }, []);

  const handleRegister = useCallback(
    async (credentials: Required<AuthCredentials>): Promise<string | null> => {
      const result = await register(credentials);
      if ("code" in result) return result.message;
      setUser(result.user);
      return null;
    },
    []
  );

  const handleLogout = useCallback(() => {
    logout();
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
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
