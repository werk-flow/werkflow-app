'use client';

import { Plus } from 'lucide-react';
import { FormGroupBody, FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { TeamManagementController } from './use-team-management';

type TeamManagementCreateFormProps = {
  management: TeamManagementController;
};

export function TeamManagementCreateForm({ management }: TeamManagementCreateFormProps) {
  const { name, setName, description, setDescription, nameError, createError, handleCreate } = management;
  const { anyBusy, isBusy } = management;
  return (
    <FormGroupBody
      id="team-create"
      title="Team anlegen"
      description="Teams gruppieren Mitarbeiter für die Planung. Sie ändern keine Berechtigungen."
      // The page's own action is the filled one.
      primary={false}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <FormPair>
                <Field
                  density="form"
                  label="Name"
                  htmlFor="new-team-name"
                  required
                  error={name.trim() ? undefined : nameError}
                >
                  <Input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="z. B. Kundendienst"
                    maxLength={120}
                  />
                </Field>
                <Field density="form" label="Beschreibung (optional)" htmlFor="new-team-description">
                  <Textarea
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Kurzer operativer Zweck"
                    maxLength={1000}
                  />
                </Field>
              </FormPair>
            ),
          },
        ],
        onSubmit: () => void handleCreate(),
        // One change of the tab runs at a time, so any other one only disables the button.
        submit: { label: 'Team anlegen', icon: Plus, pending: isBusy('create'), disabled: anyBusy },
        error: createError,
      }}
    />
  );
}
