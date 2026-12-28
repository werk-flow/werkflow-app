import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

// docs/features/time-tracking.md: once a correction gave the running time another activity or job, the
// person's clock names it, counts for it and offers its next actions. A clock-out then changes no
// minute, and the next clock action counts from its own time, also back to the recorded activity.
test('the running clock goes on from the activity that a correction gave it', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/time-correction-corrected-activity.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  const minutes = (work: number, pause: number, callout = 0) => ({ work, break: pause, callout });
  const counted = (work: number, pause: number) => ({ work, break: pause });
  const pause = (since: string, resume: string[] = ['Weiter: Arbeit']) => ({
    names: 'Pause',
    breakSince: since,
    offers: [...resume, 'Anderer Auftrag …'],
  });
  const HEATING = ['Weiter: Arbeit · Heizung · A-1', 'Weiter ohne Auftrag'];
  const BATH = ['Weiter: Arbeit · Bad · A-2', 'Weiter ohne Auftrag'];
  const overMidnight = {
    before: { ...pause('22:00', BATH), shown: minutes(120, 119) },
    after: { ...pause('22:00', BATH), shown: minutes(0, 1) },
    aDayLater: { ...pause('22:00', BATH), shown: minutes(0, 60) },
  };
  const works = (names: string, job: string) => ({ names, offers: ['Pause', 'Fahrt starten', job] });
  const running = (since: string, activity: string, presence: number) => ({
    since,
    activity,
    resume: activity,
    presence,
  });
  expect(JSON.parse(stdout)).toEqual({
    legacy: {
      'later start': { ...running('08:30', 'work', 270), shift: '08:30', shown: minutes(270, 0) },
      'call-out': { ...running('11:30', 'callout', 300), shift: '08:00', shown: minutes(300, 0, 90) },
      'job before a break': {
        ...running('12:00', 'break', 300),
        shift: '08:00',
        breakSince: '12:00',
        resume: 'work',
        job: 'Bad',
        shown: minutes(240, 60),
      },
      'added end': { presence: 90, since: null, shift: null, shown: minutes(90, 0) },
    },
    results: {
      'a job that was a break, and on with the first button': {
        ...pause('12:00'),
        shown: minutes(240, 60),
        week: counted(300, 60),
        activities: ['08:00 work', '12:00 break', '13:00 work'],
        segments: 3,
      },
      'a job that was a break, and back to that job': {
        ...pause('12:00'),
        shown: minutes(240, 60),
        week: counted(300, 60),
        activities: ['08:00 work', '12:00 break', '13:00 work Heizung'],
        segments: 3,
      },
      'a job that was a break, and the end': {
        ...pause('12:00'),
        shown: minutes(240, 60),
        week: counted(240, 60),
        activities: ['08:00 work', '12:00 break'],
        segments: 2,
      },
      'a whole shift that was a break': {
        ...pause('12:00'),
        shown: minutes(0, 60),
        week: counted(60, 60),
        activities: ['12:00 break', '13:00 work'],
        segments: 2,
      },
      'work without a job, and back to that job': {
        ...works('Arbeit', 'Auftrag zuordnen …'),
        shown: minutes(300, 0),
        week: counted(360, 0),
        activities: ['08:00 work', '12:00 work', '13:00 work Heizung'],
        segments: 3,
      },
      'work on another job': {
        ...works('Arbeit · Bad · A-2', 'Auftrag wechseln …'),
        shown: minutes(300, 0),
        week: counted(360, 0),
        activities: ['08:00 work', '12:00 work Bad', '13:00 work'],
        segments: 3,
      },
      'a break after work on another job': {
        ...pause('12:00', BATH),
        shown: minutes(240, 60),
        week: counted(300, 60),
        activities: ['08:00 work Bad', '12:00 break', '13:00 work Bad'],
        segments: 3,
      },
      'work that was a call-out': {
        ...works('Notdienst · Heizung · A-1', 'Auftrag wechseln …'),
        shown: minutes(300, 0, 60),
        week: counted(360, 0),
        activities: ['08:00 work', '12:00 callout Heizung', '13:00 work Heizung'],
        segments: 3,
      },
      'a job that was a break, which then began later': {
        ...pause('12:10'),
        shown: minutes(240, 50),
        week: counted(300, 50),
        activities: ['08:00 work', '12:10 break', '13:00 work Heizung'],
        segments: 3,
      },
      'a drive that began later': {
        names: 'Fahrt',
        offers: ['Arbeit starten', 'Arbeit an Auftrag …', 'Pause'],
        shown: minutes(290, 0),
        week: counted(350, 0),
        activities: ['08:00 work', '12:10 travel', '13:00 work'],
        segments: 3,
      },
      'a break after a job that was a break': {
        ...pause('12:30'),
        shown: minutes(240, 60),
        week: counted(300, 60),
        activities: ['08:00 work', '12:00 break', '12:30 break', '13:00 work'],
        segments: 4,
      },
    },
    // The clock still resumes the work of the evening before, also when its read holds the break alone.
    afterMidnight: { ...pause('22:00', HEATING), shown: minutes(0, 60) },
    aDayLater: { ...pause('22:00', HEATING), shown: minutes(0, 60) },
    // The evening counts until midnight only, and its correction still names the job after it.
    eveningCorrected: {
      'before the break': overMidnight,
      'during the break': overMidnight,
    },
    drivesOverMidnight: {
      kind: 'travel',
      allocationKind: 'unallocated',
      jobId: null,
      travelRoute: 'company_to_site',
      travelRole: 'passenger',
    },
    foreignBoundary: 'correction_timeline_conflict',
    notAssigned: {
      'a corrected job, a drive': {
        ...works('Arbeit · Bad · A-2', 'Auftrag wechseln …'),
        shown: minutes(300, 0),
        activities: ['08:00 work Bad', '13:00 travel'],
      },
      'a corrected job, on after a break': {
        ...pause('12:00'),
        shown: minutes(240, 60),
        activities: ['08:00 work Bad', '12:00 break', '13:00 work'],
      },
      'a lost assignment, a drive': {
        ...works('Arbeit · Heizung · A-1', 'Auftrag wechseln …'),
        shown: minutes(300, 0),
        activities: ['08:00 work Heizung', '13:00 travel'],
      },
      'a lost assignment, on after a break': {
        ...pause('12:00'),
        shown: minutes(240, 60),
        activities: ['08:00 work Heizung', '12:00 break', '13:00 work'],
      },
    },
    driveToALostJob: {
      names: 'Fahrt · Heizung · A-1',
      offers: ['Arbeit starten', 'Arbeit an anderem Auftrag …', 'Pause'],
      shown: minutes(60, 0),
    },
    // The automatic rule counts no recorded break: none after five hours, half an hour after six.
    automatic: { ...pause('12:00'), shown: minutes(300, 0), week: counted(330, 30) },
  });
});
