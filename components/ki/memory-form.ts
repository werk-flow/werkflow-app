import { AI_MEMORY_PAGE_TITLE, AI_PRODUCT_NAME } from '@/lib/ai/name';

/** Shared by the personal note, the first-read states and the loading screen. */
export const MEMORY_FORM = {
  header: { title: AI_MEMORY_PAGE_TITLE, back: { label: AI_PRODUCT_NAME, href: '/ki' } },
  personal: 'Nur für dich',
  intro: `Das merkt sich ${AI_PRODUCT_NAME} über dich und deine Arbeit, nur für diesen Betrieb. Nur du siehst es. ${AI_PRODUCT_NAME} ändert die Notiz erst, wenn du es im Chat bestätigst.`,
  versions: 'Frühere Fassungen',
  submit: 'Speichern',
  failed: { kind: 'failed' as const, message: 'Die Notiz konnte nicht geladen werden' },
};
