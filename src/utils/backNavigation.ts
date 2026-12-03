import { useEffect, useRef } from 'react';

type BackHandler = () => void;

const modalBackStack: { id: number; handler: BackHandler }[] = [];
let nextHandlerId = 1;

export const MAIN_TAB_PATHS = ['/', '/meal', '/protein', '/exercise', '/reminders'] as const;

export function isMainTabPath(pathname: string): boolean {
  return (MAIN_TAB_PATHS as readonly string[]).includes(pathname);
}

/**
 * Registers a LIFO back handler for an open modal, bottom sheet, dialog, or overlay.
 * When Android Back is pressed, the topmost registered handler is invoked first.
 */
export function useRegisterBackHandler(active: boolean, onBack: BackHandler): void {
  const cbRef = useRef(onBack);
  cbRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const id = nextHandlerId++;
    const entry = { id, handler: () => cbRef.current() };
    modalBackStack.push(entry);
    return () => {
      const idx = modalBackStack.findIndex((x) => x.id === id);
      if (idx >= 0) modalBackStack.splice(idx, 1);
    };
  }, [active]);
}

export function consumeTopModalBackHandler(): boolean {
  const top = modalBackStack[modalBackStack.length - 1];
  if (!top) return false;
  top.handler();
  return true;
}

// Per-route scroll positions for secondary->main return restoration
const savedScrollPositions = new Map<string, number>();

export function saveRouteScrollPosition(pathname: string, scrollY: number): void {
  savedScrollPositions.set(pathname, scrollY);
}

export function getSavedRouteScrollPosition(pathname: string): number | undefined {
  return savedScrollPositions.get(pathname);
}

export function clearSavedRouteScrollPosition(pathname: string): void {
  savedScrollPositions.delete(pathname);
}

export function triggerBackNavigation(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vitaltrackBackPressed'));
  }
}
