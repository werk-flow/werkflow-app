'use client';

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';

// A page's primary action button sits in the static PageHeader, while the
// dialog it opens lives in the suspended content because it needs the loaded
// data. This pair shares the open flag across that Suspense boundary so the
// header paints before the data arrives (/auftraege, /arbeitsvorlagen). A
// region whose read failed never mounts that dialog, so it renders
// `PageActionUnavailable` and the button hides until the region loads.

/** A dialog that loads on demand (`lazyDialog`): its download and whether an open waits for it. */
type PageActionLoader = { preload: () => void; waiting: boolean };

interface PageActionState {
  open: boolean;
  setOpen: (open: boolean) => void;
  setLoader: (loader: PageActionLoader | null) => void;
  unavailable: boolean;
  setUnavailable: (unavailable: boolean) => void;
}

const PageActionContext = createContext<PageActionState | null>(null);
// Only the button reads the loader, so registering it never re-renders the page content.
const PageActionLoaderContext = createContext<PageActionLoader | null>(null);

/** Forget the previous list's action on navigation. Its cleanup must not clear the new list's loader. */
function useActionValue<T>(scope: string | undefined, initial: T): [T, (value: T) => void] {
  const [state, setState] = useState({ scope, value: initial });
  if (state.scope !== scope) setState({ scope, value: initial });
  const update = useCallback(
    (value: T) => {
      setState((current) =>
        current.scope === scope && current.value !== value ? { scope, value } : current,
      );
    },
    [scope],
  );
  return [state.scope === scope ? state.value : initial, update];
}

export function PageActionProvider({
  children,
  createScope,
}: {
  children: ReactNode;
  createScope?: string | undefined;
}) {
  const [open, setOpen] = useActionValue(createScope, false);
  const [loader, setLoader] = useActionValue<PageActionLoader | null>(createScope, null);
  const [unavailable, setUnavailable] = useActionValue(createScope, false);
  const value = useMemo<PageActionState>(
    () => ({ open, setOpen, setLoader, unavailable, setUnavailable }),
    [open, setOpen, setLoader, unavailable, setUnavailable],
  );
  // A scoped list accepts a click before its content can register the dialog loader.
  const queued = createScope !== undefined && open && !loader;
  return (
    <PageActionContext.Provider value={value}>
      <PageActionLoaderContext.Provider value={queued ? queuedLoader : loader}>
        {children}
      </PageActionLoaderContext.Provider>
    </PageActionContext.Provider>
  );
}

export function usePageAction(): PageActionState {
  const state = useContext(PageActionContext);
  if (!state) {
    throw new Error('usePageAction must be used inside a PageActionProvider.');
  }
  return state;
}

/**
 * Hands the header button a dialog that loads on demand: the button starts the
 * download on hover, focus or press, and shows pending while an open waits for it.
 */
export function usePageActionLoader(preload: (() => void) | null, waiting: boolean): void {
  const { setLoader } = usePageAction();
  useLayoutEffect(() => {
    setLoader(preload ? { preload, waiting } : null);
    return () => setLoader(null);
  }, [setLoader, preload, waiting]);
}

/** Keep the slot occupied and the trigger busy until the dialog's data arrives. */
const queuedLoader = { preload: () => undefined, waiting: true };
export function PageActionLoading(): null {
  usePageActionLoader(queuedLoader.preload, true);
  return null;
}

/**
 * Rendered by a region whose read failed in place of its content: the dialog
 * the header button opens lives in that content, so the button hides until the
 * region loads again.
 */
export function PageActionUnavailable(): null {
  const { setUnavailable } = usePageAction();
  useLayoutEffect(() => {
    setUnavailable(true);
    return () => setUnavailable(false);
  }, [setUnavailable]);
  return null;
}

/**
 * The button that opens the page's primary dialog; hidden while no dialog can mount. The header's is
 * filled; an empty list offers the same step as `variant="outline"`.
 */
export function PageActionButton({
  className,
  variant,
  size = 'default',
  children,
}: {
  className?: string;
  variant?: 'outline';
  size?: 'default' | 'form-submit';
  children: ReactNode;
}) {
  const { setOpen, unavailable } = usePageAction();
  const loader = useContext(PageActionLoaderContext);
  const hydrated = useHydrated();
  const preload = loader?.preload;
  if (unavailable) return null;
  return (
    <Button
      className={className}
      variant={variant}
      size={size}
      disabled={!hydrated}
      pending={loader?.waiting ?? false}
      onPointerEnter={preload}
      onFocus={preload}
      onPointerDown={preload}
      onClick={() => setOpen(true)}
    >
      {children}
    </Button>
  );
}

// The document library's header menu calls handlers that only exist once the
// library has loaded (upload inputs, the folder dialog), so an open flag is
// not enough. The static header renders an empty slot and the suspended
// content portals its actions into it: the title paints first, the actions
// arrive with the data they need.

type SlotElement = HTMLElement | null;
type PageHeaderSlots = { slot: SlotElement; phoneSlot: SlotElement };
type RegisterPageHeaderSlots = {
  setSlot: (slot: SlotElement) => void;
  setPhoneSlot: (slot: SlotElement) => void;
};

const PageHeaderSlotContext = createContext<PageHeaderSlots | null>(null);
// Only the slot registers itself, so its own element never draws the header again.
const RegisterPageHeaderSlotContext = createContext<RegisterPageHeaderSlots | null>(null);

export function PageHeaderSlotProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<SlotElement>(null);
  const [phoneSlot, setPhoneSlot] = useState<SlotElement>(null);
  const slots = useMemo<PageHeaderSlots>(() => ({ slot, phoneSlot }), [slot, phoneSlot]);
  // React detaches the slot whenever it hides the page. An urgent update would hide a page whose code is
  // still under way, and so detach the slot again, until React gives up. A transition keeps the page.
  const register = useMemo<RegisterPageHeaderSlots>(
    () => ({
      setSlot: (element) => startTransition(() => setSlot(element)),
      setPhoneSlot: (element) => startTransition(() => setPhoneSlot(element)),
    }),
    [],
  );
  return (
    <RegisterPageHeaderSlotContext.Provider value={register}>
      <PageHeaderSlotContext.Provider value={slots}>{children}</PageHeaderSlotContext.Provider>
    </RegisterPageHeaderSlotContext.Provider>
  );
}

/** A summary reserves its line before hydration and while the count is unavailable. */
export function PageHeaderSlot({ phone = false, summary = false }: { phone?: boolean; summary?: boolean }) {
  const register = useContext(RegisterPageHeaderSlotContext);
  return (
    <div
      ref={phone ? register?.setPhoneSlot : register?.setSlot}
      className={summary ? 'min-h-5' : 'contents'}
    />
  );
}

/** Renders its children into the header slot; nothing outside a provider (the org-switch overlay). */
export function PageHeaderActions({ phone = false, children }: { phone?: boolean; children: ReactNode }) {
  const slots = useContext(PageHeaderSlotContext);
  const slot = phone ? slots?.phoneSlot : slots?.slot;
  return slot ? createPortal(children, slot) : null;
}
