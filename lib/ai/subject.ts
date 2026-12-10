// The object of the page a WerkFlow KI panel sits on (werk-flow/werkflow-planning#540). A message
// from the panel names it by kind and id alone (B8); the model loads it through its read tool.
// Imports nothing, so the page's button carries no more than its label.

/** Per kind of page object: the page's button, what the panel says it is about, and the task it offers. */
export const AI_SUBJECT_TASKS = {
  auftrag: {
    button: 'Mit KI zusammenfassen',
    about: 'Deine Fragen beziehen sich auf diesen Auftrag.',
    task: 'Fasse diesen Auftrag zusammen.',
  },
  angebot: {
    button: 'Mit KI erstellen',
    about: 'Der Entwurf landet in diesem Angebot. Preise kommen aus deinem Katalog.',
    task: 'Entwirf Titel und Positionen für dieses Angebot.',
  },
} as const;

/**
 * A page object by kind and id. An offer names the content version its editor
 * loaded while nothing is unsaved: a draft writes only onto that version.
 */
export type AiSubject =
  | { kind: 'auftrag'; id: string }
  | { kind: 'angebot'; id: string; version?: number | undefined };
