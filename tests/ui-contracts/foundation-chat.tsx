import {
  ArrowUpRight,
  Briefcase,
  Building2,
  CalendarX,
  Camera,
  CircleParking,
  Inbox,
  PackageCheck,
  Paperclip,
  Plus,
  ReceiptText,
} from 'lucide-react';
import { useState } from 'react';
import { ChatComposer } from '@/components/shared/chat-composer';
import {
  ChatMessage,
  ChatPrompt,
  ChatStart,
  ChatStarters,
  type ChatStarterItem,
} from '@/components/shared/chat-message';
import { ChatProposal, ChatProposalChange } from '@/components/shared/chat-proposal';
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

/**
 * What an answer read, each a round chip that opens its record: the area's icon from the navigation, the
 * record, and ↗ (components/ki/ki-rows.tsx, KiSources).
 */
const SOURCES = [
  { icon: Briefcase, label: 'Auftrag AUF-2026-0138', href: '#auftrag' },
  { icon: Inbox, label: 'Anfrage ANF-2026-0042', href: '#anfrage' },
  { icon: ReceiptText, label: 'Angebot ANG-2026-0017', href: '#angebot' },
] as const;

function Sources() {
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Quellen</span>
      {SOURCES.map(({ icon: Icon, label, href }) => (
        <Button key={href} asChild variant="outline" size="sm" shape="round">
          <a href={href}>
            <Icon aria-hidden="true" />
            {label}
            <ArrowUpRight aria-hidden="true" />
          </a>
        </Button>
      ))}
    </li>
  );
}

/** A proposal's values, as a tool resolved them. */
function Values({ fields }: { fields: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid gap-2 text-sm sm:gap-1">
      {fields.map(([label, value]) => (
        <div key={label} className="gap-x-3 sm:grid sm:grid-cols-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words sm:col-span-3">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The two proposals the KI chat makes most: an Anfrage from a call, and a goods receipt from a Lieferschein.
 * The Anfrage's action is outlined, as while the composer holds a message, so the view keeps one filled action.
 */
function Proposals() {
  const [booked, setBooked] = useState(false);
  return (
    <>
      <li>
        <ChatProposal
          label="Vorschlag: Anfrage anlegen"
          status="noch nicht angelegt"
          notes={['Die Telefonnummer ist ungeprüft, bis du sie mit der Quelle verglichen hast.']}
          action={{
            label: 'Anfrage anlegen',
            icon: <Inbox aria-hidden="true" />,
            pending: false,
            secondary: true,
            onClick: () => undefined,
          }}
          onEdit={() => document.getElementById('beispiel-nachricht')?.focus()}
        >
          <ChatProposalChange icon={<Inbox aria-hidden="true" />} title="Neue Anfrage: Heizung fällt aus">
            <Values
              fields={[
                ['Kunde', 'Musterkunde GmbH'],
                ['Telefon', '0711 123456'],
                ['Dringlichkeit', 'Hoch'],
              ]}
            />
          </ChatProposalChange>
        </ChatProposal>
      </li>
      <li>
        <ChatProposal
          label="Vorschlag: Wareneingang buchen"
          status="noch nicht gebucht"
          notes={['Prüf jede Menge und Einheit am Lieferschein und korrigiere sie hier.']}
          action={{
            label: 'Wareneingang buchen',
            icon: <PackageCheck aria-hidden="true" />,
            pending: booked,
            onClick: () => setBooked(true),
          }}
          onEdit={() => document.getElementById('beispiel-nachricht')?.focus()}
        >
          <ChatProposalChange
            icon={<PackageCheck aria-hidden="true" />}
            title="Wareneingang von Musterhandel"
          >
            <Values
              fields={[
                ['Bestellung', 'BES-2026-014'],
                ['In das Lager', 'Hauptlager'],
                ['Lieferschein', 'LS 88120'],
              ]}
            />
          </ChatProposalChange>
        </ChatProposal>
      </li>
    </>
  );
}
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
      kind="send"
      answerPending={writing}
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
          {/* The attachment symbols in the ki-start and ki-chat mockups: two on a desktop, one on a phone. */}
          <Button
            type="button"
            size="icon"
            label="Datei anhängen"
            variant="ghost"
            className="max-md:hidden"
            disabled
          >
            <Paperclip />
          </Button>
          <Button
            type="button"
            size="icon"
            label="Foto anhängen"
            variant="ghost"
            className="max-md:hidden"
            disabled
          >
            <Camera />
          </Button>
          <Button type="button" size="icon" label="Anhängen" variant="ghost" className="md:hidden" disabled>
            <Plus />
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
        state={{ kind: 'done' }}
      />
      <Proposals />
      <Sources />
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
      {writing && (
        <ChatMessage
          kind="assistant"
          text=""
          speaker="WerkFlow KI"
          state={{
            kind: 'writing',
            step: 'Prüft den Termin',
            stop: { stopping: false, onStop: () => setWriting(false) },
          }}
        />
      )}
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
            lead="Frag nach Aufträgen, Kunden, Terminen oder Material. Ich suche nur in dem, was du sehen darfst."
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
