import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { TopBar } from './TopBar';
import { flushOfflineMutations, getPendingMutationCount } from '../../utils/offlineQueue';
import { buildApiUrl, getNativeAuthHeaders } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function AppShell() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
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
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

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

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('vitaltrack:queue-updated', handleQueueUpdated);

    syncPending();

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('vitaltrack:queue-updated', handleQueueUpdated);
    };
  }, [syncPending]);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      showToast('VitalTrack installed!', 'success');
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070a10] text-slate-900 dark:text-slate-100">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        canInstall={Boolean(installPrompt) && !isStandalone}
        onInstallApp={handleInstallApp}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          isOnline={isOnline}
          pendingCount={pendingCount}
          isSyncing={isSyncing}
          canInstall={Boolean(installPrompt) && !isStandalone}
          onInstallApp={handleInstallApp}
        />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Outlet context={{ canInstall: Boolean(installPrompt) && !isStandalone, onInstallApp: handleInstallApp, isStandalone }} />
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
