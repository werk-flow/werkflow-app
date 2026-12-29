import { PageTabs } from '@/components/ui/page-tabs';
import { PressFeedback } from '@/components/ui/banner';
import { fieldVisit } from '@/components/auftraege/work-pack/field-work-pack-overview';
import { projectFieldWorkPackJob } from '@/lib/jobs/field-work-pack';
import { job } from './edit-job-boundaries';
import { FieldRecordFixture } from './foundation-field-record';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { type RecordExample, StandardRecord } from './foundation-record';
import type { ReactNode } from 'react';

// The pages of the layout check's planted-defect proofs (drift-layouts.spec.ts): a list page, a chat page,
// a form taller than the phone and a dialog marked as #998's parts mark themselves, each arranged as its
// layout in the spec says, plus the one fault the spec names. Plain blocks stand in for the parts' content: only the arrangement counts.
// The page carries only the classes the app's stylesheet holds; other lengths are inline.

export type LayoutPage = 'list' | 'chat' | 'form' | 'dialog' | 'record' | 'field';

/** Each fault breaks one promise of a layout. */
const LAYOUT_FAULTS = [
  'swapped',
  'missing',
  'extra',
  'wrong-parent',
  'unnamed-nested',
  'spilled-list',
  'covered-last-row',
  'bar-outside-inset',
  'undocked-composer',
  'short-root',
  'undocked-dialog-actions',
  'stray-dialog-colour',
  'clipped-actions',
  'aside-chats',
  'stacked-columns',
  'swapped-in-scroll',
  'hidden-scroller',
  'second-form',
  'staggered-columns',
  'actions-above-scroll',
  'form-in-section',
  'text-for-part',
  'hidden-part',
  'part-in-other-region',
  'holder-without-part',
  'region-holder-as-part',
] as const;
export type LayoutFault = (typeof LAYOUT_FAULTS)[number];

function Rows({ count }: { count: number }): ReactNode {
  return Array.from({ length: count }, (_, index) => (
    <p key={index} className="border-b py-2 text-sm">
      Auftrag {index + 1}
    </p>
  ));
}

/** The work area scrolls above the dock, which leaves room for the shell clock. */
function FieldRecord({ example }: { example: RecordExample }): ReactNode {
  const phone = window.innerWidth === 375;
  const wide = window.innerWidth === 1920;
  const loading = example === 'loading';
  const next = example !== 'no-step' && (
    <div data-pattern-region="next">
      {loading ? <Skeleton className="h-9 w-32" /> : <Button size="form-submit">Einsatz abschließen</Button>}
    </div>
  );
  const quick = (
    <div data-pattern-region="quick">
      {loading ? <Skeleton className="h-9 w-32" /> : <Button variant="outline">Route</Button>}
    </div>
  );
  const steps = (
    <>
      <p>Arbeitsschritte</p>
      <div style={{ minHeight: 960 }}>
        <Rows count={2} />
      </div>
      {!wide && <p>Fotos</p>}
      <Button variant="outline">Arbeitszeit beenden</Button>
    </>
  );
  return (
    <main className="flex h-dvh flex-col bg-background text-foreground" style={{ paddingBottom: 72 }}>
      <div data-pattern="record-page" className="flex min-h-0 flex-1 flex-col">
        <div data-page-body className="min-h-0 flex-1 overflow-auto">
          <div data-pattern-region="header" className="flex justify-between">
            <h1 className="text-2xl font-semibold">Einsatz</h1>
            {!phone && next}
          </div>
          {phone && quick}
          <div className="flex">
            <div
              className="flex-1"
              style={
                wide
                  ? { display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 48, rowGap: 28 }
                  : undefined
              }
            >
              <div data-pattern-region="main" style={{ gridColumn: '1 / -1', minHeight: 39 }}>
                {loading ? (
                  <Skeleton className="h-9" />
                ) : (
                  <PageTabs
                    label="Einsatz"
                    value="work"
                    items={[
                      { value: 'work', label: 'Arbeitsnachweis' },
                      { value: 'details', label: 'Details' },
                    ]}
                    onChange={() => {}}
                  />
                )}
                {!wide && steps}
              </div>
              {wide &&
                (loading ? (
                  <>
                    <Skeleton className="h-9" />
                    <Skeleton data-pattern-region="side" className="h-9" />
                  </>
                ) : (
                  <>
                    <div data-field-tab="work">{steps}</div>
                    <div data-field-tab="work" data-pattern-region="side">
                      <div>
                        <Button variant="ghost">Foto</Button>
                      </div>
                      <p>Nachweise</p>
                    </div>
                  </>
                ))}
            </div>
            {!phone && (
              <div data-pattern-region="facts" className="flex-1">
                {quick}Kunde
              </div>
            )}
          </div>
        </div>
        {phone && next}
      </div>
    </main>
  );
}

