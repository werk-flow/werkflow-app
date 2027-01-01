import { describe, expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { directoryTab } from '@/components/mitarbeiter/directory-frame';
import { HoursDisplay } from '@/components/mitarbeiter/hours-display';
import { InvitationsTable } from '@/components/mitarbeiter/invitations-table';
import {
  memberStatusVisibility,
  type StatusVisibility,
} from '@/components/mitarbeiter/member-status-visibility';
import { MembersTable, memberRow } from '@/components/mitarbeiter/members-table';
import { personnelRows } from '@/components/mitarbeiter/personnel-records-section';
import { StatusBadge } from '@/components/mitarbeiter/status-badge';
import { BannerProvider } from '@/components/ui/banner';
import { ACCESS_STATE_LABELS, EMPLOYMENT_STATE_LABELS, type EmployeeRecord } from '@/lib/personnel/types';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets } from '@/lib/personnel/targets';
import type { OrgRole } from '@/lib/roles';
import { inertRouter } from '@/lib/testing/inert-router';

// werk-flow/werkflow-planning#54: a Büro member saw „Nicht verfügbar“ for the
// Admin and the other Büro members, which a planning office reads as absent.
// The status is only hidden from them, so the list says that and names why;
// a status read that failed says it was not loaded.

const HINT = 'Den Arbeitsstatus von Büro und Admin sehen nur Admins.';

function renderStatus(visibility: StatusVisibility): string {
  return renderToStaticMarkup(
    <>
      <StatusBadge isClockedIn visibility={visibility} />
      <HoursDisplay visibility={visibility} />
    </>,
  );
}

describe('who sees a member’s clock status', () => {
  const visibilityFor = (viewer: OrgRole, member: OrgRole, own = false) =>
    memberStatusVisibility(
      { userId: 'viewer', role: viewer },
      { userId: own ? 'viewer' : 'member', role: member, hasStatus: true },
      false,
    );

  test('Admin sees everyone', () => {
    expect((['admin', 'buero', 'employee'] as const).map((role) => visibilityFor('admin', role))).toEqual([
      'visible',
      'visible',
      'visible',
    ]);
  });

  test('Büro sees itself and the employees, never the Admin or a peer', () => {
    expect(visibilityFor('buero', 'buero', true)).toBe('visible');
    expect(visibilityFor('buero', 'employee')).toBe('visible');
    expect(visibilityFor('buero', 'admin')).toBe('hidden');
    expect(visibilityFor('buero', 'buero')).toBe('hidden');
  });

  test('a failed read is not loaded only for a visible member without a last-known status', () => {
    const viewer = { userId: 'viewer', role: 'buero' } as const;
    expect(memberStatusVisibility(viewer, { userId: 'w', role: 'employee', hasStatus: false }, true)).toBe(
      'not_loaded',
    );
    expect(memberStatusVisibility(viewer, { userId: 'w', role: 'employee', hasStatus: true }, true)).toBe(
      'visible',
    );
    expect(memberStatusVisibility(viewer, { userId: 'a', role: 'admin', hasStatus: false }, true)).toBe(
      'hidden',
    );
  });
});

