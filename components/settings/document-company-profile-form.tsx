'use client';

import { Fragment, useEffect, useRef, useState } from 'react';

import {
  DETAILS_GROUP,
  DETAILS_SUBMIT,
  DetailsIntroduction,
  OFFER_TAX_RATE,
  OFFER_VALIDITY,
  detailsSections,
  marginsSection,
} from '@/components/settings/document-parts';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormPair } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { saveCompanyDocumentProfile } from '@/lib/company-profile/actions';
import {
  STANDARD_TAX_RATE_OPTIONS,
  missingLetterDetails,
  type CompanyProfileDetails,
} from '@/lib/company-profile/profile';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

import {
  profileDraftOf,
  fieldId,
  hiddenMarginPages,
  withSavedMargins,
  parseDraft,
  type MarginPage,
  type MarginSide,
  type ProfileDraft,
  type TextFieldDefinition,
} from './document-profile-draft';

const SAVE_FAILURES = {
  not_authorized: 'Nur Admins und das Büro können die Firmenangaben ändern.',
  profile_changed:
    'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu und trag deine Änderung noch einmal ein.',
  organization_changed:
    'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu und trag deine Änderung noch einmal ein.',
  margins_leave_no_room:
    'Mit diesen Rändern bleibt zu wenig Platz für das Angebot. Verkleinere die Ränder des Briefpapiers.',
} satisfies Record<string, string>;
const SAVE_FAILED = 'Die Firmenangaben konnten nicht gespeichert werden. Versuch es noch einmal.';

type Profile = {
  organizationId: string;
  version: number;
  details: CompanyProfileDetails;
  /** Which pages have stationery; only those show their margins. */
  stationery: { first: boolean; following: boolean };
};

type Controls = {
  draft: ProfileDraft;
  errors: Record<string, string>;
  /** Read-only and not disabled, so a refused field can take the focus. */
  saving: boolean;
  update: (change: Partial<ProfileDraft>) => void;
};

function ProfileTextField({
  field,
  controls: { draft, errors, saving, update },
}: {
  field: TextFieldDefinition;
  controls: Controls;
}) {
  const id = fieldId(field.key);
  return (
    <Field density="form" label={field.label} htmlFor={id} description={field.description} error={errors[id]}>
      {field.multiline ? (
        <Textarea
          rows={3}
          value={draft[field.key]}
          readOnly={saving}
          onChange={(event) => update({ [field.key]: event.target.value })}
        />
      ) : (
        <Input
          value={draft[field.key]}
          autoComplete={field.autoComplete}
          kind={field.kind}
          readOnly={saving}
          onChange={(event) => update({ [field.key]: event.target.value })}
        />
      )}
    </Field>
  );
}

