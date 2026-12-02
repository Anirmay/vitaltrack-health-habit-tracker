import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { TopBar } from './TopBar';
import { flushOfflineMutations, getPendingMutationCount } from '../../utils/offlineQueue';
import { buildApiUrl, getNativeAuthHeaders, isNativeCapacitor } from '../../utils/api';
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

  const syncPending = useCallback(async () => {
    if (!user || syncInFlightRef.current) return;
    const count = await getPendingMutationCount();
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
        setPendingCount(res.remaining);
        if (res.synced > 0) {
          showToast(`Synced ${res.synced} offline update${res.synced > 1 ? 's' : ''}.`, 'success');
          window.dispatchEvent(new CustomEvent('vitaltrack:synced'));
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    }
  }, [user, showToast]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncPending();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleQueueUpdated = async () => {
      setPendingCount(await getPendingMutationCount());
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
  }, [syncPending]);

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

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
