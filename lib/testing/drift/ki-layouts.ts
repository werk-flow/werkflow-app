import type { Layout } from './layouts';

// The KI screens' picked layouts (#848, "No drift", rule 5); lib/testing/drift/layouts.ts holds them with the rest.

// The chat list draws its designed rows in date groups beside the conversation, and the rows alone on the phone's start.
const CHAT_LIST = ['chat-history-group', 'chat-history-row'] as const;

const desktop = {
  rows: [['chats', 'conversation']],
  inside: { conversation: ['header', 'composer'] },
  docked: ['composer'],
  components: { chats: CHAT_LIST },
} as const;
const chat = {
  pattern: 'chat-page',
  375: { rows: ['conversation'], inside: { conversation: ['header', 'composer'] }, docked: ['composer'] },
  1280: desktop,
} as const;
// A failed answer draws the region error block, held as the answer's content, in the conversation at every width.
const failed = {
  pattern: 'chat-page',
  375: { ...chat[375], components: { conversation: ['held-error'] } },
  1280: { ...desktop, components: { ...desktop.components, conversation: ['held-error'] } },
} as const;
const start = {
  pattern: 'chat-page',
  375: {
    rows: ['conversation'],
    inside: { conversation: ['header', 'chats', 'composer'] },
    docked: ['composer'],
    components: { chats: ['chat-history-row'] },
  },
  1280: desktop,
} as const;
const panel = { rows: ['header', 'conversation', 'composer'], docked: ['composer'] } as const;
const memoryPage = { rows: ['header', 'fields', 'actions'] } as const;
const memory = { pattern: 'form', 375: memoryPage, 1280: memoryPage } as const;

/** The KI panel over the job, shared by the company capture and the component contract. */
export const KI_PANEL_LAYOUT = {
  pattern: 'chat-panel',
  scope: 'layer',
  375: panel,
  1280: panel,
} as const satisfies Layout;

export const KI_LAYOUTS = {
  'admin-ki': chat,
  'admin-ki-auftrag': KI_PANEL_LAYOUT,
  'admin-ki-freigabe': chat,
  'admin-ki-fehler': failed,
  'buero-ki': chat,
  'employee-ki': chat,
  'admin-ki-start': start,
  'buero-ki-start': start,
  'employee-ki-start': start,
  'admin-ki-gedaechtnis': memory,
  'buero-ki-gedaechtnis': memory,
  'employee-ki-gedaechtnis': memory,
} as const satisfies Record<string, Layout>;
