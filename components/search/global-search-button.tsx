'use client';

import { memo, useCallback, useEffect, useState } from 'react';
// eslint-disable-next-line no-restricted-syntax -- the opener of the search dialog is a button, not a field: the dialog's own field is SearchInput
import { Search } from 'lucide-react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import { useAnyDialogOpen } from '@/components/ui/open-dialog-context';
import { useHydrated } from '@/hooks/use-hydrated';
import type { GlobalSearchDialogProps } from './global-search-dialog';

// The header search's opener in the app shell. The dialog, its reads and its
// results load on the first intent (hover, focus, press, the shortcut), so no
// page's cold start and no clock action carries them.

const searchDialog = lazyDialog<GlobalSearchDialogProps>(() =>
  import('./global-search-dialog').then((module) => module.GlobalSearchDialog),
);

/** Ctrl+K, or Cmd+K on a Mac, opens the search from anywhere on the desktop. */
function useSearchShortcut(enabled: boolean, open: () => void): void {
  const anotherDialogOpen = useAnyDialogOpen();
  useEffect(() => {
    if (!enabled || anotherDialogOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'k' || event.defaultPrevented || event.repeat) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      open();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled, anotherDialogOpen, open]);
}

/** The keys of the shortcut as this machine's keyboard names them. */
function ShortcutKeys() {
  const keys = navigator.userAgent.includes('Mac') ? ['⌘', 'K'] : ['Strg', 'K'];
  return (
    <span aria-hidden="true" className="flex gap-0.5">
      {keys.map((key) => (
        <span key={key} className="rounded-xs bg-background px-1.5 py-0.5 text-2xs font-medium">
          {key}
        </span>
      ))}
    </span>
  );
}

/**
 * „Suchen“: a field-like button under the organization switcher on the
 * desktop, an icon in the phone header. Before hydration it keeps its box
 * empty, so the server HTML carries no control without its events.
 */
export const GlobalSearchButton = memo(function GlobalSearchButton({
  placement,
}: {
  placement: 'header' | 'sidebar';
}) {
  const [open, setOpen] = useState(false);
  const waiting = searchDialog.useWaiting(open);
  const hydrated = useHydrated();
  const openSearch = useCallback((): void => {
    searchDialog.preload();
    setOpen(true);
  }, []);
  useSearchShortcut(placement === 'sidebar', openSearch);
  const intent = { onPointerEnter: searchDialog.preload, onFocus: searchDialog.preload };

  if (!hydrated) return <div className={placement === 'header' ? 'size-11' : 'h-8'} />;
  return (
    <>
      {placement === 'header' ? (
        <Button
          variant="ghost"
          size="icon"
          label="Suchen"
          className="size-11"
          pending={waiting}
          onClick={openSearch}
          {...intent}
        >
          <Search className="size-5" />
        </Button>
      ) : (
        <Button
          variant="selected"
          className="h-8 w-full justify-start gap-2 px-2 font-normal has-[>svg]:px-2"
          aria-keyshortcuts="Control+K Meta+K"
          pending={waiting}
          onClick={openSearch}
          {...intent}
        >
          <Search className="size-4 text-muted-foreground" />
          <span className="flex-1 text-left">Suchen</span>
          <ShortcutKeys />
        </Button>
      )}
      <searchDialog.Dialog open={open} onOpenChange={setOpen} />
    </>
  );
});

/**
 * „Chats durchsuchen“ beside the chat page's column heading: the same dialog, over the person's own chats
 * with WerkFlow KI only. Before hydration it keeps its box empty, as the header search does.
 */
export function ChatSearchButton() {
  const [open, setOpen] = useState(false);
  const waiting = searchDialog.useWaiting(open);
  const hydrated = useHydrated();
  if (!hydrated) return <div className="size-9" />;
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        label="Chats durchsuchen"
        pending={waiting}
        onClick={() => {
          searchDialog.preload();
          setOpen(true);
        }}
        onPointerEnter={searchDialog.preload}
        onFocus={searchDialog.preload}
      >
        <Search />
      </Button>
      <searchDialog.Dialog open={open} onOpenChange={setOpen} scope="chats" />
    </>
  );
}
