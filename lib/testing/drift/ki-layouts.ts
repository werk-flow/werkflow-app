const desktop = {
  rows: [['chats', 'conversation']],
  inside: { conversation: ['header', 'composer'] },
  docked: ['composer'],
} as const;
const chat = {
  pattern: 'chat-page',
  375: { rows: ['conversation'], inside: { conversation: ['header', 'composer'] }, docked: ['composer'] },
  1280: desktop,
} as const;
const start = {
  pattern: 'chat-page',
  375: {
    rows: ['conversation'],
    inside: { conversation: ['header', 'chats', 'composer'] },
    docked: ['composer'],
  },
  1280: desktop,
} as const;
const panel = { rows: ['header', 'conversation', 'composer'], docked: ['composer'] } as const;

export const KI_LAYOUTS = {
  'admin-ki': chat,
  'admin-ki-freigabe': chat,
  'admin-ki-fehler': chat,
  'buero-ki': chat,
  'employee-ki': chat,
  'admin-ki-start': start,
  'buero-ki-start': start,
  'employee-ki-start': start,
  'admin-ki-auftrag': { pattern: 'chat-panel', scope: 'layer', 375: panel, 1280: panel },
} as const;
