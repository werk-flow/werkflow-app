'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle, Info, X } from 'lucide-react';

import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { usePressFeedback } from '@/components/ui/press-feedback-controller';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

/** One document controller shares the existing root feedback client entry. */
export function PressFeedback() {
  usePressFeedback();
  return null;
}

/**
 * The one feedback banner (feedback canon in the werkflow-design skill).
 * Top-center, dismissible, four variants. Timings live here, not at call
 * sites: 3 s standard, 5 s with an action button, `error` and `progress`
 * persist until dismissed or replaced.
 */

export type BannerVariant = 'success' | 'error' | 'info' | 'progress';

export type BannerState = {
  id: number;
  /** Show only on this pathname, including on return until dismissed or replaced. */
  page?: string;
  variant: BannerVariant;
  message: string;
  actionLabel?: string;
  /** Icon rendered inside the action button (e.g. Undo2 for „Rückgängig“). */
  actionIcon?: ReactNode;
  onAction?: () => void;
};

const STANDARD_DISMISS_MS = 3000;
const ACTION_DISMISS_MS = 5000;
const EXIT_ANIMATION_MS = 150;

function resolveAutoDismissMs(banner: Omit<BannerState, 'id'>): number | null {
  if (banner.variant === 'error' || banner.variant === 'progress') return null;
  return banner.actionLabel ? ACTION_DISMISS_MS : STANDARD_DISMISS_MS;
}

const VARIANT_CLASSES: Record<BannerVariant, string> = {
  success: 'bg-success-soft text-success-soft-foreground ring-success-line',
  error: 'bg-destructive-soft text-destructive-soft-foreground ring-destructive-line',
  info: 'bg-info-soft text-info-soft-foreground ring-info-line',
  progress: 'bg-background text-foreground ring-border',
};

function BannerIcon({ variant }: { variant: BannerVariant }) {
  if (variant === 'success') return <CheckCircle className="size-5 shrink-0" />;
  if (variant === 'error') return <AlertCircle className="size-5 shrink-0" />;
  if (variant === 'info') return <Info className="size-5 shrink-0" />;
  return <Spinner className="size-5 shrink-0" />;
}

function OnBannerPage(props: { page: string; children: ReactNode; elsewhere: ReactNode }) {
  return usePathname() === props.page ? props.children : props.elsewhere;
}

