import { describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PACKAGE_PLACEMENT, TEXT_BLOCK_PLACEMENT } from '@/components/angebote/list-placements';
import {
  CAPABILITY_OPTION_PLACEMENT,
  WORK_TEMPLATE_PLACEMENT,
} from '@/components/arbeitsvorlagen/list-placements';
import { JOB_MATERIAL_LINE_PLACEMENT } from '@/components/inventar/list-placements';
import { CLIENT_PLACEMENT, CONTACT_PLACEMENT, SITE_PLACEMENT } from '@/components/kunden/list-placements';
import {
  INVITE_PLACEMENT,
  MEMBERSHIP_PLACEMENT,
  QUALIFICATION_RECORD_PLACEMENT,
  TEAM_PLACEMENT,
} from '@/components/mitarbeiter/list-placements';
import type { Invite } from '@/components/mitarbeiter/invitations-table';
import type { TeamMembership } from '@/components/mitarbeiter/use-team-management-memberships';
import { useOptimisticList, type InsertPlacement, type OptimisticList } from '@/hooks/use-optimistic-list';
import { buildContactEcho, buildSiteEcho, demotePrimaryHolders } from '@/lib/clients/relation-echo';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import type { CustomerListItem } from '@/lib/clients/list-page';
import { buildPlannedMaterialLineDraft } from '@/lib/inventory/material-line-echo';
import type { JobMaterialLine } from '@/lib/inventory/types';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import type { TextBlockListEntry } from '@/lib/price-catalog/text-blocks';
import type { CapabilityDefinition, EmployeeCapabilityRecord, Team } from '@/lib/qualifications/types';
import type { WorkTemplateSummary } from '@/lib/work-templates/types';

// Rule test: realtime-and-caching.md, "Feedback and stability": a create lands
// in place. For each create flow, the shell row its submit shows sits at the
// index the confirmed row takes, and no row moves when the server confirms
// it: neither on the commit nor when the server's next list replaces the
// overlay. `before` and `after` are the server's lists in the reader's order;
// `submit` is the flow's own echo, when it changes more rows than its own.
// lib/conventions/create-placement.test.ts requires a case here for every
// declared insert placement, or a baseline entry.

type CreateFlow<Item> = {
  getId: (item: Item) => string;
  before: readonly Item[];
  /** The row the submit shows, under its temporary id, built as the flow builds it. */
  draft: Item;
  /** The row the server answers with: its id and the fields only the server makes. */
  confirmed: Item;
  after: readonly Item[];
  /** Shows the draft as the flow does; returns the other rows it changed, which the confirm settles. */
  submit?: (list: OptimisticList<Item>) => string[];
};

type Orders = { shell: string[]; committed: string[]; refreshed: string[] };

/** The ids in shown order: after the insert, after the commit, and once the server's next list arrived. */
function shownOrders<Item>(placement: InsertPlacement<Item>, flow: CreateFlow<Item>): Orders {
  const orders: Orders = { shell: [], committed: [], refreshed: [] };
  function Flow({ record }: { record: (step: keyof Orders, ids: string[]) => void }) {
    const [step, setStep] = useState<'insert' | 'shell' | 'committed' | 'refreshed'>('insert');
    const list = useOptimisticList({
      items: step === 'refreshed' ? flow.after : flow.before,
      getId: flow.getId,
      placement,
    });
    const [changed, setChanged] = useState<string[]>([]);
    const ids = list.items.map((row) => flow.getId(row.item));
    if (step === 'insert') {
      if (flow.submit) setChanged(flow.submit(list));
      else list.insert(flow.getId(flow.draft), flow.draft);
      setStep('shell');
    } else if (step === 'shell') {
      record('shell', ids);
      list.commit(flow.getId(flow.draft), flow.confirmed);
      for (const id of changed) list.settle(id);
      setStep('committed');
    } else if (step === 'committed') {
      record('committed', ids);
      setStep('refreshed');
    } else {
      record('refreshed', ids);
    }
    return null;
  }
  renderToStaticMarkup(
    <Flow
      record={(step, ids) => {
        orders[step] = ids;
      }}
    />,
  );
  return orders;
}

