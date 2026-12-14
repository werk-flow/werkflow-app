import { expect, type Page, type Route } from '@playwright/test';
import { interceptsRequest, type StatePlan } from './acceptance-state-plan';
import { observed, watchInFlight, type InFlight } from './acceptance-in-flight';
import { nextFrames } from './layout-measure';

export const ALL_REQUESTS = '**/*';

// Chromium loses a request that starts while request interception turns off:
// it never reaches the server and never fails. Interception turns off when a
// page's last route goes, so the first capture of a page leaves this one in
// place until the page closes, and releasing a capture only takes its own
// handler out of the chain.
const keptIntercepting = new WeakSet<Page>();
const passThrough = (route: Route): Promise<void> => route.fallback();

/** Owns held requests until a capture releases them, in order or all at once. */
export class Interception {
  private origin: string | null = null;
  private navigations = 0;
  private readonly held: Route[] = [];
  private readonly navigationRoutes = new Set<Route>();
  private ordered = false;
  private flight: InFlight | null = null;

  constructor(
    private readonly page: Page,
    private readonly plan: StatePlan,
    private readonly path: string,
    private readonly navigation: 'target' | 'any' = 'target',
  ) {}

  private readonly handler = async (route: Route): Promise<void> => {
    const targetPath =
      this.navigation === 'any' ? decodeURIComponent(new URL(route.request().url()).pathname) : this.path;
    const kind = this.origin
      ? interceptsRequest(this.plan, observed(route.request()), { origin: this.origin, path: targetPath })
      : null;
    if (kind === null) return route.fallback();
    if (this.plan.response === 'abort') return route.abort('failed');
    if (kind === 'navigation') {
      this.navigations += 1;
      if (this.ordered) return route.continue();
      this.navigationRoutes.add(route);
    }
    this.held.push(route);
  };

  async install(): Promise<void> {
    this.flight = watchInFlight(this.page);
    if (!keptIntercepting.has(this.page)) {
      keptIntercepting.add(this.page);
      await this.page.route(ALL_REQUESTS, passThrough);
    }
    await this.page.route(ALL_REQUESTS, this.handler);
  }

  /** Starts intercepting; until then every request passes. */
  async arm(): Promise<void> {
    this.origin = new URL(this.page.url()).origin;
    if (this.origin === 'null') throw new Error('A state capture arms only on a loaded page of the app.');
  }

  heldNavigations(): number {
    return this.navigations;
  }

  /** Ends intercepting: every held request continues, and later requests pass. */
  async release(): Promise<void> {
    this.origin = null;
    await Promise.all(this.held.splice(0).map((route) => route.continue()));
    await this.page.unroute(ALL_REQUESTS, this.handler);
    this.flight?.stop();
  }

  /** Navigation may introduce more reads. Keep those held and let each earlier read paint first. */
  async resumeInOrder(): Promise<void> {
    this.ordered = true;
    const navigation = this.held.filter((route) => this.navigationRoutes.has(route));
    const reads = this.held.filter((route) => !this.navigationRoutes.has(route));
    this.held.splice(0, this.held.length, ...reads);
    await Promise.all(navigation.map((route) => route.continue()));
    while (true) {
      await this.paintUnheld();
      const route = this.held.shift();
      if (!route) break;
      await route.continue();
    }
    await this.release();
  }

  private async paintUnheld(): Promise<void> {
    const flight = this.flight;
    if (!flight) throw new Error('Install interception before resuming ordered reads.');
    const unheld = () => flight.unheld(new Set(this.held.map((route) => route.request())));
    await expect
      .poll(unheld, { message: 'Released reads and chunks finish before the next sibling read' })
      .toBe(0);
    await nextFrames(this.page);
    await expect
      .poll(unheld, { message: 'Reads introduced by the painted region are held or finished' })
      .toBe(0);
    await nextFrames(this.page);
  }
}
