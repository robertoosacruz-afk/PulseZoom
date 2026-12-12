import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useAuth as useClerkAuth, useClerk } from "@clerk/react";
import { api, TOKEN_KEY } from "@/lib/api";
import { useAuthMode } from "@/lib/authMode";

const AuthContext = createContext(null);

function useMe() {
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
  // a 402 from any call means the company's subscription stopped: reload the session so the blocked screen shows
  useEffect(() => {
    window.addEventListener("pz-subscription-blocked", refresh);
    return () => window.removeEventListener("pz-subscription-blocked", refresh);
  }, [refresh]);
  return { user, setUser, error, setError, refresh };
}

function ClerkBackedProvider({ children }) {
  const { isLoaded, isSignedIn } = useClerkAuth();
  const clerk = useClerk();
  const { user, setUser, error, setError, refresh } = useMe();

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) { setUser(null); setError(false); return; }
    setUser(undefined);
    refresh();
  }, [isLoaded, isSignedIn, refresh, setUser, setError]);

  const logout = async () => {
    await clerk.signOut();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, refresh, logout, error: isSignedIn && error, mode: "clerk" }}>
      {children}
    </AuthContext.Provider>
  );
}

// Images/audio load through <img>/<audio> tags, which can only send a cookie.
const setSessionCookie = (t) => {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = t ? `pz_session=${t}; path=/; max-age=${30 * 86400}; SameSite=Lax${secure}` : "pz_session=; path=/; max-age=0";
};

// Self-hosted: token from /api/auth/local/login kept in localStorage.
function LocalProvider({ children }) {
  const { user, setUser, refresh } = useMe();
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    setSessionCookie(token);
    if (!token) { setUser(null); return; }
    setUser(undefined);
    refresh();
  }, [token, refresh, setUser]);

  const signIn = (t) => { localStorage.setItem(TOKEN_KEY, t); setToken(t); };
  const logout = async () => { localStorage.removeItem(TOKEN_KEY); setToken(null); setUser(null); };

  return (
    <AuthContext.Provider value={{ user, setUser, refresh, logout, signIn, error: false, mode: "local" }}>
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({ children }) {
  return useAuthMode() === "local" ? <LocalProvider>{children}</LocalProvider> : <ClerkBackedProvider>{children}</ClerkBackedProvider>;
}

export const useAuth = () => useContext(AuthContext);
