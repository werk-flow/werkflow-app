import { expect, type Page } from '@playwright/test';

// Clock and navigation together at 375 × 812 for the three seeded working states.
export const KI_PHONE_SHELL_HEIGHT = { admin: 116, buero: 159, employee: 179 } as const;

/** With the taller clock bars the heading must fit. */
export async function expectKiHistory(page: Page, role: keyof typeof KI_PHONE_SHELL_HEIGHT): Promise<void> {
  const chat = page.getByRole('main').locator('[data-pattern="chat-page"]');
  const history = chat.locator('[data-pattern-region="chats"]:visible');
  const heading = history.getByRole('heading', { name: 'Letzte Chats' });
  const target =
    role === 'admin' ? history.getByRole('navigation', { name: 'Chats' }).getByRole('link').first() : heading;
  await expect(heading).toBeInViewport({ ratio: 1 });
  if (role === 'admin') await expect(target).toBeInViewport({ ratio: 1 });
  const shell = await chat.evaluate((root) => window.innerHeight - root.getBoundingClientRect().bottom);
  expect(shell, 'clock and navigation below the chat').toBe(KI_PHONE_SHELL_HEIGHT[role]);
  const composerTop = await chat
    .locator('[data-pattern-region="composer"]')
    .evaluate((node) => node.getBoundingClientRect().top);
  expect(await target.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
    composerTop,
  );
  expect(await chat.locator('[data-page-body]').evaluate((body) => body.scrollTop)).toBe(0);
}
