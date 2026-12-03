import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ClockProvider } from './context/ClockContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { isNativeCapacitor } from './utils/api';
import {
  clearSavedRouteScrollPosition,
  consumeTopModalBackHandler,
  getSavedRouteScrollPosition,
  isMainTabPath,
  saveRouteScrollPosition,
} from './utils/backNavigation';
import { VitalTrackAlarmBridge } from './utils/nativePlugins';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const MealPage = lazy(() =>
  import('./pages/MealPage').then((m) => ({ default: m.MealPage })),
);
const ProteinPage = lazy(() =>
  import('./pages/ProteinPage').then((m) => ({ default: m.ProteinPage })),
);
const ExercisePage = lazy(() =>
  import('./pages/ExercisePage').then((m) => ({ default: m.ExercisePage })),
);
const RemindersPage = lazy(() =>
  import('./pages/RemindersPage').then((m) => ({ default: m.RemindersPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);

function PageLoader() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
    </div>
  );
}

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

function NativeAlarmSync() {
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user || !isNativeCapacitor()) return;

    let active = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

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

    const scheduleSync = (force = false) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void syncAndroidLocalReminders(user.id, force);
      }, 350);
    };

    const onDirty = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        columnId?: string;
        recordDate?: string;
        completed?: boolean;
      }>).detail;
      if (detail?.columnId && detail?.recordDate && typeof detail.completed === 'boolean') {
        updateCachedTaskCompletion(user.id, detail.columnId, detail.recordDate, detail.completed);
      }
      scheduleSync(true);
    };

    const onSynced = () => scheduleSync(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        scheduleSync(false);
      }
    };
    const onNativeUpdated = () => {
      window.dispatchEvent(new CustomEvent('vitaltrack:synced'));
      scheduleSync(true);
    };

    window.addEventListener('vitaltrack:reminders-dirty', onDirty);
    window.addEventListener('vitaltrack:synced', onSynced);
    window.addEventListener('vitaltrackNativeUpdated', onNativeUpdated);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('vitaltrack:reminders-dirty', onDirty);
      window.removeEventListener('vitaltrack:synced', onSynced);
      window.removeEventListener('vitaltrackNativeUpdated', onNativeUpdated);
      document.removeEventListener('visibilitychange', onVisible);
      void listenerPromise.then((h) => h.remove());
    };
  }, [user, navigate]);

  return null;
}

import {
  requestNativeLocalPermissions,
  syncAndroidLocalReminders,
  updateCachedTaskCompletion,
} from './utils/localReminders';

function BackNavigationController() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const prevPathRef = React.useRef(pathname);
  const stackRef = React.useRef<string[]>([]);
  const goingBackRef = React.useRef(false);
  const lastExitPressRef = React.useRef(0);

  // Track route changes to preserve scroll on main/secondary pages & build clean return stack
  useEffect(() => {
    const prevPath = prevPathRef.current;
    if (prevPath !== pathname) {
      if (!goingBackRef.current && !isMainTabPath(pathname)) {
        // Navigating forward into a secondary page: remember origin + scrollY
        stackRef.current.push(prevPath);
      } else if (isMainTabPath(pathname) && !goingBackRef.current) {
        // Switched to a main tab via BottomNav/Sidebar: clear any old return stack
        stackRef.current = [];
      }

      if (goingBackRef.current) {
        goingBackRef.current = false;
        const savedY = getSavedRouteScrollPosition(pathname) ?? 0;
        clearSavedRouteScrollPosition(pathname);
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedY, left: 0, behavior: 'auto' });
          document.documentElement.scrollTop = savedY;
        });
      } else {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document.documentElement.scrollTop = 0;
      }
      prevPathRef.current = pathname;
    }
  }, [pathname]);

  // Continuously keep current route's scroll position stored while browsing so secondary->main restores accurately
  useEffect(() => {
    const onScroll = () => {
      saveRouteScrollPosition(prevPathRef.current, window.scrollY || document.documentElement.scrollTop || 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Single native Back listener (no duplicate listeners)
  useEffect(() => {
    const handleBack = () => {
      // 1. Always close topmost open modal / sheet / dialog / calendar picker first
      if (consumeTopModalBackHandler()) {
        return;
      }

      // 2. If on a secondary page, return to previous originating page cleanly (preserving scroll)
      const current = prevPathRef.current;
      if (!isMainTabPath(current) && current !== '/login' && !current.startsWith('/reset-password')) {
        const target =
          stackRef.current.pop() ||
          (current.startsWith('/settings/') ? '/settings' : '/');
        goingBackRef.current = true;
        navigate(target, { replace: true });
        return;
      }

      // 3. On one of the 5 main pages (or login): require 2nd press within 2 seconds to exit
      const now = Date.now();
      if (now - lastExitPressRef.current < 2000) {
        lastExitPressRef.current = 0;
        if (isNativeCapacitor()) {
          void VitalTrackAlarmBridge.exitApp();
        }
      } else {
        lastExitPressRef.current = now;
        if (isNativeCapacitor()) {
          void VitalTrackAlarmBridge.showNativeToast({
            message: 'Press back again to exit.',
          });
        } else {
          showToast('Press back again to exit.', 'info');
        }
      }
    };

    window.addEventListener('vitaltrackBackPressed', handleBack);
    return () => window.removeEventListener('vitaltrackBackPressed', handleBack);
  }, [navigate, showToast]);

  return null;
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ClockProvider>
            <BrowserRouter>
              <BackNavigationController />
              <NativeAlarmSync />
              <Suspense fallback={<PageLoader />}>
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
                    <Route path="/reminders" element={<RemindersPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/settings/:section" element={<SettingsPage />} />
                    <Route path="/profile" element={<ProfilePage />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </ClockProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
