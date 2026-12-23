'use client';

import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  ClientSelectWithCreate,
  type ClientSelectItem,
} from '@/components/auftraege/shared/client-select-with-create';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { TextLink } from '@/components/ui/text-link';
import { usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange, type SettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { assignClientSiteRole, endClientSiteRole } from '@/lib/clients/site-role-actions';
import {
  SITE_ROLE_KINDS,
  SITE_ROLE_LABELS,
  berlinToday,
  describeSiteRolePeriod,
  siteRoleState,
  type ClientSiteRole,
  type SiteRoleKind,
} from '@/lib/clients/site-roles';
import { formatSiteAddress, type ClientSite } from '@/lib/clients/types';
import { focusOnMount } from '@/lib/ui/focus-on-mount';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, toLocalDateString } from '@/lib/utils';

const ERROR_MESSAGES: Record<string, string> = {
  site_not_found: 'Der Einsatzort wurde nicht gefunden.',
  holder_not_found: 'Der Kunde wurde nicht gefunden.',
  holder_archived: 'Der Kunde ist archiviert. Stelle ihn zuerst wieder her.',
  holder_unchanged: 'Dieser Kunde hat die Rolle bereits.',
  role_changed: 'Die Rolle wurde inzwischen geändert. Schließe den Dialog und öffne ihn erneut.',
  role_starts_before_current: 'Der Wechsel muss nach dem Beginn der bisherigen Rolle liegen.',
  role_overlaps: 'In diesem Zeitraum hat schon ein anderer Kunde diese Rolle.',
  role_not_found: 'Die Rolle wurde nicht gefunden.',
  role_already_ended: 'Die Rolle ist bereits beendet.',
  role_ends_before_start: 'Das Ende darf nicht vor dem Beginn liegen.',
};

/**
 * What the dialog edits: a first holder of a kind, a change after the role it
 * replaces, or the end of a role. Each names the role it changes.
 */
type RoleEdit =
  | { mode: 'assign'; kind: SiteRoleKind; replaces: ClientSiteRole | null }
  | { mode: 'end'; kind: SiteRoleKind; role: ClientSiteRole };

const HOLDER_FIELD_ID = 'site-role-holder';
const DATE_FIELD_ID = 'site-role-date';

function toDate(value: string): Date | undefined {
  return value ? new Date(`${value}T00:00:00`) : undefined;
}

