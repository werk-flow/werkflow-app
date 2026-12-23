import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CHOICE_FAILURES } from '../messages';
import type { NoAnswer } from '../session/auth';
import { ORGANIZATION, OTHER_ORGANIZATION } from '../session/fixtures';
import { useOrganizationChoice } from './organization-choice';

/** A choice drawn once and never again, as when two taps come before the next drawing. */
function drawnOnce(answer: () => Promise<'chosen' | NoAnswer>) {
  const happened: string[] = [];
  const drawn: ReturnType<typeof useOrganizationChoice>[] = [];
  function Probe() {
    drawn.push(
      useOrganizationChoice({
        current: ORGANIZATION,
        choose: (organizationId) => {
          happened.push(`choose ${organizationId}`);
          return answer();
        },
        announce: (message) => void happened.push(message),
        leave: () => void happened.push('leave'),
      }),
    );
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [choice] = drawn;
  if (!choice) throw new Error('The choice was not drawn.');
  return { choice, happened };
}

test('two taps before the next drawing are one choice, which leads back once', async () => {
  const held = Promise.withResolvers<'chosen'>();
  const { choice, happened } = drawnOnce(() => held.promise);
  const taps = [choice.select(OTHER_ORGANIZATION), choice.select(ORGANIZATION)];
  held.resolve('chosen');
  await Promise.all(taps);
  expect(happened).toEqual([`choose ${OTHER_ORGANIZATION}`, 'leave']);
});

test('a failed choice stays on the screen, says why and can be tried again', async () => {
  for (const failure of ['offline', 'failed'] as const) {
    const { choice, happened } = drawnOnce(async () => failure);
    await choice.select(OTHER_ORGANIZATION);
    await choice.select(OTHER_ORGANIZATION);
    const once = [`choose ${OTHER_ORGANIZATION}`, CHOICE_FAILURES[failure]];
    expect(happened).toEqual([...once, ...once]);
  }
});

test('the organization the person is in leads back without asking the server', async () => {
  const { choice, happened } = drawnOnce(async () => 'failed');
  await choice.select(ORGANIZATION);
  expect(happened).toEqual(['leave']);
});