function OfferDefaultsFields({ controls: { draft, errors, saving, update } }: { controls: Controls }) {
  const validityId = fieldId('offerValidityDays');
  const taxRateId = fieldId('standardTaxRateBasisPoints');
  return (
    <FormPair>
      <Field
        density="form"
        label={OFFER_VALIDITY.label}
        htmlFor={validityId}
        description={OFFER_VALIDITY.description}
        error={errors[validityId]}
      >
        <Input
          inputMode="numeric"
          value={draft.offerValidityDays}
          readOnly={saving}
          onChange={(event) => update({ offerValidityDays: event.target.value })}
        />
      </Field>
      <Field
        density="form"
        label={OFFER_TAX_RATE.label}
        htmlFor={taxRateId}
        description={OFFER_TAX_RATE.description}
      >
        <Select
          value={String(draft.standardTaxRateBasisPoints)}
          disabled={saving}
          onValueChange={(value) => update({ standardTaxRateBasisPoints: Number(value) })}
        >
          <SelectTrigger id={taxRateId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STANDARD_TAX_RATE_OPTIONS.map((option) => (
              <SelectItem key={option.basisPoints} value={String(option.basisPoints)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </FormPair>
  );
}

function MarginField({
  page,
  side: { side, label },
  controls: { draft, errors, saving, update },
}: {
  page: MarginPage;
  side: MarginSide;
  controls: Controls;
}) {
  const id = fieldId(page, side);
  return (
    <Field density="form" label={`${label} (mm)`} htmlFor={id} error={errors[id]}>
      <Input
        inputMode="numeric"
        value={draft[page][side]}
        readOnly={saving}
        onChange={(event) => update({ [page]: { ...draft[page], [side]: event.target.value } })}
      />
    </Field>
  );
}

/** What the form holds for one saved version of the profile. */
function startingValues({ version, details, stationery }: Profile) {
  const errors: Record<string, string> = {};
  const failure: string | null = null;
  return { version, stationery, draft: profileDraftOf(details), errors, failure };
}
type FormValues = Omit<ReturnType<typeof startingValues>, 'failure'> & { failure: string | null };

/**
 * The form's values. A newly saved version starts them anew, so the draft
 * always starts from the profile shown. Removed stationery hides its margins
 * without a new version: they return to the saved ones, so no field nobody
 * sees blocks the save.
 */
function useFormValues(profile: Profile) {
  const { version, details, stationery } = profile;
  const [values, setValues] = useState<FormValues>(() => startingValues(profile));
  if (values.version !== version) setValues(startingValues(profile));
  else if (
    values.stationery.first !== stationery.first ||
    values.stationery.following !== stationery.following
  )
    setValues({
      ...values,
      stationery,
      ...withSavedMargins(values.draft, values.errors, details, hiddenMarginPages(stationery)),
    });
  /** An answer about a version no longer shown changes nothing. */
  const change = (of: (current: FormValues) => Partial<FormValues>) =>
    setValues((current) => (current.version === version ? { ...current, ...of(current) } : current));
  return { values, change };
}

/**
 * The company's details and offer defaults, saved together with their
 * history. The save names the organization and version the draft was loaded
 * from, so the server refuses it once another organization is active. The
 * page mounts anew for another organization.
 */
export function useCompanyProfileGroup(profile: Profile): FormGroupProps<typeof DETAILS_GROUP.id> {
  const { organizationId, version, details, stationery } = profile;
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(saveCompanyDocumentProfile);
  const { values, change } = useFormValues(profile);
  const { draft, errors, failure } = values;
  // One key per submitted draft: a press repeating the last draft after a lost
  // answer gets that save's result; a changed draft is a new attempt, so it
  // never takes an earlier draft's success for its own.
  const attempt = useRef<{ key: string; submitted: string } | null>(null);
  const visible = useRef(false);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);

  const submit = async () => {
    const parsed = parseDraft(draft);
    if (parsed.kind === 'invalid') {
      change(() => ({ errors: parsed.errors, failure: null }));
      focusFirstInvalidField(parsed.errors);
      return;
    }
    change(() => ({ errors: {}, failure: null }));
    const submitted = JSON.stringify([version, parsed.details]);
    const thisAttempt =
      attempt.current?.submitted === submitted ? attempt.current : { key: crypto.randomUUID(), submitted };
    attempt.current = thisAttempt;
    // A lost connection rejects the call: the draft stays and the failure shows like a refusal.
    const result = await run({
      organizationId,
      expectedVersion: version,
      details: parsed.details,
      attemptKey: thisAttempt.key,
    }).catch(() => ({ success: false, error: 'save_failed' }) as const);
    // A refusal belongs to this draft even while Activity hides the page. A new version ignores it.
    if (!result.success && result.error !== 'no_changes') {
      const reason = describeFailure(result.error, SAVE_FAILURES, SAVE_FAILED);
      change(() => ({ failure: reason }));
      return;
    }
    // A banner must not follow the user to another page or organization.
    if (!visible.current) return;
    if (result.success) showBanner({ variant: 'success', message: 'Die Firmenangaben wurden gespeichert.' });
    else showBanner(NOTHING_TO_SAVE);
  };

  const controls: Controls = {
    draft,
    errors,
    saving: isPending,
    update: (part) => change((current) => ({ draft: { ...current.draft, ...part } })),
  };
  const sections = [
    { fields: <DetailsIntroduction missing={missingLetterDetails(details)} /> },
    ...detailsSections(
      (field) => <ProfileTextField field={field} controls={controls} />,
      <OfferDefaultsFields controls={controls} />,
    ),
  ];
  if (stationery.first)
    sections.push(
      marginsSection(
        stationery.following ? ['firstPageMargins', 'followingPageMargins'] : ['firstPageMargins'],
        (page, side) => <MarginField page={page} side={side} controls={controls} />,
      ),
    );
  return {
    ...DETAILS_GROUP,
    state: {
      kind: 'ready',
      // A new version mounts new controls, without what they said about the values before.
      sections: sections.map(({ fields, ...section }) => ({
        ...section,
        fields: <Fragment key={version}>{fields}</Fragment>,
      })),
      submit: { ...DETAILS_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: failure,
      onSubmit: () => void submit(),
    },
  };
}
