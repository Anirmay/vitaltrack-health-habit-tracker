import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserProfile } from '../types';
import {
  ApiError,
  apiRequest,
  bumpAuthEpoch,
  getNativeSessionToken,
  setNativeSessionToken,
} from '../utils/api';
import {
  clearLocalAuthSession,
  getLocalAuthSession,
  saveLocalAuthSession,
} from '../utils/localDb';
import { clearUserOfflineData, setOfflineQueueUserId } from '../utils/offlineQueue';
import { syncWithCloud } from '../utils/syncEngine';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const persistSession = useCallback(async (u: UserProfile) => {
    setOfflineQueueUserId(u.id);
    const token = getNativeSessionToken();
    await saveLocalAuthSession(u, token);
  }, []);

  const refreshUser = useCallback(async () => {
    // 1. Load locally stored SQLite / IndexedDB profile immediately so offline startup never blocks
    const localSession = await getLocalAuthSession();
    if (localSession.token && !getNativeSessionToken()) {
      setNativeSessionToken(localSession.token);
    }
    if (localSession.profile) {
      setUser(localSession.profile);
      setOfflineQueueUserId(localSession.profile.id);
      setLoading(false);
    }

    // 2. If offline, stop here cleanly without forced logout or spinner
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      return;
    }

    // 3. Revalidate with server in background if online
    try {
      const data = await apiRequest<{ user: UserProfile | null }>('/api/auth/me');
      if (data.user) {
        setUser(data.user);
        await persistSession(data.user);
        // Migrate/merge cloud <-> local safely
        void syncWithCloud(data.user.id, 'normal');
      } else if (!localSession.profile) {
        setUser(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        await clearLocalAuthSession(false, localSession.userId || undefined);
        await clearUserOfflineData();
      }
      // Network/timeout/sleeping backend: keep local session active!
    } finally {
      setLoading(false);
    }
  }, [persistSession]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Whenever setUser updates user (e.g. login/signup/profile edit), persist locally immediately
  useEffect(() => {
    if (user) {
      void persistSession(user);
    }
  }, [user, persistSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('vitaltrack:unauthorized', onUnauthorized);
    return () => window.removeEventListener('vitaltrack:unauthorized', onUnauthorized);
  }, []);

  const logout = useCallback(async () => {
    const currentId = user?.id;
    bumpAuthEpoch();
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Offline logout still succeeds locally
    }
    setNativeSessionToken(null);
    await clearLocalAuthSession(false, currentId);
    await clearUserOfflineData();
    setUser(null);
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, loading, setUser, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
