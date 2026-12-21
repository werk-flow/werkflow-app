import 'server-only';

import { type ToolValue, recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { namedDoing, NOTHING_FOUND, recordLine } from '@/lib/ai/tools/tool-lines';
import { formatSiteAddress } from '@/lib/clients/types';
import { formatQuantity } from '@/lib/document-rendering/format';
import { readJobById, readJobByNumber } from '@/lib/jobs/job-detail-reads';
import { jobDetailHref } from '@/lib/jobs/routes';
import { JOB_PRIORITY_LABELS, JOB_STATUS_LABELS, type JobWithDetails } from '@/lib/jobs/types';
import { readJobScope } from '@/lib/orders/reads';
import type { FieldScopeOrder } from '@/lib/orders/types';
import { formatEmployeeRecordName } from '@/lib/personnel/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { z } from '@/lib/zod';

/**
 * The UTF-8 bytes one call returns at most per text, the names of the team,
 * and the bytes of the Auftragsumfang, so a turn's next step stays under its
 * input cap: no column bounds these texts, and a description may hold 20,000
 * characters. The job page shows the rest.
 */
const LIMITS = { longTextBytes: 4_000, shortTextBytes: 400, team: 20, scopeBytes: 6_000 } as const;

/** What one entry of the Auftragsumfang costs besides its texts: its keys, labels and numbers. */
const SCOPE_ENTRY_FRAMING_BYTES = 160;

/**
 * A text NFC-normalized and cut at `maxBytes` UTF-8 bytes, and whether it was
 * cut. Normalized first, because NFC can lengthen a text and `recordText`
 * normalizes it again, which then changes nothing.
 */
function bounded(text: string | null, maxBytes: number): { text: string | null; cut: boolean } {
  const normalized = text?.normalize('NFC') ?? null;
  if (normalized === null || Buffer.byteLength(normalized) <= maxBytes)
    return { text: normalized, cut: false };
  let kept = '';
  let bytes = 0;
  for (const character of normalized) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxBytes) break;
    kept += character;
  }
  return { text: kept, cut: true };
}

/** A short field at its byte cap; a cut one ends in „…“. */
function cappedShortText(text: string | null): string | null {
  const { text: kept, cut } = bounded(text, LIMITS.shortTextBytes);
  return cut ? `${kept}…` : kept;
}

/** A short field as record text, at its byte cap. */
function cappedRecordText(text: string | null): ToolValue {
  return recordText(cappedShortText(text));
}

/**
 * The Auftragsumfang as the field page shows it (`readJobScope`): text,
 * quantity and unit, never a price, for every role (B19). Entries follow in
 * page order until `scopeBytes` is spent; the rest is cut and counted.
 */
function scopeValue(scope: readonly FieldScopeOrder[]): Record<string, ToolValue> {
  let bytesLeft = LIMITS.scopeBytes;
  let cut = false;
  const fits = (...texts: Array<string | null>): boolean => {
    const bytes = texts.reduce((sum, text) => sum + Buffer.byteLength(text ?? ''), SCOPE_ENTRY_FRAMING_BYTES);
    cut ||= bytes > bytesLeft;
    if (!cut) bytesLeft -= bytes;
    return !cut;
  };
  const orders: ToolValue[] = [];
  for (const order of scope) {
    const offerNumber = cappedShortText(order.offerNumber);
    if (!fits(offerNumber)) break;
    const sections: ToolValue[] = [];
    for (const section of order.sections) {
      const title = cappedShortText(section.title);
      if (!fits(section.number, title)) break;
      const lines: ToolValue[] = [];
      for (const line of section.lines) {
        const name = cappedShortText(line.name);
        const description = cappedShortText(line.description);
        const unit = line.kind === 'position' ? cappedShortText(line.unitLabel) : null;
        if (!fits(name, description, unit)) break;
        lines.push({
          nummer: line.kind === 'position' ? line.number : null,
          text: recordText(name),
          beschreibung: recordText(description),
          menge: line.kind === 'position' ? formatQuantity(line.quantity) : null,
          einheit: recordText(unit),
        });
      }
      sections.push({ nummer: section.number, titel: recordText(title), zeilen: lines });
    }
    orders.push({
      angebot: recordText(offerNumber),
      // The page marks an order of the job's project „Umfang des ganzen Projekts“.
      ganzesProjekt: order.workKind === 'project',
      abschnitte: sections,
    });
  }
  return {
    auftragsumfang: orders,
    auftragsumfangGekuerzt: cut,
    auftragsumfangZeilen: scope.reduce(
      (sum, order) => sum + order.sections.reduce((lines, section) => lines + section.lines.length, 0),
      0,
    ),
  };
}