/** The shell row's index is the confirmed row's, and every other row keeps its index. */
function expectLandsInPlace<Item>(placement: InsertPlacement<Item>, flow: CreateFlow<Item>): void {
  const tempId = flow.getId(flow.draft);
  const confirmedId = flow.getId(flow.confirmed);
  const { shell, committed, refreshed } = shownOrders(placement, flow);
  expect(shell).toContain(tempId);
  expect(refreshed).toContain(confirmedId);
  const shellAsConfirmed = shell.map((id) => (id === tempId ? confirmedId : id));
  expect(committed, 'a row moved when the server answered').toEqual(shellAsConfirmed);
  expect(refreshed, "a row moved when the server's list arrived").toEqual(shellAsConfirmed);
}

const byId = (item: { id: string }): string => item.id;

/** The reader's list with the new row at the index the reader gives it. */
function insertAt<Item>(rows: readonly Item[], index: number, row: Item): Item[] {
  return [...rows.slice(0, index), row, ...rows.slice(index)];
}

const SERVER_TIME = '2026-12-14T09:00:05.000Z';
const CLIENT_TIME = '2026-12-14T09:00:04.000Z';

describe('useOptimisticList placement', () => {
  type Row = { id: string; name: string };
  const rows: Row[] = [
    { id: 'a', name: 'Ast' },
    { id: 'b', name: 'Birke' },
  ];

  test('a confirmed insert keeps its place before a later pending insert', () => {
    for (const newest of ['first', 'last'] as const) {
      const orders: string[][] = [];
      function TwoInserts({ record }: { record: (step: number, ids: string[]) => void }) {
        const [step, setStep] = useState(0);
        const list = useOptimisticList({
          items: rows,
          getId: byId,
          placement: { strategy: 'creation-order', newest },
        });
        record(
          step,
          list.items.map((row) => row.item.id),
        );
        if (step === 0) {
          list.insert('temp-1', { id: 'temp-1', name: 'Eiche' });
          list.insert('temp-2', { id: 'temp-2', name: 'Fichte' });
          setStep(1);
        } else if (step === 1) {
          list.commit('temp-1', { id: 'real-1', name: 'Eiche' });
          setStep(2);
        }
        return null;
      }
      renderToStaticMarkup(
        <TwoInserts
          record={(step, ids) => {
            orders[step] = ids;
          }}
        />,
      );
      const expected = newest === 'last' ? ['a', 'b', 'temp-1', 'temp-2'] : ['temp-2', 'temp-1', 'a', 'b'];
      expect(orders[1]).toEqual(expected);
      expect(orders[2]).toEqual(expected.map((id) => (id === 'temp-1' ? 'real-1' : id)));
    }
  });
});

