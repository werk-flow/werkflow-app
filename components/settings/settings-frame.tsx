'use client';

import { ChevronDown } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';

import { PlainButton } from '@/components/ui/plain-button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { AREA_PICKER_CLASS, AreaPickerContext, SettingsNavGroups, focusDestination } from './settings-nav';
import { SettingsShell } from './settings-shell';
import { useSettingsNavigation } from './use-settings-header';

/**
 * The settings area with its working picker. The organization switch's loading screen uses SettingsShell
 * alone (settings-nav.tsx names the reason).
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
  return (
    <AreaPicker>
      <SettingsShell>{children}</SettingsShell>
    </AreaPicker>
  );
}

/** The sheet stands above the pages, so it stays open while a page replaces its loading screen and its button. */
function AreaPicker({ children }: { children: ReactNode }) {
  const { groups, ariaLabel } = useSettingsNavigation();
  const [open, setOpen] = useState(false);
  const selected = useRef<string | null>(null);
  const button = useMemo(
    () => (
      <SheetTrigger asChild>
        <PlainButton
          aria-label={ariaLabel}
          title={ariaLabel}
          // The page's own button takes the focus of the one that left with the loading screen.
          data-focus-key="settings-areas"
          className={cn(AREA_PICKER_CLASS, 'hover:bg-hover')}
        >
          <ChevronDown className="size-4" />
        </PlainButton>
      </SheetTrigger>
    ),
    [ariaLabel],
  );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <AreaPickerContext value={button}>{children}</AreaPickerContext>
      <SheetContent
        size="panel"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (selected.current) event.preventDefault();
          focusDestination(selected.current);
          selected.current = null;
        }}
      >
        <SheetTitle className="border-b p-4 pr-12">{ariaLabel}</SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <SettingsNavGroups
            groups={groups}
            select={(href) => {
              selected.current = href;
              setOpen(false);
            }}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
