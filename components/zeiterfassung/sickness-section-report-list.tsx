'use client';

import { CalendarCheck } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatSicknessRange,
  SICKNESS_EVIDENCE_LABELS,
  SICKNESS_TYPE_LABELS,
  type SicknessReport,
} from '@/lib/sickness/types';
import { lazySicknessCancelDialog, lazySicknessEndDialog } from './own-absence-dialogs';
import { OwnAbsenceList, OwnAbsenceRow } from './own-absence-list';

type OwnSicknessReportListProps = {
  /** The active reports first. */
  reports: readonly SicknessReport[];
  settling: { isBusy: (id: string) => boolean };
  setEndReport: (report: SicknessReport) => void;
  setCancelReport: (report: SicknessReport) => void;
};

export function OwnSicknessReportList({
  reports,
  settling,
  setEndReport,
  setCancelReport,
}: OwnSicknessReportListProps) {
  return (
    <OwnAbsenceList title="Meine Krankmeldungen">
      {reports.map((report) => {
        const range = formatSicknessRange(report);
        const busy = settling.isBusy(report.id);
        return (
          <OwnAbsenceRow
            key={report.id}
            range={range}
            status={
              <StatusPill domain="sickness" state={report.status} size="sm">
                {report.status === 'reported' ? 'Aktiv' : 'Storniert'}
              </StatusPill>
            }
            pending={busy}
            actions={
              report.status === 'reported' && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEndReport(report)}
                    onPointerEnter={lazySicknessEndDialog.preload}
                    onFocus={lazySicknessEndDialog.preload}
                    disabled={busy}
                    aria-label={`Enddatum für die Krankmeldung vom ${range} setzen`}
                  >
                    <CalendarCheck />
                    {report.endDate === null ? 'Enddatum setzen' : 'Enddatum ändern'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => setCancelReport(report)}
                    onPointerEnter={lazySicknessCancelDialog.preload}
                    onFocus={lazySicknessCancelDialog.preload}
                    disabled={busy}
                    aria-label={`Krankmeldung vom ${range} stornieren`}
                  >
                    Stornieren
                  </Button>
                </>
              )
            }
          >
            {SICKNESS_TYPE_LABELS[report.absenceType]}
            {report.dayPortion === 'half_day' ? ' · Halbtägig' : ''}
            {report.evidenceRequired ? ` · ${SICKNESS_EVIDENCE_LABELS[report.evidenceStatus]}` : ''}
          </OwnAbsenceRow>
        );
      })}
    </OwnAbsenceList>
  );
}
