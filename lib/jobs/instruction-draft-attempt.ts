export type DraftInstructionItem = {
  draftId: string;
  content: string;
  attempt?: { key: string; sentText: string };
};

export function retryKeyForDraft(draft: DraftInstructionItem): string | undefined {
  return draft.attempt?.sentText === draft.content.trim() ? draft.attempt.key : undefined;
}
