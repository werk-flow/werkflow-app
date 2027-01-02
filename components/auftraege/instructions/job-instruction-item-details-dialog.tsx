'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Field } from '@/components/ui/field';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { CHANGED_MEANWHILE, describeFailure } from '@werkflow/copy/action-messages';
import { updateInstructionItemDetails } from '@/lib/jobs/instruction-items-actions';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { generateDraftId } from './job-instruction-draft-id';
import { COMPLETED_STEP_STAYS } from './job-instruction-errors';

type InstructionItemKind = JobInstructionItemWithDetails['itemKind'];
type InstructionRequirementState = JobInstructionItemWithDetails['requirementState'];
type InstructionEvidenceDraft = JobInstructionItemWithDetails['evidenceRequirements'][number] & {
  sortOrder: number;
};

const NOT_SAVED = 'Die Schrittdetails konnten nicht gespeichert werden.';
const SAVE_DETAILS_ERROR_MESSAGES = {
  instruction_dependency_cycle: 'Abhängigkeiten dürfen keinen Kreis bilden.',
  instruction_item_details_stale: CHANGED_MEANWHILE,
};

export function InstructionItemDetailsDialog({
  open,
  onOpenChange,
  item,
  allItems,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: JobInstructionItemWithDetails;
  allItems: JobInstructionItemWithDetails[];
  onSaved: (item: JobInstructionItemWithDetails) => void;
}) {
  // The step as it was when the dialog opened. The drafts start from it, so a live refresh of `item` changes neither.
  const [shown] = useState(() => shownDetailsOf(item));
  const [itemKind, setItemKind] = useState(shown.itemKind);
  const [requirementState, setRequirementState] = useState(shown.requirementState);
  const [groupLabel, setGroupLabel] = useState(shown.groupLabel ?? '');
  const [notes, setNotes] = useState(shown.notes ?? '');
  const [predecessorIds, setPredecessorIds] = useState(shown.predecessorItemIds);
  const [evidence, setEvidence] = useState(shown.evidence);
  const [error, setError] = useState<string | null>(null);
  const { run: runSaveDetails, isPending } = useServerAction(updateInstructionItemDetails);
  // The card hands over `item` as it was at the click; the list has its tick as of now.
  const wasCompleted = allItems.some((entry) => entry.id === item.id && entry.completionVersion > 0);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await runSaveDetails({
        itemId: item.id,
        shown,
        itemKind,
        requirementState,
        groupLabel,
        notes,
        evidence,
        predecessorItemIds: predecessorIds,
      });
      if (result.success) onSaved(result.item);
      else setError(describeFailure(result.error, SAVE_DETAILS_ERROR_MESSAGES, NOT_SAVED));
    } catch {
      setError(NOT_SAVED);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
      <DialogContent size="xl">
        <form onSubmit={save} className="contents">
          <DialogHeader>
            <DialogTitle>Schrittdetails bearbeiten</DialogTitle>
            <DialogDescription>
              Die Angaben gehören zu diesem Auftrag oder Projekt und ändern die Vorlage nicht.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 py-1">
            <InstructionItemKindFields
              itemKind={itemKind}
              setItemKind={setItemKind}
              requirementState={requirementState}
              setRequirementState={setRequirementState}
            />
            <InstructionItemGroupField groupLabel={groupLabel} setGroupLabel={setGroupLabel} />
            <InstructionItemPredecessorsField
              itemId={item.id}
              allItems={allItems}
              predecessorIds={predecessorIds}
              setPredecessorIds={setPredecessorIds}
            />
            <Field label="Hinweise" htmlFor="instruction-notes">
              <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
            </Field>
            <InstructionItemEvidenceFields evidence={evidence} setEvidence={setEvidence} />
            {wasCompleted && <p className="text-sm text-muted-foreground">{COMPLETED_STEP_STAYS}</p>}
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <InstructionItemDetailsFooter onClose={() => onOpenChange(false)} isPending={isPending} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function shownDetailsOf(item: JobInstructionItemWithDetails) {
  return {
    itemKind: item.itemKind,
    requirementState: item.requirementState,
    groupLabel: item.groupLabel,
    notes: item.notes,
    evidence: item.evidenceRequirements.map((entry, index) => ({ ...entry, sortOrder: index })),
    predecessorItemIds: item.predecessors.map((entry) => entry.id),
    fulfillmentIds: item.evidenceRequirements.flatMap((entry) => entry.fulfillment?.id ?? []),
  };
}

function InstructionItemGroupField({
  groupLabel,
  setGroupLabel,
}: {
  groupLabel: string;
  setGroupLabel: (value: string) => void;
}) {
  return (
    <Field label="Gruppe" htmlFor="instruction-group">
      <Input value={groupLabel} onChange={(event) => setGroupLabel(event.target.value)} />
    </Field>
  );
}

function InstructionItemPredecessorsField({
  itemId,
  allItems,
  predecessorIds,
  setPredecessorIds,
}: {
  itemId: string;
  allItems: JobInstructionItemWithDetails[];
  predecessorIds: string[];
  setPredecessorIds: (ids: string[]) => void;
}) {
  return (
    <Field label="Voraussetzungen">
      <SearchableMultiSelect
        ariaLabel="Voraussetzungen"
        options={allItems
          .filter((entry) => entry.id !== itemId)
          .map((entry) => ({ value: entry.id, label: entry.content }))}
        selectedIds={predecessorIds}
        onSelectionChange={setPredecessorIds}
        placeholder="Keine Voraussetzungen"
        searchPlaceholder="Schritt suchen…"
        emptyMessage="Kein anderer Schritt"
      />
    </Field>
  );
}

function InstructionItemDetailsFooter({ onClose, isPending }: { onClose: () => void; isPending: boolean }) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
        Abbrechen
      </Button>
      <Button pending={isPending} type="submit" disabled={isPending}>
        Speichern
      </Button>
    </DialogFooter>
  );
}

