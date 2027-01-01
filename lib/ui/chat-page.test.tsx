import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatComposer } from '@/components/shared/chat-composer';
import { ChatMessage, ChatPrompt } from '@/components/shared/chat-message';
import { ChatHistoryLink, ChatPage } from '@/components/shared/chat-page';

test('loading a chat keeps the reading column, the composer and the way to a new chat without offering a send', () => {
  const html = renderToStaticMarkup(
    <ChatPage
      title="WerkFlow KI"
      kind="loading"
      start={false}
      memory={{ href: '/ki/gedaechtnis', label: 'Was WerkFlow KI sich merkt' }}
      newChat="/ki"
      conversation={{
        kind: 'loading',
        skeleton: (
          <ol>
            <ChatMessage kind="loading" />
          </ol>
        ),
      }}
      composer={<ChatComposer kind="loading" />}
    />,
  );
  expect(html).toContain('data-pattern="chat-page"');
  expect(Array.from(html.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1])).toEqual([
    'chats',
    'conversation',
    'header',
    'composer',
  ]);
  expect(html).toMatch(/<a [^>]*href="\/ki"[^>]*>.*Neuer Chat<\/a>/);
  expect(html).not.toContain('<button');
  expect(html).not.toContain('<textarea');
});

test('an answered question keeps the written answer and never puts a link inside an option', () => {
  const html = renderToStaticMarkup(
    <ChatPrompt
      kind="question"
      question="Wann?"
      options={['[Heute](/aufgaben)']}
      answered="Am Freitag"
      open={false}
      onAnswer={() => undefined}
    />,
  );
  expect(html).toContain('Am Freitag');
  expect(html).toContain('disabled');
  expect(html).not.toContain('href=');
});

test('only the active chat marks the current page and a long title stays readable to assistive technology', () => {
  const title = 'Wartung der Fußbodenheizung im Besprechungsraum';
  const link = (current: boolean, waiting = false) =>
    renderToStaticMarkup(
      <ChatHistoryLink
        title={title}
        threadId="heizung"
        when={{ label: '09:41', dateTime: '2026-12-16T08:41:00Z' }}
        preview="Soll ich den Einsatz so anlegen?"
        waiting={waiting}
        current={current}
        href="/ki?chat=heizung"
      />,
    );
  expect(link(true)).toContain('aria-current="page"');
  expect(link(false)).not.toContain('aria-current');
  expect(link(false)).toContain('data-thread-id="heizung"');
  expect(link(false)).toContain(`title="${title}"`);
  // The title names the link; its time, its line and a waiting change describe it.
  const [, labelledBy] = /aria-labelledby="([^"]+)"/.exec(link(false)) ?? [];
  expect(link(false)).toMatch(new RegExp(`id="${labelledBy}"[^>]*>${title}<`));
  expect(link(false)).toContain('<time');
  expect(link(false)).toContain('Soll ich den Einsatz so anlegen?');
  expect(link(false)).not.toContain('Wartet auf dich');
  expect(link(false, true)).toContain('Wartet auf dich');
  expect(
    link(false, true)
      .match(/aria-describedby="([^"]+)"/)?.[1]
      ?.split(' '),
  ).toHaveLength(3);
});