/** The job as the model reads it, from the page reader's result for the caller's role. */
function jobValue(job: JobWithDetails): Record<string, ToolValue> {
  const { client, site, contact, project } = job;
  const description = bounded(job.description, LIMITS.longTextBytes);
  const access = bounded(site?.accessNotes ?? null, LIMITS.longTextBytes);
  // A job with several visits is planned on the Plantafel; its own date names only one, so the page shows none.
  const severalVisits = (job.scheduledVisitCount ?? 0) > 1;
  return {
    nummer: cappedRecordText(job.jobNumber),
    altnummer: cappedRecordText(job.sourceNumber ?? null),
    titel: cappedRecordText(job.title),
    beschreibung: recordText(description.text),
    beschreibungGekuerzt: description.cut,
    // The status the job page shows: the work's execution state, else the old status.
    status: job.executionState ? WORK_EXECUTION_LABELS[job.executionState] : JOB_STATUS_LABELS[job.status],
    geparkt: job.status === 'geparkt',
    prioritaet: JOB_PRIORITY_LABELS[job.priority],
    termin: severalVisits ? null : job.plannedDate,
    uhrzeit: severalVisits ? null : job.plannedTime,
    geplanteMinuten: job.plannedWorkingMinutes,
    erledigtAm: job.actualCompletionDate,
    geplanteEinsaetze: job.scheduledVisitCount ?? 0,
    kunde: client
      ? {
          name: cappedRecordText(client.name),
          kundennummer: cappedRecordText(client.customerNumber),
          adresse: cappedRecordText(client.address),
          telefon: cappedRecordText(client.phone),
        }
      : null,
    einsatzort: {
      name: cappedRecordText(site?.name ?? null),
      adresse: cappedRecordText((site && formatSiteAddress(site)) || job.location),
      zugang: recordText(access.text),
      zugangGekuerzt: access.cut,
    },
    ansprechpartner: contact
      ? {
          name: cappedRecordText(contact.name),
          rolle: cappedRecordText(contact.role),
          telefon: cappedRecordText(contact.phone),
        }
      : null,
    projekt: project
      ? { nummer: cappedRecordText(project.projectNumber), name: cappedRecordText(project.name) }
      : null,
    team: job.assignments
      .slice(0, LIMITS.team)
      .map((person) => cappedRecordText(formatEmployeeRecordName(person))),
    teamGesamt: job.assignments.length,
    // The link holds the editable numbers, so it is record text too; both are at most 100 characters.
    link: recordText(jobDetailHref(job, project)),
  };
}

/**
 * One Auftrag through the reader of `/auftraege/[jobNumber]`: the office reads
 * any job of its organization, an employee only an assigned one, in the field
 * view. The page's billing parties and work leads stay out, and every role
 * reads the Auftragsumfang through the field page's reader, without prices.
 */
export const auftragLesen = defineTool({
  name: 'auftrag_lesen',
  label: 'Auftrag lesen',
  doing: (input) => namedDoing(input.nummer, (nummer) => `Liest Auftrag ${nummer}`, 'Liest den Auftrag'),
  description:
    'Liest einen Auftrag nach Nummer: Beschreibung, Status, Termin, Kunde, Einsatzort mit Zugang, Ansprechpartner, Projekt, Team, Auftragsumfang ohne Preise und Link. Handwerker lesen nur zugewiesene Aufträge.',
  input: z.strictObject({
    nummer: z.string().trim().min(1).max(100).describe('Auftragsnummer'),
  }),
  roles: ['admin', 'buero', 'employee'],
  control: 'read',
  audit: 'ledger',
  idempotency: 'not_needed',
  dataClasses: ['work', 'customer', 'staff-name'],
  writesMemory: false,
  async execute(input, ctx, run) {
    // Only the job the turn's panel names reads by its id (B8); every other input is a number.
    const read =
      run.subject?.kind === 'auftrag' && run.subject.id === input.nummer
        ? await readJobById(ctx, input.nummer, 'auftragLesen')
        : await readJobByNumber(ctx, input.nummer, 'auftragLesen');
    if (!read.success) {
      if (read.error === 'job_not_found')
        return { status: 'ok', value: { auftrag: null }, shown: NOTHING_FOUND };
      return { status: read.error === 'not_authorized' ? 'refused' : 'failed' };
    }
    // The job read says whether an order exists; a job without one reads no scope.
    const scope = await readJobScope(read.job.id, read.orders);
    if (!scope.success) return { status: scope.error === 'not_authorized' ? 'refused' : 'failed' };
    return {
      status: 'ok',
      value: { auftrag: { ...jobValue(read.job), ...scopeValue(scope.scope) } },
      shown: recordLine(
        'Auftrag',
        { number: read.job.jobNumber, title: read.job.title },
        jobDetailHref(read.job, read.job.project),
      ),
    };
  },
});
