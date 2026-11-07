import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useAuth as useClerkAuth, useClerk } from "@clerk/react";
import { api } from "@/lib/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { isLoaded, isSignedIn } = useClerkAuth();
  const clerk = useClerk();
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await api.get("/auth/me");
      setUser(r.data);
      setError(false);
    } catch {
      setUser(null);
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) { setUser(null); setError(false); return; }
    setUser(undefined);
    refresh();
  }, [isLoaded, isSignedIn, refresh]);

  const logout = async () => {
    await clerk.signOut();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, refresh, logout, error: isSignedIn && error }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