function InstructionItemKindFields({
  itemKind,
  setItemKind,
  requirementState,
  setRequirementState,
}: {
  itemKind: InstructionItemKind;
  setItemKind: (value: InstructionItemKind) => void;
  requirementState: InstructionRequirementState;
  setRequirementState: (value: InstructionRequirementState) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Art" htmlFor="instruction-kind">
        <Select
          value={itemKind}
          onValueChange={(value) => {
            if (value === 'task' || value === 'checklist') setItemKind(value);
          }}
        >
          <SelectTrigger id="instruction-kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="task">Aufgabe</SelectItem>
            <SelectItem value="checklist">Checkliste</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Verbindlichkeit" htmlFor="instruction-requirement">
        <Select
          value={requirementState}
          onValueChange={(value) => {
            if (value === 'required' || value === 'optional') setRequirementState(value);
          }}
        >
          <SelectTrigger id="instruction-requirement">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="required">Erforderlich</SelectItem>
            <SelectItem value="optional">Optional</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function InstructionItemEvidenceFields({
  evidence,
  setEvidence,
}: {
  evidence: InstructionEvidenceDraft[];
  setEvidence: Dispatch<SetStateAction<InstructionEvidenceDraft[]>>;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Erwartete Nachweise</Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            setEvidence((current) => [
              ...current,
              {
                id: generateDraftId(),
                description: '',
                documentCategory: 'photo',
                // The list's length can be taken: an entry keeps its place when one before it is removed.
                sortOrder: Math.max(-1, ...current.map((entry) => entry.sortOrder)) + 1,
              },
            ])
          }
        >
          Nachweis ergänzen
        </Button>
      </div>
      {evidence.map((entry) => (
        <div key={entry.id} className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
          <Input
            aria-label="Nachweisbeschreibung"
            value={entry.description}
            onChange={(event) =>
              setEvidence((current) =>
                current.map((value) =>
                  value.id === entry.id ? { ...value, description: event.target.value } : value,
                ),
              )
            }
          />
          <Select
            value={entry.documentCategory}
            onValueChange={(value) =>
              setEvidence((current) =>
                current.map((currentEntry) =>
                  currentEntry.id === entry.id ? { ...currentEntry, documentCategory: value } : currentEntry,
                ),
              )
            }
          >
            <SelectTrigger aria-label="Nachweiskategorie">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="photo">Foto</SelectItem>
              <SelectItem value="report">Bericht</SelectItem>
              <SelectItem value="contract">Vertrag</SelectItem>
              <SelectItem value="offer">Angebot</SelectItem>
              <SelectItem value="invoice">Rechnung</SelectItem>
              <SelectItem value="other">Sonstiges</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="icon"
            label="Nachweis entfernen"
            variant="ghost"
            onClick={() => setEvidence((current) => current.filter((value) => value.id !== entry.id))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
    </div>
  );
}