describe('a create lands in place', () => {
  test('Kunden: a new customer', () => {
    const client = (id: string, name: string, customerNumber: string | null): CustomerListItem => ({
      id,
      organizationId: 'org-1',
      name,
      clientType: 'privat',
      customerNumber,
      invoiceEmail: null,
      invoiceDelivery: 'email',
      email: null,
      phone: null,
      address: null,
      notes: null,
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    });
    const before = [
      client('c-1', 'Ahrens', 'K-1001'),
      client('c-2', 'Özdemir', 'K-1002'),
      client('c-3', 'Zander', 'K-1003'),
    ];
    const draft = { ...client('temp-1', 'Müller', null), organizationId: '', createdAt: CLIENT_TIME };
    const confirmed = client('c-4', 'Müller', 'K-1004');
    expectLandsInPlace(CLIENT_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 1, confirmed),
    });
  });

  test('Kunden: a new contact made the primary one', () => {
    const base = buildContactEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const contact = (id: string, name: string, isPrimary: boolean): ClientContact => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
      isPrimary,
    });
    const before = [contact('p-1', 'Sabine Krause', true), contact('p-2', 'Anna Berg', false)];
    const draft = buildContactEcho(
      { id: 'neu-1', clientId: 'client-1' },
      { name: ' Jan Vogt ', isPrimary: true },
    );
    const confirmed = contact('p-3', 'Jan Vogt', true);
    expectLandsInPlace(CONTACT_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: [confirmed, contact('p-2', 'Anna Berg', false), contact('p-1', 'Sabine Krause', false)],
      submit: (list) => {
        const demoted = demotePrimaryHolders(list, draft);
        list.insert(draft.id, draft);
        return demoted;
      },
    });
  });

  test('Kunden: a new primary contact whose old holder then ties with a same-named contact', () => {
    const base = buildContactEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const contact = (id: string, name: string, isPrimary: boolean): ClientContact => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
      isPrimary,
    });
    // The reader sorts primary first, then by name, then by id.
    const before = [contact('f', 'Jan', true), contact('a', 'Jan', false)];
    const draft = buildContactEcho({ id: 'neu-1', clientId: 'client-1' }, { name: 'Anna', isPrimary: true });
    const confirmed = contact('n', 'Anna', true);
    expectLandsInPlace(CONTACT_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: [confirmed, contact('a', 'Jan', false), contact('f', 'Jan', false)],
      submit: (list) => {
        const demoted = demotePrimaryHolders(list, draft);
        list.insert(draft.id, draft);
        return demoted;
      },
    });
  });

  test('Kunden: a second primary contact made before the first one is listed', () => {
    const base = buildContactEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const contact = (id: string, name: string, isPrimary: boolean): ClientContact => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
      isPrimary,
    });
    const before = [contact('p', 'Paul', true)];
    const anna = contact('a', 'Anna', true);
    const zoe = contact('z', 'Zoe', true);
    const after = [zoe, contact('a', 'Anna', false), contact('p', 'Paul', false)];
    const shown = (list: OptimisticList<ClientContact>): string[] =>
      list.items.map(({ item }) => `${item.id === 'temp-z' ? 'z' : item.id}:${item.isPrimary}`);
    // Each save as useClientContacts runs it: Anna's confirmed but not yet listed, then Zoe's.
    function orders(zoeSucceeds: boolean): string[][] {
      const seen: string[][] = [];
      function Saves({ record }: { record: (step: number, rows: string[]) => void }) {
        const [step, setStep] = useState(0);
        const [demoted, setDemoted] = useState<string[]>([]);
        const list = useOptimisticList({
          items: step === 4 ? after : before,
          getId: byId,
          placement: CONTACT_PLACEMENT,
        });
        record(step, shown(list));
        if (step === 0) {
          for (const id of demotePrimaryHolders(list, anna)) list.settle(id);
          list.insert('temp-a', { ...anna, id: 'temp-a' });
          list.commit('temp-a', anna);
        } else if (step === 1) {
          setDemoted(demotePrimaryHolders(list, zoe));
          list.insert('temp-z', { ...zoe, id: 'temp-z' });
        } else if (step === 2 && zoeSucceeds) {
          for (const id of demoted) list.settle(id);
          list.commit('temp-z', zoe);
        } else if (step === 2) list.revert(['temp-z', ...demoted], 'Nicht gespeichert.', () => undefined);
        if (step < 4 && (zoeSucceeds || step < 3)) setStep(step + 1);
        return null;
      }
      renderToStaticMarkup(
        <Saves
          record={(step, rows) => {
            seen[step] = rows;
          }}
        />,
      );
      return seen;
    }
    const saved = orders(true);
    expect(saved[2]).toEqual(['z:true', 'a:false', 'p:false']);
    expect(saved[3], 'a row moved when the server answered').toEqual(saved[2]);
    expect(saved[4], "a row moved when the server's list arrived").toEqual(saved[2]);
    // A failed second save gives the first contact its mark back, in place.
    expect(orders(false)[3]).toEqual(['a:true', 'p:false']);
  });

  test("Kunden: a second primary contact while the server's list still marks the first one", () => {
    const base = buildContactEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const contact = (id: string, name: string, isPrimary: boolean): ClientContact => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
      isPrimary,
    });
    const anna = contact('a', 'Anna', true);
    const zoe = contact('z', 'Zoe', true);
    // The list Anna's save refreshed lands while Zoe's save is still in flight.
    const lists = [
      [contact('p', 'Paul', true)],
      [anna, contact('p', 'Paul', false)],
      [zoe, contact('a', 'Anna', false), contact('p', 'Paul', false)],
    ];
    const seen: string[][] = [];
    function Saves({ record }: { record: (step: number, rows: string[]) => void }) {
      const [step, setStep] = useState(0);
      const [demoted, setDemoted] = useState<string[]>([]);
      const list = useOptimisticList({
        items: lists[step < 3 ? 0 : step < 5 ? 1 : 2] ?? [],
        getId: byId,
        placement: CONTACT_PLACEMENT,
      });
      record(
        step,
        list.items.map(({ item }) => `${item.id === 'temp-z' ? 'z' : item.id}:${item.isPrimary}`),
      );
      if (step === 0) {
        for (const id of demotePrimaryHolders(list, anna)) list.settle(id);
        list.insert('temp-a', { ...anna, id: 'temp-a' });
        list.commit('temp-a', anna);
      } else if (step === 1) {
        setDemoted(demotePrimaryHolders(list, zoe));
        list.insert('temp-z', { ...zoe, id: 'temp-z' });
      } else if (step === 4) {
        for (const id of demoted) list.settle(id);
        list.commit('temp-z', zoe);
      }
      if (step < 6) setStep(step + 1);
      return null;
    }
    renderToStaticMarkup(
      <Saves
        record={(step, rows) => {
          seen[step] = rows;
        }}
      />,
    );
    expect(seen[2]).toEqual(['z:true', 'a:false', 'p:false']);
    expect(seen[3], 'Anna took the mark back when her refreshed list arrived').toEqual(seen[2]);
    expect(seen[4], 'Anna took the mark back once her refreshed list expired the overlay').toEqual(seen[2]);
    expect(seen[5], 'a row moved when the server answered').toEqual(seen[2]);
    expect(seen[6], "a row moved when the server's list arrived").toEqual(seen[2]);
  });

  test('Kunden: a new work site', () => {
    const base = buildSiteEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const site = (id: string, name: string, isPrimary: boolean): ClientSite => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
      isPrimary,
    });
    const before = [
      site('s-1', 'Zentrale', true),
      site('s-2', 'Halle Nord', false),
      site('s-3', 'Werkstatt', false),
    ];
    const draft = buildSiteEcho({ id: 'neu-1', clientId: 'client-1' }, { name: 'Lager Süd' });
    const confirmed = site('s-4', 'Lager Süd', false);
    expectLandsInPlace(SITE_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 2, confirmed),
    });
  });

  test('Kunden: a new contact named like an existing one', () => {
    const base = buildContactEcho({ id: 'x', clientId: 'client-1' }, { name: 'x' });
    const contact = (id: string, name: string): ClientContact => ({
      ...base,
      id,
      organizationId: 'org-1',
      name,
    });
    const before = [
      contact('ffffffff-0000-4000-8000-000000000001', 'Jan Müller'),
      contact('p-2', 'Sabine Krause'),
    ];
    const draft = buildContactEcho({ id: 'neu-1', clientId: 'client-1' }, { name: 'Jan Müller' });
    // The reader breaks the tie by the row id, which here sorts the new contact first.
    const confirmed = contact('00000000-0000-4000-8000-000000000002', 'Jan Müller');
    expectLandsInPlace(CONTACT_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 0, confirmed),
    });
  });

  test('Mitarbeiter: a new team', () => {
    const team = (id: string, name: string, dissolvedAt: string | null): Team => ({
      id,
      organizationId: 'org-1',
      name,
      description: null,
      dissolvedAt,
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    });
    const before = [
      team('t-1', 'Heizung', null),
      team('t-2', 'Sanitär', null),
      team('t-3', 'Altbau', SERVER_TIME),
    ];
    const draft = {
      ...team('draft-1', 'Kundendienst', null),
      organizationId: '',
      createdAt: '',
      updatedAt: '',
    };
    const confirmed = team('t-4', 'Kundendienst', null);
    expectLandsInPlace(TEAM_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 1, confirmed),
    });
  });

  test('Mitarbeiter: a new member of a team, among others of the same day', () => {
    const membership = (id: string, employeeRecordId: string, validFrom: string): TeamMembership => ({
      id,
      organizationId: 'org-1',
      teamId: 'team-1',
      employeeRecordId,
      validFrom,
      validUntil: null,
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    });
    // The reader breaks the tie of one day by the row id: the new row's id sorts first.
    const before = [
      membership('m-5', 'employee-a', '2026-12-14'),
      membership('m-6', 'employee-c', '2026-12-14'),
      membership('m-1', 'employee-d', '2026-11-02'),
    ];
    const draft = { ...membership('draft-1', 'employee-b', '2026-12-14'), createdAt: '', updatedAt: '' };
    const confirmed = membership('m-0', 'employee-b', '2026-12-14');
    expectLandsInPlace(MEMBERSHIP_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 0, confirmed),
    });
  });

  test('Mitarbeiter: a new qualification entry', () => {
    const record = (id: string, employeeRecordId: string, validFrom: string): EmployeeCapabilityRecord => ({
      id,
      employeeRecordId,
      capabilityId: 'capability-1',
      capabilityKind: 'certification',
      validFrom,
      validUntil: null,
      issuer: null,
      renewalDueDate: null,
      confirmationStatus: 'confirmed',
      evidenceState: 'not_required',
      operationalNote: null,
      supersedesId: null,
      supersededAt: null,
    });
    const before = [record('r-1', 'employee-a', '2026-10-01'), record('r-2', 'employee-b', '2026-03-15')];
    // The grant form makes the id itself; the server keeps or replaces it.
    const draft = record('draft-1', 'employee-c', '2026-06-01');
    const confirmed = record('r-3', 'employee-c', '2026-06-01');
    expectLandsInPlace(QUALIFICATION_RECORD_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 1, confirmed),
    });
  });

  test('Mitarbeiter: a new invitation', () => {
    const invite = (id: string, email: string, createdAt: string): Invite => ({
      id,
      email,
      status: 'pending',
      invited_role: 'employee',
      created_at: createdAt,
      expires_at: '2026-12-21T09:00:00.000Z',
      accepted_at: null,
    });
    const before = [
      invite('i-2', 'lena@example.test', '2026-12-10T08:00:00.000Z'),
      invite('i-1', 'tom@example.test', '2026-12-01T08:00:00.000Z'),
    ];
    const draft = invite('temp-1', 'mia@example.test', CLIENT_TIME);
    const confirmed = invite('i-3', 'mia@example.test', SERVER_TIME);
    expectLandsInPlace(INVITE_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: [confirmed, ...before],
    });
  });

  test('Angebote: a new Textbaustein', () => {
    const entry = (id: string, name: string): TextBlockListEntry => ({
      id,
      kind: 'einleitung',
      name,
      body: 'Sehr geehrte Damen und Herren,',
      version: 1,
      archived: false,
    });
    const before = [entry('tb-1', 'Anrede'), entry('tb-2', 'Gruß'), entry('tb-3', 'Zahlungsziel')];
    const draft = entry('neu-attempt-1', 'Garantie');
    const confirmed = entry('tb-4', 'Garantie');
    expectLandsInPlace(TEXT_BLOCK_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 1, confirmed),
    });
  });

  test('Angebote: a new Textbaustein named like an existing one', () => {
    const entry = (id: string, name: string): TextBlockListEntry => ({
      id,
      kind: 'position',
      name,
      body: 'Inklusive Anfahrt.',
      version: 1,
      archived: false,
    });
    const before = [entry('ffffffff-0000-4000-8000-000000000001', 'Anfahrt'), entry('tb-2', 'Gruß')];
    const draft = entry('neu-attempt-1', 'Anfahrt');
    const confirmed = entry('00000000-0000-4000-8000-000000000002', 'Anfahrt');
    expectLandsInPlace(TEXT_BLOCK_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 0, confirmed),
    });
  });

  test('Angebote: a Textbaustein brought back by „Rückgängig“ after archiving', () => {
    const entry = (id: string, name: string, archived: boolean): TextBlockListEntry => ({
      id,
      kind: 'schluss',
      name,
      body: 'Mit freundlichen Grüßen',
      version: 2,
      archived,
    });
    const before = [entry('tb-1', 'Abschluss', false), entry('tb-3', 'Zahlungsziel', false)];
    const restored = entry('tb-2', 'Gruß', false);
    expectLandsInPlace(TEXT_BLOCK_PLACEMENT, {
      getId: byId,
      before,
      draft: restored,
      confirmed: restored,
      after: insertAt(before, 1, restored),
    });
  });

  test('Angebote: a Leistungspaket brought back by „Rückgängig“ after archiving', () => {
    const entry = (id: string, name: string): PackageListEntry => ({
      id,
      name,
      version: 3,
      archived: false,
      lines: [],
    });
    const before = [entry('lp-1', 'Badsanierung'), entry('lp-3', 'Wartung Gastherme')];
    const restored = entry('lp-2', 'Heizungstausch');
    expectLandsInPlace(PACKAGE_PLACEMENT, {
      getId: byId,
      before,
      draft: restored,
      confirmed: restored,
      after: insertAt(before, 1, restored),
    });
  });

  test('Arbeitsvorlagen: a new template', () => {
    const template = (id: string, name: string, updatedAt: string): WorkTemplateSummary => ({
      id,
      targetType: 'job',
      archivedAt: null,
      draftVersionId: `${id}-v1`,
      currentPublishedVersionId: null,
      name,
      description: null,
      versionNumber: 1,
      status: 'draft',
      updatedAt,
    });
    const before = [
      template('wt-2', 'Wartung Gastherme', '2026-12-12T10:00:00.000Z'),
      template('wt-1', 'Badsanierung', '2026-12-01T10:00:00.000Z'),
    ];
    const draft = template('temp-1', 'Heizungstausch', CLIENT_TIME);
    const confirmed = template('wt-3', 'Heizungstausch', SERVER_TIME);
    expectLandsInPlace(WORK_TEMPLATE_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: [confirmed, ...before],
    });
  });

  test('Arbeitsvorlagen: a qualification created from the template editor', () => {
    const capability = (
      id: string,
      kind: CapabilityDefinition['kind'],
      name: string,
    ): CapabilityDefinition => ({
      id,
      organizationId: 'org-1',
      kind,
      name,
      description: null,
      defaultExpiryWarningDays: kind === 'certification' ? 30 : 0,
      retiredAt: null,
    });
    const before = [
      capability('q-1', 'certification', 'Gasinstallation'),
      capability('q-2', 'skill', 'Löten'),
      capability('q-3', 'skill', 'Schweißen'),
    ];
    const draft = { ...capability('temp-1', 'skill', 'Pressen'), organizationId: '' };
    const confirmed = capability('q-4', 'skill', 'Pressen');
    expectLandsInPlace(CAPABILITY_OPTION_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: insertAt(before, 2, confirmed),
    });
  });

  test('Inventar: a new material line of a job', () => {
    const plan = (name: string) => ({
      item: {
        id: `item-${name}`,
        itemType: 'material' as const,
        name,
        unit: 'm',
        internalSku: null,
        manufacturer: null,
        supplierName: null,
        supplierArticleNumber: null,
        primaryBarcode: null,
        categoryName: 'Rohre',
        isBillable: true,
        availableQuantity: 40,
        stockByLocation: [],
      },
      preferredLocationId: null,
      preferredLocationName: null,
      plannedQuantity: 4,
      notes: '',
    });
    const line = (id: string, name: string): JobMaterialLine =>
      buildPlannedMaterialLineDraft({ id, jobId: 'job-1', projectId: null }, plan(name));
    // The reader lists the lines oldest first.
    const before = [line('l-1', 'Zinkrohr'), line('l-2', 'Absperrhahn')];
    const draft = line('pending-row-1', 'Kupferrohr 15 mm');
    const confirmed = line('l-3', 'Kupferrohr 15 mm');
    expectLandsInPlace(JOB_MATERIAL_LINE_PLACEMENT, {
      getId: byId,
      before,
      draft,
      confirmed,
      after: [...before, confirmed],
    });
  });
});
