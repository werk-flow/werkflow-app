import { beforeEach, expect, mock, test } from 'bun:test';
import { createElement, useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StoredBooking } from '../material/booking-store';

// Keep the doubles for phone storage and native controls out of the other screens' tests.
if (process.env.PHONE_RETRIES !== '1') {
  test('the field screens offer a retry for the affected job and photo', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_RETRIES: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const view = ({ children }: { children?: ReactNode }) => children;
  const empty = () => null;
  const labelOf = ({ label }: { label: string }) => label;
  const reloadPack = mock<(id: string) => Promise<void>>(async () => undefined);
  const retryReportPhoto = mock<(id: string) => Promise<boolean>>(async () => true);
  let read = 'ready';
  let packReady = false;
  let bookings: StoredBooking[] = [];
  beforeEach(() => {
    bookings = [];
    packReady = false;
    read = 'ready';
  });
  const refreshMaterial = mock(async () => undefined);
  const { packOf } = await import('../store/fixtures');
  const pack = packOf('site');
  const line = {
    id: 'line',
    itemId: 'item',
    name: 'Rohr',
    unit: 'meter',
    plannedQuantity: 2,
    takenQuantity: 0,
    usedQuantity: 0,
    returnedQuantity: 0,
    jobTakenQuantity: 0,
    jobUsedQuantity: 0,
    jobReturnedQuantity: 0,
    preferredLocation: null,
  };
  pack.materialLines.items.push(line);
  mock.module('expo-router', () => ({
    useRouter: () => ({}),
    useLocalSearchParams: () => ({ jobId: 'site', action: 'take', lineId: line.id }),
  }));
  mock.module('@/components/ui/screen', () => ({ Screen: view }));
  mock.module('@/components/ui/skeleton', () => ({ SkeletonLine: () => 'loading' }));
  mock.module('@/components/material-picker', () => ({ MaterialPicker: empty }));
  mock.module('@/components/material-form', () => ({ MaterialForm: () => 'booking' }));
  const actions: (() => Promise<void>)[] = [];
  mock.module('react-native', () => ({
    StyleSheet: { create: Object },
    Image: empty,
    Pressable: empty,
    View: ({ children, style }: { children?: ReactNode; style?: { aspectRatio?: number } }) =>
      style?.aspectRatio === 1 ? ['square', children] : children,
    useWindowDimensions: () => ({ fontScale: 2 }),
  }));
  mock.module('@/components/questions', () => ({ confirmDeletion: mock() }));
  mock.module('@/components/ui/banner', () => ({ Banner: empty }));
  mock.module('@/components/ui/button', () => ({ Button: labelOf, ButtonRow: () => 'actions' }));
  mock.module('@/components/ui/empty-state', () => ({ EmptyState: empty }));
  mock.module('@/components/visit-section', () => ({ VisitSection: view, ListCut: empty }));
  mock.module('@/components/ui/text', () => ({ Text: view, Heading: view }));
  mock.module('@/components/ui/status-pill', () => ({ StatusPill: labelOf }));
  mock.module('@/components/ui/icon', () => ({ Icon: empty }));
  mock.module('@/photos/phone-photo-files', () => ({ photoUri: empty }));
  mock.module('@/components/report-card', () => ({ ReportCard: empty }));
  mock.module('@/components/waiting-decision', () => ({ WaitingDecision: empty }));
  mock.module('@/components/report-editor', () => ({ ReportEditor: empty }));
  mock.module('@/components/job-on-web', () => ({ JobOnWeb: empty }));
  mock.module('@/components/retry-banner', () => ({
    RetryBanner: ({ retry }: { retry: () => Promise<void> }) => {
      actions.push(retry);
      return null;
    },
  }));
  mock.module('@/session/phone-session', () => ({
    reloadPack,
    retryReportPhoto,
    useClock: () => ({ shown: {} }),
    useDay: () => ({}),
    refreshMaterial,
    useMe: empty,
    useSessionState: () => ({}),
    useMaterial: () => ({ bookings, read }),
    usePack: () => (packReady ? { pack } : { pack: null, noAnswer: 'failed' }),
    useReports: () => ({ arrived: [], waiting: [] }),
    openingReport: empty,
    startReport: empty,
    deleteBooking: mock(),
    removeReportPhoto: mock(),
    bindQuestion: mock(),
  }));
  test('without an assignment or cached pack the retry requests the report job', async () => {
    const { ReportPage } = await import('./report-page');
    actions.length = 0;
    renderToStaticMarkup(createElement(ReportPage, { reports: [], jobId: 'site' }));
    expect(actions).toHaveLength(1);
    await actions[0]?.();
    expect(reloadPack).toHaveBeenCalledWith('site');
  });
  test('an existing line opens after its pack arrives without reopening the route', async () => {
    const { default: MaterialScreen } = await import('../app/(app)/(heute)/einsatz/material');
    function Probe() {
      const [ready, setReady] = useState(false);
      packReady = ready;
      if (!ready) setReady(true);
      const screen = MaterialScreen();
      return screen.type(screen.props);
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe('booking');
  });
  test('a failed booking read keeps planned quantities beside the retry', async () => {
    const { MaterialSection } = await import('./material-section');
    read = 'failed';
    for (const bookable of [true, false]) {
      actions.length = 0;
      const text = renderToStaticMarkup(
        createElement(MaterialSection, { jobId: 'site', pack, offline: true, bookable }),
      );
      expect(text).toContain('Rohr');
      expect(text).toContain('Bedarf 2 Meter');
      expect(text).not.toContain('actions');
      expect(actions).toHaveLength(1);
    }
  });
  test.each(['take', 'use', 'return'] as const)(
    'a %s stopped with its person’s access says so and when it goes, and one the server refused keeps its words',
    async (action) => {
      const { MaterialSection } = await import('./material-section');
      const shown = (lostAt: string | null): string => {
        bookings = [
          {
            operationId: 'booking',
            lineId: line.id,
            itemId: line.itemId,
            name: line.name,
            unit: line.unit,
            jobId: 'site',
            jobLabel: 'Auftrag 1',
            action,
            newLine: false,
            quantity: 2,
            location: action === 'use' ? null : { id: 'store', name: 'Hauptlager' },
            note: null,
            capturedAt: '2026-12-24T08:00:00.000Z',
            state: 'refused',
            reason: 'forbidden',
            lostAt,
          },
        ];
        return renderToStaticMarkup(
          createElement(MaterialSection, { jobId: 'site', pack, offline: false, bookable: true }),
        );
      };
      const label = 'Übertragung gestoppt';
      const sentence =
        'Du hattest vorübergehend keinen Zugriff. Deshalb wird diese Buchung nicht mehr übertragen und am 31.12.2026 von diesem Gerät gelöscht. Prüfe die Mengen, bevor du neu buchst.';
      const lost = shown('2026-12-24T09:00:00.000Z');
      expect(lost).toContain(label);
      expect(lost).toContain(sentence);
      expect(lost).not.toContain('Nicht übertragen');
      // The person books anew on the line, not from here.
      expect(lost).toContain('Löschen');
      expect(lost).not.toContain('Neu buchen');
      const refused = shown(null);
      expect(refused).toContain('Nicht übertragen');
      expect(refused).toContain('Du hast keine Berechtigung für diese Aktion.');
      expect(refused).not.toContain(label);
    },
  );
  test('a failed local read retries bookings before the form can open', async () => {
    const { default: MaterialScreen } = await import('../app/(app)/(heute)/einsatz/material');
    actions.length = 0;
    packReady = true;
    read = 'failed';
    renderToStaticMarkup(createElement(MaterialScreen));
    expect(actions).toHaveLength(1);
    await actions[0]?.();
    expect(refreshMaterial).toHaveBeenCalledTimes(1);
  });
  test('a large photo status has room to wrap beyond the image square', async () => {
    const { PhotoTile } = await import('./ui/photo-tile');
    const props = { name: 'Foto', uri: 'kept', broken: 'Keine Vorschau' };
    expect(renderToStaticMarkup(createElement(PhotoTile, { ...props, mark: null }))).toContain('square');
    const text = renderToStaticMarkup(
      createElement(PhotoTile, {
        ...props,
        mark: { label: 'Nicht übertragen', role: 'destructive', symbol: 'circle-x' },
      }),
    );
    expect(text).toContain('Nicht übertragen');
    expect(text).not.toContain('square');
  });
  test('only the retryable photo gives the pending banner its retry promise', async () => {
    const { ReportPhotos } = await import('./report-photos');
    actions.length = 0;
    const photo = { state: 'stopped', linkId: 'link', fileName: 'a.jpg', sizeBytes: 1 };
    renderToStaticMarkup(
      createElement(ReportPhotos, {
        editable: true,
        parent: 'ready',
        photos: [
          { ...photo, documentId: 'lost', reason: 'file_missing' },
          { ...photo, documentId: 'here', reason: 'rejected' },
        ],
      }),
    );
    expect(actions).toHaveLength(1);
    const retry = actions[0]?.();
    expect(retry).toBeInstanceOf(Promise);
    await retry;
    expect(retryReportPhoto).toHaveBeenCalledWith('here');
  });
}
