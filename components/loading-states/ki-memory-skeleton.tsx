'use client';

import { KiNotReleasedSkeleton, useKiReleased } from '@/components/loading-states/ki-release';
import { KNOWLEDGE } from '@/components/settings/ki-organization-memory-copy';
import { KiOrganizationMemoryFrame } from '@/components/settings/ki-organization-memory-frame';
import { AreaForm, AreaLoadingGroup } from '@/components/shared/area-form';
import { AreaTextRow, AreaTextSkeleton } from '@/components/shared/area-text-row';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { ORGANIZATION_DOCUMENT_LABELS, ORGANIZATION_DOCUMENTS } from '@/lib/ai/memory/note';

function textPlaceholder(text: string) {
  return (
    <Skeleton>
      <span className="invisible">{text}</span>
    </Skeleton>
  );
}

function proposal(replacement: boolean) {
  return (
    <AreaTextRow
      loading
      meta={textPlaceholder(
        replacement
          ? 'Regeln · wartet bis 12.01.2027, 12:00'
          : 'Über den Betrieb · wartet bis 12.01.2027, 12:00',
      )}
      actions={
        <>
          <ButtonSkeleton variant="outline" size="sm">
            {KNOWLEDGE.decline}
          </ButtonSkeleton>
          <ButtonSkeleton variant="outline" size="sm">
            {KNOWLEDGE.accept}
          </ButtonSkeleton>
        </>
      }
    >
      {replacement && textPlaceholder('Entfällt: Die bisherige Regel für alle.')}
      {textPlaceholder(
        replacement
          ? 'Neu: Einen Hinweis für das Team ergänzen.'
          : 'Neu: Eine weitere Zeile mit Hinweisen für das Team.',
      )}
    </AreaTextRow>
  );
}

function editor(label: string) {
  return (
    <AreaLoadingGroup key={label} title={label} submit={KNOWLEDGE.submit}>
      <Field
        density="form"
        label={label}
        hideLabel
        description={<span className="invisible">Eine Zeile mit einem Hinweis.</span>}
      >
        <AreaTextSkeleton rows={8} />
      </Field>
    </AreaLoadingGroup>
  );
}

export function KiOrganizationMemorySkeleton() {
  const released = useKiReleased();
  return (
    <KiOrganizationMemoryFrame>
      {released ? (
        <AreaForm description={KNOWLEDGE.intro}>
          <AreaLoadingGroup title={KNOWLEDGE.proposals}>
            <ol className="divide-y">
              {proposal(false)}
              {proposal(true)}
            </ol>
          </AreaLoadingGroup>
          {ORGANIZATION_DOCUMENTS.map((document) => editor(ORGANIZATION_DOCUMENT_LABELS[document]))}
          <AreaLoadingGroup title={KNOWLEDGE.versions}>
            <ol className="divide-y">
              <AreaTextRow
                loading
                meta={textPlaceholder('12.01.2027, 12:00 · Von Hand geschrieben')}
                status={textPlaceholder('Aktuell')}
              >
                {textPlaceholder(
                  'Eine gespeicherte Zeile mit Hinweisen.\nEine weitere Zeile mit Hinweisen.\nEine dritte Zeile mit Hinweisen.',
                )}
              </AreaTextRow>
              <AreaTextRow
                loading
                meta={textPlaceholder('11.01.2027, 12:00 · Von der Assistenz vorgeschlagen und übernommen')}
                status={
                  <ButtonSkeleton variant="outline" size="sm">
                    Zurückholen
                  </ButtonSkeleton>
                }
              >
                {textPlaceholder('Eine gespeicherte Zeile.')}
              </AreaTextRow>
            </ol>
          </AreaLoadingGroup>
        </AreaForm>
      ) : (
        <KiNotReleasedSkeleton />
      )}
    </KiOrganizationMemoryFrame>
  );
}
