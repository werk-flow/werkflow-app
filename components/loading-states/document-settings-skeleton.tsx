'use client';

import type { ReactElement } from 'react';

import {
  DETAILS_GROUP,
  DETAILS_SUBMIT,
  DetailsIntroduction,
  EMPTY_SLOT_PLACEHOLDER,
  FILES_GROUP,
  FILE_SLOTS,
  FIRST_PAGE_MISSING,
  FileSlotFrame,
  FileSlots,
  OFFER_TAX_RATE,
  OFFER_VALIDITY,
  SAMPLE_GROUP,
  SAMPLE_VIEWER_PLACEHOLDER,
  SampleFile,
  SampleFrame,
  detailsSections,
} from '@/components/settings/document-parts';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader, type SettingsPicker } from '@/components/settings/use-settings-header';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { EMPTY_COMPANY_PROFILE_DETAILS, missingLetterDetails } from '@/lib/company-profile/profile';

const MISSING_WHEN_EMPTY = missingLetterDetails(EMPTY_COMPANY_PROFILE_DETAILS);

/**
 * Einstellungen → Dokumente & Briefpapier while it loads. What the company has stored is not known yet, so the
 * screen keeps the places of a profile nobody has filled in: that is when the office comes here.
 */
export function DocumentSettingsSkeleton({ picker }: { picker?: SettingsPicker }): ReactElement {
  const header = useSettingsHeader('dokumente', picker);
  const offerDefaults = (
    <FormPair>
      <SettingsFieldPlaceholder text={OFFER_VALIDITY} />
      <SettingsFieldPlaceholder text={OFFER_TAX_RATE} />
    </FormPair>
  );
  const sections = [
    { fields: <DetailsIntroduction missing={MISSING_WHEN_EMPTY} loading /> },
    ...detailsSections(
      (field) => <SettingsFieldPlaceholder text={field} multiline={field.multiline} />,
      offerDefaults,
    ),
  ];
  const files = (
    <FileSlots>
      {FILE_SLOTS.map((slot) => (
        <FileSlotFrame
          key={slot.kind}
          slot={slot}
          loading
          blockedBy={slot.kind === 'stationery_following' ? FIRST_PAGE_MISSING : null}
        >
          {EMPTY_SLOT_PLACEHOLDER}
        </FileSlotFrame>
      ))}
    </FileSlots>
  );
  const sample = (
    <SampleFrame>
      <SampleFile />
      {SAMPLE_VIEWER_PLACEHOLDER}
    </SampleFrame>
  );
  return (
    <FormGroupsLayout
      header={header}
      primary={DETAILS_GROUP.id}
      groups={[
        { ...DETAILS_GROUP, state: { kind: 'loading', sections, submit: DETAILS_SUBMIT } },
        { ...FILES_GROUP, state: { kind: 'loading', sections: [{ fields: files }] } },
        { ...SAMPLE_GROUP, state: { kind: 'loading', sections: [{ fields: sample }] } },
      ]}
    />
  );
}
