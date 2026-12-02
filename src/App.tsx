import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNativeCapacitor } from './utils/api';
import {
  requestNativeLocalPermissions,
  syncAndroidLocalReminders,
  updateCachedTaskCompletion,
} from './utils/localReminders';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ClockProvider } from './context/ClockContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { MealPage } from './pages/MealPage';
import { ProteinPage } from './pages/ProteinPage';
import { ExercisePage } from './pages/ExercisePage';
import { SettingsPage } from './pages/SettingsPage';
import { ProfilePage } from './pages/ProfilePage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#070a10]">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#070a10]">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function NativePushSync() {
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user || !isNativeCapacitor()) return;

    let active = true;
    const init = async () => {
      try {
        await requestNativeLocalPermissions();
        if (active) {
          await syncAndroidLocalReminders(user.id);
        }
      } catch {
        // Ignore if permissions denied
      }
    };
    void init();

    const listenerPromise = LocalNotifications.addListener(
      'localNotificationActionPerformed',
      (action) => {
        const url = action.notification.extra?.url;
        if (typeof url === 'string' && url.startsWith('/')) {
          navigate(url);
        }
      },
    );

    const onDirty = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        columnId?: string;
        recordDate?: string;
        completed?: boolean;
      }>).detail;
      if (detail?.columnId && detail?.recordDate && typeof detail.completed === 'boolean') {
        updateCachedTaskCompletion(user.id, detail.columnId, detail.recordDate, detail.completed);
      }
      void syncAndroidLocalReminders(user.id);
    };

    const onSynced = () => void syncAndroidLocalReminders(user.id);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncAndroidLocalReminders(user.id);
      }
    };

    window.addEventListener('vitaltrack:reminders-dirty', onDirty);
    window.addEventListener('vitaltrack:synced', onSynced);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      window.removeEventListener('vitaltrack:reminders-dirty', onDirty);
      window.removeEventListener('vitaltrack:synced', onSynced);
      document.removeEventListener('visibilitychange', onVisible);
      void listenerPromise.then((h) => h.remove());
    };
  }, [user, navigate]);

  return null;
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ClockProvider>
            <BrowserRouter>
              <NativePushSync />
              <Routes>
                <Route
                  path="/login"
                  element={
                    <PublicOnlyRoute>
                      <AuthPage />
                    </PublicOnlyRoute>
                  }
                />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route
                  element={
                    <ProtectedRoute>
                      <AppShell />
                    </ProtectedRoute>
                  }
                >
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/meal" element={<MealPage />} />
                  <Route path="/protein" element={<ProteinPage />} />
                  <Route path="/exercise" element={<ExercisePage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </ClockProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
