import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { FieldWorkPackSource } from '@/components/auftraege/work-pack/field-work-pack-source';
import { RecordRow } from '@/components/shared/record-rows';
import {
  EQUIPMENT_STATE_LABELS,
  EQUIPMENT_SUBTYPE_LABELS,
  fieldEquipmentAnchor,
  type EquipmentFieldProjection,
} from '@/lib/installed-equipment/types';
import type { JobWithDetails } from '@/lib/jobs/types';
import { SERVICE_CASE_URGENCY_LABELS } from '@/lib/service-cases/types';
import { formatGermanDate } from '@/lib/utils';
import { FieldEquipmentRecordButton } from './field-equipment-record-button';
import type { FieldWorkPackData } from './field-work-pack-data';

type FieldWorkPackContextProps = {
  job: Pick<JobWithDetails, 'id'>;
  data: Pick<FieldWorkPackData, 'serviceContextResult' | 'maintenanceContextResult' | 'equipmentResult'>;
};

function equipmentNames(items: readonly Pick<EquipmentFieldProjection, 'equipmentNumber' | 'name'>[]) {
  return items.map((item) => `${item.equipmentNumber} · ${item.name}`).join(', ');
}

/** Service and maintenance context released for this job. */
export function FieldWorkPackContextSources({ job, data }: FieldWorkPackContextProps) {
  return (
    <>
      <FieldWorkPackServiceContext job={job} data={data} />
      <FieldWorkPackMaintenanceContext job={job} data={data} />
    </>
  );
}

/** The service cases released for this job. */
function FieldWorkPackServiceContext({ job, data }: FieldWorkPackContextProps) {
  const { serviceContextResult } = data;
  // Hidden while empty: the job comes from no service case.
  if (serviceContextResult.success && serviceContextResult.contexts.length === 0) return null;
  return (
    <FieldWorkPackSource
      sourceId={`${job.id}:service-context`}
      success={serviceContextResult.success}
      title="Servicekontext nicht verfügbar"
      description="Die für diesen Auftrag freigegebenen Servicehinweise konnten nicht geladen werden."
    >
      {serviceContextResult.success ? (
        <section aria-label="Serviceeinsatz">
          {jobSectionHeading({ title: 'Serviceeinsatz', count: 0 })}
          <div className="divide-y">
            {serviceContextResult.contexts.map((context) => (
              <RecordRow
                key={context.caseNumber}
                kind="line"
                title={context.summary}
                details={[
                  `${context.caseNumber} · ${SERVICE_CASE_URGENCY_LABELS[context.urgency]}`,
                  context.accessInstructions && (
                    <span className="text-sm text-foreground">Zugang: {context.accessInstructions}</span>
                  ),
                  context.equipment.length > 0 && `Betroffene Anlagen: ${equipmentNames(context.equipment)}`,
                ]}
              />
            ))}
          </div>
        </section>
      ) : null}
    </FieldWorkPackSource>
  );
}

/** The maintenance plans released for this job. */
function FieldWorkPackMaintenanceContext({ job, data }: FieldWorkPackContextProps) {
  const { maintenanceContextResult } = data;
  // Hidden while empty: the job comes from no maintenance plan.
  if (maintenanceContextResult.success && maintenanceContextResult.contexts.length === 0) return null;
  return (
    <FieldWorkPackSource
      sourceId={`${job.id}:maintenance-context`}
      success={maintenanceContextResult.success}
      title="Wartungskontext nicht verfügbar"
      description="Die für diesen Auftrag freigegebenen Wartungshinweise konnten nicht geladen werden."
    >
      {maintenanceContextResult.success ? (
        <section aria-label="Wartung">
          {jobSectionHeading({ title: 'Wartung', count: 0 })}
          <div className="divide-y">
            {maintenanceContextResult.contexts.map((context) => (
              <RecordRow
                key={`${context.planNumber}:${context.dueDate}`}
                kind="line"
                title={`${context.templateName} · Version ${context.templateVersionNumber}`}
                details={[
                  `${context.planNumber} · fällig ${formatGermanDate(context.dueDate)}`,
                  context.operationalInstructions && (
                    <span className="text-sm text-foreground">{context.operationalInstructions}</span>
                  ),
                  `Anlagen: ${equipmentNames(context.equipment)}`,
                ]}
              />
            ))}
          </div>
        </section>
      ) : null}
    </FieldWorkPackSource>
  );
}

/** Installed equipment explicitly linked to this job. */
export function FieldWorkPackEquipmentSource({ job, data }: FieldWorkPackContextProps) {
  const { equipmentResult } = data;
  // Hidden while empty: the job is linked to no Anlage.
  if (equipmentResult.success && equipmentResult.equipment.length === 0) return null;
  return (
    <FieldWorkPackSource
      sourceId={`${job.id}:equipment`}
      success={equipmentResult.success}
      title="Anlagendaten nicht verfügbar"
      description="Die ausdrücklich mit diesem Auftrag verknüpften Anlagen konnten nicht geladen werden."
    >
      {equipmentResult.success ? (
        <section aria-label="Anlagen am Einsatzort">
          {jobSectionHeading({
            title: 'Anlagen am Einsatzort',
            count: 0,
            note: 'Nur Anlagen, die ausdrücklich mit diesem Auftrag verknüpft sind.',
          })}
          <div className="divide-y">
            {equipmentResult.equipment.map((item) => (
              <div key={item.id} id={fieldEquipmentAnchor(item.id)} className="scroll-mt-4 wrap-anywhere">
                <RecordRow
                  kind="line"
                  title={item.name}
                  details={[
                    `${item.equipmentNumber} · ${EQUIPMENT_STATE_LABELS[item.state]}`,
                    item.sourceNumber && `Nummer im Altsystem: ${item.sourceNumber}`,
                  ]}
                >
                  <p className="text-sm">
                    {[item.manufacturer, item.model].filter(Boolean).join(' · ') ||
                      'Hersteller und Modell nicht erfasst'}
                  </p>
                  {(item.subtype || item.locationDetail) && (
                    <p className="text-xs text-muted-foreground">
                      {[item.subtype ? EQUIPMENT_SUBTYPE_LABELS[item.subtype] : null, item.locationDetail]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  <FieldEquipmentRecordButton
                    jobId={job.id}
                    equipment={{ id: item.id, equipmentNumber: item.equipmentNumber, name: item.name }}
                  />
                </RecordRow>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </FieldWorkPackSource>
  );
}
