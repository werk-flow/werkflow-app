import { Building2, CalendarX, Camera, CircleParking, Inbox, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { ChatComposer } from '@/components/shared/chat-composer';
import {
  ChatMessage,
  ChatPrompt,
  ChatStart,
  ChatStarters,
  type ChatStarterItem,
} from '@/components/shared/chat-message';
import {
  ChatConversation,
  ChatHistoryGroup,
  ChatHistoryItem,
  ChatHistoryLink,
  ChatHistoryList,
  ChatPage,
} from '@/components/shared/chat-page';
import { Button } from '@/components/ui/button';
import { Group, Stage } from './foundation-parts';

const title = 'Heizkörper im Besprechungsraum';
const task = 'Fasse diesen Auftrag zusammen.';
const question = 'Wann möchtest du den Kunden anrufen?';

const ask = () => undefined;
/** WerkFlow KI's questions from the office's own work, as its start shows them. */
const STARTERS: readonly ChatStarterItem[] = [
  {
    key: 'ohne-termin',
    icon: CalendarX,
    question: 'Welche Aufträge haben noch keinen Termin?',
    meta: '6 Aufträge',
    onAsk: ask,
  },
  {
    key: 'anfrage',
    icon: Inbox,
    question: 'Fasse die Anfrage von Erika Musterfrau zusammen',
    meta: 'heute, 08:14',
    onAsk: ask,
  },
  {
    key: 'geparkt',
    icon: CircleParking,
    question: 'Welche Aufträge sind geparkt?',
    meta: '3 Aufträge',
    onAsk: ask,
  },
  {
    key: 'kunde',
    icon: Building2,
    question: 'Was ist bei Familie Berger offen?',
    meta: '2 Aufträge',
    onAsk: ask,
  },
];

export function FoundationChat() {
  const [start, setStart] = useState(false);
  const [draft, setDraft] = useState('');
  const [answer, setAnswer] = useState('');
  const [writing, setWriting] = useState(false);
  const [missing, setMissing] = useState(false);
  function send(text: string) {
    if (!text.trim()) {
      setMissing(true);
      return;
    }
    setAnswer(text);
    setDraft('');
    setStart(false);
    setWriting(true);
  }
  const composer = (
    <ChatComposer
      {...(writing
        ? ({ kind: 'stop', stopping: false, onStop: () => setWriting(false) } as const)
        : ({ kind: 'send' } as const))}
      id="beispiel-nachricht"
      label="Nachricht"
      placeholder="Frag etwas …"
      value={draft}
      onChange={(value) => {
        setMissing(false);
        setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !writing) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
      }}
      error={missing ? 'Schreib zuerst eine Nachricht.' : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (!writing) send(draft);
      }}
      tools={
        <>
          {/* The two attachment symbols in the ki-start and ki-chat mockups. */}
          <Button type="button" size="icon-touch" label="Datei anhängen" variant="ghost" disabled>
            <Paperclip />
          </Button>
          <Button
            type="button"
            size="icon-touch"
            label="Foto aufnehmen"
            variant="ghost"
            className="md:hidden"
            disabled
          >
            <Camera />
          </Button>
        </>
      }
      notes="Prüf die Angaben vor der Übernahme."
    />
  );
  const thread = (
    <ol aria-label="Verlauf" className="space-y-6">
      <ChatMessage kind="user" text={task} />
      <ChatMessage
        kind="assistant"
        speaker="WerkFlow KI"
        text="Der Heizkörper bleibt kalt. **Ein Rückruf steht noch aus.**"
        writing={false}
        failure={null}
      />
      <li>
        <ChatPrompt
          kind="question"
          question={question}
          options={['Heute', 'Morgen']}
          open={!answer}
          onAnswer={send}
          answered={answer || null}
        />
      </li>
      {answer && <ChatMessage kind="user" text={answer} />}
      {writing && <ChatMessage kind="assistant" text="" writing speaker="WerkFlow KI" failure={null} />}
    </ol>
  );
  return (
    <ChatPage
      kind="ready"
      title={start ? 'WerkFlow KI' : title}
      memory={{ href: '#notiz', label: 'Meine Notiz' }}
      start={start}
      onNew={() => setStart(true)}
      chats={{
        kind: 'ready',
        content: (
          <ChatHistoryList>
            <ChatHistoryGroup label="Heute">
              <ChatHistoryItem>
                <ChatHistoryLink
                  title={title}
                  href="#heizung"
                  threadId="heizung"
                  when={{ label: '09:41', dateTime: '2026-12-16T08:41:00Z' }}
                  preview="Der Heizkörper im Besprechungsraum bleibt kalt."
                  waiting={false}
                  current={!start}
                  onClick={(event) => {
                    event.preventDefault();
                    setStart(false);
                  }}
                />
              </ChatHistoryItem>
              <ChatHistoryItem>
                <ChatHistoryLink
                  title="Aufträge ohne Termin"
                  href="#termine"
                  threadId="termine"
                  when={{ label: '08:16', dateTime: '2026-12-16T07:16:00Z' }}
                  preview="Soll ich den Einsatz so anlegen?"
                  waiting
                  current={false}
                  onClick={(event) => event.preventDefault()}
                />
              </ChatHistoryItem>
            </ChatHistoryGroup>
            <ChatHistoryGroup label="Diese Woche">
              <ChatHistoryItem>
                <ChatHistoryLink
                  title="Material für Bad Eichengrund"
                  href="#material"
                  threadId="material"
                  when={{ label: 'Gestern', dateTime: '2026-12-15T15:02:00Z' }}
                  preview={null}
                  waiting={false}
                  current={false}
                  onClick={(event) => event.preventDefault()}
                />
              </ChatHistoryItem>
            </ChatHistoryGroup>
          </ChatHistoryList>
        ),
      }}
      conversation={{
        kind: 'ready',
        content: start ? (
          <ChatStart
            kind="ready"
            title="Guten Morgen, Tobias."
            notes={['Prüf die Angaben am Auftrag.', 'Lies jede Karte vor dem Bestätigen.']}
          >
            <ChatPrompt kind="task" label={task} onAsk={() => send(task)} />
          </ChatStart>
        ) : (
          thread
        ),
      }}
      composer={composer}
    />
  );
}

export function ChatBlock() {
  return (
    <Group title="Chat" note="Am Handy findest du die letzten Chats auf der Startseite.">
      <Stage height={580}>
        <FoundationChat />
      </Stage>
      <ChatStarters kind="ready" items={STARTERS} />
      <ChatStarters kind="loading" questionLines={[2, 2, 1, 1]} />
      <Stage height={430}>
        <div className="flex h-full flex-col bg-background">
          <ChatConversation
            start={false}
            conversation={{
              kind: 'loading',
              skeleton: (
                <>
                  <ol>
                    <ChatMessage kind="loading" />
                  </ol>
                  <ChatPrompt kind="loading" />
                </>
              ),
            }}
            composer={<ChatComposer kind="loading" />}
          />
        </div>
      </Stage>
    </Group>
  );
}
