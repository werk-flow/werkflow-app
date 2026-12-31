import { useState } from 'react';
import { useClockState } from '@/components/clock-state-context';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { ClockFAB } from '@/components/clock-fab';
import { TimeActivityDialog } from '@/components/time-activity-dialog';
import { endSessionAfterCheck } from '@/components/shared/unsent-work-gate';
import { BannerProvider } from '@/components/ui/banner';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { CLOCK_ORGANIZATION_ID, OPENED_JOB_ID } from './clock-state-fixture';

function ClockCallerProbe() {
  const { clockIn, isReady, state, refresh, retry } = useClockState();
  const [open, setOpen] = useState(false);
  const [jobPageOpen, setJobPageOpen] = useState(false);
  const [sessionEnd, setSessionEnd] = useState('');
  return (
    <>
      <output aria-label="Abmeldung">{sessionEnd}</output>
      <button
        type="button"
        onClick={async () => {
          setSessionEnd('');
          const ended = await endSessionAfterCheck(
            (message) => setSessionEnd(`Prüfung fehlgeschlagen: ${message}`),
            async () => undefined,
          );
          setSessionEnd((failure) => failure || (ended ? 'Sitzung darf enden' : 'Sitzung bleibt'));
        }}
      >
        Abmelden prüfen
      </button>
      <button
        type="button"
        onClick={async () => {
          setSessionEnd('');
          // A flow that fails after the check, as a clock-out the server refuses.
          await endSessionAfterCheck(
            (message) => setSessionEnd(`Prüfung fehlgeschlagen: ${message}`),
            async () => {
              throw new Error('the clock-out failed');
            },
          ).catch(() => setSessionEnd('Abmeldung fehlgeschlagen'));
        }}
      >
        Abmelden mit Fehler
      </button>
      <output aria-label="Zeitstatus">{isReady ? `Bereit: ${state?.sessionVersion}` : 'Nicht bereit'}</output>
      <button
        type="button"
        onClick={async () => {
          window.clockContract.directResult = await clockIn(null);
        }}
      >
        Direkter Startversuch
      </button>
      <button type="button" onClick={() => void retry()}>
        Zeitstatus aktualisieren
      </button>
      {/* A saved manual entry or session end refreshes the clock as manual-entry-button.tsx does. */}
      <button type="button" onClick={() => void refresh()}>
        Nach dem Speichern aktualisieren
      </button>
      <button type="button" onClick={() => setOpen(true)}>
        Aktivitätsdialog prüfen
      </button>
      <TimeActivityDialog open={open} onOpenChange={setOpen} organizationId={CLOCK_ORGANIZATION_ID} />
      {/* The job page passes its own job, as field-work-pack-time-section.tsx does. */}
      <button type="button" onClick={() => setJobPageOpen(true)}>
        Aktivität am Auftrag wählen
      </button>
      <TimeActivityDialog
        open={jobPageOpen}
        onOpenChange={setJobPageOpen}
        organizationId={CLOCK_ORGANIZATION_ID}
        preferredJobId={OPENED_JOB_ID}
      />
      <ClockFAB />
    </>
  );
}

export function ClockContractFixture() {
  const [left, setLeft] = useState(false);
  return (
    <BannerProvider>
      <OpenDialogProvider>
        {left ? null : (
          <ClockStateProvider>
            <ClockCallerProbe />
          </ClockStateProvider>
        )}
        {/* Ends the clock for its person, as a switch of person or organization does. */}
        <button type="button" onClick={() => setLeft(true)}>
          Zeiterfassung verlassen
        </button>
      </OpenDialogProvider>
    </BannerProvider>
  );
}
