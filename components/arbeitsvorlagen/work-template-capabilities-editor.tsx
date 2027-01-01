'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SelectWithCreate } from '@/components/ui/select-with-create';
import { CAPABILITY_KINDS, type CapabilityDefinition, type CapabilityKind } from '@/lib/qualifications/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { cn } from '@/lib/utils';
import type { WorkTemplateDraft } from '@/lib/work-templates/types';

import { newId, type CreateCapabilityInput } from './work-template-editor-shared';

type WorkTemplateCapabilityLineDraft = WorkTemplateDraft['capabilities'][number];

export function CapabilitiesEditor({
  draft,
  editable,
  onChange,
  capabilities,
  onCreateCapability,
  isCapabilityPending,
}: {
  draft: WorkTemplateDraft;
  editable: boolean;
  onChange: (draft: WorkTemplateDraft) => void;
  capabilities: CapabilityDefinition[];
  onCreateCapability: (lineId: string, input: CreateCapabilityInput) => void;
  isCapabilityPending: (capabilityId: string) => boolean;
}) {
  function add() {
    onChange({
      ...draft,
      capabilities: [
        ...draft.capabilities,
        { id: newId(), capabilityId: '', requireConfirmation: false, sortOrder: draft.capabilities.length },
      ],
    });
  }
  return (
    <Section
      title="Geplante Qualifikationen"
      note="Bei Aufträgen fließen diese Anforderungen in die bestehende Besetzungsprüfung ein."
      {...(editable && {
        action: { label: 'Qualifikation', icon: Plus, outline: true as const, onClick: add },
      })}
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-3">
            {draft.capabilities.map((line) => (
              <WorkTemplateCapabilityLine
                key={line.id}
                line={line}
                pending={isCapabilityPending(line.capabilityId)}
                draft={draft}
                editable={editable}
                onChange={onChange}
                capabilities={capabilities}
                onCreateCapability={onCreateCapability}
              />
            ))}
          </div>
        ),
      }}
    />
  );
}

function WorkTemplateCapabilityLine({
  line,
  pending,
  draft,
  editable,
  onChange,
  capabilities,
  onCreateCapability,
}: {
  line: WorkTemplateCapabilityLineDraft;
  pending: boolean;
  draft: WorkTemplateDraft;
  editable: boolean;
  onChange: (draft: WorkTemplateDraft) => void;
  capabilities: CapabilityDefinition[];
  onCreateCapability: (lineId: string, input: CreateCapabilityInput) => void;
}) {
  function updateLine(update: (item: WorkTemplateCapabilityLineDraft) => WorkTemplateCapabilityLineDraft) {
    onChange({
      ...draft,
      capabilities: draft.capabilities.map((item) => (item.id === line.id ? update(item) : item)),
    });
  }
  return (
    <ListRow
      className={cn('block px-6 py-4', pending && 'opacity-70')}
      aria-busy={pending || undefined}
      data-testid="work-template-capability"
      data-row-id={line.id}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <CapabilityPickerField
          line={line}
          pending={pending}
          editable={editable}
          capabilities={capabilities}
          onSelect={(value) => updateLine((item) => ({ ...item, capabilityId: value }))}
          onCreateCapability={onCreateCapability}
        />
        <label className="flex items-center gap-2">
          <Checkbox
            checked={line.requireConfirmation}
            disabled={!editable}
            onCheckedChange={(checked) =>
              updateLine((item) => ({ ...item, requireConfirmation: checked === true }))
            }
          />
          Bestätigung nötig
        </label>
        {editable && (
          <Button
            type="button"
            size="icon"
            label="Qualifikation löschen"
            variant="ghost"
            onClick={() =>
              onChange({
                ...draft,
                capabilities: draft.capabilities.filter((item) => item.id !== line.id),
              })
            }
          >
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
    </ListRow>
  );
}

function CapabilityPickerField({
  line,
  pending,
  editable,
  capabilities,
  onSelect,
  onCreateCapability,
}: {
  line: WorkTemplateCapabilityLineDraft;
  pending: boolean;
  editable: boolean;
  capabilities: CapabilityDefinition[];
  onSelect: (capabilityId: string) => void;
  onCreateCapability: (lineId: string, input: CreateCapabilityInput) => void;
}) {
  return (
    <Field
      label={
        <span className="inline-flex items-center gap-2">
          Qualifikation
          <InlinePending active={pending} label="Qualifikation wird erstellt" />
        </span>
      }
      htmlFor={`capability-${line.id}`}
    >
      <SelectWithCreate
        id={`capability-${line.id}`}
        items={capabilities}
        getOption={(item) => ({
          value: item.id,
          label: item.name,
          description: item.kind === 'skill' ? 'Fähigkeit' : 'Zertifizierung',
        })}
        value={line.capabilityId}
        onValueChange={onSelect}
        createLabel="Neue Qualifikation erstellen"
        disabled={!editable}
        renderCreateDialog={({ open, onOpenChange }) => (
          <CreateCapabilityDialog
            open={open}
            onOpenChange={onOpenChange}
            onSubmit={(input) => onCreateCapability(line.id, input)}
          />
        )}
      />
    </Field>
  );
}

// Closes on submit; the editor selects the optimistic qualification on the line and reports the outcome.
function CreateCapabilityDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: CreateCapabilityInput) => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CapabilityKind>('skill');
  const [error, setError] = useState<string | null>(null);
  function submit(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const nameError = name.trim() ? undefined : 'Bitte gib einen Namen an.';
    setError(nameError ?? null);
    if (focusFirstInvalidField({ 'quick-capability-name': nameError })) return;
    onSubmit({ name, kind });
    setName('');
    setError(null);
    onOpenChange(false);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Qualifikation erstellen</DialogTitle>
            <DialogDescription>
              Erweitert den gemeinsamen Qualifikationskatalog der Organisation.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label="Name" htmlFor="quick-capability-name" required error={error}>
              <Input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
            </Field>
            <Field label="Art" htmlFor="quick-capability-kind">
              <Select
                value={kind}
                onValueChange={(value) => {
                  const match = CAPABILITY_KINDS.find((candidate) => candidate === value);
                  if (match) setKind(match);
                }}
              >
                <SelectTrigger aria-label="Art der Qualifikation">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="skill">Fähigkeit</SelectItem>
                  <SelectItem value="certification">Zertifizierung</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Abbrechen
            </Button>
            <Button type="submit">Erstellen</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
