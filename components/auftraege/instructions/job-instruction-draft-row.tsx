'use client';

import { ChecklistRow } from '@/components/shared/checklist-row';
import { Textarea } from '@/components/ui/textarea';
import { generateDraftId } from './job-instruction-draft-id';
import { INSTRUCTION_TEXTAREA_CLASS, resizeTextareaElement } from './job-instruction-textarea';
import type { useJobInstructionDraft } from './use-job-instruction-draft';
import type { RenderedInstructionItem } from './use-job-instruction-item-list';

type JobInstructionDraftState = ReturnType<typeof useJobInstructionDraft>;

type JobInstructionDraftRowProps = Pick<
  JobInstructionDraftState,
  'setDraft' | 'draftTextareaRef' | 'handleCreateDraft'
> & {
  draft: NonNullable<JobInstructionDraftState['draft']>;
  items: RenderedInstructionItem[];
};

export function JobInstructionDraftRow({
  draft,
  items,
  setDraft,
  draftTextareaRef,
  handleCreateDraft,
}: JobInstructionDraftRowProps) {
  return (
    <ChecklistRow
      tick={null}
      editor={
        <Textarea
          ref={draftTextareaRef}
          value={draft.content}
          onChange={(event) => {
            resizeTextareaElement(event.currentTarget);
            setDraft((currentDraft) =>
              currentDraft ? { ...currentDraft, content: event.target.value } : currentDraft,
            );
          }}
          onBlur={() => {
            if (!draft.content.trim() && items.length > 0) {
              setDraft({
                draftId: generateDraftId(),
                content: '',
              });
            }
          }}
          onKeyDown={async (event) => {
            // Enter that confirms an IME composition is not a create.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;

            event.preventDefault();
            if (event.shiftKey) return;
            await handleCreateDraft();
          }}
          placeholder="Neuen Schritt eingeben"
          aria-label="Neuen Schritt eingeben"
          className={INSTRUCTION_TEXTAREA_CLASS}
        />
      }
    />
  );
}
