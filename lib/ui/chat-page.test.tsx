import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatComposer } from '@/components/shared/chat-composer';
import { ChatMessage, ChatPrompt } from '@/components/shared/chat-message';
import { ChatPage } from '@/components/shared/chat-page';

test('loading a chat keeps the reading column and composer without offering a send or new chat action', () => {
  const html = renderToStaticMarkup(
    <ChatPage
      title="WerkFlow KI"
      kind="loading"
      start={false}
      conversation={{
        kind: 'loading',
        skeleton: (
          <ol>
            <ChatMessage role="loading" />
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
  expect(html).not.toContain('<button');
  expect(html).not.toContain('<textarea');
});

test('a failed conversation has a retry and an empty history explains how to start', () => {
  const html = renderToStaticMarkup(
    <ChatPage
      title="WerkFlow KI"
      kind="ready"
      start={false}
      onNew={() => undefined}
      memory={{ href: '/ki/gedaechtnis', label: 'Meine Notiz' }}
      chats={{
        kind: 'empty',
        empty: {
          title: 'Noch keine Chats',
          reason: 'Du hast noch nichts gefragt.',
          nextStep: 'Stell unten deine erste Frage.',
        },
      }}
      conversation={{
        kind: 'failed',
        message: 'Der Chat konnte nicht geladen werden.',
        retry: () => undefined,
      }}
      composer={<ChatComposer kind="loading" />}
    />,
  );
  expect(html).toContain('Stell unten deine erste Frage.');
  expect(html).toContain('Der Chat konnte nicht geladen werden');
  expect(html).toContain('Erneut versuchen');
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