function ListPage({ fault, selected }: { fault: LayoutFault | undefined; selected: boolean }): ReactNode {
  // Staggered, each of the row's regions overlaps its neighbour, but the first and the last share no line.
  const step = (index: number) =>
    fault === 'staggered-columns' ? { height: '2.5rem', marginTop: `${index * 1.5}rem` } : undefined;
  const tools =
    fault === 'missing' ? null : (
      <div data-pattern-region="tools" style={step(1)}>
        Suche
      </div>
    );
  const tabs = (
    <div
      data-pattern-region="tabs"
      className={fault === 'swapped' ? undefined : 'sm:order-first'}
      style={step(0)}
    >
      Offen · Erledigt
    </div>
  );
  const bar = fault === 'bar-outside-inset' ? 'fixed inset-x-0 bottom-0' : 'absolute inset-x-0 bottom-0';

  return (
    <main className="flex min-h-dvh flex-col bg-background p-4 text-foreground">
      <div data-pattern="list-page" className="flex flex-col gap-4">
        <div data-pattern-region="header" className="flex justify-between">
          <h1 className="text-2xl font-semibold">Aufträge</h1>
          {fault !== 'wrong-parent' && (
            <div data-pattern-region="primary" className="hidden md:block">
              Auftrag anlegen
            </div>
          )}
        </div>
        {fault === 'wrong-parent' && (
          <div data-pattern-region="primary" className="hidden md:block">
            Auftrag anlegen
          </div>
        )}
        <div
          className="flex flex-col gap-2 sm:flex-row"
          style={fault === 'staggered-columns' ? { alignItems: 'flex-start' } : undefined}
        >
          {fault === 'swapped' && tabs}
          {tools}
          {fault !== 'swapped' && tabs}
          <div data-pattern-region="filters" className="hidden md:block" style={step(2)}>
            Gewerk
          </div>
        </div>
        {fault === 'extra' && <div data-pattern-region="figures">12 offen</div>}
        <div data-pattern-region="results" className="relative">
          {/* A long list in its scroll body stays inside its region; spilled out, it runs into the next row.
              Its end leaves room for the bulk bar, so the last row shows once the body is scrolled to its end. */}
          <div
            className={fault === 'spilled-list' ? 'max-h-64' : 'max-h-64 overflow-auto'}
            style={fault === 'covered-last-row' ? undefined : { paddingBottom: '3.5rem' }}
          >
            <Rows count={40} />
          </div>
          {fault === 'unnamed-nested' && (
            <form data-pattern="form">
              <div data-pattern-region="fields">Notiz</div>
            </form>
          )}
          {selected && (
            <div data-pattern="bulk-bar" className={`${bar} flex h-12 items-center gap-4 bg-muted`}>
              <span data-pattern-region="count">2 ausgewählt</span>
              <span data-pattern-region="actions">Zuweisen</span>
              <span data-pattern-region="clear">Aufheben</span>
            </div>
          )}
        </div>
        <div data-pattern-region="primary" className="md:hidden">
          Auftrag anlegen
        </div>
      </div>
    </main>
  );
}

