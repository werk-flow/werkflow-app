'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { skeletonProps } from '@/components/ui/skeleton';
import { useHydrated } from '@/hooks/use-hydrated';
import { useCalendarDrag } from './drag-engine/drag-engine';

interface ParkplatzButtonProps {
  count: number | 'loading' | null;
  isOpen: boolean;
  onToggle: () => void;
}

/**
 * The header's Parkplatz toggle is also a drop zone of the shared engine
 * (P1-24a): dragging any card over it parks the job, whether or not the
 * panel is open. The engine highlights the ghost; the button itself stays
 * quiet so the header never flashes.
 */
export const ParkplatzButton = forwardRef<HTMLButtonElement | null, ParkplatzButtonProps>(
  function ParkplatzButton({ count, isOpen, onToggle }, ref) {
    const { registerDropZone } = useCalendarDrag();
    const hydrated = useHydrated();
    const buttonRef = useRef<HTMLButtonElement>(null);
    useImperativeHandle<HTMLButtonElement | null, HTMLButtonElement | null>(ref, () => buttonRef.current);
    const available = count !== null;
    useEffect(() => {
      const element = buttonRef.current;
      if (!element || !available) return;
      return registerDropZone({ zone: 'parkplatz', element });
    }, [registerDropZone, available]);

    return (
      <Button
        ref={buttonRef}
        variant={isOpen ? 'selected' : 'link'}
        size="sm"
        className="px-0"
        onClick={onToggle}
        disabled={!hydrated}
        aria-label={
          typeof count === 'number' && count > 0
            ? `Parkplatz, ${count} ${count === 1 ? 'geparkter Auftrag' : 'geparkte Aufträge'}`
            : 'Parkplatz'
        }
        aria-pressed={isOpen}
        aria-busy={count === 'loading'}
        data-parkplatz-zone=""
      >
        {count === 'loading' ? (
          <>
            <span {...skeletonProps('h-4 w-2')} />
            geparkt
          </>
        ) : count === null ? (
          'Parkplatz'
        ) : (
          `${count} geparkt`
        )}
      </Button>
    );
  },
);
