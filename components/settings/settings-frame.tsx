'use client';

import { ChevronDown } from 'lucide-react';
import { memo, useRef, useState, type ReactNode } from 'react';

import { PlainButton } from '@/components/ui/plain-button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { AREA_PICKER_CLASS, SettingsNavGroups, type AreaPickerProps } from './settings-nav';
import { SettingsShell } from './settings-shell';

/**
 * The settings area with its working picker. The organization switch's loading screen uses SettingsShell
 * alone (settings-nav.tsx names the reason).
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
  return <SettingsShell picker={AreaPicker}>{children}</SettingsShell>;
}

const AreaPicker = memo(function AreaPicker({ groups, ariaLabel, onDismiss }: AreaPickerProps) {
  const [open, setOpen] = useState(false);
  const selected = useRef<string | null>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <PlainButton
          aria-label={ariaLabel}
          title={ariaLabel}
          className={cn(AREA_PICKER_CLASS, 'hover:bg-hover')}
        >
          <ChevronDown className="size-4" />
        </PlainButton>
      </SheetTrigger>
      <SheetContent
        size="panel"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (selected.current) event.preventDefault();
          onDismiss(selected.current);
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
});