/** Presentational banner. Prefer `useBanner()`; use directly only in wrappers. */
export function Banner({
  banner,
  onDismiss,
  isExiting = false,
  elsewhere,
}: {
  banner: BannerState;
  onDismiss: () => void;
  isExiting?: boolean;
  elsewhere?: ReactNode;
}) {
  if (banner.page && isExiting) return null;
  const hasAction = Boolean(banner.actionLabel && banner.onAction);
  const content = (
    <div
      // CENTERING INVARIANT: `left-1/2 -translate-x-1/2` is the ONLY source
      // of horizontal centering. The banner keyframes in app/globals.css
      // animate opacity + translateY only and must never gain an x-shift —
      // Tailwind v4's translate utility (the `translate` property) COMPOSES
      // with the animation's `transform`, so an x-shift in the keyframes
      // pushes the banner off-center. Change neither side without the other.
      className={cn(
        'fixed left-1/2 top-4 z-[120] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2',
        isExiting ? 'animate-banner-out' : 'animate-banner-in',
      )}
      role={isExiting ? undefined : 'alert'}
      aria-live={isExiting ? 'off' : banner.variant === 'error' ? 'assertive' : 'polite'}
      aria-hidden={isExiting || undefined}
      inert={isExiting || undefined}
      data-banner-id={banner.id}
    >
      <div
        className={cn(
          'flex gap-3 rounded-lg px-4 py-3 shadow-float ring-1',
          hasAction ? 'items-start sm:items-center' : 'items-center',
          VARIANT_CLASSES[banner.variant],
        )}
      >
        <BannerIcon variant={banner.variant} />
        {/* Below `sm` the action stacks under the message, so the message
            keeps the full width instead of a one-word column beside it. */}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
          <p className="w-full min-w-0 break-words text-sm sm:flex-1">{banner.message}</p>
          {hasAction && (
            // A real button with an icon, not underlined text: the action (e.g.
            // „Rückgängig“) must read as a clickable control at a glance.
            <button
              type="button"
              onClick={() => {
                onDismiss();
                banner.onAction?.();
              }}
              className={cn(
                'focus-control inline-flex shrink-0 items-center gap-1.5 rounded-md border border-current/25 bg-background px-2.5 py-1 text-sm font-semibold transition-colors hover:bg-hover',
                PRESS_FEEDBACK_CLASS,
                FIELD_WORKER_TARGET_CLASS,
              )}
            >
              {banner.actionIcon}
              {banner.actionLabel}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          // Distinct from action buttons and dialog closes named „Schließen" —
          // two identical labels on one screen are ambiguous for screen
          // readers and break strict-mode test locators.
          aria-label="Hinweis schließen"
          className={cn(
            'inline-flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-hover hover:text-foreground focus-control',
            PRESS_FEEDBACK_CLASS,
            FIELD_WORKER_TARGET_CLASS,
            // Centers the 32 px close on the message's first 20 px line.
            hasAction && '-my-1.5 sm:my-0',
          )}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
  if (!banner.page) return content;
  return (
    <OnBannerPage page={banner.page} elsewhere={elsewhere}>
      {content}
    </OnBannerPage>
  );
}

type ShowBannerInput = Omit<BannerState, 'id' | 'page'> & {
  /** Override the encoded timing; `null` persists until dismissed/replaced. */
  autoDismissMs?: number | null;
  /** Wait behind other progress and persistent notices while they are visible. */
  yieldsToProgress?: true;
} & ({ page?: never } | { page: string; variant: 'info' });

/** One shown banner: `dispose` removes it, `dropAction` keeps its message without its action. */
type BannerHandle = { dispose: () => void; dropAction: () => void };

type BannerContextValue = {
  showBanner: (banner: ShowBannerInput) => () => void;
  /** `showBanner` for a wrapper that later drops the action of the banner it showed. */
  showBannerHandle: (banner: ShowBannerInput) => BannerHandle;
  dismissBanner: () => void;
};

const BannerContext = createContext<BannerContextValue | null>(null);

const ignoredBanner: BannerHandle = { dispose: () => {}, dropAction: () => {} };

type WaitingBanner = { input: ShowBannerInput; shown: BannerHandle | null; line: ReactNode };

/**
 * The oldest line can show on other pages without displacing a page's notice.
 * Keep it in the queue until the action ends or dismissal promotes it.
 */
function useWaitingBanners() {
  const waitingRef = useRef<WaitingBanner[]>([]);
  const [first, setFirst] = useState<ReactNode>(null);
  const showRef = useRef<(banner: ShowBannerInput) => BannerHandle>(() => ignoredBanner);
  const update = useCallback((queue: WaitingBanner[]) => {
    waitingRef.current = queue;
    setFirst(queue[0]?.line);
  }, []);
  const hold = useCallback(
    (input: ShowBannerInput, id: number): BannerHandle => {
      const dispose = () => {
        update(waitingRef.current.filter((entry) => entry !== waiting));
        waiting.shown?.dispose();
      };
      const line = <Banner key={id} banner={{ ...input, id }} onDismiss={dispose} />;
      const waiting: WaitingBanner = { input, shown: null, line };
      update([...waitingRef.current, waiting]);
      return { dispose, dropAction: () => waiting.shown?.dropAction() };
    },
    [update],
  );
  const showNext = useCallback(() => {
    const [waiting, ...rest] = waitingRef.current;
    if (!waiting) return;
    update(rest);
    waiting.shown = showRef.current(waiting.input);
  }, [update]);
  const showWith = useCallback((show: (banner: ShowBannerInput) => BannerHandle) => {
    showRef.current = show;
  }, []);
  return { hold, showNext, showWith, first };
}

export function BannerProvider({ children }: { children: ReactNode }) {
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [isExiting, setIsExiting] = useState(false);
  const [outgoing, setOutgoing] = useState<BannerState | null>(null);
  const currentRef = useRef<(BannerState & { persistent: boolean }) | null>(null);
  const outgoingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextIdRef = useRef(1);
  const autoDismissRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const exitRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { hold, showNext, showWith, first } = useWaitingBanners();

  const clearTimers = useCallback(() => {
    clearTimeout(autoDismissRef.current);
    clearTimeout(exitRef.current);
    clearTimeout(outgoingTimerRef.current);
  }, []);

  const dismissBanner = useCallback(() => {
    clearTimeout(autoDismissRef.current);
    setIsExiting(true);
    clearTimeout(exitRef.current);
    exitRef.current = setTimeout(() => {
      setBanner(null);
      currentRef.current = null;
      setIsExiting(false);
      showNext();
    }, EXIT_ANIMATION_MS);
  }, [showNext]);

  const showBannerHandle = useCallback(
    (banner: ShowBannerInput): BannerHandle => {
      const current = currentRef.current;
      if (banner.yieldsToProgress && current && (current.variant === 'progress' || current.persistent)) {
        return hold(banner, nextIdRef.current++);
      }
      const { autoDismissMs, ...input } = banner;
      clearTimers();
      setIsExiting(false);
      setOutgoing(current);
      const dismissAfter = autoDismissMs === undefined ? resolveAutoDismissMs(input) : autoDismissMs;
      const next = { ...input, id: nextIdRef.current++, persistent: dismissAfter === null };
      currentRef.current = next;
      setBanner(next);
      outgoingTimerRef.current = setTimeout(() => setOutgoing(null), EXIT_ANIMATION_MS);

      if (dismissAfter !== null) {
        autoDismissRef.current = setTimeout(dismissBanner, dismissAfter);
      }
      // Both belong to this message, never to a newer caller's feedback.
      return {
        dispose: () => {
          if (currentRef.current?.id === next.id) dismissBanner();
        },
        dropAction: () => {
          if (currentRef.current?.id !== next.id) return;
          const withoutAction: BannerState = { id: next.id, variant: next.variant, message: next.message };
          currentRef.current = { ...withoutAction, persistent: next.persistent };
          setBanner(withoutAction);
        },
      };
    },
    [clearTimers, dismissBanner, hold],
  );

  useEffect(() => showWith(showBannerHandle), [showWith, showBannerHandle]);

  useEffect(() => clearTimers, [clearTimers]);

  const value = useMemo(
    () => ({
      showBanner: (banner: ShowBannerInput) => showBannerHandle(banner).dispose,
      showBannerHandle,
      dismissBanner,
    }),
    [showBannerHandle, dismissBanner],
  );

  const active = { onDismiss: dismissBanner, isExiting, elsewhere: first };
  return (
    <BannerContext.Provider value={value}>
      {children}
      {outgoing && <Banner key={outgoing.id} banner={outgoing} onDismiss={() => {}} isExiting />}
      {banner && <Banner key={banner.id} banner={banner} {...active} />}
    </BannerContext.Provider>
  );
}

/**
 * Banners for the subtree that stays mounted. Confirmation its code shows after
 * the subtree unmounted, such as a save that answers after an organization
 * switch replaced the page, belongs to a page nobody sees any more and is
 * dropped. A failure still shows, without its action: a retry would run the
 * former page's write in the scope that replaced it. For the same reason a
 * failure the subtree showed before it unmounted loses its action and keeps
 * its message. Progress and page-specific banners leave with the subtree.
 *
 * The scope ends in the commit that removes it, not in passive cleanup: a save
 * answering between that commit and its passive effects already counts as late.
 */
export function BannerScope({ children }: { children: ReactNode }) {
  const outer = useBanner();
  const mountedRef = useRef(true);
  /** What the scope's end does to each banner it forwarded: dispose a progress, drop a retry. */
  const endingsRef = useRef(new Set<() => void>());
  useLayoutEffect(() => {
    mountedRef.current = true;
    const endings = endingsRef.current;
    return () => {
      mountedRef.current = false;
      // Each ending checks its message id, so a newer banner stays.
      for (const end of endings) end();
      endings.clear();
    };
  }, []);
  const value = useMemo<BannerContextValue>(() => {
    const showBannerHandle = (banner: ShowBannerInput): BannerHandle => {
      if (!mountedRef.current) {
        if (banner.variant !== 'error') return ignoredBanner;
        return outer.showBannerHandle({ variant: banner.variant, message: banner.message });
      }
      const handle = outer.showBannerHandle(banner);
      const remove = banner.variant === 'progress' || banner.page;
      const end = remove ? handle.dispose : banner.onAction ? handle.dropAction : undefined;
      if (!end) return handle;
      const endings = endingsRef.current;
      endings.add(end);
      return {
        dispose: () => {
          endings.delete(end);
          handle.dispose();
        },
        dropAction: handle.dropAction,
      };
    };
    return {
      showBanner: (banner) => showBannerHandle(banner).dispose,
      showBannerHandle,
      dismissBanner: () => {
        if (mountedRef.current) outer.dismissBanner();
      },
    };
  }, [outer]);
  return <BannerContext.Provider value={value}>{children}</BannerContext.Provider>;
}

/** The banners where a provider exists; a hook that also runs outside one (`useServerAction`) reads this. */
export function useOptionalBanner(): BannerContextValue | null {
  return useContext(BannerContext);
}

export function useBanner(): BannerContextValue {
  const context = useContext(BannerContext);
  if (!context) {
    throw new Error('useBanner requires a BannerProvider in the tree.');
  }
  return context;
}

/**
 * Post-redirect confirmation: watches a URL search param, shows a success
 * banner once, and strips the param. The delete flows' „redirect + green
 * banner" convention, on the shared primitive.
 *
 * Pages must render this inside a Suspense boundary (useSearchParams).
 */
export function UrlFlashBanner({
  paramKey,
  messageTemplate,
  variant = 'success',
}: {
  /** The URL search param key to watch (e.g. "deleted_job"). */
  paramKey: string;
  /** Message template; `{name}` is replaced with the param value. */
  messageTemplate: string;
  /** Post-redirect confirmations are green; `info` covers neutral notices. */
  variant?: 'success' | 'info';
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const paramValue = searchParams.get(paramKey);

  const [banner, setBanner] = useState<BannerState | null>(null);
  const [isExiting, setIsExiting] = useState(false);
  // The banner derives from the param during render, never in an effect. An
  // effect that runs in a hydration commit inherits that commit's priority:
  // at idle priority its update waited behind the page's background work,
  // the param was stripped meanwhile, and the confirmation never showed.
  const [shownParam, setShownParam] = useState<string | null>(null);
  if (paramValue !== shownParam) {
    setShownParam(paramValue);
    if (paramValue) {
      setBanner({
        id: (banner?.id ?? 0) + 1,
        variant,
        message: messageTemplate.replace('{name}', paramValue),
      });
      setIsExiting(false);
    }
  }

  const dismiss = useCallback(() => setIsExiting(true), []);

  useEffect(() => {
    if (!paramValue) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(paramKey);
    router.replace(url.pathname + url.search, { scroll: false });
  }, [paramValue, paramKey, router]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(dismiss, STANDARD_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [banner, dismiss]);

  // A banner arriving during the exit sets `isExiting` back and cancels the removal.
  useEffect(() => {
    if (!isExiting) return;
    const timer = setTimeout(() => {
      setBanner(null);
      setIsExiting(false);
    }, EXIT_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [isExiting]);

  if (!banner) return null;
  return <Banner key={banner.id} banner={banner} onDismiss={dismiss} isExiting={isExiting} />;
}
