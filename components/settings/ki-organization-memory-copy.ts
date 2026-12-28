import { AI_PRODUCT_NAME } from '@/lib/ai/name';

export const KNOWLEDGE = {
  intro: `Das weiß ${AI_PRODUCT_NAME} über euren Betrieb, in jedem Chat und für alle. Nur Admin und Büro sehen und ändern es. Ein Vorschlag von ${AI_PRODUCT_NAME} gilt erst, wenn ihn jemand von euch übernimmt.`,
  proposals: `Vorschläge von ${AI_PRODUCT_NAME}`,
  versions: 'Frühere Fassungen',
  submit: 'Speichern',
  decline: 'Ablehnen',
  accept: 'Übernehmen',
  failed: 'Das Wissen des Betriebs konnte nicht geladen werden',
};

export const REVIEW_FAILED = 'Der Vorschlag konnte nicht entschieden werden. Versuch es noch einmal.';
export const REVIEW_FAILURES = {
  proposal_gone: 'Dieser Vorschlag ist schon entschieden oder abgelaufen.',
  ai_disabled: `${AI_PRODUCT_NAME} ist ausgeschaltet. Schalte sie ein, um den Vorschlag zu übernehmen, oder lehne ihn ab.`,
  memory_changed: 'Diese Zeile steht nicht mehr im Text. Lehne den Vorschlag ab.',
  memory_too_large: 'Der Text würde zu lang. Entferne zuerst eine Zeile oder lehne den Vorschlag ab.',
  not_authorized: 'Nur Admin und Büro entscheiden über Vorschläge.',
  update_failed: REVIEW_FAILED,
};
