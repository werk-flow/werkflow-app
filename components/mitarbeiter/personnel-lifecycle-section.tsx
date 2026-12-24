'use client';

import { DialogLayout } from '@/components/shared/dialog-layout';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';

import {
  PersonnelLifecycleAccessFields,
  PersonnelLifecycleEmploymentFields,
  PersonnelLifecycleUploadFields,
} from './personnel-lifecycle-dialog-parts';
import { PersonnelLifecycleDocumentsList } from './personnel-lifecycle-documents-list';
import { lifecycleForm } from './personnel-lifecycle-form';
import { PersonnelLifecycleHandoverDialog } from './personnel-lifecycle-handover';
import {
  PersonnelLifecyclePlanDialog,
  PersonnelLifecycleRequirementDialog,
} from './personnel-lifecycle-onboarding-dialogs';
import { PersonnelLifecycleOnboardingList } from './personnel-lifecycle-onboarding-list';
import { PersonnelLifecycleOverview } from './personnel-lifecycle-overview';
import { usePersonnelLifecycleDocuments } from './use-personnel-lifecycle-documents';
import {
  usePersonnelLifecyclePlan,
  usePersonnelLifecycleRequirements,
} from './use-personnel-lifecycle-onboarding';
import { usePersonnelLifecycleHandover } from './use-personnel-lifecycle-handover';
import { usePersonnelLifecycleTransitions } from './use-personnel-lifecycle-transitions';
import { usePersonnelLifecycleView } from './use-personnel-lifecycle-view';

const SAVE = { label: 'Speichern', pendingLabel: 'Wird gespeichert…' };

type PersonnelLifecycleSectionProps = {
  data: PersonnelLifecycleView;
  canManage: boolean;
  canAdministerAccess: boolean;
};

export function PersonnelLifecycleSection({
  data: initialData,
  canManage,
  canAdministerAccess,
}: PersonnelLifecycleSectionProps) {
  const lifecycle = usePersonnelLifecycleView(initialData);
  const plan = usePersonnelLifecyclePlan(lifecycle);
  const requirements = usePersonnelLifecycleRequirements(lifecycle);
  const documents = usePersonnelLifecycleDocuments(lifecycle);
  const handover = usePersonnelLifecycleHandover(lifecycle);
  const transitions = usePersonnelLifecycleTransitions(lifecycle, handover.openHandover);

  return (
    <section
      className="@container min-w-0 space-y-6 @[70rem]/detail:col-span-2 @7xl/detail:col-span-1"
      aria-labelledby="personnel-lifecycle-title"
      data-testid="personnel-lifecycle"
    >
      <PersonnelLifecycleOverview
        lifecycle={lifecycle}
        transitions={transitions}
        canAdministerAccess={canAdministerAccess}
        canManage={canManage}
      />

      <PersonnelLifecycleOnboardingList
        lifecycle={lifecycle}
        plan={plan}
        requirements={requirements}
        canManage={canManage}
      />

      <PersonnelLifecycleDocumentsList lifecycle={lifecycle} documents={documents} canManage={canManage} />

      <DialogLayout
        open={transitions.accessOpen}
        onOpenChange={transitions.setAccessOpen}
        title="Organisationszugang steuern"
        description="Die Änderung gilt nur für diese Organisation. Das globale Konto bleibt unberührt."
        state={{
          kind: 'form',
          form: lifecycleForm(lifecycle, {
            fields: <PersonnelLifecycleAccessFields lifecycle={lifecycle} transitions={transitions} />,
            submit: SAVE,
            onSubmit: transitions.submitAccess,
          }),
        }}
      />

      <DialogLayout
        open={transitions.employmentOpen}
        onOpenChange={transitions.setEmploymentOpen}
        title="Beschäftigungsübergang erfassen"
        description="Historische Zuordnungen bleiben erhalten. Offene Arbeit übergibst du über „Arbeit übergeben“."
        state={{
          kind: 'form',
          form: lifecycleForm(lifecycle, {
            fields: <PersonnelLifecycleEmploymentFields lifecycle={lifecycle} transitions={transitions} />,
            submit: SAVE,
            onSubmit: transitions.submitEmployment,
          }),
        }}
      />

      <PersonnelLifecycleHandoverDialog lifecycle={lifecycle} handover={handover} />

      <PersonnelLifecyclePlanDialog lifecycle={lifecycle} plan={plan} />

      <PersonnelLifecycleRequirementDialog lifecycle={lifecycle} requirements={requirements} />

      <DialogLayout
        open={documents.uploadOpen}
        onOpenChange={documents.setUploadOpen}
        title="Geschützte Personalunterlage"
        description="Die Datei wird direkt in den privaten Speicher geladen. Sie erscheint nicht in der normalen Dokumentenbibliothek."
        state={{
          kind: 'form',
          form: lifecycleForm(lifecycle, {
            fields: <PersonnelLifecycleUploadFields lifecycle={lifecycle} documents={documents} />,
            submit: { label: 'Hochladen', pendingLabel: 'Wird hochgeladen…' },
            onSubmit: documents.submitUpload,
          }),
        }}
      />
    </section>
  );
}
