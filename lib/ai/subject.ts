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
} as const;

export type AiSubject = { kind: keyof typeof AI_SUBJECT_TASKS; id: string };
