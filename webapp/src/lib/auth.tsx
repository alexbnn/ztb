import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type AuthUser } from "@/lib/api";

type AuthCtx = {
  user: AuthUser | null;
  allowedSites: string[];
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [allowedSites, setAllowedSites] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      const s = await api.me();
      if (s.authenticated) {
        setUser(s.user);
        setAllowedSites(s.allowed_sites);
      } else {
        setUser(null);
        setAllowedSites([]);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function login(username: string, password: string) {
    await api.login(username, password);
    await refresh();
  }

  async function logout() {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setAllowedSites([]);
    }
  }

  return (
    <Ctx.Provider value={{ user, allowedSites, loading, login, logout, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
