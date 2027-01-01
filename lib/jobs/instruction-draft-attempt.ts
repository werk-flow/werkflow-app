export type DraftInstructionItem = {
  draftId: string;
  content: string;
  /** The saves of this text that nobody confirmed, each with the text it sent. */
  attempts?: { key: string; sentText: string }[];
};

/** The key that saves the draft, with the draft to restore when the save fails. Unchanged text keeps its key. */
export function attemptForDraft(draft: DraftInstructionItem): { key: string; draft: DraftInstructionItem } {
  const sentText = draft.content.trim();
  const attempts = draft.attempts ?? [];
  const sent = attempts.find((attempt) => attempt.sentText === sentText);
  if (sent) return { key: sent.key, draft };
  const key = crypto.randomUUID();
  return { key, draft: { ...draft, attempts: [...attempts, { key, sentText }] } };
}
