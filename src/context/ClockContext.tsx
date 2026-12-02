import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { type ClockSnapshot, getClockSnapshot } from '../utils/date';
import { useAuth } from './AuthContext';

interface ClockContextValue {
  clock: ClockSnapshot;
  timezone: string;
  timeFormat: '12h' | '24h';
  dayRolloverCount: number;
}

const ClockContext = createContext<ClockContextValue | null>(null);

export function ClockProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const browserTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC';

  const timezone = user?.timezone || browserTz;
  const timeFormat = user?.timeFormat || '12h';

  const [clock, setClock] = useState<ClockSnapshot>(() =>
    getClockSnapshot(timezone, timeFormat),
  );
  const [dayRolloverCount, setDayRolloverCount] = useState(0);
  const prevDateRef = useRef(clock.dateStr);

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const update = () => {
      const next = getClockSnapshot(timezone, timeFormat);
      setClock(next);
      if (prevDateRef.current !== next.dateStr) {
        prevDateRef.current = next.dateStr;
        setDayRolloverCount((c) => c + 1);
      }
    };

    const startTicker = () => {
      if (intervalId !== null) return;
      update();
      intervalId = setInterval(update, 1000);
    };

    const stopTicker = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        startTicker();
      } else {
        stopTicker();
      }
    };

    if (document.visibilityState === 'visible') {
      startTicker();
    } else {
      update();
    }

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopTicker();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [timezone, timeFormat]);

  return (
    <ClockContext.Provider value={{ clock, timezone, timeFormat, dayRolloverCount }}>
      {children}
    </ClockContext.Provider>
  );
}

export function useClock() {
  const ctx = useContext(ClockContext);
  if (!ctx) throw new Error('useClock must be used within ClockProvider');
  return ctx;
}
