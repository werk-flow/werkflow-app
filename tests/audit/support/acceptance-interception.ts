import type { Page, Request, Route } from '@playwright/test';
import { interceptsRequest, type StatePlan, type ObservedRequest } from './acceptance-state-plan';

export const ALL_REQUESTS = '**/*';

export function observed(request: Request): ObservedRequest {
  return { method: request.method(), url: request.url(), headers: request.headers() };
}

/** Owns held requests until a capture cancels them or resumes the same navigation. */
export class Interception {
  private origin: string | null = null;
  private navigations = 0;
  private readonly held: Route[] = [];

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
    if (kind === 'navigation') this.navigations += 1;
    this.held.push(route);
  };

  async install(): Promise<void> {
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

  /** Ends intercepting; a held request stays unanswered until the next document load cancels it. */
  async release(): Promise<void> {
    await this.page.unroute(ALL_REQUESTS, this.handler);
  }

  async resume(): Promise<void> {
    this.origin = null;
    await Promise.all(this.held.splice(0).map((route) => route.continue()));
    await this.release();
  }
}
