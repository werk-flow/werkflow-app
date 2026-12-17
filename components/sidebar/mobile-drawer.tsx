'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
// The drawer needs enter and exit animations only: `m` with the DOM animation
// features keeps the full `motion` component out of every route's bundle.
import { AnimatePresence, LazyMotion, domAnimation, m } from 'framer-motion';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useProblemReportLauncher } from '@/components/problem-reports/problem-report-launcher';

/** Dismissal owns scroll locking and cancels touch compatibility clicks. */
function useDrawerDismissal(isOpen: boolean, onClose: () => void): void {
  // Close on escape key, unless a menu inside the drawer (the profile card's)
  // already consumed it to close itself.
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };

    const dismissTouch = (event: TouchEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-slot="mobile-drawer-overlay"]'))
        return;
      // Cancel the compatibility click before removing its touch target.
      event.preventDefault();
      onClose();
    };
    if (isOpen) {
      document.addEventListener('touchstart', dismissTouch, { capture: true, passive: false });
      document.addEventListener('keydown', handleEscape);
      // Prevent body scroll when drawer is open
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('touchstart', dismissTouch, true);
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);
}

/** The keyboard enters the open drawer at its close button and goes back to where it came from. */
function useDrawerFocus(isOpen: boolean): RefObject<HTMLButtonElement | null> {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    close.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [isOpen]);
  return close;
}

/**
 * The phone's menu drawer. `children` gets the press of the menu's
 * „Problem melden“ row: it closes the drawer, and the report starts once the
 * drawer has left the page, so the screenshot shows the page, not the menu.
 */
export function MobileDrawer({
  isOpen,
  onClose,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  children: (report: () => void) => ReactNode;
}) {
  const { start } = useProblemReportLauncher();
  const [reportOnExit, setReportOnExit] = useState(false);
  // A drawer opened again before it left cancels the report its row asked for.
  if (isOpen && reportOnExit) setReportOnExit(false);
  const report = useCallback(() => {
    setReportOnExit(true);
    onClose();
  }, [onClose]);

  useDrawerDismissal(isOpen, onClose);
  const closeButton = useDrawerFocus(isOpen);

  return (
    <LazyMotion features={domAnimation} strict>
      {isOpen && (
        <m.div
          data-slot="mobile-drawer-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch' && event.isPrimary && event.button === 0) {
              event.preventDefault();
              onClose();
            }
          }}
          onClick={onClose}
        />
      )}
      <AnimatePresence
        onExitComplete={() => {
          if (!reportOnExit) return;
          setReportOnExit(false);
          start();
        }}
      >
        {isOpen && (
          <>
            {/* Drawer */}
            <m.aside
              data-slot="mobile-drawer-content"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
              className="rail fixed top-0 left-0 z-50 flex h-full w-72 flex-col gap-1 border-r px-2.5 py-2 shadow-pop md:hidden"
            >
              {/* Close button */}
              <div className="absolute top-1 right-1 z-10">
                <Button
                  ref={closeButton}
                  variant="ghost"
                  size="icon"
                  label="Menü schließen"
                  onClick={onClose}
                  className="size-11"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {children(report)}
            </m.aside>
          </>
        )}
      </AnimatePresence>
    </LazyMotion>
  );
}
