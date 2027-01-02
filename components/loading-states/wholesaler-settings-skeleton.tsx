'use client';

import type { ReactElement } from 'react';

import { NO_WHOLESALERS } from '@/components/settings/no-wholesalers';
import { SettingsFieldPlaceholder } from '@/components/settings/settings-field-placeholder';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import {
  secretsNote,
  WHOLESALER_ACCESS_GROUP,
  WHOLESALER_CONNECTION_FIELDS,
  WHOLESALER_CONNECTION_SUBMIT,
  WholesalerAccessRows,
  WholesalerConnectionFields,
  WholesalerHeading,
} from '@/components/settings/wholesaler-connection-parts';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout, FormLayout } from '@/components/shared/form-layout';
import { EmptyStateSkeleton } from './empty-state-skeleton';

/** A wholesaler's name while it loads: the length of an ordinary one. */
const WHOLESALER_NAME = 'Großhandel Mustermann';

/**
 * Einstellungen → Großhändler while it loads: one form or row per wholesaler this deployment offers
 * (next.config.ts); where it offers none, the page's empty state. A form shows a login not
 * yet set up, in a deployment that can store secrets.
 */
export function WholesalerSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  const header = useSettingsHeader('grosshaendler');
  const passwordFields = [...(process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS ?? '')].map(
    (flag) => flag === '1',
  );
  if (passwordFields.length === 0) {
    const { title, reason, nextStep } = NO_WHOLESALERS;
    const placeholder = <EmptyStateSkeleton title={title} reason={reason} nextStep={nextStep} />;
    return <FormLayout header={header} state={{ kind: 'empty', empty: NO_WHOLESALERS, placeholder }} />;
  }
  if (canEdit)
    return (
      <FormGroupsLayout header={header} primary="zugang-0" groups={passwordFields.map(loadingConnection)} />
    );
  const rows = passwordFields.map((_, index) => ({
    key: String(index),
    name: WHOLESALER_NAME,
    connected: false,
  }));
  const fields = <WholesalerAccessRows loading rows={rows} />;
  return (
    <FormGroupsLayout
      header={header}
      groups={[{ ...WHOLESALER_ACCESS_GROUP, state: { kind: 'loading', sections: [{ fields }] } }]}
    />
  );
}

function loadingConnection(passwordNeeded: boolean, index: number): FormGroupProps {
  const { supplier, userName, customerNumber, password, clientSecret } = WHOLESALER_CONNECTION_FIELDS;
  const fields = (
    <WholesalerConnectionFields
      supplier={<SettingsFieldPlaceholder text={supplier} />}
      login={[
        <SettingsFieldPlaceholder key="user" text={userName} />,
        <SettingsFieldPlaceholder key="number" text={customerNumber} />,
      ]}
      password={passwordNeeded ? <SettingsFieldPlaceholder text={password} /> : null}
      clientSecret={<SettingsFieldPlaceholder text={clientSecret} />}
    />
  );
  return {
    id: `zugang-${index}`,
    title: 'Großhändler',
    heading: <WholesalerHeading loading name={WHOLESALER_NAME} connected={false} />,
    description: secretsNote(passwordNeeded),
    state: { kind: 'loading', sections: [{ fields }], submit: WHOLESALER_CONNECTION_SUBMIT },
  };
}
