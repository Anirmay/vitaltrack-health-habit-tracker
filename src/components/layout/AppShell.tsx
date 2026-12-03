import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { TopBar } from './TopBar';
import { flushOfflineMutations, getPendingMutationCount } from '../../utils/offlineQueue';
import { buildApiUrl, getNativeAuthHeaders, isNativeCapacitor } from '../../utils/api';
import { getLocalStorageStats } from '../../utils/localDb';
import { syncWithCloud } from '../../utils/syncEngine';
import { type AppUpdateInfo, notifyUpdateIfAvailable } from '../../utils/appVersion';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export function AppShell() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const { user } = useAuth();
  const { showToast } = useToast();
  const syncInFlightRef = useRef(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const { pathname } = useLocation();

  // Ensure every page navigation opens at the very top smoothly
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [pathname]);

  const computePendingTotal = useCallback(async () => {
    if (!user) return 0;
    const [legacyCount, localStats] = await Promise.all([
      getPendingMutationCount(),
      getLocalStorageStats(user.id),
    ]);
    return legacyCount + localStats.pendingSyncCount;
  }, [user]);

  const syncPending = useCallback(async () => {
    if (!user || syncInFlightRef.current) return;
    const count = await computePendingTotal();
    setPendingCount(count);
    if (count > 0 && navigator.onLine) {
      syncInFlightRef.current = true;
      setIsSyncing(true);
      try {
        const res = await flushOfflineMutations(
          user.id,
          buildApiUrl,
          getNativeAuthHeaders(),
        );
        const cloudRes = await syncWithCloud(user.id, 'normal');
        const totalSynced = res.synced + cloudRes.pushed;
        setPendingCount(await computePendingTotal());
        if (totalSynced > 0) {
          showToast(`Synced ${totalSynced} offline update${totalSynced > 1 ? 's' : ''}.`, 'success');
          window.dispatchEvent(new CustomEvent('vitaltrack:synced'));
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    }
  }, [user, showToast, computePendingTotal]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncPending();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleQueueUpdated = async () => {
      const nextCount = await computePendingTotal();
      setPendingCount(nextCount);
      if (nextCount > 0 && navigator.onLine) {
        void syncPending();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('vitaltrack:queue-updated', handleQueueUpdated);

    syncPending();

    if (isNativeCapacitor() && navigator.onLine) {
      notifyUpdateIfAvailable().then((info) => {
        if (info?.updateAvailable) setUpdateInfo(info);
      });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('vitaltrack:queue-updated', handleQueueUpdated);
    };
  }, [syncPending, computePendingTotal]);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070a10] text-slate-900 dark:text-slate-100">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          isOnline={isOnline}
          pendingCount={pendingCount}
          isSyncing={isSyncing}
        />

        {updateInfo?.updateAvailable && !dismissedUpdate && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-3 max-w-7xl rounded-2xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-medium text-violet-700 dark:text-violet-200">
              VitalTrack <strong>{updateInfo.tagName}</strong> is available!
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={updateInfo.downloadUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Update APK</span>
              </a>
              <button
                type="button"
                onClick={() => setDismissedUpdate(true)}
                className="p-1 text-slate-400 hover:text-slate-200"
                aria-label="Dismiss update notice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <main
          ref={mainRef}
          className="flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 max-w-7xl w-full mx-auto"
        >
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