function ChatPage({ fault }: { fault: LayoutFault | undefined }): ReactNode {
  // On the phone the recent chats stand in the conversation's scroll body, under its messages, and run on
  // below the fold; on the desktop they stand beside it. The frame keeps room below the page, as the app
  // keeps it for the clock dock.
  // Each chat is a registry row, and the answer carries a marker: the parts the layout names. The faults draw
  // plain text for the rows, hide the marker, draw it among the chats, or make the chats' holder the marker.
  const marker = (
    <span data-slot="marker" hidden={fault === 'hidden-part'}>
      Vorschlag
    </span>
  );
  const chats = (className: string): ReactNode => (
    <div
      data-pattern-region="chats"
      data-slot={fault === 'region-holder-as-part' ? 'marker' : undefined}
      className={className}
    >
      {fault === 'text-for-part' ? (
        <Rows count={10} />
      ) : (
        Array.from({ length: 10 }, (_, index) => (
          <div key={index} data-slot="list-row" className="border-b py-2 text-sm">
            Chat {index + 1}
          </div>
        ))
      )}
      {fault === 'part-in-other-region' && marker}
    </div>
  );
  return (
    <main className="flex h-dvh flex-col bg-background text-foreground">
      <div className="flex min-h-0 flex-1 flex-col" style={{ paddingBottom: '2.75rem' }}>
        <div
          data-pattern="chat-page"
          className={
            fault === 'short-root'
              ? 'flex flex-col md:flex-row'
              : fault === 'stacked-columns'
                ? 'flex min-h-0 flex-1 flex-col'
                : 'flex min-h-0 flex-1 flex-col md:flex-row'
          }
        >
          {chats(fault === 'aside-chats' ? 'md:w-64' : 'hidden md:block md:w-64')}
          {/* Stacked, the conversation still starts right of the chats, but below them. */}
          <div
            data-pattern-region="conversation"
            className="flex min-h-0 flex-1 flex-col"
            style={fault === 'stacked-columns' ? { marginLeft: '16rem' } : undefined}
          >
            <div data-pattern-region="header">
              <h1 className="text-2xl font-semibold">KI-Assistent</h1>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {fault !== 'part-in-other-region' && fault !== 'region-holder-as-part' && marker}
              <Rows count={12} />
              {fault !== 'aside-chats' && chats('md:hidden')}
            </div>
            <div
              data-pattern-region="composer"
              className={fault === 'undocked-composer' ? 'mb-6' : undefined}
            >
              Nachricht
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * A form longer than the phone: the page scrolls to its actions, unless a box that does not scroll cuts them
 * off. Two faults put the regions in a scroll body below its fold: swapped, or with the body itself cut off.
 */
function FormPage({ fault }: { fault: LayoutFault | undefined }): ReactNode {
  const fields = (
    <div data-pattern-region="fields">
      <Rows count={40} />
    </div>
  );
  const actions = <div data-pattern-region="actions">Abbrechen · Speichern</div>;
  const body =
    fault === 'swapped-in-scroll' ? (
      <div className="overflow-auto" style={{ height: '10rem' }}>
        <Rows count={12} />
        {actions}
        {fields}
      </div>
    ) : fault === 'actions-above-scroll' ? (
      <>
        {actions}
        <div className="overflow-auto" style={{ height: '10rem' }}>
          <Rows count={12} />
          {fields}
        </div>
      </>
    ) : fault === 'hidden-scroller' ? (
      <div className="overflow-hidden" style={{ height: '6rem' }}>
        <div style={{ height: '10rem' }} />
        <div className="overflow-auto" style={{ height: '10rem' }}>
          {fields}
          {actions}
        </div>
      </div>
    ) : (
      <div
        className={fault === 'clipped-actions' ? 'flex max-h-96 flex-col gap-4 overflow-hidden' : 'contents'}
      >
        {fields}
        {actions}
      </div>
    );
  return (
    <main className="bg-background p-4 text-foreground">
      <form data-pattern="form" className="flex flex-col gap-4">
        <div data-pattern-region="header">
          <h1 className="text-2xl font-semibold">Mitarbeiter</h1>
        </div>
        {body}
      </form>
    </main>
  );
}

function DialogLayer({ fault }: { fault: LayoutFault | undefined }): ReactNode {
  return (
    <>
      <ListPage fault={undefined} selected={false} />
      <div
        role="dialog"
        aria-label="Termin"
        data-pattern="dialog"
        className="fixed flex flex-col bg-background"
        style={{ inset: '4rem 1rem' }}
      >
        <div data-pattern-region="header">Termin</div>
        {/* The holder is the part itself, as DialogBody carries the body region. */}
        <div
          data-pattern-region="body"
          data-slot={fault === 'holder-without-part' ? undefined : 'dialog-body'}
          className="flex min-h-0 flex-1 flex-col"
        >
          <form data-pattern="form" className="flex min-h-0 flex-1 flex-col">
            <div data-pattern-region="fields" className="min-h-0 flex-1 overflow-auto">
              <Rows count={20} />
              {fault === 'stray-dialog-colour' && <p style={{ color: '#7a2be2' }}>Fremd</p>}
            </div>
            <div
              data-pattern-region="actions"
              className={fault === 'undocked-dialog-actions' ? 'mb-4' : undefined}
            >
              Abbrechen · Speichern
            </div>
          </form>
          {fault === 'second-form' && (
            <form data-pattern="form">
              <div data-pattern-region="actions">Löschen</div>
              <div data-pattern-region="fields">Grund</div>
            </form>
          )}
          {fault === 'form-in-section' && (
            <section data-pattern="section">
              <div data-pattern-region="content">
                <form data-pattern="form">
                  <div data-pattern-region="actions">Löschen</div>
                  <div data-pattern-region="fields">Grund</div>
                </form>
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function isFault(name: string | undefined): name is LayoutFault {
  return LAYOUT_FAULTS.some((fault) => fault === name);
}

export function DriftLayoutFixture(): ReactNode {
  const {
    page,
    fault: name,
    selected = false,
    example = 'ready',
  } = window.uiContractDriftLayout ?? { page: 'list' };
  const fault = isFault(name) ? name : undefined;
  if (page === 'field' && name === 'live-field') {
    const { contact } = fieldVisit(
      {
        ...projectFieldWorkPackJob(job),
        contactName: 'Anne',
        jobNumber: 'AUF-abcdef0123456789abcdef0123456789-LAYOUT',
      },
      [],
      undefined,
    );
    return (
      <main data-field-worker="" className="h-dvh [--shell-actions:0px]" style={{ paddingBottom: 72 }}>
        <PressFeedback />
        <FieldRecordFixture contact={contact} failed={example === 'refused'} />
      </main>
    );
  }
  if (page === 'field') return <FieldRecord example={example} />;
  if (page === 'record')
    return (
      <main className="h-dvh [--shell-actions:0px]">
        <StandardRecord example={example} />
      </main>
    );
  return page === 'chat' ? (
    <ChatPage fault={fault} />
  ) : page === 'form' ? (
    <FormPage fault={fault} />
  ) : page === 'dialog' ? (
    <DialogLayer fault={fault} />
  ) : (
    <ListPage fault={fault} selected={selected} />
  );
}
