// When a settled capture of rendered acceptance waits for the app shell. Pure,
// so lib/testing/spec-support/acceptance-settle-plan.test.ts pins it; the
// browser callers carry it out through settleShell.

/**
 * `network-idle`: the Realtime join, the page's network idle and the drained
 * live reads and route refresh. `live-markers`: the same Realtime readiness
 * and drained reads, without network idle. The caller also proves the view's own ready state.
 */
export type ShellSettle = 'network-idle' | 'live-markers';

export type ShellSettlePlan = {
  /** Before the view's trigger is pressed, while the page holds no frame of it. */
  beforeOpen: ShellSettle | null;
  /** Before each image, with the view open. */
  whenReady: ShellSettle;
};

/**
 * A page or a tab settles the shell once it shows. A dialog settles it before
 * its trigger is pressed and, once open, waits on Realtime readiness, the markers and its
 * own settled layer (the PDF skeleton replaced by its frame): never on the
 * page's network idle while the dialog may hold a frame.
 * A framed page uses Realtime readiness, the markers and its own ready state from first load.
 *
 * Playwright counts a page network idle only once every frame is idle. A
 * main-frame request that starts and ends between two of its recounts (the
 * preview's PDF read) leaves the main frame's own idle unset without a new
 * timer; the next recount, the new frame's first idle, then takes the page's
 * idle away for good, until another request of the main frame. A settled shell
 * sends none, so the capture waited 60 s (werk-flow/werkflow-planning#757).
 */
export function shellSettlePlan(
  view: 'page' | 'tab' | 'dialog' | 'framed-page',
  route?: string,
): ShellSettlePlan {
  // A signed PDF can arrive after the initial frame check. The page still waits for its own ready state.
  const preview = route === '/einstellungen/dokumente' || route?.startsWith('/rechnungen/eingang/');
  if (view === 'framed-page' || (view === 'page' && preview))
    return { beforeOpen: null, whenReady: 'live-markers' };
  return view === 'dialog'
    ? { beforeOpen: 'network-idle', whenReady: 'live-markers' }
    : { beforeOpen: null, whenReady: 'network-idle' };
}
