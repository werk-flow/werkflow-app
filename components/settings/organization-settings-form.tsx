'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, type UseFormReturn } from 'react-hook-form';

import { DeleteOrgDialog } from '@/components/org/delete-org-dialog';
import {
  DangerZoneFrame,
  ORGANIZATION_DETAIL_CLASS,
  OrganizationDetailsFrame,
  OrganizationGeneralBody,
} from '@/components/settings/organization-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import { saveFailureBanner } from '@/lib/settings/save-answers';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Form, FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { InlinePending } from '@/components/ui/inline-pending';
import { useServerAction } from '@/hooks/use-server-action';
import {
  updateOrganizationSettings,
  type UpdateOrganizationSettingsResult,
} from '@/lib/org/settings-actions';
import {
  ORGANIZATION_CODE_LENGTH,
  organizationSettingsSchema,
  type OrganizationSettingsValues,
} from '@/lib/org/schemas';
import type { OrganizationDeletionScope } from '@/lib/org/types';
import { getRoleLabel } from '@/lib/roles';
import { canAdminister } from '@/lib/org/can-administer';
import { cn } from '@/lib/utils';

const ERROR_MESSAGES = {
  org_not_found: 'Die Organisation konnte nicht gefunden werden.',
  not_authorized: 'Nur Admins können diese Organisationsdaten bearbeiten.',
  name_required: 'Bitte gib einen Namen ein.',
  name_too_short: 'Der Name muss mindestens 2 Zeichen lang sein.',
  name_too_long: 'Der Name darf maximal 100 Zeichen lang sein.',
  name_taken: 'Du hast bereits eine Organisation mit diesem Namen.',
  code_required: 'Bitte gib einen Organisationscode ein.',
  code_invalid:
    'Der Organisationscode muss genau 6 Zeichen lang sein und darf nur Großbuchstaben sowie Zahlen enthalten.',
  code_taken: 'Dieser Organisationscode ist bereits vergeben.',
  update_failed: 'Die Organisation konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

type OrganizationSettingsFormProps = {
  initialOrganization: {
    name: string;
    uniqueCode: string;
    createdAtLabel: string;
    role: 'admin' | 'buero' | 'employee';
    /** Null when the read failed. */
    memberCount: number | null;
  };
  /** What a deletion removes, read for Admins only; null for other roles. */
  deletionScope: OrganizationDeletionScope | 'load_failed' | null;
  /** The WerkFlow KI card, for Admins only; null for other roles. */
  aiSettings: ReactNode;
};

type OrganizationSaveError = Extract<UpdateOrganizationSettingsResult, ActionFailure>['error'];

/** Shows a refused save on the field it concerns, or as a banner when no field owns it. */
function showSaveFailure(
  form: UseFormReturn<OrganizationSettingsValues>,
  error: OrganizationSaveError,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
): void {
  if (error === 'name_taken') {
    form.setError('name', {
      message: ERROR_MESSAGES.name_taken,
    });
    return;
  }

  if (error === 'code_taken' || error === 'code_invalid') {
    form.setError('uniqueCode', {
      message: describeFailure(error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed),
    });
    return;
  }

  if (error === 'name_required' || error === 'name_too_short' || error === 'name_too_long') {
    form.setError('name', {
      message: describeFailure(error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed),
    });
    return;
  }

  if (error === 'code_required') {
    form.setError('uniqueCode', {
      message: ERROR_MESSAGES.code_required,
    });
    return;
  }

  showBanner(saveFailureBanner(error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed));
}

function OrganizationDetailsCard({
  roleLabel,
  createdAtLabel,
  memberCount,
}: {
  roleLabel: string;
  createdAtLabel: string;
  memberCount: number | null;
}) {
  return (
    <OrganizationDetailsFrame
      role={<p className={ORGANIZATION_DETAIL_CLASS}>{roleLabel}</p>}
      createdAt={<p className={ORGANIZATION_DETAIL_CLASS}>{createdAtLabel}</p>}
      members={
        memberCount === null ? (
          <RegionLoadError>Die Mitgliederzahl konnte nicht geladen werden.</RegionLoadError>
        ) : (
          <p className={cn(ORGANIZATION_DETAIL_CLASS, 'tabular-nums')}>{memberCount}</p>
        )
      }
    />
  );
}

function OrganizationFields({
  form,
  disabled,
}: {
  form: UseFormReturn<OrganizationSettingsValues>;
  disabled: boolean;
}) {
  return (
    <>
      <FormField
        control={form.control}
        name="name"
        render={({ field, fieldState }) => (
          <Field {...SETTINGS_FIELDS.organizationName} error={fieldState.error?.message}>
            <Input
              {...field}
              autoComplete="organization"
              disabled={disabled}
              maxLength={100}
              placeholder="z.B. WerkFlow Nord"
            />
          </Field>
        )}
      />

      <FormField
        control={form.control}
        name="uniqueCode"
        render={({ field, fieldState }) => (
          <Field {...SETTINGS_FIELDS.organizationCode} error={fieldState.error?.message}>
            <Input
              {...field}
              autoCapitalize="characters"
              autoComplete="off"
              className="tabular-nums uppercase tracking-[0.3em]"
              disabled={disabled}
              maxLength={ORGANIZATION_CODE_LENGTH}
              onChange={(event) => field.onChange(event.target.value.toUpperCase().replace(/\s+/g, ''))}
              placeholder="ABC123"
              spellCheck={false}
            />
          </Field>
        )}
      />
    </>
  );
}

export function OrganizationSettingsForm({
  initialOrganization,
  deletionScope,
  aiSettings,
}: OrganizationSettingsFormProps) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run: runSave, isPending: isSaving } = useServerAction(updateOrganizationSettings);
  const canEdit = canAdminister(initialOrganization.role);

  const form = useForm<OrganizationSettingsValues>({
    resolver: zodResolver(organizationSettingsSchema),
    defaultValues: {
      name: initialOrganization.name,
      uniqueCode: initialOrganization.uniqueCode,
    },
  });

  useEffect(() => {
    form.reset({
      name: initialOrganization.name,
      uniqueCode: initialOrganization.uniqueCode,
    });
  }, [form, initialOrganization.name, initialOrganization.uniqueCode]);

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    if (!canEdit) {
      return;
    }

    try {
      const result = await runSave(values);

      if (!result.success) {
        showSaveFailure(form, result.error, showBanner);
        return;
      }

      form.reset({
        name: result.name,
        uniqueCode: result.uniqueCode,
      });
      router.refresh();
      showBanner({
        message: 'Die Organisation wurde gespeichert.',
        variant: 'success',
      });
    } catch {
      showBanner({ message: ERROR_MESSAGES.update_failed, variant: 'error' });
    }
  });

  return (
    <div className="space-y-6">
      <OrganizationDetailsCard
        roleLabel={getRoleLabel(initialOrganization.role)}
        createdAtLabel={initialOrganization.createdAtLabel}
        memberCount={initialOrganization.memberCount}
      />

      <Card>
        <SettingsCardHeading
          {...SETTINGS_CARDS.organizationGeneral}
          pending={<InlinePending active={isSaving} label="Organisation wird gespeichert" />}
        />
        <Form {...form}>
          <form onSubmit={onSubmit}>
            <OrganizationGeneralBody
              fields={<OrganizationFields form={form} disabled={!canEdit || isSaving} />}
              canEdit={canEdit}
              submit={
                <Button type="submit" disabled={!canEdit || isSaving}>
                  {isSaving ? 'Speichert…' : 'Organisation speichern'}
                </Button>
              }
            />
          </form>
        </Form>
      </Card>

      {aiSettings}

      <DangerZoneCard orgName={initialOrganization.name} canEdit={canEdit} deletionScope={deletionScope} />
    </div>
  );
}

function DangerZoneCard({
  orgName,
  canEdit,
  deletionScope,
}: {
  orgName: string;
  canEdit: boolean;
  deletionScope: OrganizationDeletionScope | 'load_failed' | null;
}) {
  return (
    <DangerZoneFrame canEdit={canEdit}>
      {deletionScope === 'load_failed' ? (
        <RegionLoadError title="Der Umfang der Löschung konnte nicht geladen werden">
          Versuche es in einem Moment erneut.
        </RegionLoadError>
      ) : (
        <DeleteOrgDialog orgName={orgName} scope={canEdit ? deletionScope : null} />
      )}
    </DangerZoneFrame>
  );
}