describe('the employment state in a member row', () => {
  function employeeRecord(employment: Pick<EmployeeRecord, 'entryDate' | 'exitDate'>): EmployeeRecord {
    return {
      id: 'record',
      organizationId: 'org',
      userId: 'member',
      inviteId: null,
      employeeNumber: null,
      firstName: null,
      lastName: null,
      phone: null,
      privateEmail: null,
      street: null,
      postalCode: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
      ...employment,
    };
  }

  test('an unread member list keeps unlinked personnel but cannot classify a linked login', () => {
    const record = employeeRecord({ entryDate: null, exitDate: null });
    const linked = { record, hasPendingInvite: false, loginDeleted: false, currentCondition: null };
    const entries = [
      linked,
      { ...linked, record: { ...record, id: 'extra', userId: null, employeeNumber: 'PN-42' } },
    ];
    expect(personnelRows(entries, {}, null).map((row) => row.number)).toEqual(['PN-42']);
    expect(personnelRows(entries, {}, [])).toHaveLength(2);
  });

  function renderMember(employment: Pick<EmployeeRecord, 'entryDate' | 'exitDate'>): string {
    const [target] = resolveDailyTargets(['2026-10-30'], {
      schedules: [],
      conditions: [],
      calendar: EMPTY_HOLIDAY_CALENDAR,
      employment: { ...employment, earlier: [] },
    });
    const record = employeeRecord(employment);
    const row = memberRow(
      {
        user_id: 'member',
        first_name: 'Hanna',
        last_name: 'Handwerk',
        email: 'hanna@example.test',
        role: 'employee',
        joined_at: '2020-01-01T00:00:00Z',
      },
      {
        currentUserId: 'viewer',
        currentUserRole: 'admin',
        onRoleChange: async () => null,
        targetsByUserId: target && { member: target },
        personnelByUserId: {
          member: { record, hasPendingInvite: false, loginDeleted: false, currentCondition: null },
        },
      },
    );
    return renderToStaticMarkup(
      <AppRouterContext.Provider value={inertRouter}>
        <BannerProvider>
          <MembersTable rows={[row]} currentUserRole="admin" />
        </BannerProvider>
      </AppRouterContext.Provider>,
    );
  }

  // Both sides of the rule: the usual state is not worth a pill, every other one is.
  test('an active member shows neither „Aktiv“ nor „Mit Login“', () => {
    const markup = renderMember({ entryDate: '2020-01-01', exitDate: null });
    expect(markup).toContain('Hanna Handwerk');
    expect(markup).not.toContain(`>${EMPLOYMENT_STATE_LABELS.aktiv}<`);
    expect(markup).not.toContain(ACCESS_STATE_LABELS.mit_zugang);
  });

  test('a member without a work schedule shows the word „Standardziel“, in the table and on the phone', () => {
    // The tooltip carries the word too, so only the text of an element counts.
    expect(renderMember({ entryDate: '2020-01-01', exitDate: null }).split('>Standardziel<')).toHaveLength(3);
  });

  test('a member who has not started or has left shows it, in the table and on the phone', () => {
    const planned = renderMember({ entryDate: '2999-01-01', exitDate: null });
    expect(planned.split(`>${EMPLOYMENT_STATE_LABELS.geplant}<`)).toHaveLength(3);
    expect(planned).toContain('>Noch nicht eingetreten<');
    // The pill says it once per row; the day's reason would be the same word again.
    const left = renderMember({ entryDate: '2020-01-01', exitDate: '2020-02-01' });
    expect(left.split(`>${EMPLOYMENT_STATE_LABELS.ausgeschieden}<`)).toHaveLength(3);
    expect(left.split('aria-label="Tagesfortschritt: Ausgeschieden"')).toHaveLength(3);
  });
});

test('a repeated Teams tab opens the members directory', () => {
  expect(directoryTab(new URLSearchParams('tab=teams&tab=teams').getAll('tab'))).toBe('members');
});

test('an invitation shows the whole address it went to, in the table and on the phone', () => {
  const markup = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <InvitationsTable
          rows={[
            {
              item: {
                id: 'invite',
                email: 'info@alpha.test',
                status: 'pending',
                invited_role: 'employee',
                created_at: '2020-01-01T00:00:00Z',
                expires_at: '2999-01-01T00:00:00Z',
                accepted_at: null,
              },
              isOptimistic: false,
              tempId: null,
            },
          ]}
        />
      </BannerProvider>
    </AppRouterContext.Provider>,
  );
  expect(markup.replaceAll('<wbr/>', '').split('>info@alpha.test<')).toHaveLength(3);
});

describe('the status badge and hours display', () => {
  test('a hidden status reads „Status nicht sichtbar“ with the reason, never „Nicht verfügbar“', () => {
    const markup = renderStatus('hidden');
    expect(markup).toContain('Status nicht sichtbar');
    expect(markup.split(`title="${HINT}"`)).toHaveLength(3);
    expect(markup).toContain(`<span class="sr-only">. ${HINT}</span>`);
    expect(markup).toContain('aria-label="Tagesfortschritt nicht sichtbar"');
    expect(markup.toLowerCase()).not.toContain('nicht verfügbar');
    expect(markup).not.toContain('Arbeitet');
  });

  test('a status that was not loaded says so, without a permission reason', () => {
    const markup = renderStatus('not_loaded');
    expect(markup).toContain('Status nicht geladen');
    expect(markup).toContain('aria-label="Tagesfortschritt nicht geladen"');
    expect(markup).not.toContain(HINT);
    expect(markup).not.toContain('Arbeitet');
  });

  test('a visible status shows the state', () => {
    expect(renderStatus('visible')).toContain('Arbeitet');
  });
});
