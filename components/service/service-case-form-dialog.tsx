'use client';

import type { ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import type { ServiceCaseClientOption, ServiceCaseDetail } from '@/lib/service-cases/types';
import {
  serviceCaseForm,
  ServiceCaseClosingFields,
  ServiceCaseIntakeFields,
  ServiceCaseSiteFields,
  ServiceCaseTriageFields,
} from './service-case-form-sections';
import { useServiceCaseForm, type ServiceCaseCreateSubmission } from './use-service-case-form';

export type { ServiceCaseCreateSubmission, ServiceCasePendingDraft } from './use-service-case-form';

export function ServiceCaseFormDialog({
  open,
  onOpenChange,
  client: preloadedClient,
  initial,
  onSubmitted,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The case's customer, already loaded by the detail page. */
  client?: ServiceCaseClientOption | null;
  initial?: ServiceCaseDetail;
  /**
   * Create from a list (feedback canon): the dialog closes at once and the
   * caller renders the pending row until `result` settles. Without it a
   * create navigates to the new record.
   */
  onSubmitted?: (submission: ServiceCaseCreateSubmission) => void;
  /** Edit settled by the caller (a live-view refresh) instead of a route refresh. */
  onSaved?: () => void;
}): ReactElement {
  const controller = useServiceCaseForm({
    onOpenChange,
    preloadedClient,
    initial,
    onSubmitted,
    onSaved,
  });
  const { isPending, submit } = controller;
  const isUpdate = Boolean(initial);

  const description =
    'Erfasse die technische Nachfrage. Gewährleistung und Berechnung bleiben bis zur späteren Prüfung ausdrücklich vorläufig.';
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={initial ? 'Servicefall bearbeiten' : 'Servicefall erfassen'}
      description={description}
      size="form"
      state={{
        kind: 'form',
        form: serviceCaseForm({
          description,
          fields: (
            <>
              {!initial && <ServiceCaseIntakeFields controller={controller} />}
              <ServiceCaseTriageFields controller={controller} isUpdate={isUpdate} />
              <ServiceCaseSiteFields controller={controller} />
              <ServiceCaseClosingFields controller={controller} isUpdate={isUpdate} />
            </>
          ),
          retryField: initial ? 'service-reason' : 'service-summary',
          onSubmit: submit,
          submit: { label: 'Speichern', pending: isPending },
          error: controller.error,
        }),
      }}
    />
  );
}
