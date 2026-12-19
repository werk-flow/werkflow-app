import { createServerClient } from '@supabase/ssr';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { resolve } from 'node:path';
import { workspaceAppOrigin } from '../../../lib/testing/runner/app-port';
import { requireEnv } from './env';
import { testSupabaseClientOptions } from './client-options';
import type { TestRole, TestUser, TestWorld } from './world';

export type SessionRole = TestRole | 'outsider';

/** Each browser context owns a real session. Refresh tokens are never cloned between contexts. */
export async function createRolePage(input: {
  browser: Browser;
  baseUrl?: string | undefined;
  world: TestWorld;
  role: SessionRole;
  /** A person of an organization a spec seeded itself, instead of the world's role. */
  account?: { user: TestUser; organizationId: string } | undefined;
  /** Device pixels per CSS pixel: 2 for an acceptance capture held to a 2x mockup render. */
  deviceScaleFactor?: number | undefined;
}): Promise<{ context: BrowserContext; page: Page }> {
  const user =
    input.account?.user ??
    (input.role === 'outsider' ? input.world.outsider.admin : input.world.users[input.role]);
  const organizationId =
    input.account?.organizationId ??
    (input.role === 'outsider' ? input.world.outsider.orgId : input.world.orgId);
  const baseUrl = input.baseUrl ?? workspaceAppOrigin(resolve(__dirname, '../../..'));
  const origin = new URL(baseUrl);
  const context = await input.browser.newContext({
    baseURL: baseUrl,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    ...(input.deviceScaleFactor ? { deviceScaleFactor: input.deviceScaleFactor } : {}),
  });
  try {
    const supabase = createServerClient(
      requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
      requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
      {
        global: { ...testSupabaseClientOptions.global },
        cookies: {
          getAll: async () => context.cookies(baseUrl),
          setAll: async (updates) => {
            await context.addCookies(
              updates.map(({ name, value, options }) => ({
                name,
                value,
                domain: origin.hostname,
                path: options.path ?? '/',
                httpOnly: options.httpOnly ?? false,
                secure: origin.protocol === 'https:',
                sameSite:
                  options.sameSite === 'strict' ? 'Strict' : options.sameSite === 'none' ? 'None' : 'Lax',
                ...(options.maxAge !== undefined
                  ? { expires: options.maxAge <= 0 ? 0 : Math.floor(Date.now() / 1000) + options.maxAge }
                  : {}),
              })),
            );
          },
        },
      },
    );
    const { data, error } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: user.password,
    });
    if (error || data.user?.id !== user.id || !data.session) {
      throw new Error(`Test session setup failed for ${input.role}: ${error?.code ?? 'identity_mismatch'}`);
    }
    // This is a selected-organization hint, not authorization. The app still checks membership.
    await context.addCookies([
      {
        name: 'current_org_id',
        value: organizationId,
        url: origin.origin,
        sameSite: 'Lax',
        httpOnly: true,
        secure: origin.protocol === 'https:',
      },
    ]);
    return { context, page: await context.newPage() };
  } catch (error) {
    try {
      await context.close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Test session setup and browser cleanup failed.');
    }
    throw error;
  }
}
