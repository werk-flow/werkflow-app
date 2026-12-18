import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ChatComposer } from '@/components/shared/chat-composer';
import { ChatMessage, ChatPrompt, ChatStart } from '@/components/shared/chat-message';
import { ChatHistoryLink, ChatPage } from '@/components/shared/chat-page';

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

test('only the active chat marks the current page and a long title stays readable to assistive technology', () => {
  const title = 'Wartung der Fußbodenheizung im Besprechungsraum';
  const link = (current: boolean) =>
    renderToStaticMarkup(
      <ChatHistoryLink title={title} threadId="heizung" current={current} href="/ki?chat=heizung" />,
    );
  expect(link(true)).toContain('aria-current="page"');
  expect(link(false)).not.toContain('aria-current');
  expect(link(false)).toContain('data-thread-id="heizung"');
  expect(link(false)).toContain(`aria-label="${title}"`);
});

test('the introduction reserves space for the guidance without offering an action while loading', () => {
  const html = renderToStaticMarkup(<ChatStart kind="loading" />);
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toContain('<button');
  expect(html.match(/data-slot="skeleton"/g)).toHaveLength(5);
  expect(html.match(/<li /g)).toHaveLength(3);
  expect(html.match(/data-slot="list-row"/g)).toHaveLength(3);
});

test('the task is an interactive row and a round touch action keeps its shape while loading', () => {
  const task = renderToStaticMarkup(
    <ChatPrompt kind="task" label="Fasse diesen Auftrag zusammen." onAsk={() => undefined} />,
  );
  expect(task).toContain('data-slot="list-row"');
  expect(task).toContain('bg-panel');
  expect(task).not.toContain('border ');
  expect(task).toContain('<button');
  expect(task).toContain('type="button"');
  expect(task).toContain('Fasse diesen Auftrag zusammen.');
  const loading = renderToStaticMarkup(
    <ButtonSkeleton size="icon-touch" shape="round-on-phone">
      …
    </ButtonSkeleton>,
  );
  expect(loading).toContain('size-11 md:size-9');
  expect(loading.match(/max-md:rounded-full/g)).toHaveLength(2);
});
