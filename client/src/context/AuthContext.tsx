import { createContext, useContext, useState, useEffect } from 'react';
import type { ReactNode } from 'react';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  picture: string;
  role?: 'user' | 'admin';
  plan?: 'free' | 'plus';
  isAdmin?: boolean;
  isGuest?: boolean;
  guestRoomId?: string;
  extraWorkspaceSlots?: number;
  referralCode?: string;
  referralBonusWorkspaces?: number;
  hasCompletedTour?: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isAuthLoading: boolean;
  loginWithGoogle: (credential: string) => Promise<void>;
  loginWithGithub: (code: string) => Promise<void>;
  loginAsGuest: (guestUser: AuthUser, guestToken: string) => void;
  markTourCompleted: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && ref.trim()) {
      localStorage.setItem('pendingReferralCode', ref.trim().toLowerCase());
    }
  }, []);

  useEffect(() => {
    const savedToken = localStorage.getItem('authToken');
    const savedUser = localStorage.getItem('authUser');

    if (savedToken && savedUser) {
      try {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
      } catch {
        localStorage.removeItem('authToken');
        localStorage.removeItem('authUser');
      }

      fetch(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${savedToken}` }
      })
        .then(async (res) => {
          if (res.status === 401 || res.status === 403) {
            localStorage.removeItem('authToken');
            localStorage.removeItem('authUser');
            setToken(null);
            setUser(null);
            return;
          }
          if (!res.ok) {
            return;
          }
          const data = await res.json();
          setUser(data.user);
          localStorage.setItem('authUser', JSON.stringify(data.user));
        })
        .catch(() => {
        })
        .finally(() => setIsAuthLoading(false));
    } else {
      setIsAuthLoading(false);
    }
  }, []);

  const loginWithGoogle = async (credential: string) => {
    const referralCode = localStorage.getItem('pendingReferralCode') || '';
    const res = await fetch(`${API_URL}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential, referralCode })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Google login failed');
    }

    localStorage.removeItem('pendingReferralCode');
    localStorage.setItem('authToken', data.token);
    localStorage.setItem('authUser', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  };

  const loginWithGithub = async (code: string) => {
    const referralCode = localStorage.getItem('pendingReferralCode') || '';
    const res = await fetch(`${API_URL}/api/auth/github`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, referralCode })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'GitHub login failed');
    }

    localStorage.removeItem('pendingReferralCode');
    localStorage.setItem('authToken', data.token);
    localStorage.setItem('authUser', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  };

  const markTourCompleted = async () => {
    localStorage.setItem('cosync_dashboard_tour_done', 'true');
    setUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, hasCompletedTour: true };
      localStorage.setItem('authUser', JSON.stringify(updated));
      return updated;
    });
    if (!token) return;
    try {
      await fetch(`${API_URL}/api/auth/tour-complete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch {
    }
  };

  const loginAsGuest = (guestUser: AuthUser, guestToken: string) => {
    localStorage.setItem('authToken', guestToken);
    localStorage.setItem('authUser', JSON.stringify(guestUser));
    setToken(guestToken);
    setUser(guestUser);
  };

  const logout = () => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('authUser');
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, isAuthLoading, loginWithGoogle, loginWithGithub, loginAsGuest, markTourCompleted, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