/** The roles of one kind: current and coming holders, then the earlier ones. */
function SiteRoleKindSection({
  kind,
  roles,
  clientId,
  today,
  onEdit,
}: {
  kind: SiteRoleKind;
  roles: ClientSiteRole[];
  clientId: string;
  today: string;
  onEdit: (edit: RoleEdit) => void;
}) {
  const ofKind = roles.filter((role) => role.role === kind);
  const open = ofKind.filter((role) => siteRoleState(role, today) !== 'ended');
  const ended = ofKind.filter((role) => siteRoleState(role, today) === 'ended');
  // At most one role of a kind has no end: the one a change or an end acts on.
  // After a scheduled change it is the coming holder; the current one already ends.
  const lasting = open.find((role) => role.endsOn === null);
  return (
    <section id={`site-role-${kind}`} className="space-y-2" aria-label={SITE_ROLE_LABELS[kind]}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle className="text-foreground">{SITE_ROLE_LABELS[kind]}</SectionTitle>
        {!lasting && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEdit({ mode: 'assign', kind, replaces: null })}
          >
            Eintragen
          </Button>
        )}
      </div>
      {open.length === 0 && <p className="text-sm text-muted-foreground">Nicht eingetragen</p>}
      <ul className="space-y-1 text-sm">
        {open.map((role) => (
          <SiteRoleLine key={role.id} role={role} clientId={clientId} today={today}>
            {role === lasting && (
              <div className="ml-auto flex gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit({ mode: 'assign', kind, replaces: role })}
                >
                  Wechseln
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  id={`end-${kind}`}
                  onClick={() => onEdit({ mode: 'end', kind, role })}
                >
                  Beenden
                </Button>
              </div>
            )}
          </SiteRoleLine>
        ))}
      </ul>
      {ended.length > 0 && (
        <div className="border-t pt-2">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Früher</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {ended.map((role) => (
              <SiteRoleLine key={role.id} role={role} clientId={clientId} today={today} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function SiteRoleLine({
  role,
  clientId,
  today,
  children,
}: {
  role: ClientSiteRole;
  clientId: string;
  today: string;
  /** The actions on this role, if it is the one a change or an end acts on. */
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {role.holderClientId === clientId ? (
        <span>{role.holderName}</span>
      ) : (
        <TextLink href={`/kunden/${role.holderClientId}`}>{role.holderName}</TextLink>
      )}
      <span className="text-muted-foreground">{describeSiteRolePeriod(role, today, formatGermanDate)}</span>
      {role.holderArchived && <span className="text-muted-foreground">· archiviert</span>}
      {children}
    </li>
  );
}

/** One save: the role write, then the refreshed roles before the list returns. */
function saveRoleEdit(
  { site, edit }: { site: ClientSite; edit: RoleEdit },
  holder: ClientSelectItem | null,
  date: string,
): ReturnType<typeof endClientSiteRole> {
  return (
    edit.mode === 'end'
      ? endClientSiteRole({ roleId: edit.role.id, endsOn: date })
      : assignClientSiteRole({
          siteId: site.id,
          role: edit.kind,
          holderClientId: holder?.id ?? '',
          startsOn: date || null,
          replacesRoleId: edit.replaces?.id ?? null,
        })
  ).catch(() => ({ success: false as const, error: 'unexpected_error' }));
}

type RoleDraft = {
  edit: RoleEdit;
  holder: ClientSelectItem | null;
  date: string;
  holderError?: string | undefined;
  dateError?: string | undefined;
  error?: string | undefined;
};

function roleRefusal(code: string): Pick<RoleDraft, 'holderError' | 'dateError' | 'error'> {
  const message = describeFailure(
    code,
    ERROR_MESSAGES,
    'Speichern fehlgeschlagen. Bitte versuche es erneut.',
  );
  switch (code) {
    case 'holder_not_found':
    case 'holder_archived':
    case 'holder_unchanged':
      return { holderError: message };
    case 'role_starts_before_current':
    case 'role_overlaps':
    case 'role_ends_before_start':
      return { dateError: message };
    default:
      return { error: message };
  }
}

/** Keep the opening role and its dates until the refreshed list confirms the write. */
function useSiteRoleEditor(site: ClientSite | null, settle: SettleOnChange) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const { run, isPending } = usePendingTask();

  function start(edit: RoleEdit) {
    setDraft({ edit, holder: null, date: initialDate(edit) });
  }

  async function submit() {
    if (!site || !draft) return;
    const { edit, holder, date } = draft;
    const holderError = edit.mode === 'assign' && !holder ? 'Bitte wähle einen Kunden.' : undefined;
    const dateError = needsDate(edit) && !date ? 'Bitte gib ein Datum an.' : undefined;
    if (focusFirstInvalidField({ [HOLDER_FIELD_ID]: holderError, [DATE_FIELD_ID]: dateError })) {
      setDraft({
        ...draft,
        holderError: holderError ?? draft.holderError,
        dateError: dateError ?? draft.dateError,
      });
      return;
    }
    await run(async () => {
      const since = settle.markChange();
      const values = { edit, holder, date };
      setDraft(values);
      const result = await saveRoleEdit({ site, edit }, holder, date);
      if (!result.success) {
        setDraft({ ...values, ...roleRefusal(result.error) });
        return;
      }
      router.refresh();
      // A timeout keeps its warning and the edit: the list would show the old roles as saved.
      if (await settle.confirmChange(since)) {
        setDraft(null);
        showBanner({ variant: 'success', message: 'Rolle gespeichert.' });
      }
    });
  }

  return { draft, start, submit, isPending, setDraft };
}

function needsDate(edit: RoleEdit) {
  return edit.mode === 'end' || edit.replaces !== null;
}

/**
 * A change and an end need their day: today, or the start of a role that has
 * not begun. A first entry may stay „seit unbekannt“.
 */
function initialDate(edit: RoleEdit): string {
  const today = berlinToday();
  if (edit.mode === 'end')
    return edit.role.startsOn && edit.role.startsOn > today ? edit.role.startsOn : today;
  return edit.replaces ? today : '';
}

function dateDescription(edit: RoleEdit): string | undefined {
  if (edit.mode === 'end') return undefined;
  return edit.replaces
    ? 'Die bisherige Rolle endet am Tag davor und bleibt im Verlauf.'
    : 'Leer lassen, wenn du nicht weißt, seit wann.';
}

function editTitle(edit: RoleEdit): string {
  const label = SITE_ROLE_LABELS[edit.kind];
  if (edit.mode === 'end') return `${label} ${edit.role.holderName} beenden`;
  return edit.replaces ? `${label} ${edit.replaces.holderName} wechseln` : `${label} eintragen`;
}

function SiteRoleFields({
  draft,
  setDraft,
  isPending,
}: Pick<ReturnType<typeof useSiteRoleEditor>, 'setDraft' | 'isPending'> & { draft: RoleDraft }) {
  const { edit, date, holder } = draft;
  const dateLabel = edit.mode === 'end' ? 'Letzter Tag' : 'Gültig ab';
  const dateField = (
    <Field
      density="form"
      label={dateLabel}
      htmlFor={DATE_FIELD_ID}
      required={needsDate(edit)}
      error={draft.dateError}
      description={dateDescription(edit)}
    >
      <DatePicker
        id={DATE_FIELD_ID}
        ariaLabel={dateLabel}
        value={toDate(date)}
        onChange={(next) =>
          setDraft({ ...draft, date: next ? toLocalDateString(next) : '', dateError: undefined })
        }
        disabled={isPending}
      />
    </Field>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle className="text-foreground">{editTitle(edit)}</SectionTitle>
        <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={isPending}>
          Abbrechen
        </Button>
      </div>
      {edit.mode === 'end' ? (
        dateField
      ) : (
        <FormPair>
          <Field density="form" label="Kunde" htmlFor={HOLDER_FIELD_ID} required error={draft.holderError}>
            <ClientSelectWithCreate
              id={HOLDER_FIELD_ID}
              value={holder?.id ?? ''}
              selectedClient={holder}
              onValueChange={(_value, client) =>
                setDraft({ ...draft, holder: client, holderError: undefined })
              }
              disabled={isPending}
            />
          </Field>
          {dateField}
        </FormPair>
      )}
    </>
  );
}

/** The three role kinds of one Einsatzort, each with its holders and history. */
function SiteRoleKindSections({
  roles,
  clientId,
  onEdit,
}: {
  roles: ClientSiteRole[];
  clientId: string;
  onEdit: (edit: RoleEdit) => void;
}) {
  const today = berlinToday();
  return SITE_ROLE_KINDS.map((kind) => (
    <SiteRoleKindSection
      key={kind}
      kind={kind}
      roles={roles}
      clientId={clientId}
      today={today}
      onEdit={onEdit}
    />
  ));
}

/**
 * The dated roles of one Einsatzort: who owns it, who manages it and who gets
 * its invoices, now and before. A change ends the previous role, which stays
 * in the history.
 */
export function ClientSiteRolesDialog({
  site,
  clientId,
  roles,
  onClose,
}: {
  /** Null while the dialog is closed. */
  site: ClientSite | null;
  clientId: string;
  /** Every role of the customer's Objekte; the dialog shows those of `site`. Null when they could not be read. */
  roles: ClientSiteRole[] | null;
  onClose: () => void;
}) {
  const settle = useSettleOnChange(roles);
  const { draft, start, submit, isPending, setDraft } = useSiteRoleEditor(site, settle);
  const siteRoles = site && roles ? roles.filter((role) => role.siteId === site.id) : [];
  // Unknown roles offer no entry. A running save keeps its form until it answers.
  const rolesUnknown = roles === null && !isPending;
  const description = site ? [site.name, formatSiteAddress(site)].filter(Boolean).join(' · ') : '';
  const context = (
    <p aria-hidden="true" className="text-sm text-muted-foreground md:hidden">
      {description}
    </p>
  );
  const close = () => {
    setDraft(null);
    onClose();
  };
  useRoleFocus(draft, rolesUnknown, isPending);
  const list = (
    <div className="space-y-4" id="site-roles-list">
      {context}
      {rolesUnknown ? (
        <RegionLoadError title="Die Rollen konnten nicht geladen werden" />
      ) : (
        <SiteRoleKindSections roles={siteRoles} clientId={clientId} onEdit={start} />
      )}
    </div>
  );
  return (
    <DialogLayout
      open={site !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Rollen am Einsatzort"
      description={description}
      size="form"
      state={
        draft && !rolesUnknown
          ? {
              kind: 'form',
              cancel: false,
              form: {
                kind: 'ready',
                sections: [
                  {
                    fields: (
                      <>
                        {context}
                        <SiteRoleFields draft={draft} setDraft={setDraft} isPending={isPending} />
                      </>
                    ),
                  },
                ],
                error: draft.error ?? null,
                onSubmit: submit,
                submit: { label: 'Speichern', pending: isPending },
              },
            }
          : {
              kind: 'ready',
              content: list,
              secondaryActions: [{ label: 'Schließen', onClick: close }],
            }
      }
    />
  );
}

/** Switching views removes the focused control. Return to the same action, or its successor after a save. */
function useRoleFocus(draft: RoleDraft | null, failed: boolean, pending: boolean) {
  const previous = useRef<RoleEdit | null>(null);
  const retrying = useRef(false);
  const edit = draft?.edit;
  const focusEditor = useEffectEvent(() => {
    if (focusFirstInvalidField({ [HOLDER_FIELD_ID]: draft?.holderError, [DATE_FIELD_ID]: draft?.dateError }))
      return;
    focusOnMount(document.getElementById(edit?.mode === 'end' ? DATE_FIELD_ID : HOLDER_FIELD_ID));
  });
  useLayoutEffect(() => {
    if (pending) return;
    if (failed) {
      focusOnMount(document.querySelector('#site-roles-list button'));
    } else if (edit) {
      previous.current = edit;
      focusEditor();
    } else if (previous.current) {
      const { kind, mode } = previous.current;
      const end = mode === 'end' ? document.getElementById(`end-${kind}`) : null;
      focusOnMount(end ?? document.querySelector(`#site-role-${kind} button`));
      previous.current = null;
    } else if (retrying.current) {
      focusOnMount(document.querySelector('#site-roles-list a, #site-roles-list button'));
    }
    retrying.current = failed;
  }, [edit, failed, pending]);
}
