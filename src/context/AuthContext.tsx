import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserProfile } from '../types';
import { apiRequest, setNativeSessionToken } from '../utils/api';
import { clearUserOfflineData, setOfflineQueueUserId } from '../utils/offlineQueue';
import { cancelAllAndroidLocalReminders } from '../utils/localReminders';
import { useTheme } from './ThemeContext';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const { setTheme } = useTheme();

  const setUser: React.Dispatch<React.SetStateAction<UserProfile | null>> = useCallback(
    (action) => {
      setUserState((prev) => {
        const next = typeof action === 'function' ? action(prev) : action;
        setOfflineQueueUserId(next?.id ?? null);
        if (prev?.id && next?.id && prev.id !== next.id) {
          void clearUserOfflineData().then(() => setOfflineQueueUserId(next.id));
        }
        return next;
      });
    },
    [],
  );

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: UserProfile }>('/api/auth/me');
      setUser(data.user);
      setTheme(data.user.theme);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [setTheme, setUser]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    const prevId = user?.id;
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setNativeSessionToken(null);
      await clearUserOfflineData();
      await cancelAllAndroidLocalReminders(prevId);
      setUser(null);
    }
  }, [setUser, user?.id]);

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
